// Accepter le devis RETIENT le prestataire (2026-12-30) : le bouton d'acceptation, dans le détail de
// l'offre, est la seule confirmation du choix — il n'y a plus de bouton « Choisir » dans la liste.
import { isFavorite } from "@/lib/reserve-rules";

const OPEN = ["envoyee", "preselectionnee", "en_negociation"];

export type ChoiceContext = {
  /** Annonce publiée : candidatures ouvertes. */
  missionOpen: boolean;
  /** Annonce close dont la réserve peut encore être mobilisée. */
  reserveOpen: boolean;
  placesLeft: number;
  isQuote: boolean;
};

type Candidate = Parameters<typeof isFavorite>[0] & {
  status: string;
  revisionRequestedAt?: string | null;
  devisData?: unknown;
};

/** Pourquoi cette offre ne peut pas être acceptée maintenant, ou null si elle peut l'être. */
export function acceptBlockedReason(p: Candidate, c: ChoiceContext): string | null {
  if (p.status === "refusee") return "Candidature refusée.";
  if (p.revisionRequestedAt) return "Révision demandée : en attente de la nouvelle version du prestataire.";
  if (c.placesLeft <= 0) return "Toutes les places sont pourvues.";
  const inReserve = c.reserveOpen && isFavorite(p);
  if (!inReserve && !(c.missionOpen && OPEN.includes(p.status))) {
    return c.missionOpen ? "Cette candidature n'est plus ouverte." : "Annonce close : seuls les candidats en réserve peuvent encore être retenus.";
  }
  if (c.isQuote && !p.devisData) return "Aucun devis soumis pour le moment.";
  if (c.isQuote && p.status !== "en_negociation" && !inReserve) return "Le devis doit être en négociation pour être accepté.";
  return null;
}

/** Ce que l'acceptation déclenche, dit au client avant qu'il clique. */
export function acceptConsequence(placesLeft: number, otherCandidates: number): string {
  if (otherCandidates === 0) return "Accepter retient ce prestataire et génère son contrat.";
  if (placesLeft <= 1) {
    return "Accepter retient ce prestataire et génère son contrat. L'annonce se ferme : les autres candidats sont refusés, sauf vos favoris, gardés en réserve.";
  }
  const left = placesLeft - 1;
  return `Accepter retient ce prestataire et génère son contrat. Il vous restera ${left} place${left > 1 ? "s" : ""} à pourvoir.`;
}

/** Page d'une annonce CLOSE : elle n'a ni contrat ni livrable, tout se passe sur ses engagements. */
export function closedAnnonceHref(annonceId: string, engagements: { id: string }[]): string {
  if (engagements.length === 1) return `/missions/${engagements[0].id}`;
  return engagements.length > 1 ? `/missions/${annonceId}/suivi` : `/missions/${annonceId}/proposals`;
}
