import { prisma } from "@/lib/db";
import { notifyMissionUser } from "@/lib/mission-notify";
import { closeAnnonce } from "@/lib/annonce-close";
import { processEngagementDeadlines, sendDeadlineReminders } from "@/lib/engagement-deadlines";
import { refundExpiredOrder, PROVIDER_SIGN_DEADLINE_MS } from "@/lib/gig-expiry";
import { sendStartAlerts } from "@/lib/mission-start";
import { flagExpiredReports } from "@/lib/non-start";
import { fullyValidatedMissionIds } from "@/lib/mission-completion-query";
import { deleteStoredFile } from "@/lib/storage";
import { PLACE_TAKING_ENGAGEMENT, placesRecherchees, RESERVE_DAYS, reserveUntil } from "@/lib/mission-expiry";

const DAY_MS = 86_400_000;

// ---------------------------------------------------------------------------
// Tâches d'expiration et de purge (2026-10-01) — extraites des routes /api/cron/* pour être
// exécutées indifféremment par le cron système (route HTTP, Bearer CRON_SECRET) ou par le worker
// (planification pg-boss, src/worker/index.ts). Le corps est celui des routes, inchangé.
// ---------------------------------------------------------------------------

/**
 * Échéances des engagements (2026-11-27) : signature du prestataire, contre-signature du client,
 * dépôt des fonds. À l'échéance, la sélection est annulée pour défaut — voir
 * src/lib/engagement-deadlines.ts. Remplace l'ancienne expiration qui n'effaçait que la
 * signature du prestataire sans lever son exclusivité.
 */
export async function expireUnsignedContracts(
  now: Date = new Date()
): Promise<{ cancelled: number; suspended: number; initialized: number; reminders: number; startReminders: number; startOverdue: number; nonStartExpired: number }> {
  // Annulations d'abord : une échéance dépassée n'a plus de rappel à recevoir.
  const deadlines = await processEngagementDeadlines(now);
  const { sent } = await sendDeadlineReminders(now);
  // Démarrage des missions financées (2026-12-29) : même rythme, même tâche.
  const start = await sendStartAlerts(now);
  const nonStartExpired = await flagExpiredReports(now);
  return { ...deadlines, reminders: sent, startReminders: start.reminded, startOverdue: start.overdue, nonStartExpired };
}

// Clôture des annonces échues (2026-11-10) — remplace l'annulation des seules négociations de
// devis expirées. À la date limite de candidature d'une annonce (src/lib/mission-expiry.ts) :
//   - les candidatures NON RETENUES encore ouvertes (envoyée, en négociation) sont refusées, et
//     leurs auteurs prévenus — le prestataire est ainsi libéré de l'exclusivité des négociations ;
//   - les candidatures PRÉSÉLECTIONNÉES (« Shortlister ») ne le sont pas (2026-11-11) : elles
//     forment la RÉSERVE du client, mobilisable pendant RESERVE_DAYS en cas de désistement d'un
//     prestataire retenu (src/lib/engagement-withdrawal.ts). Leurs auteurs sont prévenus ; une
//     présélection ne bloque pas les autres candidatures du prestataire (ACTIVE_NEGOCIATION_STATUSES).
//     La réserve est libérée par releaseReserves ci-dessous ;
//   - les candidatures encore en brouillon (KYC en attente) sont retirées ;
//   - l'annonce passe à `annonce_close`.
// Les prestataires retenus ne sont pas concernés : leur candidature a rejoint leur engagement
// (mission enfant, sans date limite). Basé sur la date seule, jamais sur le nombre de rounds ni
// sur le nombre de prestataires retenus.
export async function closeExpiredAnnonces(now: Date = new Date()): Promise<{ closed: number; refused: number }> {
  const annonces = await prisma.mission.findMany({
    where: { status: "publiee", parentMissionId: null, dateExpiration: { lt: now } },
    select: { id: true, titre: true },
  });
  let closed = 0;
  let refused = 0;
  // Logique de clôture partagée avec la fermeture « places pourvues » (src/lib/annonce-close.ts).
  for (const a of annonces) {
    const res = await closeAnnonce(a, "expired", now);
    if (res === null) continue;
    closed += 1;
    refused += res;
  }
  return { closed, refused };
}

// Vie des réserves (2026-11-11, durée revue le 2026-12-31). Tant qu'une mission issue de l'annonce
// est EN COURS, ses candidats non retenus restent repêchables : un prestataire peut faire défaut bien
// après le démarrage (désistement, litige, remboursement). L'échéance glisse donc à chaque passage :
// quand une place se libère, le client garde environ RESERVE_DAYS pour choisir, quelle que soit la cause.
// La réserve est refusée — et ses auteurs prévenus — quand tout le travail est validé, ou quand elle
// expire sans mission en cours.
export async function releaseReserves(now: Date = new Date()): Promise<{ released: number }> {
  const annonces = await prisma.mission.findMany({
    where: { status: { in: ["annonce_close", "expiree_sans_attribution"] }, parentMissionId: null, proposals: { some: { status: "preselectionnee" } } },
    select: {
      id: true,
      titre: true,
      status: true,
      dateExpiration: true,
      reserveOpenUntil: true,
      maxCandidatures: true,
      engagements: { where: PLACE_TAKING_ENGAGEMENT, select: { id: true, status: true } },
    },
  });
  const validated = await fullyValidatedMissionIds(annonces.flatMap((a) => a.engagements.map((e) => e.id)));
  let released = 0;
  for (const a of annonces) {
    const until = reserveUntil(a);
    const done = a.engagements.filter((e) => e.status === "validee" || validated.has(e.id)).length;
    if (done < a.engagements.length) {
      const next = new Date(now.getTime() + RESERVE_DAYS * DAY_MS);
      // Une écriture par jour au plus.
      if (!until || until.getTime() < next.getTime() - DAY_MS) {
        await prisma.mission.update({ where: { id: a.id }, data: { reserveOpenUntil: next } });
      }
      continue;
    }
    const expired = !until || until.getTime() <= now.getTime();
    if (!expired && done < placesRecherchees(a)) continue;
    const reserve = await prisma.missionProposal.findMany({ where: { missionId: a.id, status: "preselectionnee" }, select: { providerId: true } });
    const r = await prisma.missionProposal.updateMany({
      where: { missionId: a.id, status: "preselectionnee" },
      data: { status: "refusee", revisionRequestedAt: null, revisionRequestMessage: null },
    });
    released += r.count;
    await Promise.allSettled(
      reserve.map((p) =>
        notifyMissionUser({
          missionId: a.id,
          userId: p.providerId,
          type: "candidature_refusee",
          message: `« ${a.titre} » : la liste de réserve est close, votre candidature n'a pas été retenue.`,
          email: {
            subject: `Réserve close — ${a.titre}`,
            text: `La liste de réserve de la mission « ${a.titre} » est close et votre candidature n'a pas été retenue. Merci pour votre disponibilité.`,
          },
        })
      )
    );
  }
  return { released };
}

/** Ancien nom de la tâche (`devis-expirations`, route /api/cron/devis-expirations). */
export async function expireDevisNegotiations(): Promise<{ cancelled: number; closed: number; released: number }> {
  const { closed, refused } = await closeExpiredAnnonces();
  // La libération des réserves partage ce passage : même rythme, même route cron, même worker.
  const { released } = await releaseReserves();
  return { cancelled: refused, closed, released };
}

/** Commandes Gig que le prestataire n'a pas signées sous 24 h : annulées et remboursées. */
export async function expireGigOrders(): Promise<{ refunded: number }> {
  const cutoff = new Date(Date.now() - PROVIDER_SIGN_DEADLINE_MS);
  const expired = await prisma.gigOrder.findMany({
    where: { clientSignedAt: { not: null, lt: cutoff }, providerSignedAt: null, status: "client_signed" },
    select: { id: true },
  });
  let refunded = 0;
  for (const o of expired) {
    if (await refundExpiredOrder(o.id)) refunded++;
  }
  return { refunded };
}

// Purge des pièces jointes de brouillons abandonnés (2026-09-23). Trente jours, volontairement
// plus que les sept du brouillon local (`mission-draft.ts`) : purger au même rythme risquerait
// d'effacer les fichiers d'un brouillon encore restaurable.
const DRAFT_ATTACHMENT_MAX_AGE_DAYS = 30;

export async function cleanupDraftAttachments(): Promise<{ deleted: number; filesRemoved: number }> {
  const cutoff = new Date(Date.now() - DRAFT_ATTACHMENT_MAX_AGE_DAYS * 24 * 60 * 60 * 1000);
  const stale = await prisma.missionDraftAttachment.findMany({
    where: { createdAt: { lt: cutoff } },
    select: { id: true, filePath: true },
  });
  if (stale.length === 0) return { deleted: 0, filesRemoved: 0 };

  // Les LIGNES d'abord : ce sont elles qui rendent un fichier atteignable. Un échec disque
  // ensuite laisse un fichier orphelin inerte, plutôt qu'une ligne pointant vers le vide.
  await prisma.missionDraftAttachment.deleteMany({ where: { id: { in: stale.map((s) => s.id) } } });
  let filesRemoved = 0;
  for (const item of stale) {
    try {
      await deleteStoredFile(item.filePath);
      filesRemoved += 1;
    } catch {
      // Fichier déjà absent ou illisible : la ligne est partie, on continue la purge.
    }
  }
  return { deleted: stale.length, filesRemoved };
}
