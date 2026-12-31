// Paiements SIMULÉS sur le site en ligne (2026-12-31), en attendant le vrai PSP.
//
// `NEXT_PUBLIC_PAYMENT_SIMULATION="true"` ouvre la PSP virtuelle (src/lib/psp-virtual.ts) en
// production, pour les seuls contrats entre comptes de DÉMONSTRATION (src/lib/escrow.ts,
// fundingOpenFor) : un vrai utilisateur ne doit jamais croire des fonds bloqués qui n'existent pas.
//   - dépôt du client : il choisit l'issue à l'écran (accepté, refusé, sans réponse) ;
//   - versement, gel, remboursement : dénoués seuls par le worker, comme chez un vrai PSP.
//
// Figée au BUILD côté navigateur : la changer impose de reconstruire l'image.
// Sans import : utilisable côté serveur comme côté navigateur.

/** Nom porté par toute opération simulée (`PspEscrowOperation.pspName`). */
export const PSP_VIRTUAL_NAME = "psp-virtuelle";

export function paymentSimulationOnline(): boolean {
  return process.env.NODE_ENV === "production" && process.env.NEXT_PUBLIC_PAYMENT_SIMULATION === "true";
}

/** Compte de versement dont le numéro finit ainsi : le versement simulé échoue (test des reprises). */
export const FAILING_PAYOUT_SUFFIX = "9999";

export function simulatedPayoutFails(payoutNumber: string | null | undefined): boolean {
  return (payoutNumber ?? "").replace(/\D/g, "").endsWith(FAILING_PAYOUT_SUFFIX);
}
