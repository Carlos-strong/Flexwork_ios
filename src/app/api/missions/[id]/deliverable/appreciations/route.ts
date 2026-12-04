import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { canVerify } from "@/lib/validation-mode";
import { canDecideMission } from "@/lib/attachments";
import { appreciationBatchSchema, applyAppreciationBatch } from "@/lib/proof-appreciation-batch";

// Appréciation EN LOT des preuves de la mission entière (contrat sans jalon) — envoyée par
// « Enregistrer appréciation + constat » (2026-11-25). Mêmes contrôles que l'appréciation
// unitaire (.../deliverable/[attachmentId]/appreciate) ; logique dans
// src/lib/proof-appreciation-batch.ts.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  }
  const userId = (session.user as typeof session.user & { id: string }).id;
  const { id: missionId } = await params;

  const contract = await prisma.prestationContract.findUnique({
    where: { missionId },
    include: { mission: true, jalons: { select: { id: true } } },
  });
  if (!contract) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  if (!canVerify(contract, userId)) {
    return contract.clientId === userId
      ? NextResponse.json({ error: "site_manager_only" }, { status: 409 })
      : NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  if (contract.jalons.length > 0) {
    return NextResponse.json({ error: "use_jalon_deliverable" }, { status: 409 });
  }
  if (!canDecideMission(contract.mission.status)) {
    return NextResponse.json({ error: "no_deliverable_submitted" }, { status: 409 });
  }

  const parsed = appreciationBatchSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_payload" }, { status: 400 });
  }

  const result = await applyAppreciationBatch({
    missionId,
    jalonId: null,
    userId,
    providerId: contract.providerId,
    cibleLabel: `la mission « ${contract.mission.titre} »`,
    decisions: parsed.data.decisions,
  });
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
  return NextResponse.json(result);
}
