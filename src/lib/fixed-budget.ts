// Plafond du prix fixe (2026-11-27).
//
// Sur une mission à PRIX FIXE (`budgetType = "FIXED"`), le budget publié par le client est un
// plafond : un prestataire ne peut pas proposer plus, et le client ne peut pas retenir une
// candidature au-dessus (cas des candidatures envoyées avant cette règle). Jusqu'ici le budget
// n'était qu'indicatif : une candidature à 54 000 sur un budget de 45 000 a été retenue, puis
// contractualisée et séquestrée à 54 000.
//
// Hors champ : le mode devis (QUOTE — le prix naît du devis) et le mode au temps (RATE — le
// plafond découle du tarif × quantité maximale publiée).

export type FixedBudgetMission = { budgetType: string | null | undefined; budget: number | null | undefined };

/** Plafond applicable, ou null si la mission n'est pas à prix fixe (ou sans budget publié). */
export function fixedBudgetCap(mission: FixedBudgetMission): number | null {
  if (mission.budgetType !== "FIXED") return null;
  const budget = mission.budget ?? 0;
  return budget > 0 ? budget : null;
}

/** Vrai si `montant` dépasse le budget d'une mission à prix fixe. */
export function exceedsFixedBudget(mission: FixedBudgetMission, montant: number): boolean {
  const cap = fixedBudgetCap(mission);
  return cap !== null && montant > cap;
}

export function overBudgetMessage(cap: number, currency: string): string {
  return `Le montant proposé dépasse le budget de la mission (${Math.round(cap).toLocaleString("fr-FR")} ${currency}). Proposez un montant inférieur ou égal.`;
}
