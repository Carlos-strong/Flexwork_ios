// Catalogue des filières (FeatureFlag) que le code consulte réellement via
// `isFeatureEnabledForZone` (src/lib/feature-flags.ts). Sans lui, l'écran d'administration
// /backoffice/settings/filieres ne montrait que les lignes déjà présentes en base — vide au
// départ — et l'administrateur devait deviner la clé technique exacte (`psp_montage_valide`)
// pour lever, par exemple, le blocage « montage PSP non activé » de la page de financement.
//
// Ce fichier ne dépend pas de Prisma : il est importé côté client par l'écran d'administration.
// Ajouter ici toute nouvelle clé passée à `isFeatureEnabledForZone`.

export type FeatureFlagCatalogEntry = {
  key: string;
  label: string;
  /** Ce que l'activation ouvre, côté utilisateur. */
  effect: string;
  /** Prérequis juridique (§5 de l'état consolidé) qui doit être levé avant d'activer. */
  prerequisite: string;
};

export const FEATURE_FLAG_CATALOG: FeatureFlagCatalogEntry[] = [
  {
    key: "psp_montage_valide",
    label: "Montage PSP — séquestre des fonds",
    effect: "Autorise le financement des missions (séquestre du contrat ou d'un jalon) sur /missions/[id]/escrow.",
    prerequisite: "Prérequis n°3 : montage PSP validé, plateforme jamais bénéficiaire des fonds.",
  },
  {
    key: "mission_insurance_enabled",
    label: "Assurance à la mission",
    effect: "Ouvre la souscription de l'assurance à la mission (missions à risque élevé).",
    prerequisite: "Prérequis n°4 : statut de distribution de l'assurance à la mission.",
  },
];

export function catalogEntry(key: string): FeatureFlagCatalogEntry | undefined {
  return FEATURE_FLAG_CATALOG.find((e) => e.key === key);
}

/** Zone proposée par défaut — même repli que les appelants (`client.country ?? "BJ"`). */
export const DEFAULT_FLAG_ZONE = "BJ";
