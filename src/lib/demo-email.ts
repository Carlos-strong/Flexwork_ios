// Domaine d'e-mail réservé aux comptes de démonstration (2026-12-28, src/lib/demo-accounts.ts).
// Fichier PUR : l'envoi d'e-mails le lit sans dépendre de la base.

export const DEMO_EMAIL_DOMAIN = "demo.jobkito.local";

export function isDemoEmail(email: string): boolean {
  return email.toLowerCase().endsWith(`@${DEMO_EMAIL_DOMAIN}`);
}
