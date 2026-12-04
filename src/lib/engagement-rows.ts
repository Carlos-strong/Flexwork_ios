// Suivi PAR PRESTATAIRE retenu (2026-11-25) — calcul partagé par « Mes missions »
// (src/components/dashboard/MesMissions.tsx) et la page « Suivi par prestataire »
// (/missions/[id]/suivi). Chaque engagement (src/lib/accept-proposal.ts) a sa phase, sa
// progression, son espace livrables et sa prochaine action : l'un peut avoir terminé pendant
// que les autres sont encore en cours.
import { weightedJalonsProgress } from "@/lib/jalons";
import { actionFor, phaseOf, type MissionAction, type Phase } from "@/lib/mission-phase";
import { isDeliverableManagementOpen } from "@/lib/mission-status";
import { personFullName } from "@/lib/person-name";

type Person = { id: string; firstname: string | null; lastname: string | null; avatarPath: string | null };

/** Forme d'une mission dans GET /api/missions (vue client) — champs utilisés ici. */
export type ClientApiMission = {
  id: string;
  titre: string;
  status: string;
  budget: number;
  currency: string;
  domaine?: string;
  delaiJours?: number | null;
  dateExpiration?: string | null;
  parentMissionId?: string | null;
  maxCandidatures?: number | null;
  observedProgress?: number;
  openCandidatures?: number;
  ville?: string | null;
  _count?: { proposals: number; engagements?: number };
  proposals?: { provider: Person }[];
  contract?: {
    jalons: { status: string; montant: number; observedProgress: number }[];
    provider: Person | null;
  } | null;
};

/** Champs suffisants pour calculer la phase et l'avancement d'une mission ou d'un engagement. */
export type PhaseInput = {
  status: string;
  observedProgress?: number;
  contract?: { jalons: { status: string; montant: number; observedProgress: number }[] } | null;
};

export type EngagementRow = {
  id: string;
  providerName: string;
  provider: Person | null;
  phase: Phase;
  progress: number;
  budget: number;
  action: MissionAction | null;
  deliverablesHref: string | null;
};

// Avancement GLOBAL : pondéré par montant sur un contrat à jalons (règle 18.14), sinon
// observedProgress — sur un contrat à jalons, mission.observedProgress ne reflète jamais
// l'avancement réel (voir src/lib/psp-webhook.ts).
export function progressOf(m: PhaseInput): number {
  const jalons = m.contract?.jalons ?? [];
  if (jalons.length > 0) return weightedJalonsProgress(jalons);
  return m.observedProgress ?? 0;
}

// Sur un contrat à jalons, mission.status ne passe jamais à "livrable_soumis" — seul le jalon le
// fait : sans ce repli, un livrable en attente de vérification restait affiché « En cours ».
export function hasPendingJalon(m: PhaseInput): boolean {
  return (m.contract?.jalons.length ?? 0) > 0 && m.contract!.jalons.some((j) => j.status === "livrable_soumis");
}

/**
 * Phase affichée d'une mission ou d'un engagement (2026-11-25) : un prestataire constaté à
 * 100 % a TERMINÉ — sa mission se clôture automatiquement (point d'étape à 100 % = validation
 * finale + versement du solde, src/lib/deliverable-actions.ts). Sans cette règle, il restait
 * « Livrable à valider » / « En cours » le temps que le PSP confirme le versement. Un litige,
 * un remboursement ou une retenue de garantie gardent leur phase propre.
 */
export function displayPhase(m: PhaseInput): Phase {
  const phase = phaseOf(m.status, hasPendingJalon(m));
  if ((phase === "a_valider" || phase === "en_cours") && progressOf(m) >= 100) return "terminee";
  return phase;
}

/** Exécution terminée (ou en retenue de garantie) : 100 %, même sans jalon renseigné. */
export function progressForPhase(m: PhaseInput, phase: Phase): number {
  return phase === "terminee" || phase === "garantie" ? 100 : progressOf(m);
}

export function engagementRow(e: ClientApiMission): EngagementRow {
  const phase = displayPhase(e);
  const provider = e.contract?.provider ?? e.proposals?.[0]?.provider ?? null;
  return {
    id: e.id,
    providerName: (provider && personFullName(provider)) || "Prestataire retenu",
    provider,
    phase,
    progress: progressForPhase(e, phase),
    budget: e.budget,
    action: actionFor(e.id, phase),
    deliverablesHref: isDeliverableManagementOpen(e.status) ? `/missions/${e.id}` : null,
  };
}
