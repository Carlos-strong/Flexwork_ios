// Démarrage d'une mission financée (2026-12-29) — règles pures.
//
// Un contrat signé et financé ne garantit pas que le prestataire vienne. Trois repères, stockés
// sur la mission :
//   - startDueAt       : démarrage attendu avant cette date, posée quand les fonds arrivent ;
//   - startedAt        : le prestataire a démarré (bouton, pointage, preuve, avancement, relevé) ;
//   - startConfirmedAt : le client l'a confirmé, ou le prestataire a soumis une preuve (2026-12-31).
// Le démarrage est ACQUIS dès cette confirmation, la validation d'un premier travail, ou à
// défaut de réaction du client dans le délai `tacitHours`. La réserve de l'annonce, elle, reste
// mobilisable jusqu'à la fin de la mission (releaseReserves, src/lib/scheduled-tasks.ts).
//
// Un retard n'annule rien et ne pénalise personne ici : il prévient les deux parties.

export type StartConfig = { urgentHours: number; standardHours: number; longHours: number; tacitHours: number };

const HOUR_MS = 60 * 60 * 1000;
/** Une mission est « longue » à partir de cette durée (jours). */
export const LONG_MISSION_DAYS = 30;
/** Heure à laquelle commence la journée de la date de début (8 h UTC, 9 h au Bénin). */
const START_HOUR_UTC = 8;

export function startGraceHours(m: { urgent: boolean; delaiJours: number }, cfg: StartConfig): number {
  if (m.urgent) return cfg.urgentHours;
  return m.delaiJours >= LONG_MISSION_DAYS ? cfg.longHours : cfg.standardHours;
}

/** Échéance de démarrage : la tolérance court depuis la date convenue, jamais avant les fonds. */
export function startDueFrom(agreedStart: Date | null, fundedAt: Date, graceHours: number): Date {
  let from = fundedAt.getTime();
  if (agreedStart && !Number.isNaN(agreedStart.getTime())) {
    const day = Date.UTC(agreedStart.getUTCFullYear(), agreedStart.getUTCMonth(), agreedStart.getUTCDate(), START_HOUR_UTC);
    from = Math.max(from, day);
  }
  return new Date(from + graceHours * HOUR_MS);
}

export function tacitStartAt(startedAt: Date, cfg: StartConfig): Date {
  return new Date(startedAt.getTime() + cfg.tacitHours * HOUR_MS);
}

type StartState = {
  status: string;
  observedProgress: number;
  startDueAt: Date | null;
  startedAt: Date | null;
  startConfirmedAt: Date | null;
  contract: { jalons: { status: string; observedProgress: number }[] } | null;
};

/** Le démarrage est-il acquis ? */
export function isStartSecured(m: StartState, cfg: StartConfig, now: Date = new Date()): boolean {
  if (m.startConfirmedAt || m.status === "validee" || m.status === "cloturee") return true;
  // Le client a constaté du travail : c'est une confirmation.
  if (m.observedProgress > 0) return true;
  if (m.contract?.jalons.some((j) => j.observedProgress > 0 || j.status === "valide" || j.status === "libere")) return true;
  // Un litige ouvert suspend la confirmation tacite.
  if (m.status === "mediation_ouverte") return false;
  if (m.startedAt) return tacitStartAt(m.startedAt, cfg).getTime() <= now.getTime();
  // Mission démarrée avant cette règle : aucune échéance n'a été posée, on ne la remet pas en doute.
  return !m.startDueAt && (m.status === "en_cours" || m.status === "livrable_soumis");
}
