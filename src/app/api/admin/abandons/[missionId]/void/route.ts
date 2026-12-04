import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireAdminRole } from "@/lib/adminGuard";
import { logAdminAction } from "@/lib/admin-audit";
import { notifyMissionUser } from "@/lib/mission-notify";

export const dynamic = "force-dynamic";

const schema = z.object({ justification: z.string().trim().min(10).max(1000) });

// Contestation d'un abandon acceptée par le support (2026-11-27, étape 4) : l'abandon cesse de
// compter. L'annulation de l'engagement, elle, reste — on ne ressuscite pas une sélection.
// Geste de la Modération, motivé et journalisé ; le client est prévenu.
export async function POST(req: Request, { params }: { params: Promise<{ missionId: string }> }) {
  const guard = await requireAdminRole("moderation");
  if ("error" in guard) return NextResponse.json({ error: guard.error }, { status: guard.status });
  const { missionId } = await params;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_payload" }, { status: 400 });

  const m = await prisma.mission.findUnique({
    where: { id: missionId },
    select: { id: true, titre: true, clientId: true, parentMissionId: true, status: true, defaultParty: true, abandonVoidedAt: true },
  });
  if (!m || m.status !== "annulee" || m.defaultParty !== "client") return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (m.abandonVoidedAt) return NextResponse.json({ error: "already_voided" }, { status: 409 });

  await prisma.mission.update({
    where: { id: m.id },
    data: { abandonVoidedAt: new Date(), abandonVoidReason: parsed.data.justification, abandonVoidedById: guard.user.id },
  });
  await logAdminAction({
    adminId: guard.user.id,
    action: "abandon_voided",
    targetType: "Mission",
    targetId: m.id,
    justification: parsed.data.justification,
  });
  await notifyMissionUser({
    missionId: m.parentMissionId ?? m.id,
    userId: m.clientId,
    type: "abandon_annule",
    message: `« ${m.titre} » : après examen, le support a retiré cet abandon de votre compteur.`,
    email: {
      subject: `Abandon retiré — ${m.titre}`,
      text: `Après examen de votre contestation, le support a retiré l'abandon enregistré pour « ${m.titre} ». Il ne compte plus dans votre situation.`,
    },
  }).catch((err) => console.error("[admin/abandons] notification :", err));
  return NextResponse.json({ ok: true });
}
