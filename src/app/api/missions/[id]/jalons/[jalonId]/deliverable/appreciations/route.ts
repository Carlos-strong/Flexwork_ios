import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { canVerify } from "@/lib/validation-mode";
import { canDecideJalon } from "@/lib/jalons";
import { appreciationBatchSchema, applyAppreciationBatch } from "@/lib/proof-appreciation-batch";

// Version scopée-jalon de POST /api/missions/[id]/deliverable/appreciations (2026-11-25).
export async function POST(req: Request, { params }: { params: Promise<{ id: string; jalonId: string }> }) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  }
  const userId = (session.user as typeof session.user & { id: string }).id;
  const { id: missionId, jalonId } = await params;

  const contract = await prisma.prestationContract.findUnique({ where: { missionId }, include: { mission: true } });
  if (!contract) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  if (!canVerify(contract, userId)) {
    return contract.clientId === userId
      ? NextResponse.json({ error: "site_manager_only" }, { status: 409 })
      : NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  const jalon = await prisma.jalon.findUnique({ where: { id: jalonId } });
  if (!jalon || jalon.contractId !== contract.id) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  if (!canDecideJalon(jalon.status)) {
    return NextResponse.json({ error: "no_deliverable_submitted" }, { status: 409 });
  }

  const parsed = appreciationBatchSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_payload" }, { status: 400 });
  }

  const result = await applyAppreciationBatch({
    missionId,
    jalonId,
    userId,
    providerId: contract.providerId,
    cibleLabel: `le jalon « ${jalon.titre} » de la mission « ${contract.mission.titre} »`,
    decisions: parsed.data.decisions,
  });
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
  return NextResponse.json(result);
}
