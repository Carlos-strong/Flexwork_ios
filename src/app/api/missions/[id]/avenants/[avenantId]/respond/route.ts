import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { notifyMissionUser } from "@/lib/mission-notify";
import { SignatureService } from "@/lib/signature";
import {
  AVENANT_BLOCKER_MESSAGE,
  avenantContractBlocker,
  avenantJalonTitle,
  avenantResponseSchema,
} from "@/lib/avenant-rules";

// POST /api/missions/[id]/avenants/[avenantId]/respond (2026-12-14) — le CLIENT accepte ou
// refuse l'avenant proposé par le prestataire. Accepté, il ajoute un jalon `en_attente` à la
// suite du contrat : financé (.../jalons/[jalonId]/hold), livré et validé comme les autres.
// L'acceptation est tracée au journal d'audit chaîné du contrat.
export async function POST(req: Request, { params }: { params: Promise<{ id: string; avenantId: string }> }) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  const userId = (session.user as typeof session.user & { id: string }).id;
  const { id: missionId, avenantId } = await params;

  const contract = await prisma.prestationContract.findUnique({
    where: { missionId },
    include: { mission: { select: { status: true, titre: true, currency: true } } },
  });
  if (!contract || (contract.providerId !== userId && contract.clientId !== userId)) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  if (contract.clientId !== userId) return NextResponse.json({ error: "client_only" }, { status: 403 });

  const parsed = avenantResponseSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_payload" }, { status: 400 });
  const { accept, note } = parsed.data;

  const avenant = await prisma.avenant.findFirst({ where: { id: avenantId, contractId: contract.id } });
  if (!avenant) return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (avenant.status !== "propose") return NextResponse.json({ error: "avenant_already_answered" }, { status: 409 });

  if (accept) {
    const blocker = avenantContractBlocker({
      missionStatus: contract.mission.status,
      fundingGranularity: contract.fundingGranularity,
      retentionRate: contract.retentionRate,
    });
    if (blocker) return NextResponse.json({ error: blocker, message: AVENANT_BLOCKER_MESSAGE[blocker] }, { status: 409 });
  }

  const result = await prisma.$transaction(async (tx) => {
    // Garde de concurrence : seule la première réponse s'applique.
    const claimed = await tx.avenant.updateMany({
      where: { id: avenant.id, status: "propose" },
      data: { status: accept ? "accepte" : "refuse", respondedAt: new Date(), responseNote: note ?? null },
    });
    if (claimed.count === 0) return null;
    if (!accept) return { jalonId: null as string | null };
    const last = await tx.jalon.findFirst({ where: { contractId: contract.id }, orderBy: { ordre: "desc" }, select: { ordre: true } });
    const jalon = await tx.jalon.create({
      data: {
        contractId: contract.id,
        ordre: (last?.ordre ?? 0) + 1,
        titre: avenantJalonTitle(avenant.numero, avenant.titre),
        montant: avenant.montant,
      },
      select: { id: true },
    });
    await tx.avenant.update({ where: { id: avenant.id }, data: { createdJalonId: jalon.id } });
    return { jalonId: jalon.id };
  });
  if (!result) return NextResponse.json({ error: "avenant_already_answered" }, { status: 409 });

  const montant = `${Math.round(avenant.montant).toLocaleString("fr-FR")} ${contract.mission.currency}`;
  if (accept) {
    await SignatureService.addAuditEntry(contract.id, "avenant_accepte", `Avenant n°${avenant.numero} accepté par le client : ${avenant.titre} — ${montant}.`, {
      avenantId: avenant.id,
      jalonId: result.jalonId,
      montant: avenant.montant,
    }).catch((e) => console.error("[avenant] audit :", e));
  }
  await notifyMissionUser({
    missionId,
    userId: contract.providerId,
    type: accept ? "avenant_accepte" : "avenant_refuse",
    message: accept
      ? `Avenant n°${avenant.numero} accepté (« ${contract.mission.titre} ») : le jalon « ${avenant.titre} » (${montant}) est ajouté au contrat, en attente de financement.`
      : `Avenant n°${avenant.numero} refusé par le client (« ${contract.mission.titre} »)${note ? ` : ${note}` : "."}`,
    email: {
      subject: `${accept ? "Avenant accepté" : "Avenant refusé"} — ${contract.mission.titre}`,
      text: accept
        ? `Le client a accepté l'avenant n°${avenant.numero} : ${avenant.titre} — ${montant}. Un jalon a été ajouté au contrat ; il sera à réaliser une fois financé.`
        : `Le client a refusé l'avenant n°${avenant.numero} (${avenant.titre}).${note ? `\n\nSa réponse : ${note}` : ""}`,
    },
  }).catch((e) => console.error("[avenant] notification :", e));

  return NextResponse.json({ ok: true, status: accept ? "accepte" : "refuse", jalonId: result.jalonId });
}
