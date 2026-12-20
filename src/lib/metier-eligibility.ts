// Artisan : candidature réservée aux missions de SON métier (2026-12-20, décision produit).
//
// Un électricien ne candidate pas à une mission de peintre. Le métier de la mission
// (`Mission.metierId`) doit figurer parmi les métiers déclarés par l'artisan : son métier
// principal (`Profile.metierId`) ou l'un de ses métiers secondaires (`Profile.secondaryMetierIds`,
// 2 au plus), tous puisés dans le même catalogue que les missions.
//
// Portée volontairement limitée à la filière ARTISAN : manœuvres, prestataires indépendants et
// entreprises restent libres de candidater (A16). Missions antérieures à la taxonomie (sans
// `metierId`) : aucune restriction, faute de métier à comparer.
//
// Module PUR : la lecture des profils est faite par l'appelant.

export const METIER_RESTRICTED_ROLES = ["artisan"] as const;
export const MAX_SECONDARY_METIERS = 2;

export function isMetierRestrictedRole(role: string | null | undefined): boolean {
  return !!role && (METIER_RESTRICTED_ROLES as readonly string[]).includes(role);
}

/** Métiers déclarés, tous profils confondus (principal + secondaires), sans doublon. */
export function declaredMetierIds(
  profiles: readonly { metierId: string | null; secondaryMetierIds?: readonly string[] | null }[],
): string[] {
  const ids = new Set<string>();
  for (const p of profiles) {
    if (p.metierId) ids.add(p.metierId);
    for (const id of p.secondaryMetierIds ?? []) if (id) ids.add(id);
  }
  return [...ids];
}

export type MetierEligibility = { ok: true } | { ok: false; reason: "metier_required" | "metier_mismatch" };

export function checkMetierEligibility(params: {
  role: string | null | undefined;
  missionMetierId: string | null | undefined;
  providerMetierIds: readonly string[];
}): MetierEligibility {
  if (!isMetierRestrictedRole(params.role) || !params.missionMetierId) return { ok: true };
  if (params.providerMetierIds.length === 0) return { ok: false, reason: "metier_required" };
  return params.providerMetierIds.includes(params.missionMetierId) ? { ok: true } : { ok: false, reason: "metier_mismatch" };
}

export function metierEligibilityMessage(reason: "metier_required" | "metier_mismatch", missionMetier?: string | null): string {
  const metier = missionMetier ? ` « ${missionMetier} »` : "";
  return reason === "metier_required"
    ? "Choisissez votre métier dans votre profil (onglet Domaines) avant de candidater : un artisan ne candidate qu'aux missions de ses métiers."
    : `Cette mission concerne le métier${metier}, qui ne figure pas parmi vos métiers déclarés. Un artisan ne candidate qu'aux missions de son métier principal ou de ses métiers secondaires.`;
}

/**
 * Filtre Prisma des missions proposées à un artisan qui a déclaré au moins un métier : celles
 * de ses métiers, plus les missions sans métier du catalogue (anciennes) qui passent le filtre
 * de domaine texte habituel. Renvoie `null` quand la règle ne s'applique pas : l'appelant garde
 * alors son filtre de domaine. Enveloppé dans `AND` pour ne pas écraser le `OR` de
 * `openAnnonceWhere()` quand les fragments sont fusionnés.
 */
export function missionMetierWhere(
  role: string | null | undefined,
  metierIds: readonly string[],
  legacyDomainFilter: Record<string, unknown>,
) {
  if (!isMetierRestrictedRole(role) || metierIds.length === 0) return null;
  return { AND: [{ OR: [{ metierId: { in: [...metierIds] } }, { metierId: null, ...legacyDomainFilter }] }] };
}
