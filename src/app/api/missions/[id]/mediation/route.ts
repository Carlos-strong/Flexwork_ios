import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { virtualPspName } from "@/lib/psp-virtual";
import { requireContractByMission } from "@/lib/resource-guard";
import { heldBalance } from "@/lib/escrow";
import { afterInstructionCommitted } from "@/lib/psp/dispatch";
import { randomUUID } from "crypto";
import {
  canOpenMediationAtStatus,
  canOpenMediationWithJalons,
  isJalonMediable,
  isJalonValidated,
} from "@/lib/mediation-rules";
import { avenantContractBlocker } from "@/lib/avenant-rules";
import { providerUrl } from "@/lib/provider-urls";
import { fullyValidatedMissionIds } from "@/lib/mission-completion-query";
import { notifyMissionParties } from "@/lib/mission-notify";
import { saveMissionAttachment, signPrivateFileToken } from "@/lib/storage";
import { getMediationNegotiationHours, negotiationDeadlineFrom } from "@/lib/platform-settings";
import {
  MAX_MEDIATION_PIECES,
  MAX_MEDIATION_PIECE_BYTES,
  composeMediationReason,
  isAllowedPieceType,
  mediationOpeningSchema,
  pieceTokenId,
  proposalsForRole,
  readMediationElements,
  type MediationElements,
  type MediationOpening,
  type MediationPiece,
} from "@/lib/mediation-opening";

// Envoi historique : un motif libre en JSON. Toujours accepté (API, tests de bout en bout).
const legacySchema = z.object({ reason: z.string().min(5), jalonId: z.string().min(1).optional() });

// `jalonId` (2026-12-14) : jalon visé, requis sur un contrat à jalons (src/lib/mediation-rules.ts).
type ParsedOpening =
  | { kind: "legacy"; reason: string; jalonId?: string }
  | { kind: "structured"; opening: MediationOpening; files: File[]; jalonId?: string };

// Formulaire « Ouvrir un litige » (2026-11-27) : multipart avec un champ `payload` (JSON du
// motif, de la description et de la proposition) et jusqu'à 5 champs `pieces`.
async function parseOpening(req: Request): Promise<ParsedOpening | { error: string }> {
  const contentType = req.headers.get("content-type") ?? "";
  if (!contentType.includes("multipart/form-data")) {
    const parsed = legacySchema.safeParse(await req.json().catch(() => null));
    return parsed.success ? { kind: "legacy", reason: parsed.data.reason, jalonId: parsed.data.jalonId } : { error: "invalid_payload" };
  }
  const form = await req.formData().catch(() => null);
  if (!form) return { error: "invalid_payload" };
  let payload: unknown = null;
  try {
    payload = JSON.parse(String(form.get("payload") ?? ""));
  } catch {
    return { error: "invalid_payload" };
  }
  const parsed = mediationOpeningSchema.safeParse(payload);
  if (!parsed.success) return { error: "invalid_payload" };
  const files = form.getAll("pieces").filter((f): f is File => f instanceof File && f.size > 0);
  if (files.length > MAX_MEDIATION_PIECES) return { error: "too_many_pieces" };
  for (const f of files) {
    if (f.size > MAX_MEDIATION_PIECE_BYTES) return { error: "piece_too_large" };
    if (!isAllowedPieceType(f.type)) return { error: "piece_type_not_allowed" };
  }
  const jalonId = String(form.get("jalonId") ?? "").trim() || undefined;
  return { kind: "structured", opening: parsed.data, files, jalonId };
}

// US-601 (Phase 6) : ouvre une médiation — gèle les fonds chez le PSP, ne tranche rien.
// Remplace intégralement l'ancien Litige à arbitrage opposable.
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  }
  const userId = (session.user as typeof session.user & { id: string }).id;
  const { id: missionId } = await params;

  const parsed = await parseOpening(req);
  if ("error" in parsed) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }

  const contract = await prisma.prestationContract.findUnique({ where: { missionId }, include: { mission: true } });
  if (!contract || (contract.clientId !== userId && contract.providerId !== userId)) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  // Une médiation n'a de sens que sur une mission ENGAGÉE et encore en cours : il faut des fonds
  // à geler et un différend à trancher. Avant cette garde, elle était ouvrable sur une mission
  // simplement publiée (rien à geler) comme sur une mission déjà clôturée (tout est payé) — et
  // dans les deux cas elle écrasait le statut sans retour possible.
  // Statuts recevables : src/lib/mediation-rules.ts, partagés avec le bandeau de suivi qui
  // propose d'ouvrir la médiation.
  if (!canOpenMediationAtStatus(contract.mission.status)) {
    return NextResponse.json({ error: "mission_not_mediable" }, { status: 409 });
  }
  // Travail validé à 100 % par le client (2026-11-29, src/lib/mediation-rules.ts canOpenMediation) :
  // acceptation définitive, le paiement suit les clauses du contrat — plus de litige possible.
  if ((await fullyValidatedMissionIds([missionId])).has(missionId)) {
    return NextResponse.json({ error: "work_validated" }, { status: 409 });
  }
  // Litige par jalon (2026-12-14, src/lib/mediation-rules.ts) : sur un contrat à jalons, le
  // litige vise UN jalon, et un jalon validé par le client n'est plus contestable — les
  // corrections supplémentaires passent par la messagerie (révision à l'amiable) ou par un
  // avenant réclamé par le prestataire.
  const jalons = await prisma.jalon.findMany({
    where: { contractId: contract.id },
    select: { id: true, ordre: true, titre: true, status: true, clientValidatedAt: true },
  });
  let jalonId: string | null = null;
  let jalonLabel = "";
  if (jalons.length > 0) {
    if (!parsed.jalonId) {
      return NextResponse.json({ error: "jalon_required" }, { status: 400 });
    }
    const target = jalons.find((j) => j.id === parsed.jalonId);
    if (!target) return NextResponse.json({ error: "jalon_not_found" }, { status: 404 });
    if (isJalonValidated(target)) {
      return NextResponse.json({ error: "jalon_validated" }, { status: 409 });
    }
    if (!isJalonMediable(target)) {
      return NextResponse.json({ error: "jalon_not_mediable" }, { status: 409 });
    }
    jalonId = target.id;
    jalonLabel = `[Jalon ${target.ordre} « ${target.titre} »] `;
  }
  // Une seule médiation ouverte à la fois : deux en parallèle mémoriseraient deux statuts
  // « précédents » et se marcheraient dessus à la clôture.
  const alreadyOpen = await prisma.mediation.findFirst({
    where: { contractId: contract.id, outcome: "en_cours" },
    select: { id: true },
  });
  if (alreadyOpen) {
    return NextResponse.json({ error: "mediation_already_open" }, { status: 409 });
  }

  const role = contract.clientId === userId ? "client" : "provider";
  if (parsed.kind === "structured" && !proposalsForRole(role).includes(parsed.opening.proposal)) {
    return NextResponse.json({ error: "proposal_not_allowed" }, { status: 400 });
  }

  // Pièces écrites AVANT la transaction (stockage hors base), une fois toutes les gardes passées.
  const pieces: MediationPiece[] = [];
  if (parsed.kind === "structured") {
    for (const f of parsed.files) {
      const path = await saveMissionAttachment({ missionId, fileName: f.name, buffer: Buffer.from(await f.arrayBuffer()) });
      pieces.push({ path, name: f.name, mimeType: f.type, size: f.size });
    }
  }
  const elements: MediationElements | null =
    parsed.kind === "structured" ? { ...parsed.opening, pieces } : null;
  const reason =
    jalonLabel +
    (parsed.kind === "structured" ? composeMediationReason(parsed.opening, role, pieces.length) : parsed.reason);

  // Geler ce qui est RÉELLEMENT séquestré, pas le budget publié : le prix contracté peut en
  // différer (contre-proposition acceptée), et une partie a pu être libérée au fil des jalons.
  const held = await heldBalance(contract.id);

  // Échéance de la négociation directe, figée maintenant : un changement ultérieur du réglage
  // admin ne s'applique qu'aux litiges ouverts après lui.
  const negotiationDeadline = negotiationDeadlineFrom(new Date(), await getMediationNegotiationHours());

  const mediation = await prisma.$transaction(async (tx) => {
    const created = await tx.mediation.create({
      data: {
        contractId: contract.id,
        openedById: userId,
        reason,
        negotiationDeadline,
        previousStatus: contract.mission.status,
        jalonId,
        ...(elements ? (role === "client" ? { clientElements: elements } : { providerElements: elements }) : {}),
      },
    });
    await tx.mission.update({ where: { id: missionId }, data: { status: "mediation_ouverte" } });
    // Rien sous séquestre : aucune instruction de gel à transmettre (0 n'est pas une
    // instruction valide). La médiation reste ouverte — le différend peut être non financier.
    const freeze =
      held > 0
        ? await tx.pspEscrowOperation.create({
            data: {
              contractId: contract.id,
              pspName: virtualPspName(),
              pspReference: `freeze_${randomUUID()}`,
              amount: held,
              currency: contract.mission.currency,
              instructionType: "freeze",
            },
          })
        : null;
    return { created, freeze };
  });
  // Transmission au PSP hors transaction (outbox) — jusqu'ici ce gel était écrit sans jamais être
  // transmis : en développement il restait `pending` faute d'autoconfirmation.
  if (mediation.freeze) await afterInstructionCommitted(mediation.freeze);

  // Les deux parties sont prévenues (2026-12-29) : l'autre partie n'apprenait le litige, et le
  // délai de négociation qui court contre elle, qu'en rouvrant la mission. Ne rejette jamais.
  const titre = contract.mission.titre;
  const until = negotiationDeadline.toLocaleString("fr-FR", {
    day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Porto-Novo",
  });
  const frozen = held > 0 ? " Les fonds sous séquestre sont gelés pendant le litige." : "";
  const opener = role === "client" ? "Le client" : "Le prestataire";
  const actorText = `Votre litige sur « ${titre} » est ouvert.${frozen} Vous avez jusqu'au ${until} pour trouver un accord avec l'autre partie.`;
  const counterpartText = `${opener} a ouvert un litige sur « ${titre} ».${frozen} Consultez le dossier et répondez avant le ${until}.`;
  await notifyMissionParties({
    missionId,
    type: "litige_ouvert",
    actor: { userId, message: actorText, email: { subject: `Litige ouvert — ${titre}`, text: actorText } },
    counterpart: {
      userId: role === "client" ? contract.providerId : contract.clientId,
      message: counterpartText,
      email: { subject: `Litige ouvert — ${titre}`, text: `${counterpartText}\n\nMotif : ${reason}` },
    },
  });

  return NextResponse.json(mediation.created);
}

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  }
  const userId = (session.user as { id: string }).id;
  const { id: missionId } = await params;

  // F-01 étendu : les médiations d'une mission ne sont lisibles que par ses deux parties.
  const guard = await requireContractByMission(missionId, userId);
  if (!guard.ok) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const contract = guard.contract;
  const mediations = await prisma.mediation.findMany({
    where: { contractId: contract.id },
    orderBy: { createdAt: "desc" },
  });
  const mission = await prisma.mission.findUnique({ where: { id: missionId }, select: { status: true, currency: true } });
  const [jalons, avenants, me] = await Promise.all([
    prisma.jalon.findMany({
      where: { contractId: contract.id },
      orderBy: { ordre: "asc" },
      select: { id: true, ordre: true, titre: true, montant: true, status: true, clientValidatedAt: true },
    }),
    prisma.avenant.findMany({ where: { contractId: contract.id }, orderBy: { numero: "desc" } }),
    prisma.user.findUnique({ where: { id: userId }, select: { role: true } }),
  ]);
  const role = contract.clientId === userId ? "client" : contract.providerId === userId ? "provider" : "other";
  const workValidated = (await fullyValidatedMissionIds([missionId])).has(missionId);

  // Pièces servies par URL signée (kind `mediation_piece`, voir /api/files/[token]) : le chemin
  // de stockage brut ne sort jamais.
  const withPieces = (raw: unknown, mediationId: string, offset: number) => {
    const el = readMediationElements(raw);
    if (!el) return null;
    return {
      ...el,
      pieces: el.pieces.map((p, i) => ({
        name: p.name,
        mimeType: p.mimeType,
        size: p.size,
        url: `/api/files/${signPrivateFileToken("mediation_piece", pieceTokenId(mediationId, offset + i))}`,
      })),
    };
  };

  return NextResponse.json({
    // Rôle de l'appelant d'après le CONTRAT : la page n'a plus à le deviner.
    role,
    // Ce qu'une ouverture gèlerait maintenant, ou ce qui est gelé pendant une médiation en cours.
    heldAmount: await heldBalance(contract.id),
    currency: mission?.currency ?? "XOF",
    // Durée de négociation qu'une ouverture appliquerait maintenant (réglage admin).
    negotiationHours: await getMediationNegotiationHours(),
    canOpen:
      !!mission &&
      canOpenMediationWithJalons(mission.status, workValidated, jalons) &&
      !mediations.some((m) => m.outcome === "en_cours"),
    // Jalons du contrat (2026-12-14) : contestables, ou validés — et alors ouverts seulement à une
    // révision à l'amiable ou à un avenant (src/lib/avenant-rules.ts).
    jalons: jalons.map((j) => ({
      id: j.id,
      ordre: j.ordre,
      titre: j.titre,
      montant: j.montant,
      status: j.status,
      mediable: isJalonMediable(j),
      validated: isJalonValidated(j),
    })),
    avenants,
    avenantBlocker: mission
      ? avenantContractBlocker({
          missionStatus: mission.status,
          fundingGranularity: contract.fundingGranularity,
          retentionRate: contract.retentionRate,
        })
      : "mission_not_active",
    // Messagerie de la mission, pour la révision à l'amiable.
    messagesHref: `${role === "client" ? "/client/messages" : providerUrl(me?.role ?? "", "messages")}?missionId=${missionId}`,
    items: mediations.map((m) => {
      const client = withPieces(m.clientElements, m.id, 0);
      return {
        ...m,
        clientElements: client,
        providerElements: withPieces(m.providerElements, m.id, client?.pieces.length ?? 0),
      };
    }),
  });
}
