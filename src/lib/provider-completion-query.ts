import type { Profile } from "@prisma/client";
import { countProfileDeclarations } from "@/lib/profile-query";
import { computeProviderProfileCompletion, type ProviderProfileCompletion } from "@/lib/provider-profile-completion";

// Complétion du profil prestataire À PARTIR de données déjà lues (2026-12-10).
//
// Partagé par GET /api/profile/completion et POST /api/profile : l'enregistrement d'une étape
// renvoie directement le pourcentage à jour, au lieu d'obliger l'écran à refaire un aller-retour
// (authentification, lecture du compte, du profil, puis comptages) juste après. Un seul calcul,
// donc un seul barème — la règle « c'est le serveur qui tranche » reste entière.
export type ProviderCompletionPayload = ProviderProfileCompletion & { hasProfile: boolean };

export async function providerCompletionOf(
  profile: Profile | null,
  avatarPath: string | null | undefined,
): Promise<ProviderCompletionPayload> {
  const counts = profile ? await countProfileDeclarations(profile.id) : { experiencesCount: 0, diplomasCount: 0 };
  const completion = computeProviderProfileCompletion({
    providerKind: profile?.providerKind,
    avatarPath,
    title: profile?.title,
    description: profile?.description,
    mainDomain: profile?.mainDomain,
    tags: profile?.tags,
    declaredExperienceYears: profile?.declaredExperienceYears,
    experiencesCount: counts.experiencesCount,
    diplomasCount: counts.diplomasCount,
    zonePays: profile?.zonePays,
    zoneVille: profile?.zoneVille,
    zoneRayonKm: profile?.zoneRayonKm,
    availability: profile?.availability,
    tarifUnite: profile?.tarifUnite,
  });
  return { ...completion, hasProfile: Boolean(profile) };
}
