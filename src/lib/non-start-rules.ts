// Signalement de non-démarrage (2026-12-29) — règles pures.
//
// Le prestataire a signé, les fonds sont déposés, personne ne vient. Le client le signale : les
// fonds sont gelés et le prestataire a un délai pour répondre. Trois réponses possibles :
//   - nouvelle_date : il propose une date, que le client accepte (une seule fois par contrat) ;
//   - desistement   : il reconnaît qu'il ne viendra pas. Les deux parties veulent la même chose, le
//                     contrat est résilié et le client remboursé sans attendre le support ;
//   - contestation  : il a démarré, ou un motif l'en a empêché. Le support examine.
//
// SEULE EXCEPTION à « la plateforme ne tranche jamais » (décision du 2026-12-29) : sur un
// non-démarrage, et là seulement, le support peut constater, résilier et rembourser sans l'accord
// du prestataire. Quatre conditions, toutes vérifiées par `establishBlocker` :
//   - le contrat signé le prévoit (`clauseNonDemarrage`, Article 8) ;
//   - le prestataire a eu son délai pour répondre, ou a déjà donné ses arguments ;
//   - aucun travail n'a été reconnu par le client ;
//   - rien n'a été versé ni n'est dû au prestataire.
// Sinon, il reste au support la proposition de résolution, soumise aux deux parties.
//
// Le constat ne sanctionne personne : ni score, ni suspension (étape suivante, avec un droit de
// contestation). Règle A12 : aucune donnée de pointage n'entre dans ce dossier.

export const NON_START_RESPONSES = ["nouvelle_date", "desistement", "contestation"] as const;
export type NonStartResponse = (typeof NON_START_RESPONSES)[number];

/** Une nouvelle date de démarrage ne peut pas repousser la mission indéfiniment. */
export const MAX_RESCHEDULE_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

export const NON_START_CLAUSE =
  "Non-démarrage : si le Prestataire n'a pas commencé la mission à l'échéance de démarrage affichée sur la plateforme, le Client peut le signaler. Les fonds séquestrés sont alors gelés et le Prestataire dispose, pour répondre et justifier sa situation, du délai indiqué dans le signalement, fixé selon l'urgence et la durée de la mission. Si le Prestataire reconnaît le non-démarrage, ou si celui-ci est constaté par le support de Jobkito après ce délai et l'examen de ses éventuelles explications, le présent contrat est résilié sans autre mise en demeure et les fonds séquestrés sont restitués au Client. Ce constat n'est possible que si aucun travail n'a été reconnu ni payé. Il ne prive aucune partie de son droit de saisir la juridiction compétente.";

export function hasNonStartClause(termsSnapshot: unknown): boolean {
  const t = termsSnapshot as { clauseNonDemarrage?: unknown } | null | undefined;
  return typeof t?.clauseNonDemarrage === "string" && t.clauseNonDemarrage.length > 0;
}

/** Le client peut-il signaler un non-démarrage ? */
export function canReportNonStart(
  m: { status: string; startDueAt: Date | null; startedAt: Date | null },
  secured: boolean,
  now: Date = new Date(),
): boolean {
  if (secured) return false;
  // Démarrage déclaré par le prestataire, que le client conteste avant sa confirmation tacite.
  if (m.startedAt) return m.status === "en_cours" || m.status === "fonds_sous_sequestre";
  return m.status === "fonds_sous_sequestre" && !!m.startDueAt && m.startDueAt.getTime() <= now.getTime();
}

type Report = { providerResponse: string | null; responseDueAt: Date | null; dateDeclinedAt: Date | null };

/** Le dossier attend-il le support ? */
export function awaitsSupport(r: Report, now: Date = new Date()): boolean {
  if (r.providerResponse === "contestation" || r.dateDeclinedAt) return true;
  return !!r.responseDueAt && r.responseDueAt.getTime() <= now.getTime();
}

export type EstablishBlocker = "no_clause" | "response_pending" | "work_recognised" | "funds_moved";

/** Ce qui empêche le support de constater le non-démarrage, ou null. */
export function establishBlocker(
  x: Report & { termsSnapshot: unknown; workRecognised: boolean; released: number; owed: number },
  now: Date = new Date(),
): EstablishBlocker | null {
  if (!hasNonStartClause(x.termsSnapshot)) return "no_clause";
  if (x.workRecognised) return "work_recognised";
  if (x.released > 0 || x.owed > 0) return "funds_moved";
  if (!awaitsSupport(x, now)) return "response_pending";
  return null;
}

export const ESTABLISH_BLOCKER_MESSAGE: Record<EstablishBlocker, string> = {
  no_clause: "Ce contrat a été signé avant la clause de non-démarrage : proposez une résolution aux deux parties.",
  response_pending: "Le prestataire est encore dans son délai de réponse, ou le client n'a pas répondu à la date proposée.",
  work_recognised: "Le client a déjà reconnu du travail : proposez une résolution aux deux parties.",
  funds_moved: "Une somme a été versée ou est due au prestataire : proposez une résolution aux deux parties.",
};

export function isValidNewStart(at: Date, now: Date = new Date()): boolean {
  const t = at.getTime();
  return Number.isFinite(t) && t > now.getTime() && t <= now.getTime() + MAX_RESCHEDULE_DAYS * DAY_MS;
}
