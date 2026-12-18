// Messages de l'écran /verify-otp (2026-11-09) — un par motif d'échec, chacun avec l'action
// qui débloque l'utilisateur. Le code vient de `authorize` (src/auth.ts, OtpSigninError) via
// signIn(...).code ; « network » et « server » sont produits par l'écran lui-même.

export type OtpScreenError =
  | "invalid_code"
  | "expired"
  | "too_many_attempts"
  | "no_pending_otp"
  | "account_not_found"
  | "account_inactive"
  | "invalid_request"
  | "network"
  | "server";

// Traductions (2026-12-18) : ce module ne porte plus de phrases, seulement le MOTIF et l'action
// qui débloque. L'écran affiche le texte dans la langue de l'utilisateur (catalogues
// src/i18n/messages, clés otp.errors.* et otp.resendResult.*).
export type OtpErrorView = {
  /** Motif à afficher : clé otp.errors.<code>. */
  code: OtpScreenError;
  /** Le renvoi d'un code est la seule issue : on le rend disponible tout de suite. */
  resendNow: boolean;
  /** Proposer « Créer un compte » (aucun compte pour cet identifiant, en connexion). */
  offerSignup: boolean;
};

const KNOWN = new Set<OtpScreenError>([
  "invalid_code",
  "expired",
  "too_many_attempts",
  "no_pending_otp",
  "account_not_found",
  "account_inactive",
  "invalid_request",
  "network",
  "server",
]);

/**
 * Traduit le résultat de signIn("otp") en motif d'écran. Auth.js renvoie `error` =
 * "CredentialsSignin" et `code` = notre motif pour un refus ; toute autre `error`
 * (ex. « Configuration ») est une panne serveur.
 */
export function otpScreenError(result: { error?: string | null; code?: string | null } | undefined | null): OtpScreenError {
  if (!result) return "server";
  if (result.error === "CredentialsSignin" && result.code && KNOWN.has(result.code as OtpScreenError)) {
    return result.code as OtpScreenError;
  }
  return result.error === "CredentialsSignin" ? "invalid_code" : "server";
}

const RESEND_NOW = new Set<OtpScreenError>(["expired", "too_many_attempts", "no_pending_otp"]);

export function otpErrorView(error: OtpScreenError, purpose: "login" | "signup"): OtpErrorView {
  return {
    code: error,
    resendNow: RESEND_NOW.has(error),
    offerSignup: error === "account_not_found" && purpose === "login",
  };
}

/** Issue du renvoi de code (bouton « Renvoyer par email ») : clé otp.resendResult.<key>. */
export type ResendKey = "sent" | "too_many_requests" | "account_not_found" | "account_inactive" | "network" | "failed";

export function resendMessage(outcome: { ok: true } | { ok: false; error?: string | null }): { key: ResendKey; ok: boolean } {
  if (outcome.ok) return { key: "sent", ok: true };
  switch (outcome.error) {
    case "too_many_requests":
    case "account_not_found":
    case "account_inactive":
    case "network":
      return { key: outcome.error, ok: false };
    default:
      return { key: "failed", ok: false };
  }
}
