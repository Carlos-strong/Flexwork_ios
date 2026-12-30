// Unités d'une ligne de devis (2026-12-18) — liste demandée par le métier (BTP et services) :
// ML, m², m, m³, L, lot, Jours, Kg, paquet, unité, forfait, rlx (rouleaux), plus l'heure,
// conservée pour les prestations au temps.
//
// La valeur enregistrée EST le libellé affiché : un devis se relit tel qu'il a été écrit, même
// si la liste évolue. Les anciennes valeurs (« m2 », « ml », « u », « jour ») sont ramenées à
// leur équivalent à l'ouverture d'un devis existant ; une valeur inconnue est gardée telle quelle.

export const DEVIS_UNITS = ["forfait", "ML", "m²", "m", "m³", "L", "lot", "Jours", "h", "Kg", "paquet", "unité", "rlx"] as const;

export const DEFAULT_DEVIS_UNIT = "forfait";

const LEGACY: Record<string, string> = {
  m2: "m²",
  m3: "m³",
  ml: "ML",
  u: "unité",
  // Offres par jalons du 2026-12-28, avant les unités du devis.
  jalon: "forfait",
  unit: "unité",
  jour: "Jours",
  jours: "Jours",
  kg: "Kg",
  l: "L",
};

/** Unité d'un devis existant, ramenée à la liste actuelle quand elle y a un équivalent. */
export function normalizeDevisUnit(unit: string | null | undefined): string {
  const u = (unit ?? "").trim();
  if (!u) return DEFAULT_DEVIS_UNIT;
  if ((DEVIS_UNITS as readonly string[]).includes(u)) return u;
  return LEGACY[u.toLowerCase()] ?? u;
}

/** Options du sélecteur : la liste, plus l'unité courante si elle n'en fait pas partie. */
export function devisUnitOptions(current: string): string[] {
  return (DEVIS_UNITS as readonly string[]).includes(current) ? [...DEVIS_UNITS] : [...DEVIS_UNITS, current];
}

/**
 * Quantité saisie (2026-12-18) : décimales acceptées, virgule comme point (« 2,5 » m²).
 * `null` tant que la saisie n'est pas une quantité positive — le champ garde alors le texte
 * tapé sans l'écraser, au lieu de le remplacer par 1 à chaque frappe.
 */
export function parseQuantity(raw: string): number | null {
  const n = Number(raw.trim().replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 1000) / 1000 : null;
}
