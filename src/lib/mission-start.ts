// Démarrage d'une mission financée (2026-12-29) — écritures et notifications. Règles :
// src/lib/mission-start-rules.ts.
import { prisma } from "@/lib/db";
import { notifyMissionUser } from "@/lib/mission-notify";
import { startDueFrom, startGraceHours, tacitStartAt, type StartConfig } from "@/lib/mission-start-rules";

const HOUR_MS = 60 * 60 * 1000;
/** Marge laissée à la réserve après la confirmation tacite : le temps de choisir un remplaçant. */
const RESERVE_MARGIN_HOURS = 24;
const REMINDER_HOURS = 24;

function envHours(name: string, fallback: number): number {
  const n = Number(process.env[name] || NaN);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/** Lue à chaque appel ; ne s'applique qu'aux échéances posées ensuite. */
export function startConfig(): StartConfig {
  return {
    urgentHours: envHours("MISSION_START_URGENT_HOURS", 3),
    standardHours: envHours("MISSION_START_STANDARD_HOURS", 24),
    longHours: envHours("MISSION_START_LONG_HOURS", 48),
    tacitHours: envHours("MISSION_START_TACIT_HOURS", 48),
  };
}

export const fmtDateTime = (d: Date) =>
  d.toLocaleString("fr-FR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Porto-Novo" });

/** Garde la réserve de l'annonce ouverte au-delà d'une échéance de démarrage. Ne la raccourcit jamais. */
export async function keepReserveUntilStart(annonceId: string, dueAt: Date): Promise<void> {
  const until = new Date(dueAt.getTime() + (startConfig().tacitHours + RESERVE_MARGIN_HOURS) * HOUR_MS);
  await prisma.mission.updateMany({
    where: { id: annonceId, OR: [{ reserveOpenUntil: null }, { reserveOpenUntil: { lt: until } }] },
    data: { reserveOpenUntil: until },
  });
}

/**
 * Les fonds viennent d'arriver (src/lib/psp-webhook.ts) : pose l'échéance de démarrage, une seule
 * fois, et garde la réserve de l'annonce ouverte au moins jusqu'à ce que le démarrage soit acquis.
 */
export async function onMissionFunded(missionId: string, now: Date = new Date()): Promise<void> {
  try {
    const m = await prisma.mission.findUnique({
      where: { id: missionId },
      select: {
        status: true, urgent: true, delaiJours: true, dateDebut: true, startDueAt: true, startedAt: true,
        contract: { select: { termsSnapshot: true } },
        parentMission: { select: { id: true } },
      },
    });
    if (!m || m.status !== "fonds_sous_sequestre" || m.startDueAt || m.startedAt) return;
    const cfg = startConfig();
    const terms = m.contract?.termsSnapshot as { dateDebut?: string } | null | undefined;
    const agreed = terms?.dateDebut ? new Date(terms.dateDebut) : m.dateDebut;
    const dueAt = startDueFrom(agreed, now, startGraceHours(m, cfg));
    const set = await prisma.mission.updateMany({ where: { id: missionId, startDueAt: null }, data: { startDueAt: dueAt } });
    if (set.count === 0 || !m.parentMission) return;
    await keepReserveUntilStart(m.parentMission.id, dueAt);
  } catch (err) {
    console.error(`[mission-start] échéance de démarrage, mission ${missionId} :`, err);
  }
}

/**
 * Le PRESTATAIRE a commencé : la mission passe de « fonds sous séquestre » à « en cours ».
 *
 * Seul le pointage d'arrivée posait ce statut ; or l'outil est facultatif et suppose l'accord des
 * deux parties. Valent aussi démarrage : le bouton « J'ai démarré », une preuve déposée, un
 * avancement déclaré au-dessus de 0, un relevé de présence.
 *
 * La garde de statut fait qu'on ne recule jamais un statut ultérieur, et qu'aucune mission non
 * financée ne démarre. `startedAt` garde le PREMIER démarrage : après un rejet, la mission
 * redescend à « fonds sous séquestre » et repasse ici sans prévenir le client une seconde fois.
 * Ne rejette pas : le geste du prestataire est déjà enregistré. Renvoie vrai au premier démarrage.
 */
export async function markMissionStarted(missionId: string, now: Date = new Date()): Promise<boolean> {
  try {
    const moved = await prisma.mission.updateMany({
      where: { id: missionId, status: "fonds_sous_sequestre" },
      data: { status: "en_cours" },
    });
    if (moved.count === 0) return false;
    const first = await prisma.mission.updateMany({ where: { id: missionId, startedAt: null }, data: { startedAt: now } });
    if (first.count === 0) return false;
    const m = await prisma.mission.findUnique({ where: { id: missionId }, select: { titre: true, clientId: true } });
    if (!m) return true;
    const text = `« ${m.titre} » : le prestataire a démarré. Confirmez-le ; sans réponse de votre part, il est confirmé automatiquement dès qu'une preuve vous est soumise, et au plus tard le ${fmtDateTime(tacitStartAt(now, startConfig()))}.`;
    await notifyMissionUser({
      missionId, userId: m.clientId, type: "demarrage_a_confirmer", message: text,
      email: { subject: `Démarrage à confirmer — ${m.titre}`, text },
    });
    return true;
  } catch (err) {
    console.error(`[mission-start] mission ${missionId} :`, err);
    return false;
  }
}

/**
 * Preuve SOUMISE au client (2026-12-31) : elle vaut confirmation du démarrage, sans geste de sa part
 * ni délai tacite. Une preuve seulement déposée, pas encore envoyée, ne confirme rien. Un litige ouvert
 * non plus : le statut `mediation_ouverte` est exclu. Ne rejette pas : la soumission est déjà
 * enregistrée. Renvoie vrai si CETTE soumission a confirmé le démarrage.
 */
export async function confirmStartBySubmission(missionId: string, now: Date = new Date()): Promise<boolean> {
  try {
    const open = { id: missionId, startConfirmedAt: null, status: { in: ["fonds_sous_sequestre" as const, "en_cours" as const, "livrable_soumis" as const] } };
    await prisma.mission.updateMany({ where: { ...open, startedAt: null }, data: { startedAt: now } });
    return (await prisma.mission.updateMany({ where: open, data: { startConfirmedAt: now } })).count > 0;
  } catch (err) {
    console.error(`[mission-start] confirmation par preuve, mission ${missionId} :`, err);
    return false;
  }
}

/** Le client confirme le démarrage. Faux si le prestataire n'a pas démarré, ou si c'est déjà fait. */
export async function confirmMissionStart(missionId: string, clientId: string, now: Date = new Date()): Promise<boolean> {
  const done = await prisma.mission.updateMany({
    where: { id: missionId, clientId, startedAt: { not: null }, startConfirmedAt: null, status: { in: ["en_cours", "fonds_sous_sequestre", "livrable_soumis"] } },
    data: { startConfirmedAt: now },
  });
  if (done.count === 0) return false;
  const m = await prisma.mission.findUnique({ where: { id: missionId }, select: { titre: true, contract: { select: { providerId: true } } } });
  if (m?.contract) {
    await notifyMissionUser({
      missionId, userId: m.contract.providerId, type: "demarrage_confirme",
      message: `« ${m.titre} » : le client a confirmé votre démarrage.`,
    }).catch((err) => console.error("[mission-start] notification :", err));
  }
  return true;
}

/**
 * Rappel au prestataire dans les 24 h qui précèdent l'échéance, puis alerte aux deux parties quand
 * elle est dépassée. Une fois chacun (clés dans `deadlineReminders`). Exécuté toutes les 10 minutes.
 */
export async function sendStartAlerts(now: Date = new Date()): Promise<{ reminded: number; overdue: number }> {
  const waiting = await prisma.mission.findMany({
    where: { status: "fonds_sous_sequestre", startedAt: null, startDueAt: { not: null, lte: new Date(now.getTime() + REMINDER_HOURS * HOUR_MS) }, contract: { isNot: null } },
    select: { id: true, titre: true, clientId: true, startDueAt: true, contract: { select: { providerId: true } } },
  });
  const out = { reminded: 0, overdue: 0 };
  for (const m of waiting) {
    const due = m.startDueAt!;
    const late = due.getTime() <= now.getTime();
    const key = `${late ? "demarrage_retard" : "demarrage_rappel"}:${due.toISOString()}`;
    // Marquer AVANT d'envoyer, sous condition : deux passages concurrents n'envoient pas deux fois.
    const claimed = await prisma.mission.updateMany({
      where: { id: m.id, startedAt: null, NOT: { deadlineReminders: { has: key } } },
      data: { deadlineReminders: { push: key } },
    });
    if (claimed.count === 0) continue;
    const send = (userId: string, type: string, subject: string, text: string) =>
      notifyMissionUser({ missionId: m.id, userId, type, message: text, email: { subject: `${subject} — ${m.titre}`, text } }).catch((err) =>
        console.error("[mission-start] alerte :", err),
      );
    const providerId = m.contract!.providerId;
    if (!late) {
      await send(providerId, "rappel_demarrage", "Démarrage attendu", `« ${m.titre} » : votre démarrage est attendu avant le ${fmtDateTime(due)}. Dès que vous commencez, signalez-le depuis la page de la mission.`);
      out.reminded++;
    } else {
      await send(providerId, "demarrage_en_retard", "Démarrage en retard", `« ${m.titre} » : votre démarrage était attendu avant le ${fmtDateTime(due)}. Démarrez et signalez-le, ou prévenez le client dans la messagerie.`);
      await send(m.clientId, "demarrage_en_retard", "Démarrage en retard", `« ${m.titre} » : le prestataire n'a pas signalé son démarrage, attendu avant le ${fmtDateTime(due)}. Il vient d'être relancé. Sans nouvelles de sa part, vous pouvez signaler le non-démarrage depuis la page de la mission : les fonds seront gelés et il devra répondre dans un délai.`);
      out.overdue++;
    }
  }
  return out;
}
