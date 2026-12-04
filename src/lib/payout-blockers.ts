// Pourquoi le versement n'est pas (encore) effectif ? (2026-11-29) — règle UNIQUE, logique pure.
//
// Toutes les pages qui indexent un versement (missions du prestataire, page livrables, page de
// validation du client, candidatures reçues) affichent les MÊMES raisons, calculées ici à partir
// de faits lus en base (src/lib/payout-blockers-query.ts). Une raison dit QUI doit agir et, quand
// elle existe, la date à laquelle la situation se dénoue d'elle-même.
//
// Ordre : du plus bloquant au plus informatif. Un litige ouvert gèle tout : il est seul affiché.

import type { PaymentAwaiting } from "@/lib/payment-gate";

export type PayoutViewer = "client" | "prestataire" | "responsable";

export type PayoutBlockerCode =
  | "litige"
  | "identite_a_fournir"
  | "identite_en_attente"
  | "identite_refusee"
  | "compte_absent"
  | "compte_en_attente"
  | "compte_refuse"
  | "sequestre_insuffisant"
  | "psp_refus"
  | "psp_attente"
  | "en_file"
  | "verification_opr"
  | "retenue_echeance";

export type PayoutBlocker = {
  code: PayoutBlockerCode;
  /** Qui doit agir — `null` quand il suffit d'attendre (PSP, échéance). */
  who: "client" | "prestataire" | "responsable" | "mediation" | null;
  /** À l'utilisateur qui regarde d'agir : l'écran le met en avant. */
  yours: boolean;
  label: string;
  detail: string;
  /** Date à laquelle la situation se dénoue d'elle-même (ISO), le cas échéant. */
  until?: string | null;
  /** Geste proposé à l'utilisateur qui regarde, le cas échéant. */
  action?: { label: string; href: string } | null;
};

export type PayoutFacts = {
  missionId: string;
  missionStatus: string;
  currency: string;
  /** Montant validé, dû, pas encore transmis au PSP (Payable `validated`). */
  owed: number;
  /** Validation la plus ancienne de ce montant dû (Payable.validatedAt), le cas échéant. */
  owedSince?: Date | null;
  /** Versements refusés par le PSP, repris automatiquement (Payable `failed`). */
  failed: { amount: number; nextRetryAt: Date | null };
  /** Instructions de versement transmises, sans confirmation du PSP. */
  pending: { amount: number; since: Date | null };
  /** Ce que le séquestre peut réellement instruire maintenant (src/lib/escrow.ts EscrowBalance.available). */
  available: number;
  /**
   * Identité du prestataire (User.kycStatus) : un versement n'est adressé qu'à une identité
   * vérifiée (src/lib/escrow.ts payoutReadyFor). `docsComplete` : pièces d'identité toutes
   * déposées ; `rejectionReason` : motif du dernier refus d'une pièce, le cas échéant.
   */
  identity: { status: string | null; docsComplete: boolean; rejectionReason: string | null };
  /** Compte de versement du prestataire (PayoutAccount), `null` s'il n'en a déclaré aucun. */
  payoutAccount: { status: string; refusalReason: string | null } | null;
  /** Qui doit agir pour un livrable soumis (src/lib/payment-gate.ts). */
  awaiting: PaymentAwaiting;
  /** Versement automatique (acceptation tacite) d'un livrable en revue, s'il court. */
  autoReleaseAt: Date | null;
  /** Retenue de garantie pas encore versée : montant et échéance. */
  retention: { amount: number; dueAt: Date | null } | null;
};

const fmtMoney = (n: number, currency: string) => `${Math.round(n).toLocaleString("fr-FR")} ${currency === "XOF" ? "FCFA" : currency}`;
const fmtDate = (d: Date) => d.toLocaleDateString("fr-FR", { day: "2-digit", month: "short", year: "numeric" });
const fmtDateTime = (d: Date) =>
  d.toLocaleString("fr-FR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC" }) + " (UTC)";

/**
 * Délai de versement (2026-12-02) : une fois la mission terminée à 100 % et RIEN ne bloquant le
 * versement, le prestataire de paiement dispose de 72 heures au plus pour créditer le prestataire.
 * Le délai court depuis le moment où le versement peut être initié — un blocage (identité, compte
 * de versement, séquestre) le suspend : il ne démarre qu'une fois le blocage levé.
 */
export const PSP_PAYOUT_DELAY_HOURS = 72;
const payoutDeadline = (since: Date) => new Date(since.getTime() + PSP_PAYOUT_DELAY_HOURS * 3_600_000);
/** Phrase ajoutée aux blocages : le délai de 72 h n'a pas commencé. */
const DELAY_SUSPENDED = ` Le délai de versement de ${PSP_PAYOUT_DELAY_HOURS} h ne démarre qu'une fois ce point réglé.`;
const WHO_LABEL: Record<NonNullable<PayoutBlocker["who"]>, string> = {
  client: "le client",
  prestataire: "le prestataire",
  responsable: "le responsable de chantier",
  mediation: "la médiation",
};

/** Sujet de la phrase selon qui regarde : « Vous devez… » ou « Le client doit… ». */
function subject(who: NonNullable<PayoutBlocker["who"]>, viewer: PayoutViewer): string {
  const mine = (who === "client" && viewer === "client") || (who === "prestataire" && viewer === "prestataire") || (who === "responsable" && viewer === "responsable");
  if (mine) return "Vous devez";
  const l = WHO_LABEL[who];
  return `${l.charAt(0).toUpperCase()}${l.slice(1)} doit`;
}

function isYours(who: PayoutBlocker["who"], viewer: PayoutViewer): boolean {
  return (who === "client" && viewer === "client") || (who === "prestataire" && viewer === "prestataire") || (who === "responsable" && viewer === "responsable");
}

/** Le versement concerne-t-il déjà de l'argent dû ou attendu ? (sinon, rien à expliquer) */
function paymentInPlay(f: PayoutFacts): boolean {
  return f.owed > 0 || f.failed.amount > 0 || f.pending.amount > 0 || f.awaiting !== null || f.retention !== null;
}

export function payoutBlockers(f: PayoutFacts, viewer: PayoutViewer, now = new Date()): PayoutBlocker[] {
  const out: PayoutBlocker[] = [];
  const base = `/missions/${f.missionId}`;
  const push = (b: Omit<PayoutBlocker, "yours">) => out.push({ ...b, yours: isYours(b.who, viewer) });

  // 1. Litige : tout est gelé jusqu'à l'issue de la médiation — seule raison affichée.
  if (f.missionStatus === "mediation_ouverte") {
    push({
      code: "litige",
      who: "mediation",
      label: "Litige en cours",
      detail: "Une médiation est ouverte : les fonds sont gelés au séquestre jusqu'à son issue. Aucun versement ne part entre-temps.",
      action: viewer !== "responsable" ? { label: "Suivre la médiation", href: `${base}/mediation` } : null,
    });
    return out;
  }
  if (!paymentInPlay(f)) return out;

  // 2. Identité (KYC) du prestataire : sans identité vérifiée — ou plus vérifiée, après un refus
  //    ou une révocation postérieure à la signature —, rien ne part.
  if (f.identity.status !== "verifie") {
    const kycAction = viewer === "prestataire" ? { label: "Vérifier mon identité", href: "/kyc" } : null;
    if (f.identity.status === "rejete") {
      push({
        code: "identite_refusee",
        who: "prestataire",
        label: "Vérification d'identité refusée",
        detail: `${subject("prestataire", viewer)} renvoyer ses justificatifs d'identité${f.identity.rejectionReason ? ` (motif : ${f.identity.rejectionReason})` : ""}. Les sommes dues restent au séquestre et partiront dès la vérification.` + (f.owed > 0 ? DELAY_SUSPENDED : ""),
        action: kycAction,
      });
    } else if (!f.identity.docsComplete) {
      push({
        code: "identite_a_fournir",
        who: "prestataire",
        label: "Pièces d'identité à fournir",
        detail: `${subject("prestataire", viewer)} compléter sa vérification d'identité (pièce recto/verso et selfies) : sans identité vérifiée, aucun versement ne peut être transmis.` + (f.owed > 0 ? DELAY_SUSPENDED : ""),
        action: kycAction,
      });
    } else {
      push({
        code: "identite_en_attente",
        who: null,
        label: "Identité en cours de vérification",
        detail: "Les pièces d'identité du prestataire sont en cours de vérification par la plateforme. Les sommes dues partiront automatiquement dès sa validation." + (f.owed > 0 ? DELAY_SUSPENDED : ""),
      });
    }
  }

  // 3. Compte de versement du prestataire : sans compte vérifié, rien ne part (politique KYC).
  const account = f.payoutAccount?.status ?? "non_renseigne";
  if (account !== "verifie") {
    const accountAction = viewer === "prestataire" ? { label: "Mon compte de versement", href: "/kyc/financier" } : null;
    if (account === "rejete") {
      push({
        code: "compte_refuse",
        who: "prestataire",
        label: "Compte de versement refusé",
        detail: `${subject("prestataire", viewer)} corriger son compte de versement Mobile Money${f.payoutAccount?.refusalReason ? ` (motif : ${f.payoutAccount.refusalReason})` : ""}. Les sommes dues restent au séquestre et partiront dès sa vérification.` + (f.owed > 0 ? DELAY_SUSPENDED : ""),
        action: accountAction,
      });
    } else if (account === "en_attente") {
      push({
        code: "compte_en_attente",
        who: null,
        label: "Compte de versement en cours de vérification",
        detail: "Le compte Mobile Money du prestataire est en cours de vérification par la plateforme. Les sommes dues partiront automatiquement dès sa validation." + (f.owed > 0 ? DELAY_SUSPENDED : ""),
      });
    } else {
      push({
        code: "compte_absent",
        who: "prestataire",
        label: "Aucun compte de versement",
        detail: `${subject("prestataire", viewer)} renseigner un compte de versement Mobile Money : sans lui, aucun paiement ne peut être transmis. Les sommes dues restent au séquestre.` + (f.owed > 0 ? DELAY_SUSPENDED : ""),
        action: accountAction,
      });
    }
  }

  // 4. Sommes validées mais non transmises : séquestre insuffisant, ou simple file d'envoi.
  //    (Identité et compte vérifiés seulement : sinon la raison est déjà dite ci-dessus.)
  if (f.owed > 0 && account === "verifie" && f.identity.status === "verifie") {
    if (f.available + 0.5 < f.owed) {
      push({
        code: "sequestre_insuffisant",
        who: "client",
        label: "Séquestre insuffisant",
        detail: `${subject("client", viewer)} recharger le séquestre : ${fmtMoney(f.available, f.currency)} disponibles pour ${fmtMoney(f.owed, f.currency)} dus. Le versement part dès la recharge.` + (f.owed > 0 ? DELAY_SUSPENDED : ""),
        action: viewer === "client" ? { label: "Recharger le séquestre", href: `${base}/escrow` } : null,
      });
    } else {
      push({
        code: "en_file",
        who: null,
        label: "Versement en préparation",
        detail: `${fmtMoney(f.owed, f.currency)} validés : l'ordre de versement est en cours de transmission au prestataire de paiement.${
          f.owedSince ? ` Versement sous ${PSP_PAYOUT_DELAY_HOURS} h maximum, au plus tard le ${fmtDateTime(payoutDeadline(f.owedSince))}.` : ""
        }`,
        until: f.owedSince ? payoutDeadline(f.owedSince).toISOString() : null,
      });
    }
  }

  // 5. Refus du prestataire de paiement : repris automatiquement.
  if (f.failed.amount > 0) {
    push({
      code: "psp_refus",
      who: null,
      label: "Versement refusé par le prestataire de paiement",
      detail: `Le versement de ${fmtMoney(f.failed.amount, f.currency)} a été refusé par l'opérateur. Il reste dû et sera retenté automatiquement${f.failed.nextRetryAt ? ` le ${fmtDate(f.failed.nextRetryAt)}` : ""}.`,
      until: f.failed.nextRetryAt?.toISOString() ?? null,
    });
  }

  // 6. Transmis, en attente de confirmation : l'argent est en route.
  if (f.pending.amount > 0) {
    push({
      code: "psp_attente",
      who: null,
      label: "En attente de confirmation de l'opérateur",
      detail: `${fmtMoney(f.pending.amount, f.currency)} transmis${f.pending.since ? ` le ${fmtDate(f.pending.since)}` : ""} : le prestataire sera crédité à la confirmation de l'opérateur Mobile Money${
        f.pending.since ? `, sous ${PSP_PAYOUT_DELAY_HOURS} h maximum (au plus tard le ${fmtDateTime(payoutDeadline(f.pending.since))})` : ""
      }.`,
      until: f.pending.since ? payoutDeadline(f.pending.since).toISOString() : null,
    });
  }

  // 7. Livrable soumis : vérification OPR.
  if (f.awaiting === "site_manager") {
    push({
      code: "verification_opr",
      who: "responsable",
      label: "Vérification du responsable de chantier",
      detail: `${subject("responsable", viewer)} vérifier puis transmettre le livrable au client, qui pourra ensuite autoriser le paiement.`,
      action: viewer === "responsable" ? { label: "Vérifier", href: base } : null,
    });
  }
  // La validation du client n'est plus une raison affichée (2026-12-02) : elle fait partie du
  // déroulé normal de la gestion de la mission (page livrables), pas d'un blocage du versement.

  // 8. Retenue de garantie : versée à son échéance contractuelle.
  if (f.retention && f.retention.dueAt && f.retention.dueAt > now) {
    push({
      code: "retenue_echeance",
      who: null,
      label: "Retenue de garantie à échéance",
      detail: `La retenue de garantie de ${fmtMoney(f.retention.amount, f.currency)} sera versée le ${fmtDate(f.retention.dueAt)}, 7 jours après le dernier jalon (Article 4 du contrat).`,
      until: f.retention.dueAt.toISOString(),
    });
  }

  return out;
}
