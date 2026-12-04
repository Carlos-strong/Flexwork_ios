// Règles pures de la fiabilité d'engagement du prestataire (2026-11-27) — sans dépendance
// serveur, partagées par l'API (src/lib/engagement-reliability.ts) et les écrans.
export type ReliabilityLevel = "tenus" | "occasionnel" | "repetes";

export const RELIABILITY_LABEL: Record<ReliabilityLevel, string> = {
  tenus: "Engagements honorés",
  occasionnel: "Désistement occasionnel",
  repetes: "Désistements répétés",
};

export const RELIABILITY_WINDOW_DAYS = 365;

/** Palier pour `withdrawals` désistements sur `engagements` engagements. Règle pure. */
export function reliabilityLevel(withdrawals: number, engagements: number): ReliabilityLevel | null {
  if (engagements <= 0) return null; // pas d'historique : rien à dire
  if (withdrawals <= 0) return "tenus";
  if (withdrawals === 1 && withdrawals / engagements <= 0.25) return "occasionnel";
  return "repetes";
}

