// Argent d'un contrat, pour l'en-tête des pages livrables et validation (2026-12-31). Seulement ce
// que le PSP a CONFIRMÉ : un paiement en cours d'autorisation n'est pas encore sous séquestre, un
// versement en cours n'est pas encore versé.
type Op = { instructionType: string; status: string; amount: number };

export function missionFunds(ops: readonly Op[]): { held: number; paid: number } {
  const sum = (...types: string[]) =>
    ops.filter((o) => o.status === "confirmed" && types.includes(o.instructionType)).reduce((s, o) => s + o.amount, 0);
  const paid = sum("release", "retention_release");
  return { held: Math.max(0, sum("hold") - paid - sum("refund")), paid };
}

/** Avancement de la mission : celui de chaque ligne, pondéré par son montant. */
export function overallProgress(rows: readonly { montant: number; percent: number }[]): number {
  const total = rows.reduce((s, r) => s + r.montant, 0);
  return total > 0 ? Math.round(rows.reduce((s, r) => s + r.montant * r.percent, 0) / total) : 0;
}
