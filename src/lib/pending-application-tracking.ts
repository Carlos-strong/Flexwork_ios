import { getFinancingMode } from "@/lib/financing-modes";

// Suivi d'une candidature PAS ENCORE ENVOYÉE au client (2026-12-10) — brouillon serveur retenu
// faute de KYC vérifié, ou dont l'envoi automatique a été refusé (src/lib/proposal-drafts.ts,
// GET /api/proposal-drafts). Règle unique pour le tableau « Mes candidatures »
// (CandidaturesSection) et la carte « Suivi de mes candidatures » du tableau de bord
// (ApplicationsTrackingCard).

export type PendingApplicationClient = {
  id: string;
  firstname: string | null;
  lastname: string | null;
  country: string | null;
  avatarPath: string | null;
};

export type PendingApplication = {
  id: string;
  kind: "proposal" | "devis";
  payload: Record<string, unknown>;
  lastError: string | null;
  updatedAt: string;
  endpoint: string;
  missionOpen: boolean;
  mission: { id: string; titre: string; domaine?: string | null; currency: string; client?: PendingApplicationClient | null };
};

export type PendingApplicationsState = { kycVerified: boolean; kycStatus: string | null; items: PendingApplication[] };

export type PendingApplicationTracking = {
  /** « En attente d'envoi », ou « Mission fermée » si la mission n'accepte plus de candidatures. */
  status: "En attente d'envoi" | "Mission fermée";
  /** false = mission fermée : brouillon sans suite. */
  open: boolean;
  action: string;
  next: string;
  actionRequired: boolean;
  /** Identité en cours de vérification : la prochaine étape s'affiche en bouton « Voir ma vérification » (2026-12-19). */
  kycWaiting?: boolean;
};

export function trackPendingApplication(d: PendingApplication, s: Pick<PendingApplicationsState, "kycVerified" | "kycStatus">): PendingApplicationTracking {
  if (!d.missionOpen) {
    return {
      status: "Mission fermée",
      open: false,
      action: "Mission fermée",
      next: "Cette mission n'accepte plus de candidatures : vous pouvez supprimer ce brouillon.",
      actionRequired: false,
    };
  }
  const t = (action: string, next: string, actionRequired: boolean): PendingApplicationTracking => ({
    status: "En attente d'envoi",
    open: true,
    action,
    next,
    actionRequired,
  });
  if (s.kycVerified) {
    return t(
      "Corriger puis envoyer",
      d.lastError ? `Envoi automatique refusé : ${d.lastError}.` : "Votre identité est vérifiée : envoyez la candidature.",
      true,
    );
  }
  if (s.kycStatus === "rejete") {
    return t("Renvoyer mes justificatifs", "Vérification d'identité refusée : la candidature partira dès sa validation.", true);
  }
  if (s.kycStatus === "en_attente") {
    return { ...t("Attendre la vérification d'identité", "Elle partira automatiquement au client dès la validation de votre identité.", false), kycWaiting: true };
  }
  return t("Vérifier mon identité", "La candidature partira automatiquement au client dès la validation de votre identité.", true);
}

/**
 * Montant affiché d'une candidature en attente. Devis : nombre de JALONS (2026-12-19, au lieu
 * de « lignes ») — de postes pour un devis au prix fixe, où une ligne n'est pas payée à part.
 */
export function pendingApplicationAmount(d: PendingApplication): string {
  if (d.kind === "devis") {
    const lines = Array.isArray(d.payload.lineItems) ? d.payload.lineItems.length : 0;
    const word = getFinancingMode(String(d.payload.financingModeKey ?? ""))?.family === "fixe" ? "poste" : "jalon";
    return `Devis · ${lines} ${word}${lines > 1 ? "s" : ""}`;
  }
  const montant = typeof d.payload.montant === "number" ? d.payload.montant : 0;
  return `${montant.toLocaleString("fr-FR")} ${d.mission.currency}`;
}
