// Statut d'une version de preuves (Soumission côté prestataire / Validation côté client) —
// logique PURE extraite de src/components/mission-history-table.tsx (2026-11-29) pour être testée
// (src/lib/history-row-status.test.ts). Le composant la ré-exporte.

import type { HistoryRow } from "@/lib/history-rows";

// ── Règle de synchronisation prestataire/client (définitive, 2026-09-07) ───────────────────
// Les DEUX tableaux (Soumission côté prestataire /deliverable, Validation côté client
// /missions/[id]) affichent désormais les MÊMES lignes — un même lot de preuves ("01-V1"…,
// kind "preuve" de buildHistoryRows) — avec un Type fixe par vue ("Soumission"/"Validation")
// et un Statut dérivé de l'état RÉEL du jalon/de la mission (`currentStatus`, uniquement
// pertinent pour la ligne COURANTE — les lots déjà clos gardent un statut figé par leur
// `outcome`) :
//
//   Action du prestataire/client        Soumission (prestataire)   Validation (client)
//   Commence une soumission             En cours                   En attente
//   Soumet les preuves                  Envoyé                     En attente
//   Client ouvre la validation          Envoyé                     En cours
//   Client valide (libération transmise) Validé                    Confirmé
//   Client valide (PSP a confirmé)      Terminé                    Confirmé
//   Client rejette                      Révision                   Rejeté
//   Prestataire corrige et resoumet     En cours (nouvelle version) En attente (nouvelle version)
//
// `currentStatus` est un état normalisé commun jalon/mission (voir normalizeSubmissionStatus)
// — "draft" (pas encore soumis ce tour, ou tour rejeté en attente de resoumission),
// "submitted" (livrable_soumis), "validated" (jalon `valide` — RELEASE transmis, ou point
// d'étape partiel confirmé sans validation finale) ou "released" (jalon `libere`/mission
// `cloturee` — PSP a confirmé le paiement). `reviewOpenedAt` (Jalon/Mission, posé par
// POST .../review-open) distingue "En attente" de "En cours" côté client tant que le statut
// reste "submitted" — seul état où cette nuance existe (voir POST .../submit qui le remet à
// null à chaque nouveau tour).
export type SubmissionStatus = "draft" | "submitted" | "validated" | "released";

export function normalizeJalonSubmissionStatus(status: string): SubmissionStatus {
  if (status === "livrable_soumis") return "submitted";
  if (status === "valide") return "validated";
  if (status === "libere") return "released";
  return "draft"; // en_attente | fonds_sous_sequestre | rejete
}

export function normalizeMissionSubmissionStatus(status: string): SubmissionStatus {
  if (status === "livrable_soumis") return "submitted";
  if (status === "validee") return "validated"; // rarement atteint (RELEASE confirmé directement en `cloturee`)
  if (status === "cloturee") return "released";
  return "draft"; // brouillon | publiee | ... | fonds_sous_sequestre | en_cours
}

export const OPEN_BADGE = "bg-[#ede9fe] text-[#6d28d9]";
const SENT_BADGE = "bg-[#DBEAFE] text-[#1D4ED8] border border-[#BFDBFE]";
const SUCCESS_BADGE = "bg-[#E7F7EF] text-[#047857] border border-[#BBF7D0]";
const DANGER_BADGE = "bg-[#FEECEB] text-[#B42318] border border-[#FECACA]";

/** Type + Statut + couleur d'une ligne "preuve", pour UNE vue (prestataire/client) — seule
 *  source de vérité pour les deux tableaux (voir la règle de synchronisation ci-dessus). Les
 *  lignes "validation"/"rejet" (kind) ne sont plus affichées séparément : leur seul rôle
 *  restant est de faire évoluer `outcome`/`firmBase` du lot "preuve" qu'elles closent (voir
 *  buildHistoryRows) — chaque tableau ne montre que les tours de SOUMISSION, correspondance
 *  ligne à ligne entre les deux vues. */
export function getRowTypeStatus(
  row: HistoryRow,
  isLast: boolean,
  view: "prestataire" | "client",
  currentStatus: SubmissionStatus,
  reviewOpenedAt: string | null
): { typeLabel: string; statutLabel: string; badgeClass: string } {
  const typeLabel = view === "prestataire" ? "Soumission" : "Validation";

  // Lot déjà clos (rejeté, ou validé par un tour ultérieur qui a suivi) : statut figé, peu
  // importe l'état courant du jalon/de la mission — seule la ligne COURANTE (isLast) reflète
  // `currentStatus`.
  if (row.outcome === "rejetee") {
    return view === "prestataire"
      ? { typeLabel, statutLabel: "Révision", badgeClass: DANGER_BADGE }
      : { typeLabel, statutLabel: "Rejeté", badgeClass: DANGER_BADGE };
  }
  if (!isLast || row.outcome === "validee") {
    // Validé (transitoire, libération en cours) devient Terminé une fois le PSP confirmé —
    // uniquement pertinent pour la ligne courante, un lot déjà remplacé par un tour suivant
    // reste simplement "Validé" dans son propre historique.
    const released = isLast && currentStatus === "released";
    return view === "prestataire"
      ? { typeLabel, statutLabel: released ? "Terminé" : "Validé", badgeClass: SUCCESS_BADGE }
      : { typeLabel, statutLabel: "Confirmé", badgeClass: SUCCESS_BADGE };
  }

  // Ligne courante, rien encore décidé sur ce lot ("envoyee") : dépend de l'état réel.
  if (currentStatus === "submitted") {
    return view === "prestataire"
      ? { typeLabel, statutLabel: "Envoyé", badgeClass: SENT_BADGE }
      : { typeLabel, statutLabel: reviewOpenedAt ? "En cours" : "En attente", badgeClass: OPEN_BADGE };
  }
  // "draft" : preuves DÉPOSÉES mais pas encore soumises (2026-11-29). Le prestataire doit les
  // soumettre ; le client n'a rien à apprécier — le serveur refuserait (409
  // `no_deliverable_submitted`). Avant, le client lisait « En attente » + « À apprécier ».
  return view === "prestataire"
    ? { typeLabel, statutLabel: "Brouillon", badgeClass: OPEN_BADGE }
    : { typeLabel, statutLabel: "En préparation", badgeClass: OPEN_BADGE };
}
