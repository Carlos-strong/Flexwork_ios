// KYC financier — Mobile Money (2026-09-23).
//
// Arbitrage : « Pas d'IBAN — les paiements passent par PSP Mobile Money ». Aucun champ de ce
// genre n'existait en base : un prestataire pouvait signer, exécuter, voir son séquestre
// validé — et la plateforme n'avait nulle part où envoyer l'argent.
//
// Trois opérateurs couvrent la zone d'intervention : MTN, Moov et Celtiis (Bénin). La liste
// est fermée à dessein — un opérateur inconnu du PSP n'est pas payable, et l'accepter
// laisserait le prestataire croire qu'il est en règle.

export type MobileMoneyOperator = "mtn" | "moov" | "celtiis";

export type MobileMoneyOption = { value: MobileMoneyOperator; label: string };

// `as const` : `z.enum(MOBILE_MONEY_OPERATOR_VALUES)` doit produire l'union littérale
// attendue par la colonne `PayoutAccount.operator`.
export const MOBILE_MONEY_OPERATOR_VALUES = ["mtn", "moov", "celtiis"] as const;

export const MOBILE_MONEY_OPERATORS: MobileMoneyOption[] = [
  { value: "mtn", label: "MTN Mobile Money" },
  { value: "moov", label: "Moov Money" },
  { value: "celtiis", label: "Celtiis Cash" },
];

export function mobileMoneyOperatorLabel(value?: string | null): string {
  return MOBILE_MONEY_OPERATORS.find((o) => o.value === value)?.label ?? "Opérateur inconnu";
}

// Numéro au format international. On accepte les espaces et les tirets de saisie (« +229 01 96
// 12 34 56 ») mais on REFUSE de les normaliser : c'est le numéro tel que l'opérateur le
// reconnaîtra qui compte, et un reformatage automatique casserait un préfixe local.
const MOBILE_MONEY_NUMBER = /^\+?[0-9](?:[0-9\s.-]{6,22})[0-9]$/;

export function isValidMobileMoneyNumber(value: string): boolean {
  return MOBILE_MONEY_NUMBER.test(value.trim());
}

// ── Statut du dossier financier ───────────────────────────────────────────────────────────
// Pendant de `User.kycStatus` pour le dossier d'identité : deux dossiers, deux statuts, deux
// files d'instruction. Les fusionner ferait retomber un compte déjà vérifié à « en attente »
// au moindre justificatif de domicile encore en cours de lecture.

export const PAYOUT_STATUSES = ["non_renseigne", "en_attente", "verifie", "rejete"] as const;
export type PayoutStatus = (typeof PAYOUT_STATUSES)[number];

export const PAYOUT_STATUS_LABELS: Record<PayoutStatus, string> = {
  non_renseigne: "Non renseigné",
  en_attente: "En attente d'instruction",
  verifie: "Vérifié",
  rejete: "Rejeté",
};

/**
 * Le prestataire peut-il être payé ?
 *
 * Un seul état l'autorise : `verifie`. `non_renseigne` laisse signer et exécuter (le dossier
 * financier n'est pas une condition de candidature), mais aucun versement ne peut être
 * adressé à un compte dont l'opérateur n'a pas été contrôlé.
 */
/**
 * Le prestataire peut-il ÊTRE PAYÉ maintenant ? (2026-11-29) — identité (KYC) ET compte de
 * versement vérifiés. Les deux dossiers restent distincts (deux files, deux décisions), mais un
 * versement n'est adressé qu'à une personne dont l'identité est vérifiée, sur un compte contrôlé :
 * un KYC refusé ou remis en vérification après la signature suspend les versements.
 */
export function isProviderPayable(kycStatus?: string | null, payoutStatus?: string | null): boolean {
  return kycStatus === "verifie" && isPayoutReady(payoutStatus);
}

export function isPayoutReady(status?: string | null): boolean {
  return status === "verifie";
}

// ── Validation du formulaire de compte de versement (2026-12-01) ──────────────────────────
// Règles UNIQUES partagées par l'écran (/kyc/financier, erreurs champ par champ au blur et à
// l'envoi) et par la route (POST /api/kyc/payout) : le client ne doit jamais accepter ce que
// le serveur refuse, ni l'inverse — sinon l'utilisateur ne découvre l'erreur qu'après l'envoi,
// sous la forme d'un message générique.

export type PayoutFormField = "operator" | "number" | "holder" | "addressProof";
export type PayoutFormInput = { operator: string; number: string; holder: string; addressProofDocId: string | null };
export type PayoutFormErrors = Partial<Record<PayoutFormField, string>>;

export const PAYOUT_HOLDER_MIN = 2;
export const PAYOUT_HOLDER_MAX = 120;

export function validatePayoutForm(input: PayoutFormInput): PayoutFormErrors {
  const errors: PayoutFormErrors = {};
  if (!(MOBILE_MONEY_OPERATOR_VALUES as readonly string[]).includes(input.operator)) {
    errors.operator = "Sélectionnez votre opérateur Mobile Money.";
  }
  const number = input.number.trim();
  if (!number) errors.number = "Indiquez votre numéro Mobile Money.";
  else if (number.length < 8 || number.length > 25 || !isValidMobileMoneyNumber(number)) {
    errors.number = "Numéro invalide — format attendu : +229 01 96 12 34 56 (chiffres, espaces ou tirets).";
  }
  const holder = input.holder.trim();
  if (!holder) errors.holder = "Indiquez le nom du titulaire du compte.";
  else if (holder.length < PAYOUT_HOLDER_MIN) errors.holder = `Au moins ${PAYOUT_HOLDER_MIN} caractères.`;
  else if (holder.length > PAYOUT_HOLDER_MAX) errors.holder = `${PAYOUT_HOLDER_MAX} caractères maximum.`;
  if (!input.addressProofDocId) errors.addressProof = "Téléversez votre justificatif de domicile.";
  return errors;
}

/** Même compte (opérateur, numéro, titulaire, justificatif) — une resoumission identique ne
 *  doit ni rouvrir l'instruction d'un compte vérifié, ni repousser un dossier en attente en
 *  queue de file. */
export function isSamePayoutAccount(
  a: { operator: string; number: string; holder: string; addressProofDocId: string | null },
  b: { operator: string; number: string; holder: string; addressProofDocId: string | null },
): boolean {
  return (
    a.operator === b.operator &&
    a.number.trim() === b.number.trim() &&
    a.holder.trim() === b.holder.trim() &&
    a.addressProofDocId === b.addressProofDocId
  );
}
