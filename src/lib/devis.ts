import type { ProposalStatus } from "@prisma/client";

// Logique pure de la négociation de devis BTP (missions budgetType = "QUOTE").
// Calculs et constantes partagés, testables une seule fois, réutilisés par
// POST /api/missions/[id]/devis, POST /api/missions/[id]/proposals/[id]/devis/validate
// et le cron d'expiration — même approche que src/lib/jalons.ts (montants Float dans la
// devise de la mission, jamais de centimes).

export type DevisLineItemInput = {
  description: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  // Échéance indicative de CE jalon (texte libre, ex. "15/09/2026" ou "Semaine 3") — purement
  // informatif, ne participe à aucun calcul ni à aucune contrainte de planification réelle.
  echeance?: string;
};

export type DevisLineItem = DevisLineItemInput & { total: number };

export type DevisData = {
  lineItems: DevisLineItem[];
  // Rubrique séparée des jalons (matériaux/prestations) : un devis BTP distingue
  // classiquement le coût des matériaux/fournitures de la main d'œuvre appliquée dessus —
  // les deux s'additionnent avant TVA, mais ne se mélangent pas dans les jalons ci-dessus
  // pour rester lisibles séparément (US demandée : rubrique "Main d'œuvre" dédiée).
  laborCost: number;
  totalHT: number;
  tva: number;
  totalTTC: number;
  tvaRate: number;
  delay: string;
  notes: string;
  // Modèle de paiement proposé par le prestataire (2026-10-01) — clé du catalogue
  // src/lib/financing-modes.ts : F2 (fixe) ou un mode à jalons (J1, J3, J4, S1). C'est le
  // devis qui le fixe, et le client qui l'accepte avec lui. Absent sur les devis antérieurs :
  // le contrat retombe alors sur Mission.financingModeKey (voir effectiveFinancingModeKey).
  financingModeKey?: string;
  // Candidature PAR JALONS sur une mission à prix fixe (2026-12-28) : le prestataire a défini
  // lui-même ses jalons (une ligne = une tâche = un jalon). Sans ce marqueur, la ligne d'une
  // candidature à prix fixe n'est qu'une ligne synthétique, jamais un découpage.
  jalonsProposes?: boolean;
};

/**
 * Devis qui DÉCOUPE le contrat en jalons : celui d'une mission en mode devis, ou les jalons
 * définis par le prestataire dans sa candidature (`jalonsProposes`). Toute autre ligne de
 * candidature à prix fixe est synthétique — le client saisit alors les jalons au contrat.
 */
export function splittingDevis(budgetType: string | null | undefined, devisData: unknown): DevisData | null {
  const devis = (devisData as DevisData | null) ?? null;
  if (!devis) return null;
  return budgetType === "QUOTE" || devis.jalonsProposes === true ? devis : null;
}

// Une proposition dans l'un de ces statuts empêche toute nouvelle négociation de devis
// ailleurs (exclusivité d'une candidature active par prestataire).
export const ACTIVE_NEGOCIATION_STATUSES: ProposalStatus[] = [
  "en_negociation",
  "devis_valide",
  "acceptee",
];

// …MAIS seulement tant que la mission correspondante est en cours. Une proposition retenue
// reste `devis_valide`/`acceptee` pour toujours — aucune route ne l'en fait sortir, et la
// clôture (src/lib/psp-webhook.ts) ne touche jamais la proposition. Sans cette seconde
// condition, l'exclusivité n'était donc JAMAIS levée : un prestataire ayant mené une mission
// à son terme se retrouvait définitivement interdit de candidater ailleurs.
//
// La mission, elle, porte un état terminal fiable — c'est donc elle qu'on interroge, plutôt
// que de réécrire après coup un statut de proposition dont la valeur historique (« cette
// candidature a été retenue ») doit rester vraie. `validee` y figure au même titre que
// `cloturee` : tous les jalons sont payés, seule la retenue de garantie est encore en vol
// (mode J4), et le prestataire n'a plus rien à y faire. `remboursee` aussi (2026-12-29) : le
// séquestre est rendu au client, l'engagement est fini — sans elle, le prestataire restait bloqué.
export const EXCLUSIVITY_RELEASING_MISSION_STATUSES = ["cloturee", "validee", "remboursee"] as const;

// Une proposition dans l'un de ces statuts ne peut plus recevoir de devis.
export const CLOSED_PROPOSAL_STATUSES: ProposalStatus[] = [
  "acceptee",
  "refusee",
  "annulee_definitive",
  "devis_valide",
];

// ── Rounds de révision (2026-12-19) ─────────────────────────────────────────────────────────
// `Mission.maxRevisionRounds` compte les RÉVISIONS que le client peut demander, pas les
// soumissions : le devis initial est le round 1, chaque révision ajoute un round. Avec 3 rounds
// de révision, le prestataire soumet donc au plus 4 versions (rounds 1 à 4). Auparavant le devis
// initial consommait l'un des rounds : « 3 rounds » ne laissait que 2 révisions.
export function revisionsUsed(roundActuel: number): number {
  return Math.max(0, roundActuel - 1);
}

export function revisionsLeft(roundActuel: number, maxRevisionRounds: number): number {
  return Math.max(0, maxRevisionRounds - revisionsUsed(roundActuel));
}

export function revisionsExhausted(roundActuel: number, maxRevisionRounds: number): boolean {
  return revisionsLeft(roundActuel, maxRevisionRounds) === 0;
}

// La toute première soumission d'un devis est toujours permise (ce n'est pas une révision).
// Une fois un devis déjà présent, le prestataire ne peut en resoumettre un nouveau round que
// si le client a explicitement demandé une révision — POST .../devis/request-revision. Sans
// ça, la carte "Réviser le devis" restait visible en permanence côté prestataire, qui pouvait
// resoumettre à volonté sans qu'aucune demande du client ne l'ait jamais motivé.
export function canProviderReviseDevis(input: { hasDevis: boolean; revisionRequested: boolean }): boolean {
  return !input.hasDevis || input.revisionRequested;
}

// Une seule candidature par prestataire et par mission (2026-11-10). La base l'impose déjà
// (@@unique([missionId, providerId])), mais l'envoi faisait un `upsert` : un second envoi
// ÉCRASAIT la candidature au lieu d'être refusé, dès qu'il échappait à canProviderReviseDevis
// — candidature antérieure aux rounds (sans `devisData`), ou deux envois simultanés qui
// voyaient chacun « aucune candidature ». Seul cas où le prestataire renvoie quelque chose
// sur une mission où il a déjà candidaté : une RÉVISION demandée par le client.
export type ReapplicationCheck =
  | { ok: true; kind: "first" | "revision"; round: number }
  | { ok: false; error: "already_applied" | "proposal_closed" | "max_revisions_reached" };

export function checkReapplication(
  existing: { status: ProposalStatus; roundActuel: number; revisionRequestedAt: Date | null } | null,
  maxRevisionRounds: number,
  closedError: "already_applied" | "proposal_closed" = "already_applied",
): ReapplicationCheck {
  if (!existing) return { ok: true, kind: "first", round: 1 };
  if (CLOSED_PROPOSAL_STATUSES.includes(existing.status)) return { ok: false, error: closedError };
  if (revisionsExhausted(existing.roundActuel, maxRevisionRounds)) return { ok: false, error: "max_revisions_reached" };
  if (!existing.revisionRequestedAt) return { ok: false, error: "already_applied" };
  return { ok: true, kind: "revision", round: existing.roundActuel + 1 };
}

// Statuts "ouverts" — une négociation existe et peut encore bouger (révision, rejet,
// acceptation). "envoyee" y figure pour la négociation prix fixe/taux (src/app/api/missions/
// [id]/proposals/route.ts) : sa toute première soumission reste "envoyee" (accord immédiat
// possible sans passer par une négociation, comme avant), mais le client doit pouvoir
// demander une révision ou rejeter dès ce premier round, pas seulement à partir du round 2 —
// sinon aucune négociation ne peut jamais démarrer. Sans effet sur le mode devis (QUOTE) :
// sa première soumission (POST /api/missions/[id]/devis) passe toujours directement par
// "en_negociation", jamais par "envoyee" avec un devisData renseigné.
//
// "preselectionnee" (2026-11-11) : une candidature présélectionnée (« Shortlister ») reste une
// négociation ouverte — le client doit pouvoir encore la refuser ou demander une révision.
const OPEN_NEGOTIATION_STATUSES: ProposalStatus[] = ["envoyee", "preselectionnee", "en_negociation"];

// Présélection (« Shortlister », 2026-11-11) — bascule envoyee ⇄ preselectionnee, rien d'autre.
// Une candidature en négociation (révision en cours, ou tout devis en mode QUOTE) garde son statut
// pour que la négociation continue : seul `reserveRank` la marque favorite (2026-12-29,
// src/lib/reserve-rules.ts). Statut cible renvoyé, ou null si la bascule est refusée.
export function shortlistTarget(status: ProposalStatus, shortlisted: boolean): ProposalStatus | null {
  if (status === "en_negociation") return "en_negociation";
  if (shortlisted && status === "envoyee") return "preselectionnee";
  if (!shortlisted && status === "preselectionnee") return "envoyee";
  return null;
}

// Le client ne peut demander une révision que s'il y a déjà un devis/prix à réviser, la
// négociation est toujours ouverte, il n'y a pas déjà une demande en attente (une nouvelle
// demande n'est possible qu'une fois que le prestataire a répondu à la précédente) et il reste
// des rounds de révision (2026-12-19). Sans ce dernier contrôle, le client pouvait demander une
// révision au dernier round, à laquelle le prestataire ne pouvait plus répondre
// (checkReapplication → max_revisions_reached) : la négociation restait bloquée.
export function canClientRequestRevision(input: {
  hasDevis: boolean;
  status: ProposalStatus;
  revisionAlreadyRequested: boolean;
  roundActuel: number;
  maxRevisionRounds: number;
}): boolean {
  return (
    input.hasDevis &&
    OPEN_NEGOTIATION_STATUSES.includes(input.status) &&
    !input.revisionAlreadyRequested &&
    !revisionsExhausted(input.roundActuel, input.maxRevisionRounds)
  );
}

// Révision demandée et pas encore livrée : le client attend la nouvelle version (2026-12-19).
// Il ne peut ni valider/accepter le devis en cours (il va être remplacé), ni en demander une
// autre. La garde qui fait foi est dans retainProposal (src/lib/accept-proposal.ts).
export function isAwaitingRevision(input: { status: ProposalStatus; revisionRequestedAt: Date | string | null | undefined }): boolean {
  return !!input.revisionRequestedAt && OPEN_NEGOTIATION_STATUSES.includes(input.status);
}

// Le client ne peut rejeter explicitement un devis/prix que pendant une négociation ouverte —
// une fois validé, accepté, refusé ou annulé, il n'y a plus rien à rejeter.
//
// Pas de changement de prestataire en cours de négociation (2026-12-19) : une fois la
// négociation engagée (`en_negociation`), le client ne peut plus écarter ce prestataire tant que
// rien n'est conclu et que les rounds de révision ne sont pas épuisés. Il négocie jusqu'au bout
// (révisions) ; une fois les rounds épuisés, il peut retenir le devis ou le rejeter.
export function canClientRejectDevis(input: { status: ProposalStatus; roundActuel: number; maxRevisionRounds: number }): boolean {
  if (!OPEN_NEGOTIATION_STATUSES.includes(input.status)) return false;
  if (input.status === "en_negociation" && !revisionsExhausted(input.roundActuel, input.maxRevisionRounds)) return false;
  return true;
}

// ── Arrondi monétaire : à l'UNITÉ, jamais au centime (2026-09-14) ──────────────────────────
// Le XOF n'a pas de sous-unité en circulation, et le PSP Mobile Money refuse une instruction
// décimale. Un devis qui produisait des centimes engendrait donc un prix de contrat décimal,
// puis des jalons décimaux (distributeExact), puis des instructions PSP impossibles à exécuter.
//
// C'est ici que la correction devait se faire, et nulle part ailleurs : le prix du contrat EST
// le totalTTC du devis, donc aucun découpage en aval ne peut être entier si la source ne l'est
// pas. `src/lib/jalons.ts` arrondissait déjà à l'unité de son côté (progressiveReleaseTarget,
// retentionAmount) — les deux conventions se rencontraient au milieu de la chaîne de paiement,
// et l'écart était exactement le résidu qu'aucune instruction ne venait chercher.
//
// Arrondi au plus proche (et non tronqué) : sur un devis, tronquer systématiquement à la baisse
// ferait perdre au prestataire jusqu'à un franc par ligne, toujours dans le même sens.
export function roundAmount(value: number): number {
  return Math.round(value);
}

// Principe de calcul : Total HT = sous-total des jalons (Σ quantité × prix unitaire) +
// Main d'œuvre (rubrique forfaitaire saisie séparément). La TVA et le Total TTC s'appliquent
// ensuite sur ce Total HT déjà enrichi de la main d'œuvre — pas sur les seuls jalons — pour
// qu'un devis reste cohérent avec sa présentation (rien n'est tacitement exonéré de TVA).
export function computeDevisData(
  lineItems: DevisLineItemInput[],
  delay: string,
  notes: string,
  tvaRate: number,
  laborCost = 0,
  financingModeKey?: string
): DevisData {
  const items: DevisLineItem[] = lineItems.map((item) => ({
    ...item,
    total: roundAmount(item.quantity * item.unitPrice),
  }));
  const itemsSubtotal = items.reduce((sum, item) => sum + item.total, 0);
  const totalHT = roundAmount(itemsSubtotal + laborCost);
  const tva = roundAmount(totalHT * (tvaRate / 100));
  const totalTTC = roundAmount(totalHT + tva);
  return {
    lineItems: items,
    laborCost: roundAmount(laborCost),
    totalHT,
    tva,
    totalTTC,
    tvaRate,
    delay,
    notes,
    ...(financingModeKey ? { financingModeKey } : {}),
  };
}
