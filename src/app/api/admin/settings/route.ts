import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireAdminRole, requireAnyAdminRole } from "@/lib/adminGuard";
import { logAdminAction } from "@/lib/admin-audit";
import { PLATFORM_SETTINGS, getIntSetting, isPlatformSettingKey, parseIntSetting } from "@/lib/platform-settings";

// Réglages métier (2026-11-27). Aujourd'hui un seul : le délai de négociation d'un litige, qui
// relève de la médiation. Le superviseur le LIT, seul le rôle `mediation` le modifie — même
// séparation que pour les propositions de résolution (§13).
const ROLES = ["mediation", "superviseur"] as const;

export async function GET() {
  const guard = await requireAnyAdminRole([...ROLES]);
  if ("error" in guard) return NextResponse.json({ error: guard.error }, { status: guard.status });

  const items = await Promise.all(
    (Object.keys(PLATFORM_SETTINGS) as (keyof typeof PLATFORM_SETTINGS)[]).map(async (key) => {
      const def = PLATFORM_SETTINGS[key];
      const row = await prisma.platformSetting.findUnique({ where: { key } });
      return {
        key,
        label: def.label,
        value: await getIntSetting(key),
        defaultValue: def.defaultValue,
        min: def.min,
        max: def.max,
        updatedAt: row?.updatedAt ?? null,
      };
    })
  );
  return NextResponse.json({ items });
}

const schema = z.object({
  key: z.string(),
  value: z.number(),
  justification: z.string().trim().min(1),
});

export async function PUT(req: Request) {
  const guard = await requireAdminRole("mediation");
  if ("error" in guard) return NextResponse.json({ error: guard.error }, { status: guard.status });

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_payload" }, { status: 400 });
  const { key, justification } = parsed.data;
  if (!isPlatformSettingKey(key)) return NextResponse.json({ error: "unknown_setting" }, { status: 404 });
  const value = parseIntSetting(key, parsed.data.value);
  if (value === null) return NextResponse.json({ error: "out_of_range" }, { status: 400 });

  const previous = await getIntSetting(key);
  await prisma.platformSetting.upsert({
    where: { key },
    update: { value: String(value), updatedById: guard.user.id },
    create: { key, value: String(value), updatedById: guard.user.id },
  });
  await logAdminAction({
    adminId: guard.user.id,
    action: "platform_setting_update",
    targetType: "platform_setting",
    targetId: key,
    justification: `${previous} → ${value} : ${justification}`,
  });
  return NextResponse.json({ key, value });
}
