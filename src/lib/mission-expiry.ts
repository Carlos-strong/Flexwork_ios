import type { Prisma } from "@prisma/client";

// Annonce : période de candidature et places (2026-11-10).
//
// Règles :
//   - le client choisit une DURÉE de publication (PUBLICATION_DURATIONS) ; la date limite de
//     candidature est calculée à la publication EFFECTIVE (une mission retenue en brouillon
//     faute de KYC garde toute sa durée une fois publiée) ;
//   - cette date ferme l'annonce aux candidatures ; elle se ferme AUSSI dès que toutes les places
//     sont pourvues (2026-12-14, src/lib/annonce-close.ts), même avant la date limite. Le nombre
//     de candidatures reçues n'est pas plafonné ;
//   - le client retient jusqu'à `maxCandidatures` prestataires (le nombre RECHERCHÉ, 1 par
//     défaut) ; chacun obtient un engagement (src/lib/accept-proposal.ts) ;
//   - à l'échéance, l'annonce passe à `annonce_close` (closeExpiredAnnonces,
//     src/lib/scheduled-tasks.ts) : les candidatures non retenues sont refusées, SAUF celles
//     que le client a présélectionnées (« Shortlister ») — elles forment sa RÉSERVE. Dès
//     qu'un prestataire est retenu, toutes y entrent (src/lib/annonce-close.ts) ;
//   - réserve (2026-11-11) : pendant RESERVE_DAYS après la clôture, une place libérée par un
//     désistement (engagement `annulee`, src/lib/engagement-withdrawal.ts) peut être pourvue
//     par un candidat de la réserve, sans republier. Tant qu'une mission est en cours, l'échéance
//     glisse ; la réserve est libérée une fois le travail validé (releaseReserves, src/lib/scheduled-tasks.ts).
// Logique pure, sauf les critères Prisma exportés.

export const PUBLICATION_DURATIONS = [7, 14, 21, 30] as const;
export type PublicationDuration = (typeof PUBLICATION_DURATIONS)[number];
export const DEFAULT_PUBLICATION_DURATION: PublicationDuration = 14;

const DAY_MS = 86_400_000;

export function isPublicationDuration(v: unknown): v is PublicationDuration {
  return typeof v === "number" && (PUBLICATION_DURATIONS as readonly number[]).includes(v);
}

/** Date limite de candidature d'une annonce publiée à `publishedAt`. */
export function publicationExpiry(publishedAt: Date, days: number | null | undefined): Date {
  const d = isPublicationDuration(days) ? days : DEFAULT_PUBLICATION_DURATION;
  return new Date(publishedAt.getTime() + d * DAY_MS);
}

/** L'annonce reçoit-elle encore des candidatures ? */
export function isOpenForApplications(
  m: { status: string; dateExpiration: Date | string | null },
  now: Date = new Date(),
): boolean {
  if (m.status !== "publiee") return false;
  return !m.dateExpiration || new Date(m.dateExpiration).getTime() > now.getTime();
}

/** Critère Prisma : annonces ouvertes aux candidatures. */
export function openAnnonceWhere(now: Date = new Date()): Prisma.MissionWhereInput {
  return { status: "publiee", OR: [{ dateExpiration: null }, { dateExpiration: { gt: now } }] };
}

/** Nombre de prestataires recherchés (1 si le client n'a rien indiqué). */
export function placesRecherchees(m: { maxCandidatures: number | null }): number {
  return m.maxCandidatures && m.maxCandidatures > 0 ? m.maxCandidatures : 1;
}

/** « Candidatures jusqu'au 24 nov. · J-5 » — ou null sans date. */
export function applicationDeadlineLabel(dateExpiration: Date | string | null, now: Date = new Date()): string | null {
  if (!dateExpiration) return null;
  const d = new Date(dateExpiration);
  const days = Math.ceil((d.getTime() - now.getTime()) / DAY_MS);
  if (days <= 0) return "Candidatures closes";
  const date = d.toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
  const left = days === 1 ? "dernier jour" : `J-${days}`;
  return `Candidatures jusqu'au ${date} · ${left}`;
}

// ── Réserve (2026-11-11) ────────────────────────────────────────────────────────────────────

/** Durée de la réserve après la clôture de l'annonce. */
export const RESERVE_DAYS = 30;

/** Annonce close aux candidatures : échue (`annonce_close`) ou échue sans plus aucun
 *  prestataire retenu après une annulation pour défaut (`expiree_sans_attribution`, 2026-11-27). */
export function isClosedAnnonceStatus(status: string): boolean {
  return status === "annonce_close" || status === "expiree_sans_attribution";
}

type ReserveAnnonce = { status: string; dateExpiration: Date | string | null; reserveOpenUntil?: Date | string | null };

/**
 * Fin de la réserve d'une annonce close (null si l'annonce n'est pas close). La plus tardive de :
 *   - RESERVE_DAYS après la date limite de candidature ;
 *   - `reserveOpenUntil`, rouverte pour 7 jours par l'annulation pour défaut d'un engagement
 *     (src/lib/engagement-deadlines.ts) — elle ne raccourcit jamais une réserve en cours.
 */
export function reserveUntil(m: ReserveAnnonce): Date | null {
  if (!isClosedAnnonceStatus(m.status)) return null;
  const fromDeadline = m.dateExpiration ? new Date(new Date(m.dateExpiration).getTime() + RESERVE_DAYS * DAY_MS) : null;
  const reopened = m.reserveOpenUntil ? new Date(m.reserveOpenUntil) : null;
  if (!fromDeadline) return reopened;
  if (!reopened) return fromDeadline;
  return reopened.getTime() > fromDeadline.getTime() ? reopened : fromDeadline;
}

/** La réserve d'une annonce close est-elle encore mobilisable ? */
export function isReserveOpen(m: ReserveAnnonce, now: Date = new Date()): boolean {
  const until = reserveUntil(m);
  return !!until && until.getTime() > now.getTime();
}

/**
 * Engagements qui occupent une place : tous, sauf ceux annulés avant la signature complète
 * (`annulee`) et ceux dont le séquestre a été rendu au client (`remboursee`, 2026-12-29) — sans
 * quoi le client remboursé ne pouvait retenir personne d'autre sur son annonce.
 */
export const PLACE_TAKING_ENGAGEMENT = {
  status: { notIn: ["annulee", "remboursee"] },
} satisfies Prisma.MissionWhereInput;
