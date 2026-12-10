// Pays affiché (drapeau) d'un PRESTATAIRE (2026-12-10) : son pays d'intervention.
//
// `User.country` est le pays du compte, saisi à l'inscription (indicatif téléphonique, KYC,
// barrière d'âge). Le pays qu'un client doit lire à côté du nom d'un prestataire est celui où
// il intervient : `Profile.zonePays` de son profil principal. Repli sur le pays du compte tant
// que le profil n'a pas de pays d'intervention.

/** À fusionner dans le `select` Prisma d'un utilisateur prestataire. */
export const PROVIDER_COUNTRY_SELECT = {
  country: true,
  // Profil principal : même ordre que findPrimaryProfile (src/lib/profile-query.ts).
  profiles: {
    orderBy: [{ isDefault: "desc" as const }, { id: "asc" as const }],
    select: { zonePays: true },
    take: 1,
  },
};

type WithProfiles = { country?: string | null; profiles?: { zonePays?: string | null }[] | null };

/** Pays d'intervention du prestataire, sinon pays du compte. */
export function providerCountry(u: WithProfiles | null | undefined): string | null {
  return u?.profiles?.[0]?.zonePays || u?.country || null;
}

/**
 * Remplace `country` par le pays d'intervention et retire `profiles` : la réponse garde sa
 * forme (`provider.country`), seuls les drapeaux changent côté écran.
 */
export function withProviderCountry<T extends WithProfiles>(u: T): Omit<T, "profiles"> & { country: string | null } {
  const { profiles: _profiles, ...rest } = u;
  void _profiles;
  return { ...rest, country: providerCountry(u) };
}
