import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { requireContractByMission } from "@/lib/resource-guard";
import { heldBalance } from "@/lib/escrow";
import { afterInstructionCommitted } from "@/lib/psp/dispatch";
import { randomUUID } from "crypto";
import { canOpenMediation, canOpenMediationAtStatus } from "@/lib/mediation-rules";
import { fullyValidatedMissionIds } from "@/lib/mission-completion-query";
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
const legacySchema = z.object({ reason: z.string().min(5) });

type ParsedOpening =
  | { kind: "legacy"; reason: string }
  | { kind: "structured"; opening: MediationOpening; files: File[] };

// Formulaire « Ouvrir un litige » (2026-11-27) : multipart avec un champ `payload` (JSON du
// motif, de la description et de la proposition) et jusqu'à 5 champs `pieces`.
async function parseOpening(req: Request): Promise<ParsedOpening | { error: string }> {
  const contentType = req.headers.get("content-type") ?? "";
  if (!contentType.includes("multipart/form-data")) {
    const parsed = legacySchema.safeParse(await req.json().catch(() => null));
    return parsed.success ? { kind: "legacy", reason: parsed.data.reason } : { error: "invalid_payload" };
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
  return { kind: "structured", opening: parsed.data, files };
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
    parsed.kind === "structured" ? composeMediationReason(parsed.opening, role, pieces.length) : parsed.reason;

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
              pspName: process.env.PSP_NAME ?? "fedapay",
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
    role: contract.clientId === userId ? "client" : contract.providerId === userId ? "provider" : "other",
    // Ce qu'une ouverture gèlerait maintenant, ou ce qui est gelé pendant une médiation en cours.
    heldAmount: await heldBalance(contract.id),
    currency: mission?.currency ?? "XOF",
    // Durée de négociation qu'une ouverture appliquerait maintenant (réglage admin).
    negotiationHours: await getMediationNegotiationHours(),
    canOpen:
      !!mission &&
      canOpenMediation(mission.status, (await fullyValidatedMissionIds([missionId])).has(missionId)) &&
      !mediations.some((m) => m.outcome === "en_cours"),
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
