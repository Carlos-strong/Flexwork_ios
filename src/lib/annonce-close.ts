import type { ProposalStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { notifyMissionUser } from "@/lib/mission-notify";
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
  const open = { missionId: annonce.id, status: { in: ["envoyee", "en_negociation"] as ProposalStatus[] } };
  const losers = await prisma.missionProposal.findMany({ where: open, select: { providerId: true } });
  const reserve = await prisma.missionProposal.findMany({
    where: { missionId: annonce.id, status: "preselectionnee" },
    select: { providerId: true },
  });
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
          text: `${closedWhy} pour « ${titre} » et votre candidature n'a pas été retenue. D'autres missions de votre domaine vous attendent sur FlexWork.`,
        },
      })
    ),
    ...reserve.map((r) =>
      notifyMissionUser({
        missionId: annonce.id,
        userId: r.providerId,
        type: "candidature_reserve",
        message: `« ${titre} » : votre candidature est placée en liste de réserve pendant ${RESERVE_DAYS} jours. Le client pourra vous retenir si une place se libère.`,
        email: {
          subject: `En liste de réserve — ${titre}`,
          text: `${closedWhy} pour « ${titre} ». Le client vous a présélectionné : votre candidature reste en réserve pendant ${RESERVE_DAYS} jours et pourra être retenue si un prestataire se désiste. Vous restez libre de candidater à d'autres missions.`,
        },
      })
    ),
  ]);
  await closeMissionDrafts(annonce.id, reason === "filled" ? "attributed" : "expired");
  return refused;
}
