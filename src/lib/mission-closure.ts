import type { MissionStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { escrowBalance } from "@/lib/escrow";
import { PROVIDER_PAYOUT_TYPES } from "@/lib/escrow-instructions";
import { ARCHIVED_STATUS } from "@/lib/mission-archive";
import { notifyMissionUser } from "@/lib/mission-notify";
import { clientPublicName, personFullName } from "@/lib/person-name";

// Clôture DÉFINITIVE d'une mission (2026-11-29) — paiement du prestataire confirmé.
//
// Avant ce module, six écrivains posaient `cloturee` chacun de leur côté (webhook PSP : dernier
// jalon, retenue de garantie, prix sans jalon ; validation à 0 € restant ; acceptation tacite ;
// clôture d'un contrat au temps) et AUCUN ne le disait à personne : le client n'apprenait jamais
// que le prestataire avait été crédité, que la mission avait quitté ses listes pour les Archives
// (src/lib/mission-archive.ts), ni qu'il pouvait désormais donner son avis.
//
// Une seule porte : `closeMission` pose le statut sous garde (une mission déjà clôturée, ou que
// l'appelant protège — un litige ouvert —, ne bouge pas) et n'annonce la clôture QUE sur la
// transition effective. Rejouer un webhook ne renotifie donc personne.

export const MISSION_CLOSED_TYPE = "mission_cloturee";

const fmtMoney = (n: number, currency: string) => `${Math.round(n).toLocaleString("fr-FR")} ${currency === "XOF" ? "FCFA" : currency}`;

/**
 * Passe la mission `cloturee` si elle ne l'est pas déjà (ni dans un des statuts `keep`), puis
 * prévient les deux parties. Renvoie `true` si la transition a eu lieu.
 */
export async function closeMission(missionId: string, opts: { keep?: MissionStatus[] } = {}): Promise<boolean> {
  const { count } = await prisma.mission.updateMany({
    where: { id: missionId, status: { notIn: [ARCHIVED_STATUS, ...(opts.keep ?? [])] } },
    data: { status: ARCHIVED_STATUS },
  });
  if (count === 0) return false;
  await announceMissionClosed(missionId);
  return true;
}

/**
 * Annonce de la clôture aux deux parties — pour les appelants qui posent eux-mêmes le statut
 * dans une transaction (clôture d'un contrat au temps). Ne rejette jamais : la clôture est
 * acquise, une notification manquée ne doit pas la faire échouer.
 */
export async function announceMissionClosed(missionId: string): Promise<void> {
  try {
    const mission = await prisma.mission.findUnique({
      where: { id: missionId },
      select: {
        titre: true,
        currency: true,
        clientId: true,
        client: { select: { firstname: true, lastname: true } },
        parentMission: { select: { titre: true } },
        contract: { select: { id: true, providerId: true, provider: { select: { firstname: true, lastname: true } } } },
      },
    });
    if (!mission?.contract) return;
    const c = mission.contract;
    const titre = mission.parentMission?.titre ?? mission.titre;

    const [paid, balance] = await Promise.all([
      prisma.pspEscrowOperation.aggregate({
        where: { contractId: c.id, instructionType: { in: PROVIDER_PAYOUT_TYPES }, status: "confirmed" },
        _sum: { amount: true },
      }),
      escrowBalance(c.id),
    ]);
    const amount = fmtMoney(paid._sum.amount ?? 0, mission.currency);
    // Reliquat : ce que le séquestre détient encore, rendu au client par le balayage des
    // reliquats (src/lib/residual-refund.ts) — dit dès maintenant pour qu'il ne le cherche pas.
    const residual = balance.available > 0.5 ? ` Le solde restant du séquestre (${fmtMoney(balance.available, mission.currency)}) vous sera remboursé automatiquement.` : "";

    const providerName = personFullName(c.provider) || "Le prestataire";
    await Promise.allSettled([
      notifyMissionUser({
        missionId,
        userId: mission.clientId,
        type: MISSION_CLOSED_TYPE,
        message: `Paiement confirmé : ${providerName} a été crédité de ${amount} pour « ${titre} ». La mission est clôturée et archivée.${residual} Vous pouvez maintenant donner votre avis.`,
      }),
      notifyMissionUser({
        missionId,
        userId: c.providerId,
        type: MISSION_CLOSED_TYPE,
        message: `Versement confirmé : vous avez été crédité de ${amount} pour « ${titre} » (${clientPublicName(mission.client)}). La mission est clôturée et archivée. Vous pouvez maintenant donner votre avis.`,
      }),
    ]);
  } catch (err) {
    console.error(`[mission-closure] Annonce de clôture échouée (mission ${missionId}) :`, err);
  }
}
