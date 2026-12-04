import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { payoutBlockersFor } from "@/lib/payout-blockers-query";

// GET /api/missions/[id]/payout-status (2026-11-29) — raisons pour lesquelles le versement de
// cette mission n'est pas (encore) effectif (src/lib/payout-blockers.ts). Réservé au PRESTATAIRE
// du contrat : c'est lui qui encaisse, et lui seul voit ces raisons.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  const userId = (session.user as typeof session.user & { id: string }).id;
  const { id } = await params;

  const contract = await prisma.prestationContract.findUnique({ where: { missionId: id }, select: { providerId: true } });
  if (!contract || contract.providerId !== userId) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const blockers = (await payoutBlockersFor([id], "prestataire")).get(id) ?? [];
  return NextResponse.json({ blockers });
}
