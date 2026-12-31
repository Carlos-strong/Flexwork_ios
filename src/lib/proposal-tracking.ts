// État et suivi d'une candidature (MissionProposal) — règle UNIQUE (2026-11-09).
//
// Elle vivait en deux copies quasi identiques : « Mes candidatures » côté prestataire
// (CandidaturesSection) et « Propositions » côté client (PropositionsSection), qui ne
// différaient que par un mot (« Envoyée » / « Reçue »). Le suivi affiché au tableau de bord
// (ApplicationsTrackingCard) en aurait fait une troisième. Chaque vue garde son point de vue
// (`viewer`) mais lit ici le MÊME badge, la MÊME étape et la MÊME prochaine action.

import { isRevisionPending, REVISION_REQUESTED_LABEL } from "@/lib/proposal-status";

export type ProposalViewer = "provider" | "client";

export type ProposalBadge =
  | "Envoyée"
  | "Reçue"
  | "En négociation"
  | "Révision demandée"
  | "En réserve"
  | "Acceptée"
  | "Refusée"
  | "Contrat généré"
  | "En attente de financement"
  | "Fonds séquestrés"
  | "Travail en cours"
  | "Livrable soumis"
  | "Paiement libéré"
  | "Médiation en cours"
  | "Terminé"
  | "Clôturée";

/** Ce qu'il faut pour situer une candidature : son statut, et celui de la mission visée. */
export type TrackableProposal = {
  status: string;
  revisionRequestedAt?: string | Date | null;
  roundActuel?: number | null;
  mission: {
    status: string;
    /** Signatures du contrat de l'engagement, quand il existe (le prestataire signe en premier). */
    contract?: { clientSignedAt: string | Date | null; providerSignedAt: string | Date | null } | null;
    /**
     * Travail validé à 100 % (src/lib/mission-completion.ts), calculé côté serveur. Le badge
     * passe alors à « Terminé » même si le statut brut est encore `livrable_soumis`.
     */
    workValidated?: boolean;
  };
};

const BASE_STATUS: Record<string, "Envoyée" | "En négociation" | "Acceptée" | "Refusée"> = {
  envoyee: "Envoyée",
  preselectionnee: "En négociation",
  en_negociation: "En négociation",
  devis_valide: "En négociation",
  acceptee: "Acceptée",
  refusee: "Refusée",
  annulee_definitive: "Refusée",
};

// Candidature retenue : le badge suit l'avancement RÉEL de la mission (MissionStatus) au lieu
// de rester figé sur « Acceptée ». Libellés alignés sur src/lib/mission-status.ts.
const MISSION_STAGE: Record<string, ProposalBadge> = {
  proposition_acceptee: "Acceptée",
  contrat_genere: "Contrat généré",
  contrat_signe: "En attente de financement",
  fonds_sous_sequestre: "Fonds séquestrés",
  en_cours: "Travail en cours",
  livrable_soumis: "Livrable soumis",
  // Jalons payés, retenue de garantie en attente : terminée, pas encore clôturée (2026-11-29).
  validee: "Terminé",
  mediation_ouverte: "Médiation en cours",
  // Prestataire crédité : seul cas « Clôturée » (src/lib/mission-completion.ts).
  cloturee: "Clôturée",
};

const isRetained = (p: TrackableProposal) => p.status === "acceptee" || p.status === "devis_valide";

/** Catégorie de filtre / statistique (4 statuts), selon le seul statut de candidature. */
export function proposalBaseStatus(p: Pick<TrackableProposal, "status">, viewer: ProposalViewer): ProposalBadge {
  const base = BASE_STATUS[p.status] ?? (viewer === "client" ? "Envoyée" : "En négociation");
  return base === "Envoyée" && viewer === "client" ? "Reçue" : base;
}

/** Badge affiché sur la carte. */
export function proposalBadge(p: TrackableProposal, viewer: ProposalViewer): ProposalBadge {
  // Révision demandée : le statut brut ne bouge pas, seul `revisionRequestedAt` est posé.
  // Le statut terminal prime (src/lib/proposal-status.ts).
  if (isRevisionPending(p)) return REVISION_REQUESTED_LABEL;
  if (isRetained(p)) {
    // Prestataire crédité → « Clôturée » ; validé à 100 % mais pas encore crédité → « Terminé ».
    if (p.mission.status === "cloturee") return "Clôturée";
    // Un litige ouvert prime : il n'est jamais masqué par « Terminé ».
    if (p.mission.workValidated && p.mission.status !== "mediation_ouverte") return "Terminé";
    return MISSION_STAGE[p.mission.status] ?? "Acceptée";
  }
  if (p.status === "preselectionnee" && p.mission.status === "annonce_close") return "En réserve";
  return proposalBaseStatus(p, viewer);
}

/**
 * Mission TERMINÉE côté prestataire (2026-11-29) — badge « Terminé » (validée à 100 %) ou
 * « Clôturée » (crédité) : la carte de suivi mène à la page livrables de la mission, où le
 * prestataire retrouve ses preuves, ses validations et l'état de son versement — plus à la
 * candidature, qui n'a plus rien à suivre. `null` sinon : la carte garde son lien habituel.
 */
export function finishedMissionHref(p: TrackableProposal & { mission: { id: string } }, viewer: ProposalViewer): string | null {
  if (viewer !== "provider" || !isRetained(p)) return null;
  const badge = proposalBadge(p, viewer);
  return badge === "Terminé" || badge === "Clôturée" ? `/missions/${p.mission.id}/deliverable` : null;
}

export const PROPOSAL_BADGE_STYLE: Record<ProposalBadge, string> = {
  "Envoyée": "bg-[#DBEAFE] text-[#1D4ED8] border-[#BFDBFE]",
  "Reçue": "bg-[#DBEAFE] text-[#1D4ED8] border-[#BFDBFE]",
  "En négociation": "bg-[#FEF9C3] text-[#854D0E] border-[#FDE68A]",
  "En réserve": "bg-[#FFFBEB] text-[#78350F] border-[#FDE68A]",
  [REVISION_REQUESTED_LABEL]: "bg-[#EDE9FE] text-[#6D28D9] border-[#DDD6FE]",
  "Acceptée": "bg-[#E7F7EF] text-[#047857] border-[#BBF7D0]",
  "Refusée": "bg-[#FEECEB] text-[#B42318] border-[#FECACA]",
  "Contrat généré": "bg-[#FFF6E3] text-[#92400E] border-[#FCD34D]",
  "En attente de financement": "bg-[#FFF6E3] text-[#92400E] border-[#FCD34D]",
  "Fonds séquestrés": "bg-[#DBEAFE] text-[#1D4ED8] border-[#BFDBFE]",
  "Travail en cours": "bg-[#DBEAFE] text-[#1D4ED8] border-[#BFDBFE]",
  "Livrable soumis": "bg-[#DBEAFE] text-[#1D4ED8] border-[#BFDBFE]",
  "Paiement libéré": "bg-[#E7F7EF] text-[#047857] border-[#BBF7D0]",
  "Médiation en cours": "bg-[#FEECEB] text-[#B42318] border-[#FECACA]",
  // Vert, comme le badge du bandeau livrable/validation (2026-11-28).
  "Terminé": "bg-[#E7F7EF] text-[#047857] border-[#BBF7D0]",
  "Clôturée": "bg-[#191224] text-white border-[#191224]",
};

// ── Suivi : étape dans le parcours, et prochaine action ─────────────────────────────────────

/** Les étapes du parcours d'une candidature, de l'envoi à la fin de la mission. */
export const TRACKING_STEPS = ["Envoyée", "En discussion", "Retenue", "Contrat & séquestre", "Mission"] as const;

export type ProposalTracking = {
  badge: ProposalBadge;
  /** Index dans TRACKING_STEPS ; -1 = candidature close sans suite (refusée, annulée). */
  step: number;
  /** Intitulé court de la prochaine action (« Signer le contrat »), du point de vue de `viewer`. */
  action: string;
  /** Prochaine étape, du point de vue de `viewer`. */
  next: string;
  /** C'est à `viewer` d'agir. */
  actionRequired: boolean;
  /** Regroupement du tableau de bord. */
  group: "en_attente" | "en_discussion" | "retenue" | "close";
};

export function trackProposal(p: TrackableProposal, viewer: ProposalViewer): ProposalTracking {
  const badge = proposalBadge(p, viewer);
  const isProvider = viewer === "provider";
  const t = (
    step: number,
    group: ProposalTracking["group"],
    action: string,
    next: string,
    actionRequired = false,
  ): ProposalTracking => ({ badge, step, action, next, actionRequired, group });

  if (p.status === "refusee") {
    return t(-1, "close", "Candidature close", isProvider ? "Non retenue pour cette mission." : "Candidature écartée.");
  }
  if (p.status === "annulee_definitive") return t(-1, "close", "Négociation close", "Négociation close sans accord.");

  if (isRevisionPending(p)) {
    return isProvider
      ? t(1, "en_discussion", "Soumettre une nouvelle version", "Le client demande une nouvelle version : à vous de la soumettre.", true)
      : t(1, "en_discussion", "Attendre la nouvelle version", "En attente de la nouvelle version du prestataire.");
  }

  if (isRetained(p)) {
    switch (p.mission.status) {
      case "contrat_genere": {
        // Le prestataire signe en premier, le client contre-signe (src/lib/mission-flow.ts).
        // Sans l'état des signatures, on retombe sur le libellé générique.
        const c = p.mission.contract;
        if (c?.providerSignedAt && !c.clientSignedAt) {
          return isProvider
            ? t(3, "retenue", "Attendre la signature du client", "Vous avez signé : en attente de la contre-signature du client.")
            : t(3, "retenue", "Contre-signer le contrat", "Le prestataire a signé : à vous de contre-signer.", true);
        }
        if (c && !c.providerSignedAt) {
          return isProvider
            ? t(3, "retenue", "Signer le contrat", "Contrat prêt : vous signez en premier, le client contre-signera ensuite.", true)
            : t(3, "retenue", "Attendre la signature du prestataire", "Le prestataire signe en premier, vous contre-signerez ensuite.");
        }
        return t(3, "retenue", "Signer le contrat", "Contrat à signer par les deux parties.", true);
      }
      case "contrat_signe":
        return isProvider
          ? t(3, "retenue", "Attendre le dépôt des fonds", "Contrat signé : en attente du dépôt des fonds par le client.")
          : t(3, "retenue", "Déposer les fonds", "Contrat signé : déposez les fonds sous séquestre.", true);
      case "fonds_sous_sequestre":
        return isProvider
          ? t(4, "retenue", "Démarrer la mission", "Fonds sécurisés : vous pouvez démarrer la mission.", true)
          : t(4, "retenue", "Attendre le démarrage", "Fonds sécurisés : le prestataire peut démarrer.");
      case "en_cours":
        return isProvider
          ? t(4, "retenue", "Livrer le travail", "Mission en cours : soumettez le livrable une fois terminé.")
          : t(4, "retenue", "Suivre la mission", "Mission en cours.");
      case "livrable_soumis":
        if (p.mission.workValidated) {
          return isProvider
            ? t(4, "retenue", "Attendre le versement", "Mission terminée (validée à 100 %) : elle sera clôturée dès que vous serez crédité.")
            : t(4, "retenue", "Libérer les fonds", "Travail validé à 100 % : validez pour libérer les fonds.", true);
        }
        return isProvider
          ? t(4, "retenue", "Attendre la validation du client", "Livrable soumis : en attente de validation du client.")
          : t(4, "retenue", "Valider le livrable", "Livrable reçu : à valider.", true);
      case "validee":
        return isProvider
          ? t(4, "retenue", "Attendre la retenue de garantie", "Mission terminée : jalons payés, la retenue de garantie sera versée à son échéance.")
          : t(4, "retenue", "Mission terminée", "Jalons payés : la retenue de garantie sera versée au prestataire à son échéance.");
      case "mediation_ouverte":
        return t(4, "retenue", "Suivre la médiation", "Médiation en cours.");
      case "cloturee":
        return t(4, "retenue", "Mission clôturée", "Prestataire crédité : mission clôturée.");
      default:
        return t(2, "retenue", "Attendre le contrat", "Retenue : le contrat est en préparation.");
    }
  }

  // Annonce pourvue : le candidat est en réserve, le client n'a plus à départager (2026-12-31).
  if (p.status === "preselectionnee" && p.mission.status === "annonce_close") {
    return isProvider
      ? t(1, "en_discussion", "Rester disponible", "En réserve : le client pourra vous choisir si une place se libère.")
      : t(1, "en_discussion", "En réserve", "Dans vos favoris : à choisir si une place se libère.");
  }
  if (p.status === "preselectionnee") {
    return isProvider
      ? t(1, "en_discussion", "Attendre la décision du client", "Présélectionnée : le client étudie votre offre.")
      : t(1, "en_discussion", "Départager les candidats", "Présélectionnée : à départager.", true);
  }
  if (p.status === "en_negociation") {
    const round = p.roundActuel ?? 0;
    return t(1, "en_discussion", "Poursuivre la négociation", round > 0 ? `Négociation en cours (version ${round + 1}).` : "Négociation en cours.");
  }
  // envoyee
  return isProvider
    ? t(0, "en_attente", "Attendre la réponse du client", "En attente de la réponse du client.")
    : t(0, "en_attente", "Examiner la candidature", "Nouvelle candidature : à examiner.", true);
}

/**
 * Suivi de la CANDIDATURE seule (2026-12-10) — vues « candidatures » du prestataire (rubrique
 * « Mes candidatures », carte de suivi de l'accueil). Une candidature retenue est devenue une
 * mission : ces vues s'arrêtent à « Acceptée » et renvoient à la mission, où se suivent le
 * contrat, le séquestre et les livrables (« Mes missions »). Les autres cas sont ceux de
 * trackProposal.
 */
export function trackCandidature(p: TrackableProposal, viewer: ProposalViewer): ProposalTracking {
  if (!isRetained(p) || isRevisionPending(p)) return trackProposal(p, viewer);
  return {
    badge: "Acceptée",
    step: 2,
    group: "retenue",
    action: "Suivre la mission",
    next: "Candidature acceptée : le contrat, le séquestre et les livrables se suivent dans Mes missions.",
    actionRequired: false,
  };
}

export type ProposalTrackingSummary = {
  total: number;
  en_attente: number;
  en_discussion: number;
  retenue: number;
  close: number;
  actionRequired: number;
};

export function summarizeProposals(list: TrackableProposal[], viewer: ProposalViewer): ProposalTrackingSummary {
  const s: ProposalTrackingSummary = { total: 0, en_attente: 0, en_discussion: 0, retenue: 0, close: 0, actionRequired: 0 };
  for (const p of list) {
    const tr = trackProposal(p, viewer);
    s.total += 1;
    s[tr.group] += 1;
    if (tr.actionRequired) s.actionRequired += 1;
  }
  return s;
}
