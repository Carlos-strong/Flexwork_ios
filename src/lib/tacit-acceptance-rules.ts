// Règles PURES de l'acceptation tacite (2026-11-27) — sans dépendance serveur, pour que l'écran
// de revue du client affiche exactement la date que le balayage applique
// (src/lib/tacit-acceptance.ts, qui les ré-exporte).

export function tacitAcceptanceDeadline(submittedAt: Date, acceptanceDeadlineDays: number): Date {
  return new Date(submittedAt.getTime() + acceptanceDeadlineDays * 24 * 60 * 60 * 1000);
}

/**
 * Le délai est-il écoulé ?
 *
 * Un `acceptanceDeadlineDays` nul ou négatif DÉSACTIVE la règle au lieu de la déclencher
 * immédiatement. C'est le sens le moins dangereux de la seule valeur ambiguë : un contrat mal
 * renseigné doit laisser la main au client, jamais payer sans délai. La borne est stricte
 * (`>`), pour qu'une acceptation ne survienne pas dans la milliseconde même de l'échéance.
 */
export function isTacitlyAccepted(
  submittedAt: Date | null,
  acceptanceDeadlineDays: number,
  now: Date = new Date()
): boolean {
  if (!submittedAt) return false;
  if (!Number.isFinite(acceptanceDeadlineDays) || acceptanceDeadlineDays <= 0) return false;
  return now.getTime() > tacitAcceptanceDeadline(submittedAt, acceptanceDeadlineDays).getTime();
}

/**
 * Date de libération automatique à annoncer au client, ou null si la règle ne s'applique pas
 * (pas encore soumis, délai désactivé). Même calcul que le balayage.
 */
export function tacitReleaseDate(submittedAt: Date | string | null | undefined, acceptanceDeadlineDays: number | null | undefined): Date | null {
  if (!submittedAt || !acceptanceDeadlineDays || !Number.isFinite(acceptanceDeadlineDays) || acceptanceDeadlineDays <= 0) return null;
  return tacitAcceptanceDeadline(new Date(submittedAt), acceptanceDeadlineDays);
}
