// « Terminé » — règle UNIQUE d'affichage (2026-11-28).
//
// Le bandeau des pages livrable (prestataire) et validation (client) affiche « Terminé » dès
// que le travail est validé à 100 %, même si le versement n'est pas encore parti (le statut
// brut reste alors `livrable_soumis`). Les autres écrans — fiche mission, suivi des
// candidatures — lisaient le statut brut : la même mission y apparaissait « Livrable soumis ».
// Cette règle est désormais partagée. Logique pure, sans Prisma : utilisable à l'écran comme
// côté serveur (le calcul en base est dans mission-completion-query.ts).
//
// Elle ne décrit QUE l'avancement du travail. Les étapes de paiement (versement en cours,
// effectué) restent dérivées des ordres PSP (provider-summary, payoutOf) : « Terminé » ne dit
// pas que le prestataire est payé.

export type CompletionInput = {
  status: string;
  /** Constat du client, contrat sans jalon (Mission.observedProgress). */
  observedProgress: number;
  /** Points d'étape confirmés (ProgressCheckpoint) : jalonId null = mission entière. */
  checkpoints: { jalonId: string | null; progress: number }[];
  /** Jalons du contrat, vide pour un contrat sans jalon. */
  jalons: { id: string; observedProgress: number }[];
};

// Un litige ouvert, une annulation ou un remboursement priment : afficher « Terminé » y serait
// un contresens. Avant le séquestre, aucun travail n'a pu être validé.
const COMPLETABLE_STATUSES = ["fonds_sous_sequestre", "en_cours", "livrable_soumis", "validee"] as const;

function scopeDone(observed: number, checkpoints: { progress: number }[]): boolean {
  return observed >= 100 || checkpoints.some((c) => c.progress >= 100);
}

/** Travail validé à 100 % : la mission entière, ou chacun de ses jalons. */
export function isWorkFullyValidated(m: CompletionInput): boolean {
  if (m.status === "cloturee") return true;
  if (!(COMPLETABLE_STATUSES as readonly string[]).includes(m.status)) return false;
  if (m.jalons.length === 0) {
    return scopeDone(m.observedProgress, m.checkpoints.filter((c) => c.jalonId === null));
  }
  return m.jalons.every((j) => scopeDone(j.observedProgress, m.checkpoints.filter((c) => c.jalonId === j.id)));
}

/** Style du badge « Terminé », identique sur toutes les vues (vert). */
export const COMPLETED_BADGE = { bg: "bg-emerald-50", text: "text-emerald-700", dot: "bg-emerald-500", label: "Terminé" } as const;

// « Terminée » ≠ « Clôturée » (2026-11-29). Tant que le prestataire n'est pas CRÉDITÉ —
// versement confirmé par le PSP, seul évènement qui pose `cloturee` (src/lib/psp-webhook.ts) —
// la mission n'est jamais annoncée clôturée : elle est TERMINÉE (travail validé à 100 %),
// versement en cours ou retenue de garantie en attente. « Clôturée » est réservé au statut
// `cloturee`, après quoi la mission rejoint les Archives (src/lib/mission-archive.ts).

/** Badge « Clôturée » : prestataire crédité, mission définitivement close. */
export const CLOSED_BADGE = { bg: "bg-[#191224]", text: "text-white", dot: "bg-white", label: "Clôturée" } as const;

/** Badge de fin : « Clôturée » si le prestataire est crédité, sinon « Terminé ». */
export function completionBadge(missionStatus: string | null | undefined) {
  return missionStatus === "cloturee" ? CLOSED_BADGE : COMPLETED_BADGE;
}

/**
 * Marqueur d'une ligne validée à 100 % (jalon, ou mission sans jalon) sur les pages livrable et
 * validation. `credited` : le prestataire a reçu ce paiement (jalon `libere`, mission `cloturee`).
 */
export function closureMarker(args: { missionStatus: string | null | undefined; scope: "jalon" | "mission"; scopeStatus: string }): {
  label: string;
  title: string;
  credited: boolean;
} {
  if (args.missionStatus === "cloturee") {
    return { label: "Mission clôturée", title: "Prestataire crédité — mission clôturée", credited: true };
  }
  if (args.scope === "jalon" && args.scopeStatus === "libere") {
    return { label: "Jalon payé", title: "Jalon validé à 100 % et crédité au prestataire", credited: true };
  }
  return {
    label: "Terminée — versement en cours",
    title: "Validée à 100 % — la mission sera clôturée dès que le prestataire sera crédité",
    credited: false,
  };
}
