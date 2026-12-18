import crypto from "node:crypto";

// Inscription en attente de vérification (2026-12-18).
//
// Le compte est créé AVANT la saisie du code. Une adresse mal tapée le laissait donc coincé :
// le code partait vers une boîte inexistante, et réessayer répondait « compte déjà existant »
// (le téléphone était pris). Ce jeton, posé dans un cookie httpOnly par /api/auth/signup,
// permet à CE navigateur — et à lui seul — de corriger l'adresse d'un compte pas encore
// vérifié, pendant 30 minutes. Sans lui, n'importe qui connaissant une adresse pourrait
// détourner l'inscription d'un autre vers sa propre boîte.

export const SIGNUP_PENDING_COOKIE = "signup_pending";
export const SIGNUP_PENDING_TTL_S = 30 * 60;

function key(): Buffer {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET manquant");
  // Clé dérivée : le jeton ne peut pas servir ailleurs que pour cet usage.
  return crypto.createHash("sha256").update(`signup-pending:${secret}`).digest();
}

function mac(payload: string): string {
  return crypto.createHmac("sha256", key()).update(payload).digest("base64url");
}

export function signPendingSignup(userId: string, now = Date.now()): string {
  const payload = `${userId}.${Math.floor(now / 1000) + SIGNUP_PENDING_TTL_S}`;
  return `${payload}.${mac(payload)}`;
}

/** Identifiant du compte en attente, ou `null` si le jeton est absent, altéré ou expiré. */
export function readPendingSignup(token: string | null | undefined, now = Date.now()): string | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [userId, exp, signature] = parts;
  let expected: Buffer;
  try {
    expected = Buffer.from(mac(`${userId}.${exp}`));
  } catch {
    return null; // pas de secret : aucune correction possible, jamais d'erreur serveur
  }
  const given = Buffer.from(signature);
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
  if (!/^\d+$/.test(exp) || Number(exp) * 1000 < now) return null;
  return userId;
}

export const SIGNUP_PENDING_COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  // Lu seulement par la route de correction d'adresse.
  path: "/api/auth/signup",
  maxAge: SIGNUP_PENDING_TTL_S,
};
