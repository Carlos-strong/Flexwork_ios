import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminRole } from "@/lib/adminGuard";
import { logAdminAction } from "@/lib/admin-audit";
import { decideNonStart } from "@/lib/non-start";
import { ESTABLISH_BLOCKER_MESSAGE, type EstablishBlocker } from "@/lib/non-start-rules";

const schema = z.object({ established: z.boolean(), reason: z.string().trim().min(20).max(2000) });

// Décision du support sur un signalement de non-démarrage (2026-12-29). Seul cas où le support
// résilie et rembourse sans l'accord des deux parties : conditions dans src/lib/non-start-rules.ts.
// Le motif est transmis aux deux parties et journalisé.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireAdminRole("mediation");
  if ("error" in guard) return NextResponse.json({ error: guard.error }, { status: guard.status });
  const { id } = await params;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_payload", message: "Le motif doit faire au moins 20 caractères." }, { status: 400 });

  const r = await decideNonStart({ mediationId: id, adminId: guard.user.id, ...parsed.data });
  if (!r.ok) {
    if (r.error === "not_found") return NextResponse.json({ error: "not_found" }, { status: 404 });
    return NextResponse.json({ error: r.error, message: ESTABLISH_BLOCKER_MESSAGE[r.error as EstablishBlocker] ?? "Ce signalement est déjà clos." }, { status: 409 });
  }
  await logAdminAction({
    adminId: guard.user.id,
    action: parsed.data.established ? "non_start_established" : "non_start_dismissed",
    targetType: "Mediation", targetId: id, justification: parsed.data.reason,
  });
  return NextResponse.json({ ok: true });
}
