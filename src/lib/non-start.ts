// Signalement de non-démarrage (2026-12-29) — écritures, fonds et notifications. Règles et
// conditions du constat : src/lib/non-start-rules.ts.
import { randomUUID } from "crypto";
import type { Mediation, MissionStatus, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { emitContractRefund, emitUnfreeze, escrowBalance, heldBalance } from "@/lib/escrow";
import { afterInstructionCommitted } from "@/lib/psp/dispatch";
import { virtualPspName } from "@/lib/psp-virtual";
import { reopenAnnonceAfterDefault } from "@/lib/engagement-deadlines";
import type { MediationElements, MediationPiece } from "@/lib/mediation-opening";
import { notifyMissionUser } from "@/lib/mission-notify";
import { notifyUser } from "@/lib/notify";
import { fmtDateTime, keepReserveUntilStart, startConfig } from "@/lib/mission-start";
import { isStartSecured, startGraceHours } from "@/lib/mission-start-rules";
import { awaitsSupport, canReportNonStart, establishBlocker, isValidNewStart, type EstablishBlocker, type NonStartResponse } from "@/lib/non-start-rules";
import { SignatureService } from "@/lib/signature";

const HOUR_MS = 60 * 60 * 1000;

export type NonStartError =
  | "not_found" | "not_reportable" | "already_open" | "already_answered" | "no_open_report"
  | "invalid_date" | "date_already_changed" | "no_date_proposed" | EstablishBlocker;
export type NonStartResult = { ok: true } | { ok: false; error: NonStartError };
const fail = (error: NonStartError): NonStartResult => ({ ok: false, error });

const CONTRACT_SELECT = {
  id: true, clientId: true, providerId: true, termsSnapshot: true,
  jalons: { select: { status: true, observedProgress: true } },
  mission: {
    select: {
      id: true, titre: true, status: true, currency: true, urgent: true, delaiJours: true, parentMissionId: true,
      observedProgress: true, startDueAt: true, startedAt: true, startConfirmedAt: true,
    },
  },
} satisfies Prisma.PrestationContractSelect;
type Contract = Prisma.PrestationContractGetPayload<{ select: typeof CONTRACT_SELECT }>;

const loadContract = (missionId: string) => prisma.prestationContract.findUnique({ where: { missionId }, select: CONTRACT_SELECT });

export const openReport = (contractId: string) =>
  prisma.mediation.findFirst({ where: { contractId, kind: "non_demarrage", outcome: "en_cours" } });

export const dateAlreadyChanged = async (contractId: string) =>
  (await prisma.mediation.count({ where: { contractId, kind: "non_demarrage", outcome: "nouvelle_date" } })) > 0;

/** Un échec d'envoi ne remet pas en cause un geste déjà enregistré. */
async function tell(c: Contract, userId: string, type: string, subject: string, text: string) {
  const message = `« ${c.mission.titre} » : ${text}`;
  await notifyMissionUser({ missionId: c.mission.id, userId, type, message, email: { subject: `${subject} — ${c.mission.titre}`, text: message } }).catch((err) =>
    console.error("[non-start] notification :", err),
  );
}

async function tellSupport(c: Contract, why: string) {
  const admins = await prisma.user.findMany({ where: { isAdmin: true, adminRole: "mediation", status: "active" }, select: { id: true } });
  await Promise.allSettled(
    admins.map((a) => notifyUser({ userId: a.id, missionId: c.mission.id, type: "non_demarrage_a_decider", message: `Non-démarrage à examiner — « ${c.mission.titre} » : ${why}` })),
  );
}

/**
 * Clôt le signalement et repositionne la mission, en une transaction conditionnée par l'issue
 * `en_cours` : de deux gestes concurrents, un seul s'applique. Le dégel précède la clôture : une
 * interruption entre les deux laisse un dossier ouvert qu'on peut rejouer, jamais des fonds gelés
 * sur une mission qui a repris.
 */
async function close(
  c: Contract,
  report: Mediation,
  data: Prisma.MediationUpdateManyMutationInput & { mediatorAdminId?: string },
  mission: Prisma.MissionUpdateInput,
  extra?: (tx: Prisma.TransactionClient) => Promise<unknown>,
): Promise<boolean> {
  await emitUnfreeze({ contractId: c.id, currency: c.mission.currency });
  return prisma.$transaction(async (tx) => {
    const done = await tx.mediation.updateMany({ where: { id: report.id, outcome: "en_cours" }, data: { ...data, closedAt: new Date() } });
    if (done.count === 0) return false;
    await tx.mission.update({ where: { id: c.mission.id }, data: mission });
    await extra?.(tx);
    return true;
  });
}

const restored = (report: Mediation): MissionStatus => report.previousStatus ?? "fonds_sous_sequestre";

// ── Client : signaler ─────────────────────────────────────────────────────────────────────

/** Vérifiée avant l'écriture des pièces jointes, puis de nouveau sous verrou. */
export async function checkReportable(missionId: string, clientId: string, now: Date = new Date()): Promise<NonStartResult> {
  const c = await loadContract(missionId);
  if (!c || c.clientId !== clientId) return fail("not_found");
  if (await prisma.mediation.count({ where: { contractId: c.id, outcome: "en_cours" } })) return fail("already_open");
  const secured = isStartSecured({ ...c.mission, contract: c }, startConfig(), now);
  return canReportNonStart(c.mission, secured, now) ? { ok: true } : fail("not_reportable");
}

export async function reportNonStart(
  opts: { missionId: string; clientId: string; description: string; pieces: MediationPiece[] },
  now: Date = new Date(),
): Promise<NonStartResult> {
  const check = await checkReportable(opts.missionId, opts.clientId, now);
  if (!check.ok) return check;
  const c = (await loadContract(opts.missionId))!;
  const responseDueAt = new Date(now.getTime() + startGraceHours(c.mission, startConfig()) * HOUR_MS);
  const elements: MediationElements = { motif: "retard", description: opts.description, proposal: "remboursement_total", pieces: opts.pieces };

  const opened = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "PrestationContract" WHERE id = ${c.id} FOR UPDATE`;
    if (await tx.mediation.count({ where: { contractId: c.id, outcome: "en_cours" } })) return null;
    // Un démarrage déclaré, une preuve ou une clôture arrivés entre-temps l'emportent.
    const moved = await tx.mission.updateMany({ where: { id: c.mission.id, status: c.mission.status, startedAt: c.mission.startedAt }, data: { status: "mediation_ouverte" } });
    if (moved.count === 0) return null;
    await tx.mediation.create({
      data: {
        contractId: c.id, openedById: opts.clientId, kind: "non_demarrage", responseDueAt, previousStatus: c.mission.status,
        reason: `[Non-démarrage] ${opts.description}`, clientElements: elements,
      },
    });
    const held = await heldBalance(c.id, tx);
    const freeze =
      held > 0
        ? await tx.pspEscrowOperation.create({
            data: { contractId: c.id, pspName: virtualPspName(), pspReference: `freeze_${randomUUID()}`, amount: held, currency: c.mission.currency, instructionType: "freeze" },
          })
        : null;
    return { freeze };
  });
  if (!opened) return fail("not_reportable");
  if (opened.freeze) await afterInstructionCommitted(opened.freeze);

  const until = fmtDateTime(responseDueAt);
  await tell(c, c.providerId, "non_demarrage_signale", "Réponse attendue — non-démarrage signalé",
    `le client signale que vous n'avez pas démarré. Les fonds sont gelés. Répondez avant le ${until} : proposez une nouvelle date, expliquez votre situation ou désistez-vous. Sans réponse, le support pourra mettre fin au contrat et rembourser le client.`);
  await tell(c, c.clientId, "non_demarrage_signale", "Non-démarrage signalé",
    `votre signalement est enregistré et les fonds sont gelés. Le prestataire a jusqu'au ${until} pour répondre.`);
  await prewarnReserve(c);
  return { ok: true };
}

/** Le premier de la réserve est prévenu tout de suite, sans engagement ni pour lui ni pour le client. */
async function prewarnReserve(c: Contract) {
  if (!c.mission.parentMissionId) return;
  const first = await prisma.missionProposal.findFirst({
    where: { missionId: c.mission.parentMissionId, status: "preselectionnee" },
    orderBy: [{ reserveRank: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
    select: { providerId: true },
  });
  if (!first) return;
  const message = `« ${c.mission.titre} » : la mission pourrait se libérer et vous êtes le premier de la réserve. Rien n'est encore décidé ; si vous n'êtes plus disponible, signalez-le depuis votre candidature.`;
  await notifyMissionUser({
    missionId: c.mission.parentMissionId, userId: first.providerId, type: "reserve_prealerte", message,
    email: { subject: `Une mission pourrait se libérer — ${c.mission.titre}`, text: message },
  }).catch((err) => console.error("[non-start] pré-alerte :", err));
}

// ── Prestataire : répondre ────────────────────────────────────────────────────────────────

/** Une réponse tardive reste recevable tant que le support n'a pas décidé. */
export async function answerNonStart(
  opts: { missionId: string; providerId: string; response: NonStartResponse; message?: string; newStartAt?: Date; pieces?: MediationPiece[] },
  now: Date = new Date(),
): Promise<NonStartResult> {
  const c = await loadContract(opts.missionId);
  if (!c || c.providerId !== opts.providerId) return fail("not_found");
  const report = await openReport(c.id);
  if (!report) return fail("no_open_report");
  if (report.providerResponse) return fail("already_answered");
  if (opts.response === "nouvelle_date") {
    if (!opts.newStartAt || !isValidNewStart(opts.newStartAt, now)) return fail("invalid_date");
    if (await dateAlreadyChanged(c.id)) return fail("date_already_changed");
  }
  const elements: MediationElements | null = opts.message
    ? { motif: "autre", description: opts.message, proposal: "reprise_travail", pieces: opts.pieces ?? [] }
    : null;
  const saved = await prisma.mediation.updateMany({
    where: { id: report.id, outcome: "en_cours", providerResponse: null },
    data: {
      providerResponse: opts.response, providerRespondedAt: now,
      ...(elements ? { providerElements: elements } : {}),
      ...(opts.response === "nouvelle_date" ? { proposedStartAt: opts.newStartAt } : {}),
    },
  });
  if (saved.count === 0) return fail("already_answered");

  if (opts.response === "desistement") return terminate(c, report, { by: "prestataire" }, now);
  if (opts.response === "nouvelle_date") {
    await tell(c, c.clientId, "non_demarrage_reponse", "Nouvelle date proposée",
      `le prestataire propose de démarrer avant le ${fmtDateTime(opts.newStartAt!)}. Acceptez cette date ou refusez-la depuis la page de la mission.`);
  } else {
    await tell(c, c.clientId, "non_demarrage_reponse", "Le prestataire a répondu",
      "le prestataire conteste ou explique le non-démarrage. Le support examine le dossier ; les fonds restent gelés.");
    await tellSupport(c, "le prestataire a donné ses explications.");
  }
  return { ok: true };
}

// ── Client : suite donnée à la réponse ────────────────────────────────────────────────────

export async function decideNewDate(missionId: string, clientId: string, accept: boolean, now: Date = new Date()): Promise<NonStartResult> {
  const c = await loadContract(missionId);
  if (!c || c.clientId !== clientId) return fail("not_found");
  const report = await openReport(c.id);
  if (!report) return fail("no_open_report");
  const at = report.proposedStartAt;
  if (report.providerResponse !== "nouvelle_date" || !at || report.dateDeclinedAt) return fail("no_date_proposed");
  if (!accept) {
    const done = await prisma.mediation.updateMany({ where: { id: report.id, outcome: "en_cours", dateDeclinedAt: null }, data: { dateDeclinedAt: now } });
    if (done.count === 0) return fail("no_open_report");
    await tell(c, c.providerId, "non_demarrage_reponse", "Date refusée", "le client a refusé la date proposée. Le support examine le dossier.");
    await tellSupport(c, "le client a refusé la nouvelle date.");
    return { ok: true };
  }
  if (at.getTime() <= now.getTime()) return fail("invalid_date");
  const done = await close(c, report, { outcome: "nouvelle_date" }, { status: "fonds_sous_sequestre", startDueAt: at, startedAt: null });
  if (!done) return fail("no_open_report");
  if (c.mission.parentMissionId) await keepReserveUntilStart(c.mission.parentMissionId, at);
  await tell(c, c.providerId, "non_demarrage_clos", "Nouvelle date acceptée", `le client accepte votre nouvelle date. Démarrez avant le ${fmtDateTime(at)} et signalez-le. Cette date ne pourra plus être repoussée.`);
  return { ok: true };
}

/** Le client retire son signalement : le prestataire est venu. Le démarrage est donc confirmé. */
export async function withdrawNonStart(missionId: string, clientId: string, now: Date = new Date()): Promise<NonStartResult> {
  const c = await loadContract(missionId);
  if (!c || c.clientId !== clientId) return fail("not_found");
  const report = await openReport(c.id);
  if (!report) return fail("no_open_report");
  const done = await close(c, report, { outcome: "withdrawn" }, { status: "en_cours", startedAt: c.mission.startedAt ?? now, startConfirmedAt: now });
  if (!done) return fail("no_open_report");
  await tell(c, c.providerId, "non_demarrage_clos", "Signalement retiré", "le client a confirmé votre démarrage et retiré son signalement. Les fonds ne sont plus gelés.");
  return { ok: true };
}

// ── Support ───────────────────────────────────────────────────────────────────────────────

/** Condition manquante pour constater le non-démarrage, ou null. */
export async function reportBlocker(c: Pick<Contract, "id" | "termsSnapshot" | "jalons"> & { mission: { observedProgress: number } }, report: Mediation, now: Date = new Date()) {
  const balance = await escrowBalance(c.id);
  return establishBlocker(
    {
      ...report,
      termsSnapshot: c.termsSnapshot,
      workRecognised: c.mission.observedProgress > 0 || c.jalons.some((j) => j.observedProgress > 0 || j.status === "valide" || j.status === "libere"),
      released: balance.released,
      owed: balance.releasable,
    },
    now,
  );
}

export async function decideNonStart(
  opts: { mediationId: string; adminId: string; established: boolean; reason: string },
  now: Date = new Date(),
): Promise<NonStartResult> {
  const report = await prisma.mediation.findUnique({ where: { id: opts.mediationId }, include: { contract: { select: CONTRACT_SELECT } } });
  if (!report || report.kind !== "non_demarrage") return fail("not_found");
  if (report.outcome !== "en_cours") return fail("no_open_report");
  const c = report.contract;
  if (opts.established) {
    const blocker = await reportBlocker(c, report, now);
    if (blocker) return fail(blocker);
    return terminate(c, report, { by: "support", adminId: opts.adminId, reason: opts.reason }, now);
  }
  // Écarté : la mission reprend. Sans démarrage déclaré, un nouveau délai court à partir de maintenant.
  const dueAt = c.mission.startedAt ? null : new Date(now.getTime() + startGraceHours(c.mission, startConfig()) * HOUR_MS);
  const done = await close(c, report, { outcome: "non_demarrage_ecarte", mediatorAdminId: opts.adminId, decisionReason: opts.reason }, { status: restored(report), ...(dueAt ? { startDueAt: dueAt } : {}) });
  if (!done) return fail("no_open_report");
  if (dueAt && c.mission.parentMissionId) await keepReserveUntilStart(c.mission.parentMissionId, dueAt);
  const next = `Motif : ${opts.reason} La mission reprend et les fonds ne sont plus gelés.${dueAt ? ` Démarrage attendu avant le ${fmtDateTime(dueAt)}.` : ""}`;
  await tell(c, c.clientId, "non_demarrage_clos", "Signalement écarté", `le support n'a pas retenu le non-démarrage. ${next}`);
  await tell(c, c.providerId, "non_demarrage_clos", "Signalement écarté", `le support n'a pas retenu le non-démarrage. ${next}`);
  return { ok: true };
}

/**
 * Résilie le contrat et rend les fonds au client. La mission passe `remboursee` sans attendre le
 * PSP : la place est libre tout de suite pour un remplaçant. Si le remboursement n'a pas pu être
 * instruit, la tâche `residual-refunds` le reprend (elle balaie les missions `remboursee`).
 */
async function terminate(
  c: Contract,
  report: Mediation,
  by: { by: "prestataire" } | { by: "support"; adminId: string; reason: string },
  now: Date,
): Promise<NonStartResult> {
  const done = await close(
    c, report,
    { outcome: "non_demarrage_constate", ...(by.by === "support" ? { mediatorAdminId: by.adminId, decisionReason: by.reason } : {}) },
    { status: "remboursee" },
    async (tx) => {
      await tx.prestationContract.update({ where: { id: c.id }, data: { cancelledAt: now, cancellationReason: "non_demarrage" } });
      await tx.missionProposal.updateMany({ where: { missionId: c.mission.id, status: { in: ["acceptee", "devis_valide"] } }, data: { status: "annulee_definitive" } });
    },
  );
  if (!done) return fail("no_open_report");
  try {
    await SignatureService.addAuditEntry(c.id, "CONTRACT_TERMINATED_NON_START",
      by.by === "support" ? `Contrat résilié — non-démarrage constaté par le support. ${by.reason}` : "Contrat résilié — non-démarrage reconnu par le prestataire.");
  } catch (err) {
    console.error("[non-start] piste d'audit :", err);
  }
  let amount = "";
  try {
    const refund = await emitContractRefund({ contractId: c.id, currency: c.mission.currency });
    if (refund) amount = ` (${Math.round(refund.amount).toLocaleString("fr-FR")} ${refund.currency})`;
  } catch (err) {
    console.error("[non-start] remboursement, repris par residual-refunds :", err);
  }
  const hint = c.mission.parentMissionId
    ? await reopenAnnonceAfterDefault(c.mission.parentMissionId, now).catch((err) => {
        console.error("[non-start] réserve :", err);
        return "";
      })
    : "";
  const why = by.by === "support" ? `Motif : ${by.reason}` : "Le non-démarrage a été reconnu par le prestataire.";
  await tell(c, c.clientId, "contrat_resilie_non_demarrage", "Contrat résilié et remboursement", `le contrat est résilié et les fonds vous sont rendus${amount}. ${why}${hint}`);
  await tell(c, c.providerId, "contrat_resilie_non_demarrage", "Contrat résilié", `le contrat est résilié pour non-démarrage et les fonds sont rendus au client. ${why} Vous êtes libre de candidater à d'autres missions.`);
  return { ok: true };
}

// ── Tâche planifiée ───────────────────────────────────────────────────────────────────────

/** Délai de réponse écoulé : prévient le support et le prestataire, une fois. N'annule rien. */
export async function flagExpiredReports(now: Date = new Date()): Promise<number> {
  const due = await prisma.mediation.findMany({
    where: { kind: "non_demarrage", outcome: "en_cours", dateDeclinedAt: null, responseDueAt: { lte: now }, OR: [{ providerResponse: null }, { providerResponse: "nouvelle_date" }] },
    include: { contract: { select: CONTRACT_SELECT } },
  });
  let flagged = 0;
  for (const r of due) {
    if (!awaitsSupport(r, now)) continue;
    const key = `non_demarrage_echu:${r.id}`;
    const claimed = await prisma.mission.updateMany({
      where: { id: r.contract.mission.id, NOT: { deadlineReminders: { has: key } } },
      data: { deadlineReminders: { push: key } },
    });
    if (claimed.count === 0) continue;
    flagged++;
    await tellSupport(r.contract, r.providerResponse ? "le client n'a pas répondu à la date proposée." : "le prestataire n'a pas répondu dans le délai.");
    if (!r.providerResponse) {
      await tell(r.contract, r.contract.providerId, "non_demarrage_echu", "Délai de réponse dépassé",
        "le délai pour répondre au signalement est dépassé. Le support va décider ; vous pouvez encore répondre d'ici là.");
    }
  }
  return flagged;
}
