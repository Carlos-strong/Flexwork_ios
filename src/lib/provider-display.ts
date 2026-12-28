// Libellés et helpers d'affichage d'un prestataire, partagés entre /recherche (résultats de
// recherche) et la page d'accueil publique (section « Talents »). Extrait de
// src/app/recherche/page.tsx : les deux écrans rendent la même PersonCard à partir des mêmes
// champs, et la règle « pas d'email en repli » doit valoir aux deux endroits — la route
// publique /api/search/prestataires ne renvoie plus d'email du tout.

import { PROVIDER_ROLE_LABELS } from "@/lib/provider-options";
import { personFullName } from "@/lib/person-name";

export const PROVIDER_ROLE_LABEL: Record<string, string> = {
  // Filières : source unique (src/lib/provider-options.ts).
  ...PROVIDER_ROLE_LABELS,
  responsable_chantier: "Responsable chantier",
};

/** Champs d'identité minimaux nécessaires à l'affichage d'une carte. */
export type ProviderIdentity = {
  firstname: string | null;
  lastname: string | null;
};

/** Nom affiché. Repli neutre — jamais l'email, qui n'est pas une donnée publique. */
export function providerDisplayName(p: ProviderIdentity): string {
  return personFullName(p) || "Prestataire";
}

/** Initiales pour l'avatar de repli, « ? » si aucun nom n'est renseigné. */
export function providerInitials(p: ProviderIdentity): string {
  const a = p.firstname?.trim()?.charAt(0) ?? "";
  const b = p.lastname?.trim()?.charAt(0) ?? "";
  return `${a}${b}`.toUpperCase() || "?";
}

/**
 * Tarif indicatif de la carte : montant (« 40 000 FCFA ») et unité (« jour »), à afficher sur
 * deux niveaux. null si aucun tarif n'est déclaré — jamais inventé. La devise est celle du profil :
 * un tarif en nairas ne s'affiche pas en FCFA.
 */
export function providerPrice(
  indicativeRate: number | null,
  tarifUnite: string | null,
  currency: string | null = "XOF",
): { amount: string; unit: string | null } | null {
  if (!indicativeRate) return null;
  const symbol = !currency || currency === "XOF" ? "FCFA" : currency;
  return { amount: `${indicativeRate.toLocaleString("fr-FR")} ${symbol}`, unit: tarifUnite ? TARIF_UNIT_LABEL[tarifUnite] ?? tarifUnite : null };
}

const TARIF_UNIT_LABEL: Record<string, string> = { heure: "heure", jour: "jour", semaine: "semaine", mois: "mois", mission: "prestation" };

/** Ligne « 4 550 FCFA / heure », null si aucun tarif indicatif déclaré — jamais inventé. */
export function providerPriceLabel(indicativeRate: number | null, tarifUnite: string | null, currency: string | null = "XOF"): string | null {
  const price = providerPrice(indicativeRate, tarifUnite, currency);
  return price ? `${price.amount}${price.unit ? ` / ${price.unit}` : ""}` : null;
}
