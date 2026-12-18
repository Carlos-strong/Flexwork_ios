// Main d'œuvre et délai d'un devis (2026-12-19).
//
// Main d'œuvre : saisie en POURCENTAGE du sous-total des lignes (HT), 30 % par défaut, que le
// prestataire peut modifier. Le serveur continue de recevoir un MONTANT (devisData.laborCost) :
// le pourcentage n'est qu'une façon de le saisir, recalculé à chaque changement des lignes.
//
// Délai : saisi en nombre de jours. Il part sous la forme « N jours », que le serveur reconnaît
// pour le reporter dans le contrat (delaiPropose) — les anciens libellés « 14 jours (2 semaines) »
// restent lisibles.

export const DEFAULT_LABOR_RATE = 30;
export const MAX_LABOR_RATE = 100;

/** Montant de main d'œuvre pour un taux donné, arrondi à l'unité. */
export function laborAmount(subtotal: number, rate: number): number {
  if (!(subtotal > 0) || !(rate > 0)) return 0;
  return Math.round((subtotal * rate) / 100);
}

/** Taux (une décimale) qui correspond à un montant déjà enregistré (devis ou brouillon). */
export function laborRateFrom(subtotal: number, laborCost: number): number {
  if (!(laborCost > 0)) return 0;
  if (!(subtotal > 0)) return DEFAULT_LABOR_RATE;
  return Math.min(MAX_LABOR_RATE, Math.round((laborCost / subtotal) * 1000) / 10);
}

/** Taux saisi, borné à [0, 100], une décimale ; null si la saisie n'est pas un nombre. */
export function parseLaborRate(text: string): number | null {
  const n = Number(text.replace(",", ".").trim());
  if (!Number.isFinite(n)) return null;
  return Math.min(MAX_LABOR_RATE, Math.max(0, Math.round(n * 10) / 10));
}

export const DEFAULT_DELAY_DAYS = 14;
export const MAX_DELAY_DAYS = 3650;

/** Nombre de jours lu en tête d'un délai (« 21 », « 21 jours », « 14 jours (2 semaines) »). */
export function delayDays(delay: string | null | undefined): number | null {
  const m = /^\s*(\d{1,4})(?:\s*(?:j|jours?|days?)\b.*)?\s*$/i.exec(delay ?? "");
  if (!m) return null;
  const n = parseInt(m[1], 10);
  return n >= 1 && n <= MAX_DELAY_DAYS ? n : null;
}

export function formatDelay(days: number): string {
  return `${days} jour${days > 1 ? "s" : ""}`;
}
