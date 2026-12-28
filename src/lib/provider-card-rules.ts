// Règles d'affichage de la carte prestataire (2026-12-28) — fichier PUR, lisible par le
// formulaire (composant client) comme par le serveur. Données : src/lib/provider-card.ts.

export const BIO_MAX_CHARS = 140;
/** Étiquettes affichées sur la carte ; les suivantes sont résumées par « +N ». */
export const CARD_MAX_SKILLS = 3;
/** Compétences transmises à la carte (étiquettes + vignettes des visuels par défaut). */
export const CARD_SKILLS_KEPT = 8;
export const AVAILABLE_WITHIN_DAYS = 3;
export const RESPONSE_TIME_MIN_REPLIES = 3;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Badge « Disponible » : connecté récemment et pas déclaré indisponible. */
export function isRecentlyAvailable(lastSeenAt: Date | null | undefined, availability: string | null | undefined, now = new Date()): boolean {
  if (!lastSeenAt || availability === "indisponible") return false;
  return now.getTime() - lastSeenAt.getTime() <= AVAILABLE_WITHIN_DAYS * DAY_MS;
}

/** « ~1 h », « ~5 h », « ~2 j » — médiane en minutes. */
export function responseTimeLabel(minutes: number | null | undefined): string | null {
  if (minutes == null || !Number.isFinite(minutes) || minutes < 0) return null;
  if (minutes < 90) return "~1 h";
  const hours = minutes / 60;
  if (hours < 24) return `~${Math.round(hours)} h`;
  return `~${Math.round(hours / 24)} j`;
}

