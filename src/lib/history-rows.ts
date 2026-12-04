// Logique PURE de l'historique des soumissions (lots de preuves, validations, rejets,
// révisions) — extraite de src/components/mission-history-table.tsx le 2026-11-25 pour être
// testable sans JSX. Le composant la réexporte : les appelants n'ont rien à changer.
import type { Checkpoint } from "@/components/progress-checkpoints";

// Forme minimale exigée par ce module — les deux vues appelantes ont chacune leur propre type
// `Attachment` local, les deux satisfont structurellement celui-ci sans conversion. Les champs
// `appreciation*` (2026-09-05) portent l'avis du CLIENT sur cette preuve (null = en attente,
// "validee"/"rejetee") — servis par GET .../deliverable et GET .../jalons/[jalonId]/
// attachments, affichés par la vue prestataire dans l'aperçu "Voir" (ReadOnlyProofCategories)
// pour savoir quelle preuve fournir en remplacement. `mimeType` (2026-09-08, aperçu
// prestataire redessiné pour matcher la vue client) — sert uniquement le type MIME de la
// balise <source> d'une vidéo, optionnel, les deux GET le renvoient déjà.
export type HistoryAttachment = {
  id: string;
  category: string;
  note: string | null;
  fileName: string | null;
  createdAt: string;
  url: string | null;
  mimeType?: string | null;
  /** Taille réelle du fichier stocké (octets) — servie par les deux GET, affichée par les
   *  modales de soumission/appréciation. null pour les preuves texte-seules. */
  size?: number | null;
  appreciation?: string | null;
  rejectionReason?: string | null;
  rejectionMotif?: string | null;
  requestNewProof?: boolean;
  /** Révision (2026-11-25) : preuve rejetée que celle-ci corrige — null pour une preuve de
   *  soumission ordinaire. */
  replacesId?: string | null;
};


// Historique des rejets (GET .../rejections, voir ProgressRejection) — pendant de Checkpoint
// pour la trace des soumissions REJETÉES, plutôt que seulement le dernier motif encore affiché
// sur le jalon (rejectionReason, écrasé à chaque nouveau rejet).
export type Rejection = { id: string; jalonId: string | null; reason: string; rejectedByName: string; createdAt: string };

// Ligne du sous-tableau "Historique" — chaque LOT de preuves soumis (regroupé par soumission
// partielle, voir buildHistoryRows), chaque point d'étape confirmé par le client, ET chaque
// rejet forment une VERSION ("01-V1", "01-V1-val" ou "01-V1-rej", "01-V2"...) — l'événement qui
// clôt une soumission reprend son numéro, suffixé "-val" (validée) ou "-rej" (rejetée), pour
// que les deux se lisent comme une paire. La colonne `percentPartial` porte le taux de
// progression VALIDÉ PAR LE CLIENT attribuable à CETTE version (l'incrément qu'elle ajoute au
// cumul : 01-V1 validé 0→50 % → 50 %, 01-V2 validé 50→65 % → 15 %) — jamais le cumul complet,
// qui reste porté par la barre de progression de l'en-tête (AmountProgressBar) et le bandeau
// récapitulatif en pied. Un lot REJETÉ ou encore "Envoyée" (rien de validé) porte 0 —
// `firmBase` conserve, lui, le cumul consolidé au DÉBUT du lot pour la barre bicolore. Chaque
// lot reste sa propre ligne, distincte du lot corrigé qui la remplace. `kind` permet à chaque
// vue de filtrer QUEL sous-ensemble de versions
// afficher (signalé 2026-09-05) : la page prestataire ne liste que les SOUMISSIONS
// (kind === "preuve", "01-V1"...) pour ne justifier que ses propres versions, la vue client ne
// liste que ses propres VALIDATIONS (kind === "validation", "01-V1-val"...) — voir les appelants
// respectifs (deliverable/page.tsx et ValidationClientView.tsx).
export type HistoryRow = {
  id: string;
  version: string;
  kind: "preuve" | "validation" | "rejet";
  createdAt: string;
  by: string;
  proofsLabel: string;
  /** Taux de progression VALIDÉ PAR LE CLIENT attribuable à cette version, affiché dans la
   *  colonne "% partielle" : l'INCRÉMENT que la ligne ajoute au cumul validé (01-V1 validé
   *  0→50 % → 50 %, 01-V2 validé 50→65 % → 15 %). Ligne "rejet"/"Envoyée" ou re-validation
   *  sans progrès → 0. La somme des `percentPartial` des lignes = le cumul porté par la barre
   *  de l'en-tête (AmountProgressBar, via `totalPercent`/firmBase) — pas de doublon ici. */
  percentPartial: number;
  /** Niveau cumulé consolidé au DÉBUT du lot de soumission (lignes "preuve" uniquement, 0
   *  sinon) — alimente la barre bicolore (firmAndPartialPercent) : "ferme" = cumul AVANT le
   *  lot courant. */
  firmBase: number;
  /** Montant (XOF) correspondant à `percentPartial` — conservé pour cohérence, non affiché. */
  montantPartial: number;
  batchAttachments: HistoryAttachment[];
  /** Lignes "preuve" uniquement — statut du badge : "envoyee" (lot courant, rien décidé
   *  dessus), "validee" (client a confirmé un point d'étape à ou après ce lot) ou "rejetee"
   *  (client a rejeté CE lot précis — y compris s'il avait déjà été clôturé "validee" par un
   *  point d'étape puis rejeté SANS nouvelle soumission entre les deux : le rejet vise la
   *  dernière soumission, voir buildHistoryRows). Sans effet sur les lignes "validation"/
   *  "rejet" elles-mêmes, dont le badge est fixe (Confirmé / Rejeté). */
  outcome: "envoyee" | "validee" | "rejetee";
  /** Ligne "rejet" uniquement — motif saisi par le client. */
  reason: string | null;
};

export function buildHistoryRows(
  attachments: HistoryAttachment[],
  checkpoints: Checkpoint[],
  rejections: Rejection[],
  montant: number,
  jalonOrdre: number
): HistoryRow[] {
  // Régule la file d'attachments par LOT (soumission partielle) — un lot est "clos" par le
  // PROCHAIN événement (validation OU rejet) qui le suit chronologiquement ; ce qui reste après
  // le dernier événement forme automatiquement le lot courant, encore "Envoyée", tant que la
  // mission n'est pas à 100%. Le préfixe "01" reprend l'indice du jalon/mission affiché en tête
  // de carte (#01).
  const versionPrefix = String(jalonOrdre).padStart(2, "0");
  const sortedAttachments = [...attachments].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  type Event = { kind: "validation" | "rejet"; createdAt: string; by: string; percent?: number; reason?: string };
  const events: Event[] = [
    ...checkpoints.map((c): Event => ({ kind: "validation", createdAt: c.createdAt, by: c.validatedByName, percent: c.progress })),
    ...rejections.map((r): Event => ({ kind: "rejet", createdAt: r.createdAt, by: r.rejectedByName, reason: r.reason })),
  ].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

  const rows: HistoryRow[] = [];
  let cursor = 0;
  // Cumul courant (0-100) — le palier le plus récent CONFIRMÉ par le client. C'est aussi le
  // niveau de départ (`firmBase`) du lot de soumission en cours tant qu'aucune décision ne
  // l'a clos.
  let cumulative = 0;
  let submissionCounter = 0;
  // Révisions (2026-11-25) : un lot dont TOUTES les preuves corrigent des preuves rejetées
  // (replacesId) n'est pas une nouvelle soumission mais la révision de la dernière version —
  // « 01-V1-R1 », « 01-V1-R2 »… — numérotée sous cette version.
  let baseVersion: string | null = null;
  let revisionCounter = 0;

  // Pousse le lot courant (attachments entre le dernier événement et `boundaryTime`) comme une
  // ligne "preuve". `postLevel` = palier que la décision de clôture ATTEINT (pour une
  // validation) — l'incrément affiché en "% partielle" en dérive (postLevel − `cumulative`).
  // Le `firmBase` de la ligne = `cumulative` au moment de l'appel (donc AVANT la décision qui
  // clôt le lot). Renvoie false si aucun attachment n'a formé de lot (aucune nouvelle
  // soumission) — permet à l'appelant de détecter les re-confirmations sans progression.
  function flushBatch(boundaryTime: string | null, outcome: "validee" | "rejetee" | "envoyee", postLevel: number): boolean {
    const batch: HistoryAttachment[] = [];
    while (
      cursor < sortedAttachments.length &&
      (boundaryTime === null || new Date(sortedAttachments[cursor].createdAt).getTime() <= new Date(boundaryTime).getTime())
    ) {
      batch.push(sortedAttachments[cursor]);
      cursor++;
    }
    if (batch.length === 0) return false;
    const isRevision = baseVersion !== null && batch.every((a) => !!a.replacesId);
    let version: string;
    let id: string;
    if (isRevision) {
      revisionCounter += 1;
      version = `${baseVersion}-R${revisionCounter}`;
      id = `v${submissionCounter}-r${revisionCounter}`;
    } else {
      submissionCounter += 1;
      revisionCounter = 0;
      version = `${versionPrefix}-V${submissionCounter}`;
      baseVersion = version;
      id = `v${submissionCounter}`;
    }
    const last = batch[batch.length - 1];
    // Incrément validé par le client attribuable à CE lot : la validation qui le clôt fait
    // passer le cumul de `firmBase` (== cumulative ici, non encore avancé) à `postLevel`.
    // Un lot rejeté ou encore "Envoyée" n'ajoute rien (0).
    const partial = outcome === "validee" ? Math.max(0, postLevel - cumulative) : 0;
    rows.push({
      id,
      version,
      kind: "preuve",
      createdAt: last.createdAt,
      by: "Vous",
      proofsLabel: `${batch.length} preuve${batch.length > 1 ? "s" : ""}`,
      percentPartial: partial,
      montantPartial: Math.round((partial / 100) * montant),
      firmBase: cumulative,
      batchAttachments: batch,
      outcome,
      reason: null,
    });
    return true;
  }

  for (const e of events) {
    if (e.kind === "validation") {
      const before = cumulative;
      const hasNewBatch = flushBatch(e.createdAt, "validee", e.percent ?? before);
      cumulative = e.percent ?? before;
      // Pure re-confirmation (même palier, aucune nouvelle soumission entre-temps) : pas de
      // ligne "validation" — elle dupliquerait la version ("01-V1-val" en double) sans rien
      // apprendre de neuf. Les confirmations de palier DIFFÉRENT restent affichées.
      if (e.percent !== before || hasNewBatch) {
        // Incrément validé par CETTE confirmation (palier atteint − palier précédent).
        const increment = Math.max(0, cumulative - before);
        rows.push({
          id: `v${submissionCounter || 1}-val:${e.createdAt}`,
          version: `${versionPrefix}-V${submissionCounter || 1}-val`,
          kind: "validation",
          createdAt: e.createdAt,
          by: e.by,
          proofsLabel: "—",
          percentPartial: increment,
          montantPartial: Math.round((increment / 100) * montant),
          firmBase: 0,
          batchAttachments: [],
          outcome: "validee",
          reason: null,
        });
      }
    } else {
      // Rejet du lot courant. S'il clôt une NOUVELLE soumission (attachments soumis après le
      // dernier événement), ce lot passe "rejetee" et la ligne "preuve" le montre. Sinon le
      // rejet intervient SANS nouvelle soumission : le lot courant avait déjà été clôturé par
      // un point d'étape (le statut reste livrable_soumis) — le rejet vise pourtant bien CETTE
      // dernière soumission, celle qui a mis le jalon/mission en attente de validation. On
      // rebascule donc sa ligne "preuve" en "rejetee" (seule l'issue VISIBLE du lot change ;
      // le % de point d'étape reste acquis dans la barre/observed — un rejet ne défait pas une
      // validation antérieure). Signalé 2026-09-05 : après rejet, la ligne du lot affichait
      // encore "Validé" au lieu de "Rejeté" quand aucun nouveau lot n'était à clôturer.
      const closedNewBatch = flushBatch(e.createdAt, "rejetee", cumulative);
      if (!closedNewBatch) {
        const lastProofIdx = rows.map((r) => r.kind).lastIndexOf("preuve");
        const lastProof = lastProofIdx >= 0 ? rows[lastProofIdx] : null;
        if (lastProof && lastProof.outcome !== "rejetee") {
          rows[lastProofIdx] = { ...lastProof, outcome: "rejetee", percentPartial: 0 };
        }
      }
      // Un rejet ne change JAMAIS le cumul — `cumulative` reste tel quel, incrément validé 0.
      rows.push({
        id: `v${submissionCounter || 1}-rej:${e.createdAt}`,
        version: `${versionPrefix}-V${submissionCounter || 1}-rej`,
        kind: "rejet",
        createdAt: e.createdAt,
        by: e.by,
        proofsLabel: "—",
        percentPartial: 0,
        montantPartial: 0,
        firmBase: 0,
        batchAttachments: [],
        outcome: "rejetee",
        reason: e.reason ?? null,
      });
    }
  }
  flushBatch(null, "envoyee", cumulative); // lot courant, pas encore décidé

  return rows;
}

/** Aperçu en lecture seule d'une version déjà décidée (2026-11-25) : preuves CUMULÉES jusqu'à
 *  cette version. Version validée → les preuves validées ; version rejetée → les preuves
 *  validées ET rejetées (pour relire aussi ce qui a été refusé, et pourquoi). */
export function readOnlyProofs(cumulative: HistoryAttachment[], outcome: HistoryRow["outcome"]): HistoryAttachment[] {
  return cumulative.filter((a) => a.appreciation === "validee" || (outcome === "rejetee" && a.appreciation === "rejetee"));
}
