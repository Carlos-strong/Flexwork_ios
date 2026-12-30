import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { answerNonStart, checkReportable, decideNewDate, reportNonStart, withdrawNonStart, type NonStartError, type NonStartResult } from "@/lib/non-start";
import { MAX_RESCHEDULE_DAYS, NON_START_RESPONSES } from "@/lib/non-start-rules";
import { MAX_MEDIATION_PIECES, MAX_MEDIATION_PIECE_BYTES, isAllowedPieceType, type MediationPiece } from "@/lib/mediation-opening";
import { prisma } from "@/lib/db";
import { saveMissionAttachment } from "@/lib/storage";

// Signalement de non-démarrage (2026-12-29, src/lib/non-start.ts). Un geste par action, chacun
// réservé à sa partie : le client signale, retire, accepte ou refuse une date ; le prestataire
// répond. Corps JSON, ou multipart avec `payload` (JSON) et `pieces` pour joindre des justificatifs.
const text = z.string().trim().min(20).max(4000);
const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("signaler"), message: text }),
  z.object({ action: z.literal("retirer") }),
  z.object({ action: z.literal("date"), accept: z.boolean() }),
  z.object({ action: z.literal("repondre"), response: z.enum(NON_START_RESPONSES), message: text.optional(), newStartAt: z.coerce.date().optional() }),
]);

const MESSAGE: Partial<Record<NonStartError, string>> = {
  not_reportable: "Le non-démarrage ne peut pas être signalé à cette étape de la mission.",
  already_open: "Une procédure est déjà ouverte sur cette mission.",
  already_answered: "Vous avez déjà répondu à ce signalement.",
  no_open_report: "Ce signalement est déjà clos.",
  invalid_date: `Choisissez une date à venir, dans les ${MAX_RESCHEDULE_DAYS} prochains jours.`,
  date_already_changed: "La date de démarrage a déjà été repoussée une fois sur cette mission.",
  no_date_proposed: "Il n'y a pas de date en attente de votre réponse.",
};
const bad = (error: string, message: string, status = 400) => NextResponse.json({ error, message }, { status });

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  const userId = (session.user as typeof session.user & { id: string }).id;
  const { id: missionId } = await params;

  let raw: unknown = null;
  let files: File[] = [];
  try {
    if ((req.headers.get("content-type") ?? "").includes("multipart/form-data")) {
      const form = await req.formData();
      raw = JSON.parse(String(form.get("payload") ?? "null"));
      files = form.getAll("pieces").filter((f): f is File => typeof f !== "string" && f.size > 0);
    } else raw = await req.json();
  } catch {
    return bad("invalid_payload", "Demande illisible.");
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) return bad("invalid_payload", "Complétez le formulaire : l'explication doit faire au moins 20 caractères.");
  const d = parsed.data;
  if (d.action === "repondre" && d.response !== "desistement" && !d.message) return bad("message_required", "Expliquez votre situation en 20 caractères au moins.");
  if (files.length > MAX_MEDIATION_PIECES) return bad("too_many_pieces", `${MAX_MEDIATION_PIECES} pièces au plus.`);
  if (files.some((f) => f.size > MAX_MEDIATION_PIECE_BYTES)) return bad("piece_too_large", "Une pièce dépasse 10 Mo.");
  if (files.some((f) => !isAllowedPieceType(f.type))) return bad("piece_type_not_allowed", "Seuls les photos, vidéos et PDF sont acceptés.");

  // Pièces écrites hors transaction, une fois l'appelant reconnu comme partie concernée.
  const pieces = async (): Promise<MediationPiece[]> => {
    const out: MediationPiece[] = [];
    for (const f of files) {
      out.push({ path: await saveMissionAttachment({ missionId, fileName: f.name, buffer: Buffer.from(await f.arrayBuffer()) }), name: f.name, mimeType: f.type, size: f.size });
    }
    return out;
  };

  let result: NonStartResult;
  if (d.action === "signaler") {
    const check = await checkReportable(missionId, userId);
    result = check.ok ? await reportNonStart({ missionId, clientId: userId, description: d.message, pieces: await pieces() }) : check;
  } else if (d.action === "retirer") {
    result = await withdrawNonStart(missionId, userId);
  } else if (d.action === "date") {
    result = await decideNewDate(missionId, userId, d.accept);
  } else {
    const mine = await prisma.prestationContract.count({ where: { missionId, providerId: userId } });
    result = mine
      ? await answerNonStart({ missionId, providerId: userId, response: d.response, message: d.message, newStartAt: d.newStartAt, pieces: await pieces() })
      : { ok: false, error: "not_found" };
  }
  if (result.ok) return NextResponse.json({ ok: true });
  if (result.error === "not_found") return NextResponse.json({ error: "not_found" }, { status: 404 });
  return bad(result.error, MESSAGE[result.error] ?? "L'action n'a pas abouti.", result.error === "invalid_date" ? 400 : 409);
}
