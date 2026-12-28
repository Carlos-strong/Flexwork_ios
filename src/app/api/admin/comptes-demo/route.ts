import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireAdminRole } from "@/lib/adminGuard";
import { DEMO_AUTO_RETIRE_KEY, isAutoRetireEnabled } from "@/lib/demo-accounts";

export const dynamic = "force-dynamic";

/**
 * Comptes de démonstration — liste et réglage du retrait automatique (superviseur, 2026-12-28).
 * Règles : src/lib/demo-accounts.ts.
 */
export async function GET() {
  const guard = await requireAdminRole("superviseur");
  if ("error" in guard) return NextResponse.json({ error: guard.error }, { status: guard.status });

  const [items, autoRetire] = await Promise.all([
    prisma.user.findMany({
      where: { isDemo: true },
      orderBy: [{ role: "asc" }, { country: "asc" }, { lastname: "asc" }],
      select: {
        id: true,
        email: true,
        firstname: true,
        lastname: true,
        role: true,
        status: true,
        country: true,
        city: true,
        demoBatch: true,
        createdAt: true,
        profiles: { where: { isDefault: true }, select: { title: true, mainDomain: true }, take: 1 },
        clientProfile: { select: { clientType: true, company: true } },
        _count: { select: { missionsClient: true, proposalsSoumises: true } },
      },
    }),
    isAutoRetireEnabled(),
  ]);

  return NextResponse.json({ items, autoRetire });
}

const settingsSchema = z.object({ autoRetire: z.boolean() });

export async function PATCH(req: Request) {
  const guard = await requireAdminRole("superviseur");
  if ("error" in guard) return NextResponse.json({ error: guard.error }, { status: guard.status });

  const parsed = settingsSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_payload" }, { status: 400 });
  const value = parsed.data.autoRetire ? "1" : "0";

  await prisma.$transaction([
    prisma.platformSetting.upsert({
      where: { key: DEMO_AUTO_RETIRE_KEY },
      create: { key: DEMO_AUTO_RETIRE_KEY, value, updatedById: guard.user.id },
      update: { value, updatedById: guard.user.id },
    }),
    prisma.adminAuditLog.create({
      data: {
        adminId: guard.user.id,
        action: "demo_auto_retire_set",
        targetType: "PlatformSetting",
        targetId: DEMO_AUTO_RETIRE_KEY,
        justification: parsed.data.autoRetire ? "Retrait automatique activé" : "Retrait automatique désactivé",
      },
    }),
  ]);
  return NextResponse.json({ autoRetire: parsed.data.autoRetire });
}
