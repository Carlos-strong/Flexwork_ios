import type { ProposalStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { notifyMissionUser } from "@/lib/mission-notify";
import { FAVORITE_WHERE, reservePositions } from "@/lib/reserve-rules";
import { closeMissionDrafts } from "@/lib/proposal-drafts-close";
import { RESERVE_DAYS } from "@/lib/mission-expiry";

// Clôture d'une annonce aux candidatures — partagée par :
//   - l'échéance de la date limite (closeExpiredAnnonces, src/lib/scheduled-tasks.ts) ;
//   - les places pourvues (2026-12-14) : dès que le client a retenu autant de prestataires qu'il
//     en cherchait (`maxCandidatures`), l'annonce est fermée AUTOMATIQUEMENT et retirée des
//     annonces ouvertes, même si sa date limite n'est pas encore atteinte (src/lib/accept-proposal.ts).
//
// Dans les deux cas : l'annonce passe à `annonce_close`, les candidatures non retenues encore
// ouvertes (envoyée, en négociation) sont refusées et leurs auteurs prévenus, les candidatures
// présélectionnées forment la RÉSERVE (RESERVE_DAYS) et les brouillons sont retirés.
//
// Places pourvues : la date limite est ramenée à maintenant — l'annonce affiche « Candidatures
// closes » et la réserve court à partir de la clôture réelle (reserveUntil, src/lib/mission-expiry.ts).

export type AnnonceCloseReason = "expired" | "filled";

/** Ferme l'annonce si elle est encore `publiee`. Renvoie le nombre de candidatures refusées, ou null si rien n'a changé. */
export async function closeAnnonce(
  annonce: { id: string; titre: string },
  reason: AnnonceCloseReason,
  now: Date = new Date(),
): Promise<number | null> {
  // Un favori en négociation n'est pas refusé : il rejoint la réserve (src/lib/reserve-rules.ts).
  const open = {
    missionId: annonce.id,
    status: { in: ["envoyee", "en_negociation"] as ProposalStatus[] },
    NOT: FAVORITE_WHERE,
  };
  const losers = await prisma.missionProposal.findMany({ where: open, select: { providerId: true } });
  const reserve = await prisma.missionProposal.findMany({
    where: { missionId: annonce.id, ...FAVORITE_WHERE },
    select: { id: true, providerId: true, status: true, reserveRank: true, createdAt: true },
  });
  const positions = reservePositions(reserve);
  const refused = await prisma.$transaction(async (tx) => {
    const m = await tx.mission.updateMany({
      where: { id: annonce.id, status: "publiee", parentMissionId: null },
      data: { status: "annonce_close", ...(reason === "filled" ? { dateExpiration: now } : {}) },
    });
    if (m.count === 0) return null; // déjà close par un passage concurrent
    const r = await tx.missionProposal.updateMany({
      where: open,
      data: { status: "refusee", revisionRequestedAt: null, revisionRequestMessage: null },
    });
    await tx.missionProposal.updateMany({
      where: { missionId: annonce.id, status: "en_negociation", reserveRank: { not: null } },
      data: { status: "preselectionnee", revisionRequestedAt: null, revisionRequestMessage: null },
    });
    return r.count;
  });
  if (refused === null) return null;

  const titre = annonce.titre;
  const loserText =
    reason === "filled"
      ? `Toutes les places de « ${titre} » ont été pourvues : votre candidature n'a pas été retenue.`
      : `La période de candidature de « ${titre} » est terminée : votre candidature n'a pas été retenue.`;
  const closedWhy = reason === "filled" ? "Toutes les places de la mission ont été pourvues" : "La période de candidature est terminée";
  await Promise.allSettled([
    ...losers.map((l) =>
      notifyMissionUser({
        missionId: annonce.id,
        userId: l.providerId,
        type: "candidature_refusee",
        message: loserText,
        email: {
          subject: `Candidature non retenue — ${titre}`,
          text: `${closedWhy} pour « ${titre} » et votre candidature n'a pas été retenue. D'autres missions de votre domaine vous attendent sur Jobkito.`,
        },
      })
    ),
    ...reserve.map((r) =>
      notifyMissionUser({
        missionId: annonce.id,
        userId: r.providerId,
        type: "candidature_reserve",
        message: `« ${titre} » : vous êtes n°${positions.get(r.id)} en réserve. Votre prix reste valable : si le prestataire retenu ne démarre pas, le client pourra vous choisir. Vous pouvez quitter la réserve à tout moment, sans conséquence.`,
        email: {
          subject: `En liste de réserve — ${titre}`,
          text: `${closedWhy} pour « ${titre} ». Vous êtes n°${positions.get(r.id)} en réserve. Votre prix reste valable jusqu'à ce que la mission ait démarré, en général ${RESERVE_DAYS} jours au plus : si un prestataire retenu se désiste ou ne démarre pas, le client pourra vous choisir. Vous restez libre de candidater à d'autres missions, et vous pouvez quitter la réserve depuis la page de votre candidature, sans conséquence.`,
        },
      })
    ),
  ]);
  await closeMissionDrafts(annonce.id, reason === "filled" ? "attributed" : "expired");
  return refused;
}
