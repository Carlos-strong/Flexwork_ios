import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { notifyMissionUser } from "@/lib/mission-notify";
import {
  AVENANT_BLOCKER_MESSAGE,
  avenantContractBlocker,
  avenantJalonBlocker,
  avenantProposalSchema,
} from "@/lib/avenant-rules";

// POST /api/missions/[id]/avenants (2026-12-14) — le PRESTATAIRE réclame un avenant pour un
// travail supplémentaire demandé sur un jalon déjà validé (règles : src/lib/avenant-rules.ts).
// L'avenant reste une proposition tant que le client ne l'a pas acceptée
// (.../avenants/[avenantId]/respond).
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  const userId = (session.user as typeof session.user & { id: string }).id;
  const { id: missionId } = await params;

  const contract = await prisma.prestationContract.findUnique({
    where: { missionId },
    include: { mission: { select: { status: true, titre: true, currency: true } } },
  });
  if (!contract || (contract.providerId !== userId && contract.clientId !== userId)) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  // Seul le prestataire réclame un avenant ; le client, lui, demande des corrections à l'amiable.
  if (contract.providerId !== userId) {
    return NextResponse.json({ error: "provider_only" }, { status: 403 });
  }

  const parsed = avenantProposalSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_payload", details: parsed.error.flatten() }, { status: 400 });
  }

  const blocker = avenantContractBlocker({
    missionStatus: contract.mission.status,
    fundingGranularity: contract.fundingGranularity,
    retentionRate: contract.retentionRate,
  });
  if (blocker) return NextResponse.json({ error: blocker, message: AVENANT_BLOCKER_MESSAGE[blocker] }, { status: 409 });

  const source = await prisma.jalon.findFirst({
    where: { id: parsed.data.sourceJalonId, contractId: contract.id },
    select: { id: true, ordre: true, titre: true, status: true, clientValidatedAt: true },
  });
  if (!source) return NextResponse.json({ error: "jalon_not_found" }, { status: 404 });
  const jalonBlocker = avenantJalonBlocker(source);
  if (jalonBlocker) {
    return NextResponse.json({ error: jalonBlocker, message: AVENANT_BLOCKER_MESSAGE[jalonBlocker] }, { status: 409 });
  }

  // Une seule proposition en attente à la fois : le client répond avant qu'une autre n'arrive.
  const pending = await prisma.avenant.findFirst({ where: { contractId: contract.id, status: "propose" }, select: { id: true } });
  if (pending) return NextResponse.json({ error: "avenant_pending" }, { status: 409 });

  const avenant = await prisma.$transaction(async (tx) => {
    const last = await tx.avenant.findFirst({ where: { contractId: contract.id }, orderBy: { numero: "desc" }, select: { numero: true } });
    return tx.avenant.create({
      data: {
        contractId: contract.id,
        sourceJalonId: source.id,
        requestedById: userId,
        numero: (last?.numero ?? 0) + 1,
        titre: parsed.data.titre,
        description: parsed.data.description,
        montant: parsed.data.montant,
        delaiJours: parsed.data.delaiJours ?? null,
      },
    });
  });

  const montant = `${Math.round(avenant.montant).toLocaleString("fr-FR")} ${contract.mission.currency}`;
  await notifyMissionUser({
    missionId,
    userId: contract.clientId,
    type: "avenant_propose",
    message: `Avenant n°${avenant.numero} proposé sur « ${contract.mission.titre} » (jalon ${source.ordre}) : ${avenant.titre} — ${montant}. À accepter ou refuser.`,
    email: {
      subject: `Avenant proposé — ${contract.mission.titre}`,
      text: `Le prestataire propose l'avenant n°${avenant.numero} pour un travail supplémentaire sur le jalon ${source.ordre} « ${source.titre} » :\n\n${avenant.titre} — ${montant}\n\n${avenant.description}\n\nConnectez-vous à Flexwork pour l'accepter ou le refuser.`,
    },
  }).catch((e) => console.error("[avenant] notification :", e));

  return NextResponse.json(avenant);
}
