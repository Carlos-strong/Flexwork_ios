import { NextResponse } from "next/server";
import { unstable_update } from "@/auth";
import { requireAdminRole } from "@/lib/adminGuard";
import { canImpersonate } from "@/lib/demo-accounts";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/**
 * « Agir en tant que » un compte de démonstration (superviseur, 2026-12-28). La session bascule
 * sur le compte démo ; le droit est revérifié dans le callback jwt (src/auth.ts), qui trace
 * l'entrée et la sortie au journal d'audit. Retour : POST /api/demo/stop.
 */
export async function POST(_req: Request, { params }: Params) {
  const guard = await requireAdminRole("superviseur");
  if ("error" in guard) return NextResponse.json({ error: guard.error }, { status: guard.status });

  const { id } = await params;
  if (!(await canImpersonate(guard.user.id, id))) return NextResponse.json({ error: "not_a_demo_account" }, { status: 403 });

  const session = await unstable_update({ demo: { actAs: id } } as never);
  if (session?.user?.id !== id) return NextResponse.json({ error: "act_as_failed" }, { status: 409 });
  return NextResponse.json({ actingAs: id });
}
