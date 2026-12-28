import { NextResponse } from "next/server";
import { auth, unstable_update } from "@/auth";

export const dynamic = "force-dynamic";

/**
 * Fin du pilotage d'un compte de démonstration : la session revient au superviseur. Hors de
 * /api/admin à dessein — pendant le pilotage, la session est celle du compte démo, que les
 * gardes d'administration refusent. Sans pilotage en cours, rien ne change.
 */
export async function POST() {
  const session = await auth();
  if (!session?.user?.impersonatorId) return NextResponse.json({ error: "not_acting_as" }, { status: 409 });
  await unstable_update({ demo: { stop: true } } as never);
  return NextResponse.json({ stopped: true });
}
