// Page de destination d'une notification (2026-11-27) — la cloche n'avait aucun lien : chaque
// notification disait quoi faire sans mener nulle part. Règle pure, partagée par la cloche.
//
// La destination dépend du GESTE attendu, pas seulement de la mission :
//   - signer, contre-signer, accepter une relance, relire un contrat annulé → page contrat ;
//   - déposer les fonds → page séquestre ;
//   - litige ouvert, résolution proposée ou refusée → page médiation ;
//   - réserve → candidatures de l'annonce ; place libérée → favoris du client sur cette mission ;
//   - preuve refusée côté prestataire → gestion des livrables ;
//   - tout le reste → la fiche mission, qui s'adapte au rôle (validation client, détail
//     prestataire, annonce et candidatures).
// Sans mission rattachée (compte, KYC, messagerie), pas de lien.
const CONTRACT = new Set([
  "contract_generated",
  "provider_signed",
  "contract_locked",
  "contract_expired",
  "rappel_premiere_signature",
  "rappel_contre_signature",
  "relance_proposee",
  "depot_tardif_rembourse",
]);
const ESCROW = new Set(["rappel_financement", "relance_acceptee"]);
const MEDIATION = new Set(["litige_ouvert", "mediation_proposition", "mediation_sans_accord"]);
const PROPOSALS = new Set(["candidature_reserve", "reserve_refusee", "reserve_prealerte"]);
const DELIVERABLE = new Set(["proof_rejected", "deliverable_rejected"]);

export function notificationHref(type: string, missionId: string | null): string | null {
  // Destinée au support, qui n'a pas accès à la page de la mission.
  if (type === "non_demarrage_a_decider") return "/admin/disputes";
  if (!missionId) return null;
  if (type === "place_liberee") return `/client/favoris?mission=${missionId}`;
  if (CONTRACT.has(type)) return `/missions/${missionId}/contract`;
  if (ESCROW.has(type)) return `/missions/${missionId}/escrow`;
  if (PROPOSALS.has(type)) return `/missions/${missionId}/proposals`;
  if (MEDIATION.has(type)) return `/missions/${missionId}/mediation`;
  if (DELIVERABLE.has(type)) return `/missions/${missionId}/deliverable`;
  return `/missions/${missionId}`;
}
