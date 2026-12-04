// Étape suivante d'un contrat, vue par le CLIENT — celui qui paie (2026-11-29). Logique pure.
//
// La page Paiements disait combien était financé et versé, jamais ce qui se passait ensuite.
// Une seule étape par contrat, la plus urgente : d'abord ce que le client doit faire (`yours`),
// sinon ce qu'il attend et de qui. Les raisons pour lesquelles un versement ne part pas côté
// prestataire (identité, compte Mobile Money) ne sont PAS ici : elles regardent celui qui
// encaisse (src/lib/payout-blockers.ts).

import type { PaymentAwaiting } from "@/lib/payment-gate";

export type ClientPaymentStepKind =
  | "cloturee"
  | "mediation"
  | "signature_prestataire"
  | "financer"
  | "financement_en_cours"
  | "completer"
  | "autoriser_paiement"
  | "verification_opr"
  | "versement_en_cours"
  | "retenue"
  | "rembourse"
  | "annule"
  | "en_cours";

export type ClientPaymentStep = {
  kind: ClientPaymentStepKind;
  label: string;
  detail: string;
  /** Au client d'agir : la ligne est mise en avant et comptée dans « À faire ». */
  yours: boolean;
  href: string;
  tone: "action" | "warning" | "info" | "done";
};

const fmtDate = (d: Date) => d.toLocaleDateString("fr-FR", { day: "2-digit", month: "short", year: "numeric" });

export function clientPaymentStep(f: {
  missionId: string;
  missionStatus: string;
  providerSigned: boolean;
  funded: number;
  fundingPending: boolean;
  missing: number;
  awaiting: PaymentAwaiting;
  payoutInFlight: number;
  retentionDueAt: Date | null;
  held: number;
}, now = new Date()): ClientPaymentStep {
  const base = `/missions/${f.missionId}`;
  const s = f.missionStatus;

  // Prestataire crédité, mission archivée : plus rien à faire ni à attendre (sauf un reliquat,
  // rendu automatiquement par le balayage des reliquats).
  if (s === "cloturee") {
    return {
      kind: "cloturee",
      label: "Mission clôturée",
      detail: f.held > 0.5 ? "Prestataire crédité. Le solde restant du séquestre vous est remboursé automatiquement." : "Prestataire crédité, mission archivée.",
      yours: false,
      href: base,
      tone: "done",
    };
  }
  if (s === "mediation_ouverte") {
    return { kind: "mediation", label: "Médiation en cours", detail: "Les fonds sont gelés au séquestre jusqu'à l'issue de la médiation.", yours: false, href: `${base}/mediation`, tone: "warning" };
  }
  if (s === "remboursee") {
    return {
      kind: "rembourse",
      label: f.held > 0.5 ? "Remboursement en cours" : "Remboursé",
      detail: f.held > 0.5 ? "Le solde du séquestre vous est rendu automatiquement." : "Le solde du séquestre vous a été rendu.",
      yours: false,
      href: `${base}/escrow`,
      tone: "done",
    };
  }
  if (s === "annulee") {
    return { kind: "annule", label: "Engagement annulé", detail: f.held > 0.5 ? "Le solde du séquestre vous est rendu automatiquement." : "Aucun fonds n'est engagé.", yours: false, href: base, tone: "done" };
  }
  if (!f.providerSigned) {
    return { kind: "signature_prestataire", label: "Signature du prestataire", detail: "Le contrat attend la contre-signature du prestataire avant le financement.", yours: false, href: `${base}/contract`, tone: "info" };
  }
  if (f.funded <= 0) {
    return f.fundingPending
      ? { kind: "financement_en_cours", label: "Financement en cours d'autorisation", detail: "Votre dépôt est transmis à l'opérateur Mobile Money, en attente de confirmation.", yours: false, href: `${base}/escrow`, tone: "info" }
      : { kind: "financer", label: "Financer le séquestre", detail: "Déposez les fonds pour que le prestataire puisse démarrer.", yours: true, href: `${base}/escrow`, tone: "action" };
  }
  if (f.missing > 0) {
    return { kind: "completer", label: "Compléter le financement", detail: "Des travaux validés attendent leur versement : le séquestre ne les couvre pas.", yours: true, href: `${base}/escrow`, tone: "action" };
  }
  if (f.awaiting === "client") {
    return { kind: "autoriser_paiement", label: "Autoriser le paiement", detail: "Un livrable attend votre validation : le prestataire est payé à votre accord.", yours: true, href: `${base}/validation-client`, tone: "action" };
  }
  if (f.awaiting === "site_manager") {
    return { kind: "verification_opr", label: "En attente du responsable chantier", detail: "Le livrable est en vérification : vous pourrez autoriser le paiement ensuite.", yours: false, href: `${base}/validation-client`, tone: "info" };
  }
  if (f.payoutInFlight > 0) {
    return { kind: "versement_en_cours", label: "Versement en cours", detail: "Le paiement est transmis à l'opérateur : la mission se clôturera à sa confirmation.", yours: false, href: `${base}/escrow`, tone: "info" };
  }
  if (s === "validee" && f.retentionDueAt) {
    const due = f.retentionDueAt > now;
    return {
      kind: "retenue",
      label: due ? `Retenue versée le ${fmtDate(f.retentionDueAt)}` : "Retenue de garantie en versement",
      detail: "Tout est validé : la retenue de garantie part au prestataire à son échéance contractuelle, puis la mission est archivée.",
      yours: false,
      href: `${base}/escrow`,
      tone: "info",
    };
  }
  return { kind: "en_cours", label: "Travaux en cours", detail: "Les fonds sont protégés au séquestre jusqu'à votre validation.", yours: false, href: base, tone: "info" };
}

// Statut d'affichage d'un paiement (2026-11-29) — le vocabulaire court d'une page de paiements
// classique, dérivé de l'étape suivante et des soldes. Une seule valeur par contrat.
export type PaymentDisplayStatus = "a_financer" | "sequestre" | "en_attente" | "paye" | "litige" | "rembourse";

export const PAYMENT_DISPLAY_LABEL: Record<PaymentDisplayStatus, string> = {
  a_financer: "À financer",
  sequestre: "En séquestre",
  en_attente: "En attente de libération",
  paye: "Payé",
  litige: "En litige",
  rembourse: "Remboursé",
};

export function paymentDisplayStatus(f: { step: Pick<ClientPaymentStep, "kind">; held: number; released: number }): PaymentDisplayStatus {
  switch (f.step.kind) {
    case "mediation":
      return "litige";
    case "cloturee":
      return "paye";
    case "autoriser_paiement":
      return "en_attente";
    case "rembourse":
    case "annule":
      return "rembourse";
    case "signature_prestataire":
    case "financer":
    case "financement_en_cours":
    case "completer":
      return "a_financer";
    default:
      // Plus rien au séquestre et de l'argent parti au prestataire : payé (retenue comprise).
      return f.held <= 0.5 && f.released > 0 ? "paye" : "sequestre";
  }
}
