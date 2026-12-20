// Artisans et manœuvres : exercice 100 % présentiel (2026-12-20, décision produit).
//
// Ces deux filières ne travaillent que sur place : ni à distance, ni en hybride. La règle vaut
// sur trois axes, chacun contrôlé côté serveur :
//   - publication : une mission qui CIBLE un artisan ou un manœuvre est forcément en présentiel
//     (POST /api/missions, MissionWizard) ;
//   - profil : un artisan ou un manœuvre ne déclare que « Présentiel » (POST /api/profile,
//     LocalisationTab, profil public) ;
//   - candidature : un compte artisan ou manœuvre ne candidate qu'aux missions en présentiel
//     (candidature-guard.ts), et seules celles-ci lui sont suggérées ou notifiées.
// Cette règle prime, pour ces deux filières, sur le principe A16 (« aucun prestataire n'est exclu
// de candidater par sa filière ») : c'est une contrainte d'exercice, pas une préférence.

/** Filières du compte (`User.role`) limitées au présentiel. */
export const ON_SITE_ONLY_ROLES = ["artisan", "manoeuvre"] as const;
/** Types ciblés par une mission (`Mission.professionalType`) limités au présentiel. */
export const ON_SITE_ONLY_PROFESSIONAL_TYPES = ["ARTISAN", "MANOEUVRE"] as const;
/** Types de prestataire du profil (`Profile.providerKind`) limités au présentiel. */
export const ON_SITE_ONLY_PROVIDER_KINDS = ["artisan", "manoeuvre"] as const;

export const ON_SITE_MODE = "presentiel" as const;

export function isOnSiteOnlyRole(role: string | null | undefined): boolean {
  return !!role && (ON_SITE_ONLY_ROLES as readonly string[]).includes(role);
}

export function isOnSiteOnlyProfessionalType(type: string | null | undefined): boolean {
  return !!type && (ON_SITE_ONLY_PROFESSIONAL_TYPES as readonly string[]).includes(type);
}

export function isOnSiteOnlyProviderKind(kind: string | null | undefined): boolean {
  return !!kind && (ON_SITE_ONLY_PROVIDER_KINDS as readonly string[]).includes(kind);
}

/** Une mission qui cible ce type de professionnel peut-elle avoir ce mode ? */
export function isModeAllowedForProfessionalType(type: string | null | undefined, mode: string | null | undefined): boolean {
  return !isOnSiteOnlyProfessionalType(type) || (mode ?? ON_SITE_MODE) === ON_SITE_MODE;
}

/** Un compte de cette filière peut-il candidater à une mission de ce mode ? */
export function isModeAllowedForRole(role: string | null | undefined, mode: string | null | undefined): boolean {
  return !isOnSiteOnlyRole(role) || (mode ?? ON_SITE_MODE) === ON_SITE_MODE;
}

/** Modes de travail qu'un prestataire peut déclarer : présentiel seul pour artisan/manœuvre. */
export function allowedWorkModes<T extends string>(onSiteOnly: boolean, all: readonly T[]): readonly T[] {
  return onSiteOnly ? all.filter((m) => m === ON_SITE_MODE) : all;
}

/** Retire des modes déclarés ce que la filière n'autorise pas (données anciennes comprises). */
export function sanitizeWorkModes(onSiteOnly: boolean, modes: readonly string[]): string[] {
  return onSiteOnly ? modes.filter((m) => m === ON_SITE_MODE) : [...modes];
}

export const ON_SITE_ONLY_MESSAGE = "Les artisans et les manœuvres exercent uniquement en présentiel.";

/** Filtre Prisma des missions proposées à un compte : présentiel seul pour artisan/manœuvre. */
export function missionModeWhereForRole(role: string | null | undefined): { mode?: "presentiel" } {
  return isOnSiteOnlyRole(role) ? { mode: ON_SITE_MODE } : {};
}
