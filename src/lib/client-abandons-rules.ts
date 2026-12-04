// Compteur d'abandons du CLIENT — règles pures (2026-11-27, consigne « garantie de signature et
// de financement », étape 4). Sans dépendance serveur : partagées par l'API et les écrans.
//
// Un abandon = annulation automatique pour défaut de CONTRE-SIGNATURE ou de FINANCEMENT, donc
// après la signature du prestataire (src/lib/engagement-deadlines.ts). Ne comptent pas : un échec
// de négociation du devis (aucune annulation pour défaut), un défaut dû à une indisponibilité
// avérée du PSP (`defaultPspIncident`), un abandon contesté et annulé par le support.
//
// Période glissante de 12 mois. Chaque mission financée et menée à terme efface UN abandon déjà
// compté (pas de crédit d'avance : une mission réussie avant un abandon ne l'efface pas).
//
// Paliers (valeurs de départ, à confirmer) :
//   1 → avertissement (notification) ;
//   2 → bandeau lors de la publication ;
//   3 → financement immédiat : délai de financement réduit (2 h) après la signature ;
//   5 → publication suspendue 30 jours (à compter du dernier abandon) et examen par le support.

export const ABANDON_WINDOW_DAYS = 365;
export const ABANDON_TIERS = { warning: 1, banner: 2, prefunding: 3, suspension: 5 } as const;
export const ABANDON_SUSPENSION_DAYS = 30;
/**
 * Palier 3 — « financement préalable » (option retenue le 2026-11-27) : le séquestre n'existe
 * qu'adossé à un contrat signé, donc pas de dépôt avant publication. Le financement doit suivre
 * IMMÉDIATEMENT la signature : délai réduit à ce nombre d'heures (ENGAGEMENT_PREFUNDING_HOURS).
 */
export const PREFUNDING_FUNDING_HOURS_DEFAULT = 2;
const DAY_MS = 24 * 60 * 60 * 1000;

export type AbandonEvent = { type: "abandon" | "completion"; at: Date };

export type AbandonStanding = {
  /** Abandons comptés sur la période, après effacement par les missions menées à terme. */
  count: number;
  lastAbandonAt: Date | null;
  /** Bandeau d'alerte à la publication. */
  banner: boolean;
  /** Financement préalable exigé pour une nouvelle offre. */
  prefundingRequired: boolean;
  /** Publication suspendue jusqu'à cette date (null : pas de suspension en cours). */
  suspendedUntil: Date | null;
};

/** Situation du client à `now`, à partir de ses événements (ordre indifférent). Règle pure. */
export function computeAbandonStanding(events: readonly AbandonEvent[], now: Date = new Date()): AbandonStanding {
  const since = now.getTime() - ABANDON_WINDOW_DAYS * DAY_MS;
  const inWindow = events.filter((e) => e.at.getTime() >= since && e.at.getTime() <= now.getTime());
  inWindow.sort((a, b) => a.at.getTime() - b.at.getTime() || (a.type === "abandon" ? -1 : 1));
  let count = 0;
  let lastAbandonAt: Date | null = null;
  for (const e of inWindow) {
    if (e.type === "abandon") {
      count += 1;
      lastAbandonAt = e.at;
    } else if (count > 0) {
      count -= 1; // une mission menée à terme efface un abandon déjà compté
    }
  }
  const suspensionEnd =
    count >= ABANDON_TIERS.suspension && lastAbandonAt ? new Date(lastAbandonAt.getTime() + ABANDON_SUSPENSION_DAYS * DAY_MS) : null;
  return {
    count,
    lastAbandonAt,
    banner: count >= ABANDON_TIERS.banner,
    prefundingRequired: count >= ABANDON_TIERS.prefunding,
    suspendedUntil: suspensionEnd && suspensionEnd.getTime() > now.getTime() ? suspensionEnd : null,
  };
}

/** Message d'avertissement envoyé au client à chaque abandon enregistré. */
export function abandonWarningText(s: AbandonStanding, prefundingHours: number = PREFUNDING_FUNDING_HOURS_DEFAULT): string {
  const base = `Cette annulation compte comme un abandon (${s.count} sur les 12 derniers mois). Chaque mission financée et menée à terme en efface un.`;
  if (s.suspendedUntil) {
    return `${base} Au-delà de ${ABANDON_TIERS.suspension - 1} abandons, la publication de nouvelles annonces est suspendue jusqu'au ${s.suspendedUntil.toLocaleDateString("fr-FR", { day: "numeric", month: "long" })}, le temps d'un examen par le support.`;
  }
  if (s.prefundingRequired) return `${base} À partir de ${ABANDON_TIERS.prefunding} abandons, le financement doit suivre immédiatement la signature : pour vos prochaines missions, vous disposerez de ${prefundingHours} heures après la signature du contrat pour déposer les fonds.`;
  if (s.banner) return `${base} À partir de ${ABANDON_TIERS.prefunding} abandons, le délai pour déposer les fonds après la signature sera réduit à ${prefundingHours} heures.`;
  return `${base} Si vous estimez que cet abandon ne vous est pas imputable, vous pouvez le contester auprès du support.`;
}

// ── Indicateur montré aux prestataires ────────────────────────────────────────────────────
// Fiabilité de paiement, formulée de façon NEUTRE, jamais en nombre brut.
export type PaymentReliability = "honores" | "quelques_non_finalises" | "souvent_non_finalises";

export const PAYMENT_RELIABILITY_LABEL: Record<PaymentReliability, string> = {
  honores: "Engagements de paiement honorés",
  quelques_non_finalises: "Quelques sélections non finalisées",
  souvent_non_finalises: "Sélections souvent non finalisées",
};

/** null sans historique (aucun engagement sur la période) : rien à dire. Règle pure. */
export function paymentReliability(count: number, engagements: number): PaymentReliability | null {
  if (engagements <= 0 && count <= 0) return null;
  if (count <= 0) return "honores";
  if (count < ABANDON_TIERS.prefunding) return "quelques_non_finalises";
  return "souvent_non_finalises";
}
