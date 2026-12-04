import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { CONSTAT_CATEGORIES } from "@/lib/constat";
import { autoRejectSubmissionOperations } from "@/lib/proof-appreciation";
import { notifyMissionParties } from "@/lib/mission-notify";

// Appréciation des preuves EN LOT (2026-11-25). Dans la modale « Apprécier les preuves +
// Constat », Valider / Rejeter ne sont plus envoyés preuve par preuve : ce sont des décisions
// de BROUILLON, modifiables ou supprimables, que seul « Enregistrer appréciation + constat »
// rend définitives — en un seul appel.
//
// L'envoi en lot est aussi une nécessité : rejeter UNE preuve renvoie aussitôt la soumission en
// révision (ProgressRejection, voir autoRejectSubmissionOperations), ce qui VERROUILLE les autres
// preuves du lot (proof_locked). Envoyées une par une, une seule preuve pouvait donc être
// rejetée. Ici toutes les décisions passent dans la même transaction, avec UN seul renvoi en
// révision.

export const appreciationBatchSchema = z.object({
  decisions: z
    .array(
      z.discriminatedUnion("action", [
        z.object({ attachmentId: z.string().min(1), action: z.literal("validee") }),
        z.object({
          attachmentId: z.string().min(1),
          action: z.literal("rejetee"),
          reason: z.string().min(1),
          motif: z.string().trim().min(4),
          requestNewProof: z.boolean().optional(),
        }),
      ])
    )
    .min(1)
    .max(100),
});

export type AppreciationDecision = z.infer<typeof appreciationBatchSchema>["decisions"][number];

export type BatchResult =
  | { ok: true; validated: number; rejected: number }
  | { ok: false; error: string; status: number };

export async function applyAppreciationBatch(opts: {
  missionId: string;
  jalonId: string | null;
  userId: string;
  providerId: string;
  /** « la mission « X » » ou « le jalon « Y » » — pour les notifications. */
  cibleLabel: string;
  decisions: AppreciationDecision[];
}): Promise<BatchResult> {
  const { missionId, jalonId, userId, decisions } = opts;
  const ids = decisions.map((d) => d.attachmentId);
  if (new Set(ids).size !== ids.length) return { ok: false, error: "duplicate_decision", status: 400 };

  const attachments = await prisma.missionAttachment.findMany({ where: { id: { in: ids } } });
  if (
    attachments.length !== ids.length ||
    attachments.some(
      (a) => a.missionId !== missionId || a.jalonId !== jalonId || (CONSTAT_CATEGORIES as readonly string[]).includes(a.category ?? "")
    )
  ) {
    return { ok: false, error: "not_found", status: 404 };
  }

  // Même verrou que l'appréciation unitaire : une preuve close par une décision de LOT
  // postérieure (point d'étape / rejet) appartient à l'historique.
  const oldest = new Date(Math.min(...attachments.map((a) => a.createdAt.getTime())));
  const [checkpoints, rejections] = await Promise.all([
    prisma.progressCheckpoint.findMany({ where: { missionId, jalonId, createdAt: { gt: oldest } }, select: { createdAt: true } }),
    prisma.progressRejection.findMany({ where: { missionId, jalonId, createdAt: { gt: oldest } }, select: { createdAt: true } }),
  ]);
  const closedAfter = (d: Date) => [...checkpoints, ...rejections].some((e) => e.createdAt > d);
  if (attachments.some((a) => closedAfter(a.createdAt))) return { ok: false, error: "proof_locked", status: 409 };

  const byId = new Map(attachments.map((a) => [a.id, a]));
  const now = new Date();
  const ops: Prisma.PrismaPromise<unknown>[] = decisions.map((d) =>
    prisma.missionAttachment.update({
      where: { id: d.attachmentId },
      data:
        d.action === "rejetee"
          ? {
              appreciation: "rejetee",
              rejectionReason: d.reason,
              rejectionMotif: d.motif.trim(),
              requestNewProof: d.requestNewProof ?? false,
              appreciatedById: userId,
              appreciatedAt: now,
            }
          : {
              appreciation: "validee",
              rejectionReason: null,
              rejectionMotif: null,
              requestNewProof: false,
              appreciatedById: userId,
              appreciatedAt: now,
            },
    })
  );

  // UN seul renvoi en révision, même si plusieurs preuves sont rejetées.
  const newRejections = decisions.filter(
    (d): d is Extract<AppreciationDecision, { action: "rejetee" }> => d.action === "rejetee" && byId.get(d.attachmentId)?.appreciation !== "rejetee"
  );
  if (newRejections.length > 0) {
    const reason =
      newRejections.length === 1 ? newRejections[0].reason : `${newRejections.length} preuves non conformes`;
    ops.push(...autoRejectSubmissionOperations({ missionId, jalonId }, { reason, rejectedById: userId }));
  }
  await prisma.$transaction(ops);

  const validated = decisions.filter((d) => d.action === "validee").length;
  if (newRejections.length > 0) {
    const motifs = newRejections.map((d) => `${d.reason} : ${d.motif.trim()}`).join(" ; ");
    const askNew = newRejections.some((d) => d.requestNewProof);
    const n = newRejections.length;
    const plural = n > 1 ? "s" : "";
    await notifyMissionParties({
      missionId,
      type: "proof_rejected",
      counterpart: {
        userId: opts.providerId,
        message: `${n} preuve${plural} rejetée${plural} pour ${opts.cibleLabel} — à réviser. ${motifs}.`,
        email: {
          subject: `Preuve${plural} à réviser`,
          text: `Le client a rejeté ${n} de vos preuves pour ${opts.cibleLabel}. ${motifs}.${askNew ? " Une nouvelle preuve vous est demandée." : ""} Révisez votre soumission depuis l'espace livrable.`,
        },
      },
      actor: {
        userId,
        message: `Appréciation enregistrée pour ${opts.cibleLabel} : ${validated} validée${validated > 1 ? "s" : ""}, ${n} rejetée${plural} — le prestataire doit réviser.`,
      },
    });
  }

  return { ok: true, validated, rejected: newRejections.length };
}
