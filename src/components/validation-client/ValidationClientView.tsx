"use client";

/**
 * Vue « Validation Client » (2026-12-31) — une seule carte : l'en-tête de la mission, ses alertes,
 * puis une ligne par jalon (src/components/mission/). Le bouton « Apprécier » d'une ligne (ou
 * « Voir » d'une version) ouvre la MODALE « Apprécier les preuves + Constat » —
 * ClientProofValidationModal.tsx, reproduction de la maquette (2026-09-08).
 *
 * Répartition des gestes depuis cette refonte :
 *   - DANS la modale : appréciation preuve par preuve (Valider / Rejeter avec raison + motif
 *     ≥ 4 + « Demander nouvelle preuve »), taux d'exécution CONSTATÉ sur site, texte du
 *     constat, capture de position, preuves de constat du client, attestation, et un unique
 *     bouton « Enregistrer appréciation + constats » (= point d'étape au taux constaté,
 *     POST .../checkpoint, qui notifie le prestataire avec le texte du constat).
 *   - HORS modale, sur la ligne du jalon : la validation FINALE qui libère les fonds
 *     (« Valider — montant »), visible seulement à 100% constatés et toutes preuves du lot
 *     validées. La maquette ne porte qu'un bouton d'enregistrement : le geste irréversible
 *     ne pouvait pas s'y cacher.
 *   - Plus de « Rejeter » de LOT : côté serveur, rejeter UNE preuve rejette déjà
 *     automatiquement la soumission (autoRejectSubmissionOperations,
 *     src/lib/proof-appreciation.ts) — le rejet par preuve de la maquette EST le chemin de
 *     rejet, l'ancien bouton global faisait doublon.
 *
 * Composant AUTONOME (charge ses propres données), rendu par ClientValidationWorkspace.
 *
 * Progression déclarée/constatée : un contrat SANS jalon a SES PROPRES champs
 * Mission.declaredProgress/observedProgress (pendant de Jalon.declaredProgress/
 * observedProgress) — les deux scopes se comportent à l'identique. La validation
 * (escrow/release) exige 100% constatés, comme pour un jalon. Un rejet remet les deux
 * progressions à 0 (escrow/reject/route.ts) — nouveau cycle, même règle que Jalon.reject.
 */

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { BadgeCheck } from "lucide-react";
import { fetchDedupe } from "@/lib/fetch-dedupe";
import { refreshBadges } from "@/lib/badge-sync";
import { useUserIdentity } from "@/components/user-identity";
import { ProofBatchModal } from "@/components/proofs/ProofBatchModal";
import MissionFollowUpModal from "@/components/validation-client/MissionFollowUpModal";
import ClientProofValidationModal, { type AppreciationDraft, type ConstatProof } from "@/components/validation-client/ClientProofValidationModal";
import { cumulativeCheckpointProgress, type Checkpoint } from "@/components/progress-checkpoints";
import { canHoldJalonSequential, releasableBeforeRetention, retentionAmount } from "@/lib/jalons";
import { overallProgress } from "@/lib/mission-funds";
import MissionSummaryHeader from "@/components/mission/MissionSummaryHeader";
import { RejectedProof, ScopeListHeader, ScopeRow, Waiting } from "@/components/mission/ScopeRow";
import { isMissionFundingClosed, missionEscrowStatusLabel, scopeStatusBadge } from "@/lib/mission-status";
import { closureMarker, COMPLETED_BADGE, completionBadge } from "@/lib/mission-completion";
import {
  RowHistoryTable,
  buildHistoryRows,
  normalizeJalonSubmissionStatus,
  normalizeMissionSubmissionStatus,
  type Rejection,
  type HistoryAttachment,
} from "@/components/mission-history-table";
import { readOnlyProofs } from "@/lib/history-rows";
import { parseLatLng } from "@/lib/proof-format";
import { initialsFromName } from "@/lib/initials";
import { personFullName } from "@/lib/person-name";
import { tacitReleaseDate } from "@/lib/tacit-acceptance-rules";
import { canOpenMediation, canOpenMediationAtStatus } from "@/lib/mediation-rules";

type Mission = {
  id: string; titre: string; budget: number; currency: string; status: string; isOwner: boolean;
  contractPrice: number | null; declaredProgress: number; observedProgress: number;
  /** Travail validé à 100 % : plus de litige possible (src/lib/mediation-rules.ts canOpenMediation). */
  workValidated?: boolean;
  professionalType: string | null;
  reviewOpenedAt: string | null;
  // Soumission en revue (acceptation tacite, 2026-11-27).
  submittedAt?: string | null;
  /** Soumission à 100 % — point de départ de la libération automatique (2026-12-02). */
  completeSubmittedAt?: string | null;
  /** Validation définitive du client : plus aucune décision attendue (2026-12-02). */
  clientValidatedAt?: string | null;
  // Mode OPR (2026-10-01) : le responsable désigné ouvre aussi cette vue, et transmet ici.
  isSiteManager?: boolean;
  verifiedAt?: string | null;
  verificationNote?: string | null;
  // Lieu de la mission — section « Localisation du site » de la vue « Voir » (2026-11-25).
  mode?: string | null;
  pays?: string | null;
  ville?: string | null;
  quartier?: string | null;
};
type Jalon = {
  id: string;
  ordre: number;
  titre: string;
  montant: number;
  status: string;
  revisionCount: number;
  rejectionReason: string | null;
  declaredProgress: number;
  observedProgress: number;
  reviewOpenedAt: string | null;
  verifiedAt?: string | null;
  verificationNote?: string | null;
  /** Soumission en revue. */
  submittedAt?: string | null;
  /** Soumission à 100 % — point de départ de la libération automatique (2026-12-02). */
  completeSubmittedAt?: string | null;
  /** Validation définitive du client : plus aucune décision attendue (2026-12-02). */
  clientValidatedAt?: string | null;
};
// Forme minimale d'une preuve acceptée par les aperçus (ProofItem/ProofSummaryGrid) : les
// deux sources la satisfont — le `Attachment` local de cette vue (porte `mimeType`) et le
// `HistoryAttachment` partagé du dropdown "Historique" (sans `mimeType`, les lots relus depuis
// "Voir" y sont typés ainsi). `mimeType` optionnel : utilisé uniquement par la vidéo.
// Champs d'appréciation du client portés par chaque preuve (2026-09-05) : optionnels car
// absents sur les lots historiques du dropdown (HistoryAttachment n'en porte pas). Voir
// MissionAttachment (prisma/schema.prisma) — appreciation: null | "validee" | "rejetee".
type ProofLike = {
  id: string;
  category: string;
  note: string | null;
  fileName: string | null;
  mimeType?: string | null;
  // Taille réelle du fichier stocké (octets) — affichée sous chaque vignette de la modale
  // d'appréciation. null/absente pour les preuves texte-seules (géoloc, note libre).
  size?: number | null;
  createdAt: string;
  url: string | null;
  appreciation?: string | null;
  rejectionReason?: string | null;
  rejectionMotif?: string | null;
  requestNewProof?: boolean;
  // Révision (2026-11-25) : preuve rejetée que celle-ci corrige.
  replacesId?: string | null;
  appreciatedAt?: string | null;
};
type Attachment = ProofLike & { mimeType: string | null };

const JALON_STATUS: Record<string, { label: string; color: string }> = {
  en_attente: { label: "En attente de financement", color: "text-[#6B6478]" },
  fonds_sous_sequestre: { label: "Financé — en attente du prestataire", color: "text-[#047857]" },
  livrable_soumis: { label: "À valider", color: "text-[#B45309]" },
  valide: { label: "Validé — libération en cours", color: "text-[#047857]" },
  rejete: { label: "Rejeté — en attente de resoumission", color: "text-[#B42318]" },
  libere: { label: "Payé", color: "text-[#047857]" },
};

type Row = {
  key: string;
  /** Motif du dernier rejet (jalon rejeté) — même libellé que la vue prestataire. */
  rejectionNote?: string | null;
  ordre: number;
  titre: string;
  montant: number;
  currency: string;
  statusLabel: string;
  canDecide: boolean;
  declaredProgress: number;
  observedProgress: number;
  attachments: Attachment[];
  /** Statut brut du jalon/de la mission — dérivé en Type/Statut du tableau "Validation" via
   *  normalizeJalonSubmissionStatus/normalizeMissionSubmissionStatus + getRowTypeStatus (règle
   *  de synchronisation prestataire/client, mission-history-table.tsx). */
  status: string;
  reviewOpenedAt: string | null;
  /** Soumission en revue (acceptation tacite, 2026-11-27). */
  submittedAt: string | null;
  /** Soumission à 100 % : la libération automatique court depuis cette date (2026-12-02). */
  completeSubmittedAt: string | null;
  scope: { kind: "jalon"; jalonId: string } | { kind: "mission" };
  // Transmission du responsable de chantier (mode OPR) pour le livrable courant.
  verifiedAt: string | null;
  verificationNote: string | null;
};


// Même lot de preuves ? (comparaison par id, insensible aux nouvelles références d'objets après
// un `reload`) — permet de retrouver la version ("01-V1") d'un lot relu depuis le dropdown.
function sameBatchIds(a: HistoryAttachment[], b: HistoryAttachment[]): boolean {
  if (a.length !== b.length) return false;
  const ids = new Set(a.map((x) => x.id));
  return b.every((x) => ids.has(x.id));
}

// ── Appréciation de CHAQUE preuve : la carte, son lecteur par type et le formulaire de
// rejet vivent désormais dans ClientProofValidationModal (reproduction de la maquette
// Flexwork-Modal-Client-Validation-Preuve.html, 2026-09-08). Cette vue ne garde que le
// pilotage : quelles preuves sont appréciables (lot courant), quels appels réseau les
// enregistrent, et la validation finale sur l'en-tête de carte.

export function ValidationClientView({
  missionId,
  alerts,
  viewerRole = "client",
}: {
  missionId: string;
  /** Échéance, démarrage, responsable de chantier : sous l'en-tête, avant les jalons. */
  alerts?: ReactNode;
  // Vérification / validation (2026-10-01) : la même vue sert au client et, en mode OPR, au
  // responsable de chantier désigné — qui apprécie, constate et TRANSMET, sans jamais libérer.
  viewerRole?: "client" | "site_manager";
}) {
  const estResponsable = viewerRole === "site_manager";
  const [validationMode, setValidationMode] = useState<"client" | "opr">("client");
  const router = useRouter();
  // Identité réelle du client — chargée une fois au niveau racine (UserIdentityProvider).
  const identity = useUserIdentity();
  const [mission, setMission] = useState<Mission | null>(null);
  const [jalons, setJalons] = useState<Jalon[] | null>(null);
  const [attachmentsByJalon, setAttachmentsByJalon] = useState<Record<string, Attachment[]>>({});
  const [missionAttachments, setMissionAttachments] = useState<Attachment[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<string | null>(null);
  // Preuve en cours d'appréciation (Valider/Rejeter) — évite les doubles clics, par preuve.
  // Toast de confirmation (maquette Flexwork-Modal-Appreciation-Preuves.html, 2026-09-08) —
  // même rôle informatif après chaque décision (preuve ou jalon), auto-masqué après 3s. Un
  // nouveau toast remplace le précédent (pas de file d'attente, une seule notification à la
  // fois suffit pour ce flux).
  const [toast, setToast] = useState<string | null>(null);
  function showToast(message: string) {
    setToast(message);
    window.setTimeout(() => setToast((t) => (t === message ? null : t)), 3000);
  }
  const [observedDraft, setObservedDraft] = useState<Record<string, number>>({});
  const [openRowKey, setOpenRowKey] = useState<string | null>(null);
  // Jalons dans l'ordre : le suivant ne se finance qu'une fois le précédent validé.
  const [jalonsSequential, setJalonsSequential] = useState(false);
  // ── Bloc « Votre constat sur site » de la modale (maquette
  //    Flexwork-Modal-Client-Validation-Preuve.html), indexé par périmètre (jalonId ou
  //    "mission") : deux jalons ouverts tour à tour n'échangent ni leur texte de constat, ni
  //    leurs preuves de constat, ni leur attestation.
  const [constatByScope, setConstatByScope] = useState<Record<string, ConstatProof[]>>({});
  const [constatText, setConstatText] = useState<Record<string, string>>({});
  const [attested, setAttested] = useState<Record<string, boolean>>({});
  // Catégorie de constat en cours d'envoi (`constat_photo`…) — grise le bouton « + Ajouter ».
  const [constatBusy, setConstatBusy] = useState<string | null>(null);
  // Prestataire du contrat — nom et initiales affichés dans l'en-tête de la modale
  // (« Client RH • Prestataire JD » dans la maquette). Le client, lui, vient de l'identité
  // déjà chargée au niveau racine.
  const [providerParty, setProviderParty] = useState<{ firstname: string | null; lastname: string | null } | null>(null);
  // Taux de retenue de garantie du contrat (0 hors mode J4) — alimente les montants annoncés.
  const [retentionRate, setRetentionRate] = useState(0);
  // Délai d'acceptation tacite figé au contrat (jours) — date de libération automatique annoncée
  // au client sur l'écran de revue (2026-11-27, src/lib/tacit-acceptance-rules.ts).
  const [acceptanceDeadlineDays, setAcceptanceDeadlineDays] = useState<number | null>(null);
  const [checkpoints, setCheckpoints] = useState<Checkpoint[]>([]);
  // Historique des rejets — pendant de `checkpoints`, même modèle que la vue prestataire (voir
  // GET .../rejections). Alimente le dropdown "Historique" pour distinguer une soumission
  // REJETÉE de son remplacement corrigé, plutôt que le seul dernier motif encore affiché sur
  // le jalon (rejectionReason, écrasé à chaque nouveau rejet).
  const [rejections, setRejections] = useState<Rejection[]>([]);
  // Lot de preuves à relire dans la modale de décision (bouton "Voir" du dropdown) : quand la
  // modale est ouverte DEPUIS une ligne "01-V1/01-V2", la section preuves montre CE lot (lecture
  // du lot précis, corrélation prestataire) ; null → la modale ouverte depuis l'en-tête
  // ("Voir"/"Vérifier") affiche toutes les preuves courantes du périmètre.
  const [viewingBatch, setViewingBatch] = useState<HistoryAttachment[] | null>(null);
  // Lecture seule (2026-11-25) : toutes les preuves validées définitivement jusqu'à la
  // version ouverte par « Voir » / « Ouvert » de l'historique (cumul des versions).
  // « Voir » (2026-11-25) : suivi en lecture seule du périmètre (preuves, avancement, constats,
  // localisation) — clé de la ligne ouverte.
  // Contrat financé en une seule fois : le bouton de financement porte sur tous les jalons.
  const [singleFunding, setSingleFunding] = useState(false);
  const [followUpKey, setFollowUpKey] = useState<string | null>(null);
  const [readOnlyBatch, setReadOnlyBatch] = useState<{ version: string; rejected: boolean; attachments: HistoryAttachment[] } | null>(null);

  // Prestataire du contrat — l'en-tête de la modale nomme les deux parties
  // (« Client X • Prestataire Y »), pas des initiales figées.
  useEffect(() => {
    fetchDedupe(`/api/missions/${missionId}/contract`)
      .then((r) => (r.ok ? r.json() : null))
      .then((c) => {
        if (!c) return;
        if (c.provider) setProviderParty({ firstname: c.provider.firstname ?? null, lastname: c.provider.lastname ?? null });
        // Retenue de garantie (mode J4) figée au contrat. Sans elle, le bouton de validation
        // annonçait le montant NOMINAL du jalon alors que l'instruction transmise au PSP vaut
        // `montant − retenue` : le client lisait « Valider — 600 000 XOF » pour une libération
        // réelle de 570 000. Le taux vient du contrat, jamais du catalogue de modes — c'est
        // celui sous lequel les deux parties ont signé.
        if (typeof c.retentionRate === "number") setRetentionRate(c.retentionRate);
        setSingleFunding(c.fundingGranularity === "upfront");
        if (typeof c.acceptanceDeadlineDays === "number") setAcceptanceDeadlineDays(c.acceptanceDeadlineDays);
        if (c.validationMode === "opr" || c.validationMode === "client") setValidationMode(c.validationMode);
      })
      .catch(() => {});
  }, [missionId]);

  // Réseau injoignable (serveur arrêté/en recompilation, connexion coupée) — `fetch` REJETTE
  // au lieu de renvoyer une réponse. Sans ce garde, la promesse non gérée remontait en
  // « Unhandled Runtime Error / TypeError: Failed to fetch » (overlay Next) au lieu d'un
  // message lisible : un simple redémarrage du serveur cassait visuellement la page.
  const onNetworkError = useCallback(() => {
    setError("Connexion au serveur perdue — vérifiez votre réseau puis réessayez.");
  }, []);

  // ── Chargeurs et marqueurs mémoïsés ────────────────────────────────────────────────────
  // Déclarés AVANT `reload`, qui les appelle : une liste de dépendances est évaluée PENDANT le
  // rendu, donc citer plus bas une `const` non initialisée lèverait « Cannot access
  // 'loadCheckpoints' before initialization ». Tous ne dépendent que de `missionId` et de
  // `onNetworkError` (stable) : leur identité ne bouge plus, et les effets cessent d'être
  // relancés par des fonctions recréées à chaque rendu.
  const markMissionReviewOpened = useCallback(async () => {
    const res = await fetch(`/api/missions/${missionId}/deliverable/review-open`, { method: "POST" });
    if (res.ok) {
      const d = await res.json();
      setMission((prev) => (prev ? { ...prev, reviewOpenedAt: d.reviewOpenedAt ?? prev.reviewOpenedAt } : prev));
    }
  }, [missionId]);

  const markJalonReviewOpened = useCallback(async (jalonId: string) => {
    const res = await fetch(`/api/missions/${missionId}/jalons/${jalonId}/review-open`, { method: "POST" });
    if (res.ok) {
      const d = await res.json();
      setJalons((prev) => (prev ? prev.map((j) => (j.id === jalonId ? { ...j, reviewOpenedAt: d.reviewOpenedAt ?? j.reviewOpenedAt } : j)) : prev));
    }
  }, [missionId]);

  const loadCheckpoints = useCallback(async () => {
    try {
      const res = await fetchDedupe(`/api/missions/${missionId}/checkpoints`);
      if (res.ok) {
        const d = await res.json();
        setCheckpoints(d.items ?? []);
      }
    } catch {
      onNetworkError();
    }
  }, [missionId, onNetworkError]);

  const loadRejections = useCallback(async () => {
    try {
      const res = await fetchDedupe(`/api/missions/${missionId}/rejections`);
      if (res.ok) {
        const d = await res.json();
        setRejections(d.items ?? []);
      }
    } catch {
      onNetworkError();
    }
  }, [missionId, onNetworkError]);

  const loadAttachments = useCallback(async (jalonId: string) => {
    try {
      const res = await fetchDedupe(`/api/missions/${missionId}/jalons/${jalonId}/attachments`);
      if (res.ok) {
        const d = await res.json();
        setAttachmentsByJalon((prev) => ({ ...prev, [jalonId]: d.items }));
      }
    } catch {
      onNetworkError();
    }
  }, [missionId, onNetworkError]);

  const loadMissionAttachments = useCallback(async () => {
    try {
      const res = await fetchDedupe(`/api/missions/${missionId}/deliverable`);
      if (res.ok) {
        const d = await res.json();
        setMissionAttachments(d.items ?? []);
      }
    } catch {
      onNetworkError();
    }
  }, [missionId, onNetworkError]);

  const reload = useCallback(() => {
    fetchDedupe(`/api/missions/${missionId}`).then((r) => (r.ok ? r.json() : null)).then((m) => {
      setMission(m);
      // « Client ouvre la validation » (règle de synchronisation prestataire/client) : dès que
      // ce tableau charge une mission sans jalon dont le livrable est soumis et pas encore
      // consulté, on le marque ouvert — fait passer le Statut du tableau "Validation" de
      // "En attente" à "En cours" côté client, sans rien changer côté "Soumission" prestataire.
      // Marqueur du CLIENT : l'ouverture par le responsable de chantier n'en est pas une.
      if (m && m.status === "livrable_soumis" && !m.reviewOpenedAt && !estResponsable) markMissionReviewOpened();
    }).catch(onNetworkError);
    fetchDedupe(`/api/missions/${missionId}/jalons`).then((r) => (r.ok ? r.json() : { items: [] })).then((d) => {
      const items: Jalon[] = d.items ?? [];
      setJalons(items);
      setJalonsSequential(d.jalonsSequential === true);
      if (items.length > 0) {
        // Tous les jalons déjà payés (2026-12-31) : l'historique d'un jalon validé reste consultable.
        items.filter((j) => j.status !== "en_attente").forEach((j) => {
          loadAttachments(j.id);
          if (j.status === "livrable_soumis" && !j.reviewOpenedAt && !estResponsable) markJalonReviewOpened(j.id);
        });
      } else {
        loadMissionAttachments();
      }
    }).catch(onNetworkError);
    loadCheckpoints();
    loadRejections();
  }, [missionId, onNetworkError, loadAttachments, loadMissionAttachments, loadCheckpoints, loadRejections, markMissionReviewOpened, markJalonReviewOpened, estResponsable]);

  useEffect(() => {
    reload();
  }, [reload]);
  // Resynchronisation quand l'onglet reprend le focus : l'autre partie (prestataire sur
  // /deliverable) agit dans SON onglet — les choix de progression, le statut et les preuves
  // de CETTE vue reflètent alors l'état réel (2026-09-05).
  //
  // `[reload]` et non `[missionId]` : `reload` ne change que si la mission change, donc
  // l'abonnement est réinstallé exactement aussi souvent qu'avant — mais la liste dit
  // maintenant ce que l'effet consomme, sans masquer l'avertissement.
  useEffect(() => {
    const onFocus = () => reload();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [reload]);

  // Déplie la fiche du jalon en resynchronisant d'abord jalons/mission — la progression
  // déclarée par le prestataire (declaredProgress) a pu changer depuis le chargement de la
  // page (le prestataire agit sur sa propre page, sans lien en temps réel vers celle-ci) :
  // sans ce reload, la fiche dépliée pouvait montrer une valeur périmée au moment précis où
  // le client s'apprête à décider.
  // Ouvre la modale de décision depuis l'EN-TÊTE de carte ("Voir"/"Vérifier") — affiche toutes
  // les preuves courantes du périmètre (aucun lot précis sélectionné).
  function openVerification(key: string) {
    setViewingBatch(null);
    setOpenRowKey(key);
    reload();
    loadConstat(key === "mission" ? null : key);
  }

  // Ouvre la même modale depuis le "Voir" d'une ligne du dropdown "Historique" : la section
  // preuves est alors bornée au LOT relu (lecture + décision, corrélation prestataire
  // 2026-09-05). `reload` rafraîchit l'état (progression…) sans toucher au lot affiché.
  function openBatchReview(batch: HistoryAttachment[], key: string) {
    setViewingBatch(batch);
    setOpenRowKey(key);
    reload();
    loadConstat(key === "mission" ? null : key);
  }

  // Ferme la modale de décision (Échap, ✕, clic sur le fond, bascule de l'en-tête) — remet
  // aussi à zéro le lot relu.
  function closeDecision() {
    setOpenRowKey(null);
    setViewingBatch(null);
  }

  // ── Preuves de CONSTAT du client (GET/POST/DELETE .../constat, voir src/lib/constat.ts).
  //    Elles n'entrent JAMAIS dans le lot du prestataire : les listes de livrable les
  //    excluent côté serveur, elles ne sont ni appréciées ni comptées dans « N preuves ».
  async function loadConstat(jalonId: string | null) {
    const url = jalonId
      ? `/api/missions/${missionId}/constat?jalonId=${jalonId}`
      : `/api/missions/${missionId}/constat`;
    try {
      const res = await fetchDedupe(url);
      if (!res.ok) return;
      const d = await res.json();
      setConstatByScope((prev) => ({ ...prev, [jalonId ?? "mission"]: d.items ?? [] }));
    } catch {
      onNetworkError();
    }
  }

  async function uploadConstatProof(jalonId: string | null, category: string, opts: { file?: File; note?: string }) {
    setError(null);
    setConstatBusy(category);
    const formData = new FormData();
    formData.append("category", category);
    if (jalonId) formData.append("jalonId", jalonId);
    if (opts.file) formData.append("file", opts.file);
    if (opts.note) formData.append("note", opts.note);
    let res: Response;
    try {
      res = await fetch(`/api/missions/${missionId}/constat`, { method: "POST", body: formData });
    } catch {
      setConstatBusy(null);
      onNetworkError();
      return;
    }
    setConstatBusy(null);
    if (!res.ok) {
      setError("Échec de l'ajout de la preuve de constat.");
      return;
    }
    loadConstat(jalonId);
  }

  async function removeConstatProof(jalonId: string | null, attachmentId: string) {
    setError(null);
    let res: Response;
    try {
      res = await fetch(`/api/missions/${missionId}/constat/${attachmentId}`, { method: "DELETE" });
    } catch {
      onNetworkError();
      return;
    }
    if (!res.ok) {
      setError("Échec de la suppression de la preuve de constat.");
      return;
    }
    loadConstat(jalonId);
  }

  // Coordonnées RÉELLES (navigator.geolocation) — jamais de position inventée, même règle que
  // la capture de position côté prestataire.
  function captureConstatGeolocation(jalonId: string | null) {
    if (!navigator.geolocation) {
      setError("La géolocalisation n'est pas disponible sur cet appareil.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => uploadConstatProof(jalonId, "constat_geolocation", { note: `${pos.coords.latitude},${pos.coords.longitude}` }),
      () => setError("Position non capturée — vérifiez l'autorisation de géolocalisation."),
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }

  // Pastille violette de la maquette — la dernière position capturée pour ce périmètre.
  function constatGeoLabel(jalonId: string | null): string | null {
    const items = constatByScope[jalonId ?? "mission"] ?? [];
    const geo = items.filter((p) => p.category === "constat_geolocation").slice(-1)[0];
    const coords = geo ? parseLatLng(geo.note) : null;
    if (!coords) return null;
    return `${coords.lat.toFixed(4)}° N, ${coords.lng.toFixed(4)}° E`;
  }

  // Bouton principal de la maquette (« Enregistrer appréciation + constats ») : confirme le
  // point d'étape au taux constaté et transporte le texte du constat jusqu'au prestataire
  // (POST .../checkpoint, qui le joint à la notification). Ne libère aucun fonds — la
  // validation finale reste un geste distinct, sur l'en-tête de carte.
  //
  // `progress` est FOURNI par l'appelant (la valeur exacte affichée par le curseur,
  // `draftValue`) plutôt que recalculé ici : le curseur retombe sur la progression DÉCLARÉE
  // par le prestataire quand le client n'a encore rien constaté, alors qu'un recalcul local
  // retombait sur `observedProgress` (0). Les deux divergeaient — la modale affichait 50%
  // et le point d'étape enregistrait 0%, sans que rien ne le signale.
  // Appréciation EN LOT (2026-11-25) : les Valider / Rejeter de la modale sont des
  // brouillons ; « Enregistrer appréciation + constat » les envoie ici, en un seul appel
  // (POST .../deliverable/appreciations). Renvoie null en cas d'échec (erreur affichée), sinon
  // le nombre de preuves rejetées — un rejet renvoie la soumission en révision, et il n'y a
  // alors pas de point d'étape à enregistrer.
  async function persistDecisions(row: Row, decisions: AppreciationDraft[]): Promise<{ rejected: number } | null> {
    if (decisions.length === 0) return { rejected: 0 };
    const jalonId = row.scope.kind === "jalon" ? row.scope.jalonId : null;
    const url = jalonId
      ? `/api/missions/${missionId}/jalons/${jalonId}/deliverable/appreciations`
      : `/api/missions/${missionId}/deliverable/appreciations`;
    let res: Response;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decisions }),
      });
    } catch {
      onNetworkError();
      return null;
    }
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(
        data.error === "proof_locked"
          ? "Ces preuves font déjà partie de l'historique (lot décidé entre-temps) — rechargez la page."
          : data.error === "no_deliverable_submitted"
            ? "Cette soumission n'est plus en attente de votre décision."
            : "Échec de l'enregistrement de l'appréciation des preuves."
      );
      return null;
    }
    const data = (await res.json().catch(() => ({}))) as { rejected?: number };
    return { rejected: data.rejected ?? 0 };
  }

  // Après un rejet : la soumission repart en révision chez le prestataire — pas de point
  // d'étape ni de transmission, on referme et on recharge.
  function finishWithRejection(key: string, rejected: number) {
    showToast(`Appréciation enregistrée — ${rejected} preuve${rejected > 1 ? "s" : ""} renvoyée${rejected > 1 ? "s" : ""} en révision au prestataire`);
    setConstatText((prev) => ({ ...prev, [key]: "" }));
    setAttested((prev) => ({ ...prev, [key]: false }));
    closeDecision();
    reload();
    refreshBadges();
  }

  async function saveAppreciationAndConstat(row: Row, progress: number, decisions: AppreciationDraft[] = []) {
    const jalonId = row.scope.kind === "jalon" ? row.scope.jalonId : null;
    const key = jalonId ?? "mission";
    const note = (constatText[key] ?? "").trim();
    setError(null);
    setSubmitting(jalonId ? `${jalonId}:step` : "mission:step");
    const persisted = await persistDecisions(row, decisions);
    if (!persisted) {
      setSubmitting(null);
      return;
    }
    if (persisted.rejected > 0) {
      setSubmitting(null);
      finishWithRejection(key, persisted.rejected);
      return;
    }
    const url = jalonId
      ? `/api/missions/${missionId}/jalons/${jalonId}/checkpoint`
      : `/api/missions/${missionId}/checkpoint`;
    let res: Response;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ progress, note: note || undefined }),
      });
    } catch {
      setSubmitting(null);
      onNetworkError();
      return;
    }
    setSubmitting(null);
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(
        data.error === "progress_regression"
          ? "Le taux constaté ne peut pas être inférieur au dernier point d'étape confirmé."
          : data.error === "proofs_not_validated" || data.error === "proofs_pending"
            ? "Appréciez d'abord chaque preuve du lot courant."
            : "Échec de l'enregistrement de l'appréciation et du constat."
      );
      return;
    }
    // Clôture automatique à 100 % (2026-11-25) : la réponse porte le résultat de la validation
    // finale déclenchée dans la foulée. Un blocage n'annule pas le point d'étape (enregistré) :
    // on dit au client pourquoi le solde n'est pas parti.
    const data = (await res.json().catch(() => ({}))) as { finalValidation?: { httpStatus?: number; error?: string; missing?: number; currency?: string; payoutPending?: boolean } | null };
    const fv = data.finalValidation;
    if (fv && (fv.httpStatus ?? 200) >= 400) {
      setError(
        fv.error === "escrow_insufficient"
          ? `Point d'étape à 100 % enregistré, mais le séquestre ne couvre pas le solde (il manque ${Math.round(fv.missing ?? 0).toLocaleString("fr-FR")} ${fv.currency ?? ""}). Rechargez le séquestre pour terminer la mission.`
          : fv.error === "verification_required"
            ? "Point d'étape à 100 % enregistré. La mission se terminera après la transmission du responsable de chantier."
            : "Point d'étape à 100 % enregistré, mais la clôture n'a pas pu être déclenchée. Utilisez « Valider — libérer »."
      );
      setSubmitting(null);
      reload();
      refreshBadges();
      return;
    }
    showToast(
      progress >= 100
        ? `${jalonId ? "Jalon terminé" : "Mission terminée"} — ${fv?.payoutPending ? "le versement partira dès que le compte du prestataire sera vérifié" : "versement du solde au prestataire déclenché"}`
        : `Taux ${progress}% et constat enregistrés — prestataire notifié`
    );
    setConstatText((prev) => ({ ...prev, [key]: "" }));
    setAttested((prev) => ({ ...prev, [key]: false }));
    closeDecision();
    reload();
    refreshBadges();
  }

  // Mode OPR — geste du RESPONSABLE : enregistre l'avancement constaté (observe-progress, sans
  // effet financier) puis, à 100 %, TRANSMET le livrable au client pour validation définitive.
  // Ses observations de terrain accompagnent la transmission.
  async function saveVerification(row: Row, progress: number, decisions: AppreciationDraft[] = []) {
    const jalonId = row.scope.kind === "jalon" ? row.scope.jalonId : null;
    const key = jalonId ?? "mission";
    const note = (constatText[key] ?? "").trim();
    const base = jalonId ? `/api/missions/${missionId}/jalons/${jalonId}` : `/api/missions/${missionId}`;
    setError(null);
    setSubmitting(jalonId ? `${jalonId}:step` : "mission:step");
    const persisted = await persistDecisions(row, decisions);
    if (!persisted) {
      setSubmitting(null);
      return;
    }
    if (persisted.rejected > 0) {
      setSubmitting(null);
      finishWithRejection(key, persisted.rejected);
      return;
    }
    try {
      if (progress > row.observedProgress) {
        const res = await fetch(`${base}/observe-progress`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ progress }),
        });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          setSubmitting(null);
          setError(data.error === "progress_regression" ? "Le taux constaté ne peut pas redescendre." : "Échec de l'enregistrement du constat.");
          return;
        }
      }
      if (progress >= 100) {
        const res = await fetch(jalonId ? `${base}/verification` : `${base}/deliverable/verification`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ note: note || undefined }),
        });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          setSubmitting(null);
          setError(
            data.error === "proofs_not_validated" || data.error === "proofs_pending"
              ? "Appréciez d'abord chaque preuve du lot courant."
              : "Échec de la transmission au client."
          );
          return;
        }
      }
    } catch {
      setSubmitting(null);
      onNetworkError();
      return;
    }
    setSubmitting(null);
    showToast(progress >= 100 ? "Vérification transmise au client pour validation définitive" : `Avancement constaté à ${progress}% — client notifié`);
    setConstatText((prev) => ({ ...prev, [key]: "" }));
    setAttested((prev) => ({ ...prev, [key]: false }));
    closeDecision();
    reload();
    refreshBadges();
  }

  useEffect(() => {
    if (!openRowKey) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setOpenRowKey(null);
        setViewingBatch(null);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openRowKey]);

  async function handleRelease() {
    setError(null);
    setSubmitting("mission:submit");
    const res = await fetch(`/api/missions/${missionId}/escrow/release`, { method: "POST" });
    setSubmitting(null);
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(
        data.error === "progress_incomplete"
          ? "La progression constatée doit atteindre 100% avant de valider."
          : data.error === "verification_required"
            ? "Le responsable de chantier doit d'abord vérifier et vous transmettre ce livrable."
            : "Échec de la libération des fonds — vérifiez qu'un livrable a été soumis."
      );
      return;
    }
    router.push("/client/dashboard");
  }




  // "Validation partielle" — confirme et archive un point d'étape (progress courant, même
  // valeur que le curseur) SANS libérer de fonds ni changer le statut du jalon/mission :
  // distinct de validateJalon/handleRelease (voir POST .../checkpoint pour le rationale
  // complet). Disponible tant qu'un livrable est soumis, à n'importe quel niveau de
  // progression — pas seulement à 100%.


  async function validateJalon(jalonId: string) {
    setError(null);
    setSubmitting(`${jalonId}:submit`);
    const res = await fetch(`/api/missions/${missionId}/jalons/${jalonId}/validate`, { method: "POST" });
    setSubmitting(null);
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(
        data.error === "progress_incomplete"
          ? "La progression constatée doit atteindre 100% avant de valider."
          : data.error === "verification_required"
            ? "Le responsable de chantier doit d'abord vérifier et vous transmettre ce jalon."
            : "Échec de la validation — vérifiez qu'un livrable a été soumis pour ce jalon."
      );
      return;
    }
    const j = jalons?.find((x) => x.id === jalonId);
    // Même règle que le bouton : on annonce le montant réellement libéré, retenue déduite.
    showToast(
      j
        ? `Jalon validé — ${releasableBeforeRetention(j.montant, retentionRate).toLocaleString("fr-FR")} ${mission?.currency ?? "XOF"} en cours de libération`
        : "Jalon validé — freelance notifié"
    );
    setOpenRowKey(null);
    reload();
    refreshBadges();
  }


  if (!mission || jalons === null) return <div className="py-16 text-center text-[14px] text-[#6B6478]">Chargement...</div>;

  const usesJalons = jalons.length > 0;
  const currency = mission.currency;
  const rows: Row[] = usesJalons
    ? jalons.map((j) => ({
        key: j.id,
        ordre: j.ordre,
        titre: j.titre,
        montant: j.montant,
        currency,
        statusLabel: (JALON_STATUS[j.status] ?? { label: j.status, color: "text-[#6B6478]" }).label,
        // Validé par le client (versement en cours ou bloqué) : plus rien à décider (2026-12-02).
        canDecide: j.status === "livrable_soumis" && !j.clientValidatedAt,
        declaredProgress: j.declaredProgress,
        observedProgress: j.observedProgress,
        attachments: attachmentsByJalon[j.id] ?? [],
        status: j.status,
        reviewOpenedAt: j.reviewOpenedAt,
        submittedAt: j.submittedAt ?? null,
        completeSubmittedAt: j.completeSubmittedAt ?? null,
        scope: { kind: "jalon", jalonId: j.id },
        verifiedAt: j.verifiedAt ?? null,
        verificationNote: j.verificationNote ?? null,
        rejectionNote: j.status === "rejete" && j.rejectionReason ? `${j.rejectionReason} (révision n°${j.revisionCount})` : null,
      }))
    : [{
        key: "mission",
        ordre: 1,
        titre: mission.titre,
        montant: mission.contractPrice ?? mission.budget,
        currency,
        statusLabel: mission.status === "livrable_soumis" && mission.clientValidatedAt ? "Validée — versement en cours" : missionEscrowStatusLabel(mission.status),
        // Validée par le client : le statut reste « livrable soumis » jusqu'à la confirmation du
        // versement (ou la levée d'un blocage), mais la décision est prise (2026-12-02).
        canDecide: mission.status === "livrable_soumis" && !mission.clientValidatedAt,
        declaredProgress: mission.declaredProgress,
        observedProgress: mission.observedProgress,
        attachments: missionAttachments,
        status: mission.status,
        reviewOpenedAt: mission.reviewOpenedAt,
        submittedAt: mission.submittedAt ?? null,
        completeSubmittedAt: mission.completeSubmittedAt ?? null,
        scope: { kind: "mission" as const },
        verifiedAt: mission.verifiedAt ?? null,
        verificationNote: mission.verificationNote ?? null,
      }];
  const checkpointsOf = (row: Row) => checkpoints.filter((c) => c.jalonId === (row.scope.kind === "jalon" ? row.scope.jalonId : null));
  const progressOf = (row: Row) => Math.min(100, Math.max(cumulativeCheckpointProgress(checkpointsOf(row)) ?? 0, row.observedProgress));

  // Noms et initiales des deux parties, affichés dans l'en-tête de la modale.
  const clientDisplayName = identity?.name ?? "Client";
  const clientInitials = identity?.initials ?? initialsFromName(clientDisplayName, "CL");
  const providerDisplayName =
    personFullName(providerParty) || "Prestataire";
  const providerInitials = initialsFromName(providerDisplayName, "PR");

  // Le message "Seul le client peut déclencher les mouvements d'escrow" reste porté par la
  // page hôte (déjà affiché une fois pour toute la section escrow) — pas de doublon ici.
  if (estResponsable ? !mission.isSiteManager : !mission.isOwner) return null;
  const opr = validationMode === "opr";
  // Client en OPR : il CONSULTE ce que le responsable a vérifié, puis valide définitivement.
  const clientOpr = opr && !estResponsable;

  return (
    <div>
      <div className="bg-white border border-[#E7E2F0] rounded-xl overflow-hidden">
        <MissionSummaryHeader
          missionId={missionId}
          progress={overallProgress(rows.map((r) => ({ montant: r.montant, percent: progressOf(r) })))}
          refreshKey={rows.map((r) => `${r.status}:${r.observedProgress}`).join()}
        />
        <div className="space-y-3 px-4 pb-4 empty:hidden lg:px-5">
          {alerts}
          {opr && (
            <p className="text-[13px] text-[#6B6478]">
              {estResponsable
                ? "Appréciez les preuves, constatez l'avancement, puis transmettez au client."
                : "Le responsable de chantier vérifie les preuves ; vous prononcez la validation définitive."}
            </p>
          )}
        </div>
        <ScopeListHeader single={!usesJalons} />
        <ul className="border-t border-[#E7E2F0] lg:border-t-0">
          {rows.map((row) => {
            const rowScopeKey = row.scope.kind === "jalon" ? row.scope.jalonId : null;
            const rowCheckpoints = checkpointsOf(row);
            const rowRejections = rejections.filter((r) => r.jalonId === rowScopeKey);
            // Même modèle que la vue prestataire — historique versionné + barre bicolore
            // ferme/hachurée (voir mission-history-table.tsx).
            const historyRows = buildHistoryRows(row.attachments, rowCheckpoints, rowRejections, row.montant, row.ordre);
            // Taux cumulé CONFIRMÉ (monotone) : le plus haut niveau jamais confirmé par un
            // point d'étape — un point d'étape en baisse (régression) ne fait pas reculer la
            // barre/l'en-tête (voir cumulativeCheckpointProgress).
            const totalPercent = cumulativeCheckpointProgress(rowCheckpoints) ?? 0;
            // Rien de neuf à vérifier depuis le dernier point d'étape confirmé : le
            // prestataire n'a pas déclaré plus de progression depuis (sa seule façon de
            // signaler une avancée tant que le statut reste "livrable_soumis" — il ne peut
            // pas resoumettre de nouvelles preuves sans un rejet préalable, voir
            // canSubmitJalonDeliverable). "Voir" plutôt que "Vérifier" : reconsulter ce qui
            // a déjà été traité, pas une nouvelle décision à prendre.
            const latestChecked = cumulativeCheckpointProgress(rowCheckpoints);
            const hasNothingNewToDecide = latestChecked !== null && row.declaredProgress <= latestChecked;
            const isOpen = openRowKey === row.key;

            const jalonId = row.scope.kind === "jalon" ? row.scope.jalonId : null;
            const draftKey = jalonId ?? "mission";
            // Point de départ du curseur : le brouillon local en cours d'édition, sinon la
            // dernière progression constatée ENREGISTRÉE (le client a déjà vérifié une
            // fois), sinon — première vérification — la progression déclarée par le
            // prestataire comme base réaliste plutôt qu'un 0% arbitraire. Reste une
            // SUGGESTION : la validation exige toujours un geste explicite.
            // PLANCHER du curseur « Taux d'exécution constaté sur site » = cumul DÉJÀ CONFIRMÉ
            // fermement (`totalPercent`, le plus haut point d'étape jamais validé). Une fois
            // 50% confirmés sur le lot 01-V1, ces 50% sont définitivement acquis : le lot
            // suivant (01-V2) ne se constate qu'entre 50% et 100%, jamais en dessous — sinon
            // le cumul reculerait, et le total des tranches successives pourrait dépasser
            // 100%. La règle existait déjà côté serveur (POST .../checkpoint refuse en
            // `progress_regression`) mais l'écran laissait descendre jusqu'à 0 : le client ne
            // découvrait le refus qu'après avoir tout saisi.
            // Plancher = le PLUS HAUT entre ce cumul et le dernier taux constaté
            // (`observedProgress`, 2026-11-25) : c'est lui que le serveur compare (POST
            // .../checkpoint et .../observe-progress refusent tout taux inférieur), et il peut
            // dépasser les points d'étape — constat sans point d'étape, validation de lot,
            // constat du responsable en OPR. Même calcul que le curseur du prestataire.
            const progressFloor = Math.max(totalPercent, row.observedProgress);
            // La valeur affichée ne peut jamais partir sous le plancher — y compris quand la
            // progression déclarée par le prestataire (valeur de départ suggérée) est plus
            // basse que ce qui est déjà acquis.
            // Client en OPR : le taux est celui CONSTATÉ par le responsable, non modifiable.
            const draftValue = clientOpr
              ? Math.max(row.observedProgress, progressFloor)
              : Math.max(observedDraft[draftKey] ?? (row.observedProgress || row.declaredProgress), progressFloor);
            const savingStep = submitting === (jalonId ? `${jalonId}:step` : "mission:step");
            const savingDecision = submitting === (jalonId ? `${jalonId}:submit` : "mission:submit");
            const canValidate = row.observedProgress >= 100;

            // Lot COURANT (preuves "ouvertes") = soumises après la dernière décision de LOT
            // (point d'étape/rejet global, append-only) — ce sont elles que le client doit
            // apprécier (Valider/Rejeter) avant toute validation globale (2026-09-05).
            const lotDecisions = [...rowCheckpoints, ...rowRejections];
            const lastLotDecisionAt = lotDecisions.length
              ? new Date(Math.max(...lotDecisions.map((d) => new Date(d.createdAt).getTime())))
              : null;
            const openProofsRow = lastLotDecisionAt
              ? row.attachments.filter((a) => new Date(a.createdAt).getTime() > lastLotDecisionAt.getTime())
              : row.attachments;
            const appreciableIds = new Set(openProofsRow.map((a) => a.id));
            const openPendingCount = openProofsRow.filter((a) => !a.appreciation).length;
            const openRejectedCount = openProofsRow.filter((a) => a.appreciation === "rejetee").length;
            const proofsReady = openPendingCount === 0 && openRejectedCount === 0;

            // Versions soumises, les mêmes que chez le prestataire (src/lib/history-row-status.ts).
            const clientHistoryRows = historyRows.filter((r) => r.kind === "preuve");
            const currentStatus =
              row.scope.kind === "jalon" ? normalizeJalonSubmissionStatus(row.status) : normalizeMissionSubmissionStatus(row.status);
            // Preuves montrées dans la modale d'appréciation : le lot relu depuis le dropdown
            // (viewingBatch — historique, lecture seule) ou, depuis l'en-tête, le lot COURANT
            // (openProofsRow — les preuves à apprécier). `viewedVersion` alimente le
            // sous-titre de la modale ("lot 01-V1 — 3 preuves").
            const viewedVersion =
              viewingBatch && viewingBatch.length > 0
                ? historyRows.find((h) => h.kind === "preuve" && sameBatchIds(h.batchAttachments, viewingBatch))
                : undefined;
            const proofsShown: ProofLike[] = viewingBatch && viewingBatch.length > 0 ? viewingBatch : openProofsRow;
            // Révision (2026-11-25) : preuves rejetées que les corrections affichées remplacent,
            // et version révisée (« 01-V1 » pour un lot « 01-V1-R1 ») — la modale les montre
            // côte à côte, comme la modale de révision du prestataire.
            const replacedIds = new Set(proofsShown.map((p) => p.replacesId).filter((id): id is string => !!id));
            const revisionOriginals = Object.fromEntries(
              row.attachments.filter((a) => replacedIds.has(a.id)).map((a) => [a.id, a])
            );
            const shownHistoryRow = viewedVersion ?? [...clientHistoryRows].reverse().find((h) => sameBatchIds(h.batchAttachments, proofsShown));
            const revisionOf = shownHistoryRow?.version.match(/^(.*)-R\d+$/)?.[1] ?? null;
            // Bouton "Apprécier" (2026-09-08, maquette Flexwork-Modal-Appreciation-Preuves.html
            // — renommé depuis "Vérifier") — équivalent CLIENT de "Soumettre preuve" côté
            // prestataire (même position dans l'en-tête, juste avant le chevron) : "Voir" une
            // fois qu'il n'y a plus rien de neuf à décider, "Apprécier" tant qu'une décision
            // reste possible (row.canDecide) — pas de bouton du tout au-delà (statut déjà réglé).
            const verifyLabel = hasNothingNewToDecide || clientOpr ? "Voir" : estResponsable ? "Vérifier" : "Apprécier";
            // Mode OPR : transmission du responsable pour CE livrable.
            const transmis = !!row.verifiedAt;
            const done = row.observedProgress >= 100 || totalPercent >= 100 || ["valide", "libere", "validee", "cloturee"].includes(row.status);
            const rejectedProofs = done ? [] : openProofsRow.filter((a) => a.appreciation === "rejetee");
            const marker = closureMarker({ missionStatus: mission.status, scope: row.scope.kind, scopeStatus: row.status });
            const rowStatusBadge = done
              ? row.scope.kind === "jalon" && marker.credited ? { ...COMPLETED_BADGE, label: "Payé" } : completionBadge(mission.status)
              : scopeStatusBadge(mission.status, row.scope.kind === "jalon" ? row.status : null);
            const toFund = (row.scope.kind === "jalon" ? row.status === "en_attente" : row.status === "contrat_signe") && mission.status !== "contrat_genere" && !isMissionFundingClosed(mission.status);
            const locked = toFund && !singleFunding && !!jalonId && !canHoldJalonSequential(row.status, row.ordre, jalons, jalonsSequential);

            // Une ligne, une action : décider, payer, ou savoir qui l'on attend.
            const action = row.canDecide ? (
              <>
                <button
                  onClick={() => {
                    // « Voir » : rien de neuf à décider → suivi en LECTURE SEULE, pas la
                    // modale d'appréciation (2026-11-25).
                    if (verifyLabel === "Voir") {
                      setFollowUpKey(row.key);
                      reload();
                      loadConstat(jalonId);
                      return;
                    }
                    if (isOpen) closeDecision();
                    else openVerification(row.key);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#FFF6E3] border border-[#FCD34D] text-[#92400E] text-[13px] font-semibold hover:brightness-95"
                >
                  <BadgeCheck className="w-3.5 h-3.5" aria-hidden />
                  {verifyLabel}
                </button>
                {/* Validation FINALE (libération des fonds), hors modale : le client seul, à 100 %
                    constatés et toutes les preuves du lot validées ; en OPR, après transmission.
                    Montant réellement transmis au PSP, retenue de garantie déduite. */}
                {!estResponsable && canValidate && proofsReady && (!opr || transmis) && (
                  <button
                    disabled={savingDecision}
                    onClick={() => (jalonId ? validateJalon(jalonId) : handleRelease())}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#4C1D95] text-white text-[13px] font-semibold whitespace-nowrap hover:bg-[#3B1578] disabled:opacity-50"
                  >
                    {savingDecision
                      ? "Envoi..."
                      : `Valider — ${releasableBeforeRetention(row.montant, retentionRate).toLocaleString("fr-FR")} ${row.currency}`}
                  </button>
                )}
              </>
            ) : done ? (
              !marker.credited && <Waiting title={marker.title}>Versement en cours</Waiting>
            ) : locked ? (
              <Waiting title="Ce jalon se finance une fois le précédent validé">Après le jalon précédent</Waiting>
            ) : toFund ? (
              estResponsable ? (
                <Waiting>Paiement du client attendu</Waiting>
              ) : (
                <Link
                  href={`/missions/${missionId}/escrow${!singleFunding && jalonId ? `?jalon=${jalonId}` : ""}`}
                  className="inline-flex items-center px-3 py-1.5 rounded-full bg-[#047857] text-white text-[13px] font-semibold hover:bg-[#065F46] whitespace-nowrap"
                  style={{ textDecoration: "none" }}
                  title="Mettre les fonds sous séquestre pour que le prestataire puisse travailler"
                >
                  {singleFunding || !jalonId ? "Financer la mission" : "Financer ce jalon"}
                </Link>
              )
            ) : row.status === "rejete" || rejectedProofs.length > 0 ? (
              <Waiting title="Vous avez rejeté des preuves : le prestataire doit soumettre une version corrigée">Version corrigée attendue</Waiting>
            ) : ["fonds_sous_sequestre", "en_cours"].includes(row.status) ? (
              <Waiting title="Fonds sous séquestre : le prestataire exécute et soumettra ses preuves">En attente des preuves</Waiting>
            ) : null;

            // Libération automatique (acceptation tacite, src/lib/tacit-acceptance.ts) : annoncée une
            // fois l'exécution constatée à 100 % sans paiement autorisé ; suspendue en médiation.
            const releaseAt =
              !estResponsable && row.canDecide && progressFloor >= 100 && mission.status !== "mediation_ouverte"
                ? tacitReleaseDate(row.completeSubmittedAt, acceptanceDeadlineDays)
                : null;
            const releaseDays = releaseAt ? Math.max(0, Math.ceil((releaseAt.getTime() - Date.now()) / 86_400_000)) : 0;
            const lastVersion = clientHistoryRows[clientHistoryRows.length - 1];

            return (
              <ScopeRow
                key={row.key}
                ordre={jalonId ? row.ordre : undefined}
                titre={jalonId ? row.titre : "Livrable de la mission"}
                versions={
                  lastVersion
                    ? {
                        last: lastVersion.version,
                        // Déposées mais pas encore soumises : rien à apprécier pour l'instant.
                        proofs: currentStatus === "draft" && lastVersion.outcome === "envoyee" ? "en préparation" : lastVersion.proofsLabel,
                      }
                    : null
                }
                montant={row.montant}
                currency={row.currency}
                percent={progressOf(row)}
                badge={rowStatusBadge}
                action={action}
                details={
                  <>
                    <RowHistoryTable
                      rows={clientHistoryRows}
                      onViewBatch={(batch) => openBatchReview(batch, row.key)}
                      onReadOnly={(cumulative, version, outcome) =>
                        setReadOnlyBatch({ version, rejected: outcome === "rejetee", attachments: readOnlyProofs(cumulative, outcome) })
                      }
                      view="client"
                      currentStatus={currentStatus}
                      reviewOpenedAt={row.reviewOpenedAt}
                    />
                    {!estResponsable && jalonId && row.canDecide && canOpenMediation(mission.status, mission.workValidated) && (
                      <p className="border-t border-[#EFEAF8] px-4 py-2.5 text-[13px] text-[#6B6478] lg:px-5">
                        Désaccord sur ce jalon ?{" "}
                        <Link href={`/missions/${missionId}/mediation?jalon=${jalonId}`} className="font-semibold text-[#B42318] hover:underline">
                          Ouvrir un litige
                        </Link>{" "}
                        — l&apos;argent est bloqué tout de suite.
                      </p>
                    )}
                    {/* Jalon validé (2026-12-14) : plus de litige possible sur lui — corrections à
                        l'amiable, ou avenant réclamé par le prestataire. */}
                    {!estResponsable && jalonId && (row.status === "valide" || row.status === "libere") && canOpenMediationAtStatus(mission.status) && (
                      <p className="border-t border-[#EFEAF8] px-4 py-2.5 text-[13px] text-[#6B6478] lg:px-5">
                        Étape validée : plus de litige possible.{" "}
                        <Link href={`/missions/${missionId}/mediation?jalon=${jalonId}#jalons-valides`} className="font-semibold text-[#4C1D95] hover:underline">
                          Corrections ou avenant
                        </Link>
                      </p>
                    )}
                  </>
                }
                modals={
                  <>
                    {followUpKey === row.key && (
                      <MissionFollowUpModal
                        scopeLabel={jalonId ? `Jalon ${row.ordre} — ${row.titre}` : row.titre}
                        observedProgress={Math.max(row.observedProgress, totalPercent)}
                        declaredProgress={row.declaredProgress}
                        budget={row.montant}
                        currency={row.currency}
                        proofs={row.attachments}
                        checkpoints={rowCheckpoints}
                        constatProofs={constatByScope[draftKey] ?? []}
                        location={{ mode: mission?.mode, pays: mission?.pays, ville: mission?.ville, quartier: mission?.quartier }}
                        verificationNote={row.verificationNote}
                        onClose={() => setFollowUpKey(null)}
                      />
                    )}

                    {/* Modale « Apprécier les preuves + Constat » — reproduction intégrale de la
                        maquette Flexwork-Modal-Client-Validation-Preuve.html (2026-09-08).
                        Ouverte par « Apprécier »/« Voir » de l'en-tête (lot COURANT) ou par
                        « Voir » d'une ligne du dropdown « Historique » (lot relu, actions
                        fermées). Remplace la modale de décision précédente (2 colonnes,
                        récapitulatif + actions globales) : le rejet PAR PREUVE y est le chemin de
                        rejet — côté serveur il rejette déjà automatiquement la soumission — et la
                        validation finale (libération des fonds) a migré sur l'en-tête de carte,
                        hors modale, comme dans la maquette. */}
                    {isOpen && (
                      <ClientProofValidationModal
                        open
                        onClose={closeDecision}
                        scopeLabel={viewedVersion ? `Lot ${viewedVersion.version}` : jalonId ? `Jalon ${row.ordre}` : "Livrable"}
                        statusLabel={row.statusLabel}
                        clientName={clientDisplayName}
                        clientInitials={clientInitials}
                        providerName={providerDisplayName}
                        providerInitials={providerInitials}
                        proofs={proofsShown}
                        originals={revisionOriginals}
                        revisionOf={revisionOf}
                        appreciableIds={row.canDecide && !clientOpr && !(estResponsable && transmis) ? appreciableIds : new Set<string>()}
                        error={error}
                        observedProgress={draftValue}
                        minProgress={progressFloor}
                        onObservedProgressChange={(value) => setObservedDraft((prev) => ({ ...prev, [draftKey]: Math.max(value, progressFloor) }))}
                        constatText={constatText[draftKey] ?? ""}
                        onConstatTextChange={(value) => setConstatText((prev) => ({ ...prev, [draftKey]: value }))}
                        geoLabel={constatGeoLabel(jalonId)}
                        onCaptureGeo={() => captureConstatGeolocation(jalonId)}
                        constatProofs={constatByScope[draftKey] ?? []}
                        constatBusyCategory={constatBusy}
                        onAddConstatFile={(category, file) => uploadConstatProof(jalonId, category, { file })}
                        onRemoveConstat={(id) => removeConstatProof(jalonId, id)}
                        attested={attested[draftKey] ?? false}
                        onAttestedChange={(value) => setAttested((prev) => ({ ...prev, [draftKey]: value }))}
                        onSave={(decisions) => (estResponsable ? saveVerification(row, draftValue, decisions) : saveAppreciationAndConstat(row, draftValue, decisions))}
                        saving={savingStep}
                        saveLabel={
                          estResponsable
                            ? draftValue >= 100
                              ? "Enregistrer et transmettre au client"
                              : "Enregistrer le constat"
                            : clientOpr
                              ? "Confirmer le point d'étape vérifié"
                              : undefined
                        }
                        progressReadOnly={clientOpr}
                        progressNotice={
                          clientOpr
                            ? `Taux constaté par le responsable chantier : ${row.observedProgress}%. Vous le confirmez sans le modifier.`
                            : null
                        }
                        saveDisabledReason={
                          !row.canDecide
                            ? "Ce périmètre n'est plus en attente de décision."
                            // Les décisions par preuve sont désormais des brouillons de la modale
                            // (2026-11-25) : seule l'appréciation du RESPONSABLE (client en OPR, qui
                            // n'apprécie pas lui-même) doit être déjà enregistrée.
                            : !proofsReady && clientOpr
                              ? "Le responsable chantier doit d'abord apprécier chaque preuve."
                              : estResponsable && transmis
                                ? "Déjà transmis au client — en attente de sa validation définitive."
                                : clientOpr && row.observedProgress <= totalPercent
                                  ? "Aucun nouvel avancement vérifié par le responsable depuis le dernier point d'étape."
                                  : null
                        }
                      />
                    )}
                  </>
                }
              >
                {releaseAt && (
                  <p className="rounded-lg border border-[#BFDBFE] bg-[#EAF1FF] px-3 py-2 text-[13px] text-[#1E3A8A]">
                    <strong>Libération automatique le {releaseAt.toLocaleDateString("fr-FR", { day: "numeric", month: "long" })}</strong>
                    {releaseDays > 0 ? ` (dans ${releaseDays} jour${releaseDays > 1 ? "s" : ""})` : ""} : sans réponse de votre part, le prestataire est payé.
                  </p>
                )}
                {!estResponsable && row.canDecide && canValidate && retentionAmount(row.montant, retentionRate) > 0 && (
                  <p className="text-[13px] text-[#92400E]">
                    {retentionAmount(row.montant, retentionRate).toLocaleString("fr-FR")} {row.currency} retenus en garantie, versés à la validation du dernier jalon.
                  </p>
                )}
                {opr && row.canDecide && !transmis && <p className="text-[13px] text-[#92400E]">En vérification par le responsable de chantier.</p>}
                {/* Observations transmises par le responsable de chantier (mode OPR). */}
                {opr && transmis && (
                  <p className="text-[13px] text-[#1D4ED8] bg-[#EAF1FF] border border-[#BFDBFE] rounded-lg px-2.5 py-1.5">
                    Vérifié par le responsable chantier le {new Date(row.verifiedAt!).toLocaleDateString("fr-FR")}
                    {row.verificationNote ? ` — « ${row.verificationNote} »` : ""}
                    {estResponsable ? " · transmis au client." : ""}
                  </p>
                )}
                {row.rejectionNote && <p className="text-[13px] text-[#B42318]">Motif : {row.rejectionNote}</p>}
                {/* Preuves rejetées du lot courant — les MÊMES que le prestataire voit à corriger. */}
                {rejectedProofs.map((p) => (
                  <RejectedProof key={p.id} proof={p} newProofLabel="Nouvelle preuve demandée au prestataire." />
                ))}
              </ScopeRow>
            );
          })}
        </ul>
      </div>

      {readOnlyBatch && (
        <ProofBatchModal
          attachments={readOnlyBatch.attachments}
          onClose={() => setReadOnlyBatch(null)}
          title={readOnlyBatch.rejected ? "Preuves validées et rejetées" : "Preuves validées définitivement"}
          subtitle={
            readOnlyBatch.rejected
              ? `Lecture seule — toutes les preuves validées et rejetées jusqu'à la version ${readOnlyBatch.version}, avec le motif de chaque rejet.`
              : `Lecture seule — toutes les preuves validées jusqu'à la version ${readOnlyBatch.version}. Elles sont acquises et ne peuvent plus être modifiées.`
          }
          emptyMessage={`Aucune preuve appréciée jusqu'à la version ${readOnlyBatch.version}.`}
        />
      )}

      {/* Toast de confirmation — maquette Flexwork-Modal-Appreciation-Preuves.html
          (2026-09-08), auto-masqué après 3s (showToast). */}
      {toast && (
        <div className="fixed bottom-4 right-4 z-[60] max-w-[320px] rounded-xl bg-[#191224] text-white shadow-2xl px-4 py-3 flex items-start gap-2 text-[14px]">
          <span className="flex-1">{toast}</span>
          <button onClick={() => setToast(null)} className="shrink-0 w-5 h-5 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center text-[12px]" aria-label="Fermer">
            ✕
          </button>
        </div>
      )}
    </div>
  );
}
