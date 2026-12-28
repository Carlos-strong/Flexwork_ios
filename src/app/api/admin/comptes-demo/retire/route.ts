import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireAdminRole } from "@/lib/adminGuard";
import { retireDemoAccount, type RetireOutcome } from "@/lib/demo-accounts";

export const dynamic = "force-dynamic";

const ROLES = ["client", "expert_digital", "expert_btp_autres", "artisan", "manoeuvre"] as const;

// Retirer des comptes démo : une liste d'identifiants, ou N comptes d'une filière (les plus
// anciens d'abord). Un compte lié à un compte réel est suspendu plutôt que supprimé.
const schema = z.union([
  z.object({ ids: z.array(z.string().min(1)).min(1).max(100) }),
  z.object({ role: z.enum(ROLES), count: z.number().int().min(1).max(100), country: z.string().length(2).optional() }),
  z.object({ all: z.literal(true) }),
]);

export async function POST(req: Request) {
  const guard = await requireAdminRole("superviseur");
  if ("error" in guard) return NextResponse.json({ error: guard.error }, { status: guard.status });

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_payload" }, { status: 400 });
  const input = parsed.data;

  let ids: string[];
  if ("ids" in input) ids = input.ids;
  else if ("all" in input) ids = (await prisma.user.findMany({ where: { isDemo: true }, select: { id: true } })).map((u) => u.id);
  else
    ids = (
      await prisma.user.findMany({
        where: { isDemo: true, status: "active", role: input.role, ...(input.country ? { country: input.country } : {}) },
        orderBy: { createdAt: "asc" },
        take: input.count,
        select: { id: true },
      })
    ).map((u) => u.id);

  const results: RetireOutcome[] = [];
  for (const id of ids) results.push(await retireDemoAccount(id, { adminId: guard.user.id, reason: "Retrait manuel depuis l'administration" }));

  return NextResponse.json({
    deleted: results.filter((r) => r.outcome === "deleted").length,
    suspended: results.filter((r) => r.outcome === "suspended").length,
    skipped: results.filter((r) => r.outcome === "skipped").length,
    results,
  });
}
