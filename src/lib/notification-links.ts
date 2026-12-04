// Page de destination d'une notification (2026-11-27) — la cloche n'avait aucun lien : chaque
// notification disait quoi faire sans mener nulle part. Règle pure, partagée par la cloche.
//
// La destination dépend du GESTE attendu, pas seulement de la mission :
//   - signer, contre-signer, accepter une relance, relire un contrat annulé → page contrat ;
//   - déposer les fonds → page séquestre ;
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
const DELIVERABLE = new Set(["proof_rejected", "deliverable_rejected"]);

export function notificationHref(type: string, missionId: string | null): string | null {
  if (!missionId) return null;
  if (CONTRACT.has(type)) return `/missions/${missionId}/contract`;
  if (ESCROW.has(type)) return `/missions/${missionId}/escrow`;
  if (DELIVERABLE.has(type)) return `/missions/${missionId}/deliverable`;
  return `/missions/${missionId}`;
}
