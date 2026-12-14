// Famille 4 — les invariants (« Le socle et les deux manques » + « Dual-Role à l'épreuve du
// code ») : « L'opération est-elle cohérente en elle-même ? » Indépendamment des droits de
// l'appelant, l'écriture demandée produit-elle un état valide ? Ces règles portent sur la
// DONNÉE, pas sur le rôle de l'appelant — elles valent aujourd'hui (rôle unique) et demain
// (dual-role).

// Une personne ne peut pas être les deux parties d'un même contrat.
// Un contrat entre une personne et elle-même est refusé non pas faute de droits, mais parce
// qu'il n'a pas de sens — et un commanditaire ne peut pas candidater à sa propre mission.
export function assertNoSelfDealing(clientId: string, providerId: string): boolean {
  return clientId !== providerId;
}
