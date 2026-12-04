"use client";

/**
 * Modale « Apprécier les preuves + Constat » — reproduction intégrale de la maquette
 * Flexwork-Modal-Client-Validation-Preuve.html (2026-09-08), branchée sur les vraies preuves
 * du livrable : grille de vignettes 4/3 avec badge d'état (En attente / Validée • 100% /
 * Rejetée) et actions Valider / Rejeter par preuve, sous-modale de rejet (raison prédéfinie +
 * motif ≥ 4 caractères + « Demander nouvelle preuve »), bloc « Votre constat sur site »
 * (curseur de taux constaté + raccourcis + texte du constat + capture de position + preuves
 * de constat du client), et pied « N/M preuves appréciées • Taux site X% • K preuve(s)
 * constat ».
 *
 * Remplace la modale de décision précédente de ValidationClientView (2 colonnes,
 * récapitulatif + actions globales). Rappel de cohérence métier : il n'y a plus de bouton
 * « Rejeter » global — côté serveur, le rejet d'UNE preuve rejette déjà automatiquement la
 * soumission (voir autoRejectSubmissionOperations, src/lib/proof-appreciation.ts), donc le
 * rejet par preuve de la maquette EST le chemin de rejet. La validation finale (libération
 * des fonds) reste, elle, hors modale : elle vit sur la carte du jalon/de la mission.
 *
 * Composant PUREMENT présentiel — la vue reste propriétaire des appels réseau.
 */

import { useEffect, useRef, useState } from "react";
import { parseLatLng } from "@/lib/proof-format";
import { formatFileSize } from "@/lib/proof-format";
import { Maximize2 } from "lucide-react";
import { ProofThumb, ProofViewer } from "@/components/proofs/ProofViewer";
import type { HistoryAttachment } from "@/components/mission-history-table";

// Raisons de rejet — liste et libellés de la maquette, dans son ordre.
const CLIENT_REJECT_REASONS = [
  "Non conforme CCTP",
  "Qualité insuffisante",
  "Document illisible",
  "Hors délai",
  "Localisation non vérifiée",
  "Sécurité",
  "Autre",
] as const;

// Les 4 onglets de la sous-modale « Ajouter vos preuves de constat », avec la catégorie
// applicative correspondante (voir src/lib/constat.ts).
const CONSTAT_TABS: { label: string; category: string; accept?: string }[] = [
  { label: "Photos", category: "constat_photo", accept: "image/*" },
  { label: "Vidéos", category: "constat_video", accept: "video/*" },
  { label: "Documents", category: "constat_document", accept: ".pdf,.doc,.docx,.zip" },
  { label: "Géoloc", category: "constat_geolocation" },
];

export type ReviewProof = {
  id: string;
  category: string;
  note: string | null;
  fileName: string | null;
  mimeType?: string | null;
  size?: number | null;
  createdAt: string;
  url: string | null;
  appreciation?: string | null;
  rejectionReason?: string | null;
  rejectionMotif?: string | null;
  requestNewProof?: boolean;
  /** Révision (2026-11-25) : preuve rejetée que celle-ci corrige. */
  replacesId?: string | null;
};

export type ConstatProof = {
  id: string;
  category: string;
  note: string | null;
  fileName: string | null;
  mimeType?: string | null;
  size?: number | null;
  createdAt: string;
  url: string | null;
};

export type RejectPayload = { reason: string; motif: string; requestNewProof: boolean };

/** Décision de BROUILLON sur une preuve (2026-11-25) : Valider / Rejeter ne sont plus envoyés
 *  sur-le-champ — ils restent modifiables ou supprimables dans la modale, et seul « Enregistrer
 *  appréciation + constat » les transmet, toutes ensemble (POST .../deliverable/appreciations). */
export type AppreciationDraft =
  | { attachmentId: string; action: "validee" }
  | { attachmentId: string; action: "rejetee"; reason: string; motif: string; requestNewProof: boolean };

// Libellé de catégorie affiché sous chaque vignette (« 2,3 Mo • Photos »).
const CATEGORY_LABEL: Record<string, string> = {
  photo: "Photos",
  video: "Vidéos",
  document: "Documents",
  geolocation: "Géolocalisation",
  other: "Autres",
};


function proofName(proof: { fileName: string | null; note: string | null }): string {
  if (proof.fileName) return proof.fileName;
  const coords = parseLatLng(proof.note);
  if (coords) return `${coords.lat.toFixed(4)}N ${coords.lng.toFixed(4)}E`;
  return proof.note ?? "Preuve";
}

export default function ClientProofValidationModal({
  open,
  onClose,
  scopeLabel,
  statusLabel,
  clientName,
  clientInitials,
  providerName,
  providerInitials,
  proofs: rawProofs,
  appreciableIds,
  error,
  observedProgress,
  minProgress,
  onObservedProgressChange,
  constatText,
  onConstatTextChange,
  geoLabel,
  onCaptureGeo,
  constatProofs,
  constatBusyCategory,
  onAddConstatFile,
  onRemoveConstat,
  attested,
  onAttestedChange,
  onSave,
  saving,
  saveDisabledReason,
  saveLabel = "Enregistrer appréciation + constats",
  progressReadOnly = false,
  progressNotice = null,
  originals = {},
  revisionOf = null,
}: {
  open: boolean;
  onClose: () => void;
  /** Pastille grise à droite du titre — « Livrable initial » dans la maquette. */
  scopeLabel: string;
  statusLabel: string;
  clientName: string;
  clientInitials: string;
  providerName: string;
  providerInitials: string;
  proofs: ReviewProof[];
  /** Preuves du lot COURANT — seules elles offrent Valider/Rejeter (les autres appartiennent
   *  à l'historique, figé). */
  appreciableIds: Set<string>;
  error: string | null;
  observedProgress: number;
  /** Plancher du curseur = cumul DÉJÀ CONFIRMÉ fermement par les points d'étape précédents.
   *  Ce qui est acquis l'est définitivement : le lot courant se constate entre ce plancher et
   *  100%, jamais en dessous — c'est ce qui garantit que la somme des tranches successives ne
   *  dépasse jamais 100%. Même règle côté serveur (POST .../checkpoint → `progress_regression`). */
  minProgress: number;
  onObservedProgressChange: (value: number) => void;
  constatText: string;
  onConstatTextChange: (value: string) => void;
  geoLabel: string | null;
  onCaptureGeo: () => void;
  constatProofs: ConstatProof[];
  constatBusyCategory: string | null;
  onAddConstatFile: (category: string, file: File) => void;
  onRemoveConstat: (id: string) => void;
  attested: boolean;
  onAttestedChange: (value: boolean) => void;
  /** Supprimé (2026-11-25) : « Annuler rejet » VALIDAIT la preuve (même route que Valider) au
   *  lieu de la remettre en attente — et une preuve rejetée est de toute façon verrouillée côté
   *  serveur (le rejet a renvoyé la soumission en révision). Conservé optionnel, ignoré. */
  onCancelReject?: (proofId: string) => Promise<boolean | void> | void;
  /** Enregistre les décisions de brouillon (toutes ensemble) puis le constat. */
  onSave: (decisions: AppreciationDraft[]) => void | Promise<void>;
  saving: boolean;
  saveDisabledReason?: string | null;
  // Mode de vérification OPR (2026-10-01) : le responsable « Enregistre et transmet » ; le client
  // confirme le taux constaté par le responsable, sans pouvoir le modifier.
  saveLabel?: string;
  progressReadOnly?: boolean;
  progressNotice?: string | null;
  /** Révision (2026-11-25) : preuves d'origine rejetées, par id — une correction
   *  (`replacesId`) s'affiche alors À CÔTÉ de la preuve qu'elle remplace et de votre
   *  observation, pour juger si la remarque a été prise en compte. */
  originals?: Record<string, ReviewProof>;
  /** Version révisée (« 01-V1 ») quand le lot affiché est une révision — bandeau d'en-tête. */
  revisionOf?: string | null;
}) {
  const [rejecting, setRejecting] = useState<ReviewProof | null>(null);
  // Visionneuse plein écran : preuves à apprécier, ou constats du client (onglet actif). La liste
  // est relue à chaque rendu → l'appréciation (Validée / Rejetée) s'y met à jour en direct.
  const [viewer, setViewer] = useState<{ source: "review" | "constat"; index: number } | null>(null);
  const [rejectForm, setRejectForm] = useState<RejectPayload>({ reason: "", motif: "", requestNewProof: false });
  const [constatOpen, setConstatOpen] = useState(false);
  const [activeTab, setActiveTab] = useState(CONSTAT_TABS[0].label);
  const [toast, setToast] = useState<string | null>(null);
  // Filtre par catégorie de la grille (2026-11-25) — null = toutes.
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null);
  // Le rejet est désormais un brouillon local : plus d'envoi, donc plus d'attente ni d'échec.
  const rejectSubmitting = false;
  const [rejectError, setRejectError] = useState<string | null>(null);
  const [viewerLock, setViewerLock] = useState(false);
  // Décisions de brouillon par preuve — perdues si la modale se ferme sans enregistrer.
  const [drafts, setDrafts] = useState<Record<string, AppreciationDraft>>({});
  // Saisie en cours dans le champ numérique du taux : ramenée dans [plancher, 100] seulement à
  // la fin de la saisie — ajustée à chaque chiffre, « 75 » avec un plancher de 50 donnait 50
  // puis 100 (« 505 »).
  const [progressText, setProgressText] = useState<string | null>(null);
  const toastTimer = useRef<number | null>(null);
  const constatInput = useRef<HTMLInputElement | null>(null);
  // « Enregistrer » ne reste plus grisé en silence (2026-11-25) : un clic alors qu'il manque
  // quelque chose amène à l'élément concerné et le met en évidence.
  const proofsRef = useRef<HTMLDivElement | null>(null);
  const progressRef = useRef<HTMLDivElement | null>(null);
  const attestRef = useRef<HTMLLabelElement | null>(null);
  const [nudge, setNudge] = useState<"proofs" | "progress" | "attest" | null>(null);

  const showToast = (message: string) => {
    setToast(message);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2600);
  };
  useEffect(() => () => { if (toastTimer.current) window.clearTimeout(toastTimer.current); }, []);

  // Échap ferme d'abord la sous-modale ouverte (rejet, constat), pas toute la modale : écouté en
  // phase de capture pour passer avant l'écouteur de la vue, qui ferme la modale entière.
  useEffect(() => {
    if (!open || (!rejecting && !constatOpen)) return;
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      if (rejecting) { if (!rejectSubmitting) setRejecting(null); }
      else setConstatOpen(false);
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, rejecting, constatOpen, rejectSubmitting]);

  // Échap avec des décisions non enregistrées : confirmation, sinon la modale reste ouverte.
  useEffect(() => {
    if (!open || Object.keys(drafts).length === 0 || rejecting || constatOpen || viewer) return;
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      if (!window.confirm("Abandonner les appréciations non enregistrées ?")) e.stopImmediatePropagation();
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, drafts, rejecting, constatOpen, viewer]);

  // La maquette verrouille le défilement de la page derrière la modale.
  useEffect(() => {
    if (open) document.body.style.overflow = "hidden";
    else document.body.style.overflow = "";
    return () => { document.body.style.overflow = ""; };
  }, [open]);

  if (!open) return null;

  // Vue EFFECTIVE des preuves : état enregistré, surchargé par les décisions de brouillon.
  const proofs: ReviewProof[] = rawProofs.map((p) => {
    const d = drafts[p.id];
    if (!d) return p;
    return d.action === "validee"
      ? { ...p, appreciation: "validee", rejectionReason: null, rejectionMotif: null, requestNewProof: false }
      : { ...p, appreciation: "rejetee", rejectionReason: d.reason, rejectionMotif: d.motif, requestNewProof: d.requestNewProof };
  });
  const isDraft = (id: string) => !!drafts[id];
  // Jamais sous la dernière limite appréciée (plancher), jamais au-dessus de 100.
  const commitProgressText = () => {
    if (progressText === null) return;
    const n = Math.round(Number(progressText));
    if (progressText.trim() !== "" && Number.isFinite(n)) onObservedProgressChange(Math.min(100, Math.max(minProgress, n)));
    setProgressText(null);
  };
  const draftCount = Object.keys(drafts).length;
  const total = proofs.length;
  const appreciated = proofs.filter((p) => p.appreciation === "validee" || p.appreciation === "rejetee").length;
  // Preuves du lot courant sur lesquelles aucune décision n'est encore prise.
  const undecided = proofs.filter((p) => appreciableIds.has(p.id) && !p.appreciation).length;
  // Un rejet renvoie la soumission en révision : pas de point d'étape, donc pas de taux exigé.
  const hasRejection = proofs.some((p) => appreciableIds.has(p.id) && p.appreciation === "rejetee");
  const needsProgress = !hasRejection;
  // Enregistrer : chaque preuve du lot appréciée, l'attestation cochée, et un taux > 0 sauf
  // renvoi en révision. `saveDisabledReason` y ajoute les gardes de la vue.
  const canSave =
    !saveDisabledReason && !saving && total > 0 && appreciated > 0 && undecided === 0 && attested && (!needsProgress || observedProgress > 0);
  // Élément à corriger pour pouvoir enregistrer (null = rien côté saisie : le blocage vient du
  // serveur — `saveDisabledReason` — ou de l'envoi en cours).
  const missingField: "proofs" | "progress" | "attest" | null = saveDisabledReason
    ? saveDisabledReason.includes("preuve") ? "proofs" : null
    : total === 0 || appreciated === 0 || undecided > 0
      ? "proofs"
      : needsProgress && observedProgress <= 0
        ? "progress"
        : !attested
          ? "attest"
          : null;
  // La mise en évidence s'efface d'elle-même dès que le champ signalé est rempli.
  const activeNudge = nudge !== null && nudge === missingField ? nudge : null;
  const handleSave = () => {
    if (saving) return;
    if (!canSave) {
      setNudge(missingField);
      const target = missingField === "proofs" ? proofsRef : missingField === "progress" ? progressRef : missingField === "attest" ? attestRef : null;
      target?.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    setNudge(null);
    void onSave(Object.values(drafts));
  };
  const requestClose = () => {
    if (draftCount > 0 && !window.confirm("Abandonner les appréciations non enregistrées ?")) return;
    onClose();
  };

  // Pourquoi le bouton est gris, en toutes lettres. Il l'était auparavant en silence, et le cas
  // le plus déroutant n'était pas une saisie incomplète : après un premier point d'étape, TOUTES
  // les preuves du lot sont appréciées, le lot suivant est vide (`total === 0`) et `appreciated`
  // retombe à 0 — le client pouvait alors monter le curseur à 100 %, cocher l'attestation, et se
  // heurter à un bouton mort sans rien pour lui dire que la main était repassée au prestataire.
  const blockedReason: string | null = saving
    ? null
    : saveDisabledReason
      ? saveDisabledReason
      : total === 0
        ? "Le prestataire doit soumettre une nouvelle preuve avant que vous puissiez confirmer un point d'étape supérieur."
        : appreciated === 0 || undecided > 0
          ? `Validez ou rejetez chaque preuve ci-dessus${undecided > 0 ? ` (${undecided} en attente)` : ""}.`
          : needsProgress && observedProgress <= 0
            ? "Indiquez le taux d'exécution que vous constatez sur site."
            : !attested
              ? "Cochez l'attestation de constat pour enregistrer."
              : null;
  const now = new Date();
  const nowLabel = `${String(now.getDate()).padStart(2, "0")}/${String(now.getMonth() + 1).padStart(2, "0")}/${now.getFullYear()} ${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;

  const validatedCount = proofs.filter((p) => p.appreciation === "validee").length;
  const corrections = proofs.filter((p) => p.replacesId && originals[p.replacesId]);
  const correctionsDone = corrections.filter((p) => p.appreciation === "validee" || p.appreciation === "rejetee").length;
  const rejectedCount = proofs.filter((p) => p.appreciation === "rejetee").length;
  // Preuves du lot courant encore à apprécier — cible de « Tout valider ».
  const pendingActionableIds = proofs
    .filter((p) => p.appreciation !== "validee" && p.appreciation !== "rejetee" && appreciableIds.has(p.id))
    .map((p) => p.id);
  // Filtres présents dans le lot uniquement (une pastille « Vidéos (0) » n'aide personne).
  const categories = Array.from(new Set(proofs.map((p) => p.category)));
  const shownProofs = categoryFilter ? proofs.filter((p) => p.category === categoryFilter) : proofs;
  const activeTabDef = CONSTAT_TABS.find((t) => t.label === activeTab) ?? CONSTAT_TABS[0];
  const constatInTab = constatProofs.filter((p) => p.category === activeTabDef.category);

  const rejectValid = !!rejectForm.reason && rejectForm.motif.trim().length >= 4;
  const openReject = (proof: ReviewProof) => {
    setRejecting(proof);
    // « Modifier » un rejet de brouillon : le formulaire reprend la raison et le motif saisis.
    // Sinon, une preuve rejetée doit en général être remplacée : demande cochée par défaut.
    const d = drafts[proof.id];
    setRejectForm(
      d?.action === "rejetee"
        ? { reason: d.reason, motif: d.motif, requestNewProof: d.requestNewProof }
        : { reason: "", motif: "", requestNewProof: true }
    );
    setRejectError(null);
  };
  const removeDraft = (id: string) =>
    setDrafts((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  const submitReject = async () => {
    if (!rejecting || !rejectValid || rejectSubmitting) return;
    const id = rejecting.id;
    setDrafts((prev) => ({
      ...prev,
      [id]: { attachmentId: id, action: "rejetee", reason: rejectForm.reason, motif: rejectForm.motif.trim(), requestNewProof: rejectForm.requestNewProof },
    }));
    setRejecting(null);
  };
  const validateOne = (id: string) => setDrafts((prev) => ({ ...prev, [id]: { attachmentId: id, action: "validee" } }));
  const validateAll = () => {
    if (pendingActionableIds.length === 0) return;
    setDrafts((prev) => {
      const next = { ...prev };
      for (const id of pendingActionableIds) next[id] = { attachmentId: id, action: "validee" };
      return next;
    });
  };

  return (
    <>
      <div className="fixed inset-0 z-50 flex items-start md:items-center justify-center p-0 md:p-4 bg-black/40 backdrop-blur-[1px]">
        <div className="w-full md:w-[800px] bg-white md:rounded-2xl rounded-none shadow-2xl max-h-screen max-h-dvh md:max-h-[90vh] flex flex-col overflow-hidden">
          {/* En-tête */}
          <div className="shrink-0 px-5 md:px-6 py-4 border-b border-gray-200 flex items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-[16px] font-bold text-gray-900 leading-tight">Apprécier les preuves + Constat</h2>
                <span className="text-[12px] px-2 py-0.5 rounded-full bg-gray-100 text-gray-600 border">{scopeLabel}</span>
              </div>
              <div className="flex items-center gap-2 mt-2.5">
                <div className="flex -space-x-2">
                  <div className="w-7 h-7 rounded-full bg-[#e0e7ff] border-2 border-white flex items-center justify-center text-[11px] font-bold text-[#4338ca]">
                    {clientInitials}
                  </div>
                  <div className="w-7 h-7 rounded-full bg-[#E7F7EF] border-2 border-white flex items-center justify-center text-[11px] font-bold text-[#047857]">
                    {providerInitials}
                  </div>
                </div>
                <span className="text-[12px] text-gray-500">Client {clientName} • Prestataire {providerName}</span>
                <span className="ml-2 inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-[#FFF6E3] text-[#92400e] border border-[#fde68a]">
                  {statusLabel}
                </span>
              </div>
            </div>
            <button
              onClick={requestClose}
              className="w-8 h-8 rounded-full bg-gray-50 hover:bg-gray-100 flex items-center justify-center text-gray-500 shrink-0"
              aria-label="Fermer"
            >
              ✕
            </button>
          </div>

          {/* Corps */}
          <div className="overflow-y-auto flex-1 px-5 md:px-6 py-5">
            {error && (
              <div className="mb-4 rounded-xl border border-[#fecaca] bg-[#FEECEB] p-3 text-[13px] text-[#B42318]">{error}</div>
            )}

            <div ref={proofsRef} className={`rounded-xl transition-shadow ${activeNudge === "proofs" ? "ring-2 ring-[#F59E0B] ring-offset-4" : ""}`}>
              <div className="flex items-baseline justify-between gap-2 mb-3">
                <h3 className="text-[13px] font-bold text-gray-700">
                  Preuves soumises par {providerName} • {total} preuve(s)
                </h3>
                {pendingActionableIds.length > 1 && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={validateAll}
                    className="shrink-0 inline-flex items-center gap-1 h-8 px-3 rounded-full bg-[#4C1D95] text-white text-[12px] font-semibold hover:bg-[#3B1578] transition disabled:opacity-60"
                    title="Valider toutes les preuves encore en attente de ce lot"
                  >
                    ✅ Tout valider ({pendingActionableIds.length})
                  </button>
                )}
              </div>

              {/* Filtres par catégorie (2026-11-25) : seules les catégories présentes, cliquables. */}
              {categories.length > 1 && (
                <div className="flex gap-2 mb-4 flex-wrap" role="group" aria-label="Filtrer les preuves">
                  {[null, ...categories].map((cat) => {
                    const active = categoryFilter === cat;
                    const count = cat ? proofs.filter((p) => p.category === cat).length : total;
                    return (
                      <button
                        key={cat ?? "all"}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setCategoryFilter(cat)}
                        className={`text-[11px] px-2.5 py-1 rounded-full border transition ${active ? "bg-[#4C1D95] text-white border-[#4C1D95]" : "bg-white text-gray-600 border-gray-200 hover:border-[#4C1D95] hover:text-[#4C1D95]"}`}
                      >
                        {cat ? (CATEGORY_LABEL[cat] ?? cat) : "Toutes"} ({count})
                      </button>
                    );
                  })}
                </div>
              )}

              {revisionOf && corrections.length > 0 && (
                <div className="mb-4 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-3.5 py-3">
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <div className="text-[13px] font-semibold text-[#92400E]">Révision de la soumission {revisionOf}</div>
                    <span className="text-[11.5px] font-semibold text-[#92400E] bg-white border border-[#FDE68A] rounded-full px-2.5 py-0.5">
                      {correctionsDone}/{corrections.length} correction{corrections.length > 1 ? "s" : ""} appréciée{correctionsDone > 1 ? "s" : ""}
                    </span>
                  </div>
                  <p className="mt-1 text-[12px] text-[#78350F] leading-snug">
                    {providerName} a corrigé {corrections.length > 1 ? `les ${corrections.length} preuves` : "la preuve"} que vous aviez rejetée{corrections.length > 1 ? "s" : ""}.
                    Comparez chaque correction à votre observation, puis validez-la ou rejetez-la à nouveau.
                  </p>
                  <div className="mt-2 h-1.5 rounded-full bg-[#FDE68A]/60 overflow-hidden">
                    <div className="h-full rounded-full bg-[#D97706] transition-all" style={{ width: `${corrections.length ? (correctionsDone / corrections.length) * 100 : 0}%` }} />
                  </div>
                </div>
              )}

              {total === 0 ? (
                <div className="py-10 text-center border border-dashed border-gray-200 rounded-xl text-[12px] text-gray-400">
                  Aucune preuve à apprécier pour le moment.
                </div>
              ) : (
                <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                  {shownProofs.map((proof) => {
                    const idx = proofs.indexOf(proof);
                    const validated = proof.appreciation === "validee";
                    const rejected = proof.appreciation === "rejetee";
                    const pending = !validated && !rejected;
                    const actionable = appreciableIds.has(proof.id);
                    const busy = saving;
                    const draft = isDraft(proof.id);
                    const name = proofName(proof);
                    const coords = parseLatLng(proof.note);
                    const original = proof.replacesId ? originals[proof.replacesId] : undefined;
                    const card = (
                      <div
                        key={original ? undefined : proof.id}
                        className={`bg-white border rounded-xl overflow-hidden shadow-sm hover:shadow-md transition flex flex-col ${validated ? "border-[#22c55e] border-2" : rejected ? "border-[#fecaca]" : "border-gray-200"}`}
                      >
                        <div className="relative">
                          {/* Visionneuse (2026-11-24) — même lecteur que le prestataire (ProofViewer) :
                              clic sur la vignette → plein écran, zoom, vidéo, PDF, géolocalisation,
                              navigation entre preuves, et Valider / Rejeter sans quitter l'aperçu. */}
                          <button
                            type="button"
                            onClick={() => setViewer({ source: "review", index: idx })}
                            aria-label={`Agrandir la preuve : ${name}`}
                            className="group/thumb relative block aspect-[4/3] w-full bg-gray-100 overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4C1D95]"
                          >
                            <ProofThumb a={proof} />
                            {proof.category === "geolocation" && coords && (
                              <span className="absolute bottom-2 left-1/2 -translate-x-1/2 bg-white px-2 py-1 rounded-full shadow text-[10px] font-medium text-[#191224] whitespace-nowrap">
                                📍 {coords.lat.toFixed(4)}N {coords.lng.toFixed(4)}E
                              </span>
                            )}
                            <span className="absolute inset-0 grid place-items-center bg-black/0 group-hover/thumb:bg-black/35 transition-colors">
                              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/95 px-3 py-1.5 text-[11.5px] font-semibold text-[#191224] opacity-0 group-hover/thumb:opacity-100 group-focus-visible/thumb:opacity-100 transition-opacity">
                                <Maximize2 className="w-3.5 h-3.5" aria-hidden /> Agrandir
                              </span>
                            </span>
                          </button>
                          <div className="absolute top-2 left-2 flex gap-1">
                            {pending && <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#EFEAF8] text-gray-600 border">En attente</span>}
                            {proof.replacesId && (
                              <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#FFF6E3] text-[#92400E] border border-[#FDE68A] font-medium" title="Correction d'une preuve que vous aviez rejetée">
                                Correction
                              </span>
                            )}
                            {validated && (
                              <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${draft ? "bg-white text-[#047857] border border-dashed border-[#22c55e]" : "bg-[#E7F7EF] text-[#047857] border border-[#bbf7d0]"}`}>
                                {draft ? "Validée · à enregistrer" : "Validée"}
                              </span>
                            )}
                            {rejected && (
                              <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${draft ? "bg-white text-[#B42318] border border-dashed border-[#B42318]" : "bg-[#FEECEB] text-[#B42318] border border-[#fecaca]"}`}>
                                {draft ? "Rejetée · à enregistrer" : "Rejetée"}
                              </span>
                            )}
                          </div>
                          {validated && <div className="absolute bottom-0 left-0 right-0 h-1 bg-[#22c55e]" />}
                          {rejected && <div className="absolute bottom-0 left-0 right-0 h-1 bg-[#B42318]" />}
                        </div>

                        <div className="p-2.5">
                          <div className="text-[11px] font-medium text-gray-900 truncate">{name}</div>
                          <div className="text-[10px] text-gray-500">
                            {(formatFileSize(proof.size) ?? (proof.category === "geolocation" ? "Position GPS" : "Note"))} •{" "}
                            {CATEGORY_LABEL[proof.category] ?? proof.category}
                          </div>
                          {rejected && proof.rejectionReason && (
                            <div className="mt-2 text-[10px] bg-[#FEECEB] border border-[#fecaca] rounded-lg p-1.5 text-[#991b1b]">
                              <div className="font-medium">{proof.rejectionReason}</div>
                              <div className="text-[10px] line-clamp-2 text-gray-600">{proof.rejectionMotif}</div>
                            </div>
                          )}
                        </div>

                        <div className="mt-auto flex w-full h-9 rounded-b-xl overflow-hidden border-t border-gray-100">
                          {draft ? (
                            // Décision de BROUILLON : modifiable ou supprimable jusqu'à
                            // « Enregistrer appréciation + constat ».
                            <div className="flex w-full text-[11.5px] font-medium">
                              <span className={`flex-1 flex items-center justify-center ${validated ? "bg-[#E7F7EF] text-[#047857]" : "bg-[#FEECEB] text-[#B42318]"}`}>
                                {validated ? "✓ Validée" : "✕ Rejetée"}
                              </span>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => openReject(proof)}
                                title={validated ? "Changer d'avis : rejeter cette preuve" : "Modifier la raison ou le motif du rejet"}
                                className="px-2.5 bg-white text-[#4C1D95] hover:bg-[#F3EEFF] border-l border-gray-100 disabled:opacity-60"
                              >
                                Modifier
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => removeDraft(proof.id)}
                                title="Retirer cette décision — la preuve repasse en attente"
                                className="px-2.5 bg-white text-gray-600 hover:bg-gray-50 border-l border-gray-100 disabled:opacity-60"
                              >
                                Supprimer
                              </button>
                            </div>
                          ) : pending ? (
                            actionable ? (
                              <>
                                <button
                                  disabled={busy}
                                  onClick={() => validateOne(proof.id)}
                                  className="w-1/2 bg-[#4C1D95] text-white text-[13px] font-medium flex items-center justify-center gap-1 hover:bg-[#3B1578] transition disabled:opacity-60"
                                >
                                  {busy ? "…" : <><span className="text-[12px]">✅</span> Valider</>}
                                </button>
                                <button
                                  disabled={busy}
                                  onClick={() => openReject(proof)}
                                  className="w-1/2 bg-white text-[#B42318] text-[13px] font-medium flex items-center justify-center gap-1 hover:bg-[#FEECEB] transition border-l border-gray-100 disabled:opacity-60"
                                >
                                  <span className="text-[12px]">❌</span> Rejeter
                                </button>
                              </>
                            ) : (
                              <div className="w-full bg-[#F6F5FA] text-gray-500 text-[12px] font-medium flex items-center justify-center">
                                Lot déjà clos
                              </div>
                            )
                          ) : validated ? (
                            <div className="w-full bg-[#E7F7EF] text-[#047857] text-[12px] font-medium flex items-center justify-center">
                              ✓ Validée
                            </div>
                          ) : (
                            <div className="w-full bg-[#FEECEB] text-[#B42318] text-[11.5px] flex items-center justify-center font-medium">
                              Rejetée — correction attendue du prestataire
                            </div>
                          )}
                        </div>
                      </div>
                    );
                    if (!original) return card;
                    // Correction d'une preuve rejetée : la preuve d'origine et VOTRE observation
                    // à gauche, la correction (et ses actions) à droite.
                    return (
                      <div key={proof.id} className="col-span-2 md:col-span-3 grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-2xl border border-[#FDE68A] bg-[#FFFBEB]/60 p-3">
                        <div className="flex flex-col">
                          <div className="text-[10.5px] uppercase tracking-wider font-semibold text-[#B42318] mb-2">Preuve rejetée · votre observation</div>
                          <div className="bg-white border border-[#FECACA] rounded-xl overflow-hidden flex flex-col flex-1">
                            <div className="relative aspect-[4/3] w-full bg-gray-100 overflow-hidden opacity-80">
                              <ProofThumb a={original} />
                              <span className="absolute top-2 left-2 text-[10px] px-2 py-0.5 rounded-full bg-[#FEECEB] text-[#B42318] border border-[#fecaca] font-medium">Rejetée</span>
                            </div>
                            <div className="p-2.5 space-y-1">
                              <div className="text-[11px] font-medium text-gray-900 truncate">{proofName(original)}</div>
                              <div className="text-[12px] font-semibold text-[#991B1B]">{original.rejectionReason ?? "Preuve non conforme"}</div>
                              {original.rejectionMotif && <p className="text-[11.5px] text-gray-700 leading-snug">« {original.rejectionMotif} »</p>}
                              {original.requestNewProof && <p className="text-[10.5px] italic text-[#92400E]">Nouvelle preuve demandée</p>}
                            </div>
                          </div>
                        </div>
                        <div className="flex flex-col">
                          <div className="text-[10.5px] uppercase tracking-wider font-semibold text-[#047857] mb-2">Correction du prestataire</div>
                          {card}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="border-t border-gray-200 mt-6 pt-5">
              <div className="bg-white border border-gray-200 rounded-2xl p-5">
                <h3 className="text-[14px] font-bold text-gray-800 mb-4">Votre constat sur site</h3>

                <div ref={progressRef} className={`mb-5 rounded-xl transition-shadow ${activeNudge === "progress" ? "ring-2 ring-[#F59E0B] ring-offset-4" : ""}`}>
                  <label className="text-[13px] font-medium text-gray-700 flex items-center gap-1">
                    Taux d&apos;exécution constaté sur site <span className="text-[#B42318]">*</span>
                  </label>
                  {progressNotice && (
                    <p className="mt-1 text-[12px] text-[#1D4ED8] bg-[#EAF1FF] border border-[#BFDBFE] rounded-lg px-2.5 py-1.5">{progressNotice}</p>
                  )}
                  <div className="mt-3 flex items-center gap-3">
                    <div className="flex-1 relative">
                      <input
                        type="range"
                        min={minProgress}
                        max={100}
                        value={observedProgress}
                        disabled={progressReadOnly}
                        onChange={(e) => onObservedProgressChange(Math.max(minProgress, Number(e.target.value)))}
                        className="w-full h-2 appearance-none bg-[#E7E2F0] rounded-full accent-[#4C1D95] flexwork-constat-range"
                        /* La portion déjà acquise reste peinte en vert foncé : elle n'est plus
                           négociable, le curseur ne peut plus y redescendre. */
                        style={{ background: `linear-gradient(to right, #3B1578 ${minProgress}%, #4C1D95 ${minProgress}%, #4C1D95 ${observedProgress}%, #E7E2F0 ${observedProgress}%)` }}
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[28px] font-bold text-[#4C1D95] leading-none min-w-[64px] text-right">{observedProgress}%</span>
                      <input
                        type="number"
                        min={minProgress}
                        max={100}
                        value={progressText ?? String(observedProgress)}
                        disabled={progressReadOnly}
                        onChange={(e) => setProgressText(e.target.value)}
                        onBlur={commitProgressText}
                        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); commitProgressText(); } }}
                        aria-label={`Taux constaté, entre ${minProgress} et 100 %`}
                        className="w-[55px] h-8 border border-gray-200 rounded-lg text-[13px] text-center"
                      />
                    </div>
                  </div>
                  <div className="mt-3 flex gap-1.5 flex-wrap">
                    {[0, 25, 50, 75, 100].map((value) => {
                      // Une pastille sous le plancher désignerait une régression : elle reste
                      // visible (le client voit d'où il part) mais devient inatteignable.
                      const belowFloor = value < minProgress || progressReadOnly;
                      return (
                        <button
                          key={value}
                          disabled={belowFloor}
                          title={belowFloor ? `Déjà validé fermement à ${minProgress}% — le constat ne peut plus redescendre` : undefined}
                          onClick={() => onObservedProgressChange(value)}
                          className={`text-[11px] px-2.5 py-1 rounded-full border transition ${belowFloor ? "bg-gray-100 text-gray-300 border-gray-200 cursor-not-allowed line-through" : observedProgress === value ? "bg-[#4C1D95] text-white border-[#4C1D95]" : "bg-white text-gray-600 border-gray-200 hover:border-[#4C1D95] hover:text-[#4C1D95]"}`}
                        >
                          {value}%
                        </button>
                      );
                    })}
                  </div>
                  {minProgress > 0 && (
                    <p className="mt-2 text-[11px] text-gray-500">
                      Minimum {minProgress}% — déjà validé fermement lors d&apos;un point d&apos;étape précédent. Ce lot se constate entre {minProgress}% et 100%.
                    </p>
                  )}
                </div>

                <div className="mb-4">
                  <label className="text-[13px] font-medium text-gray-700">Constat sur le terrain</label>
                  <textarea
                    rows={3}
                    value={constatText}
                    onChange={(e) => onConstatTextChange(e.target.value)}
                    placeholder="Ex. Visite du 04/09 à 14h - tableau posé, câblage en cours, finitions à prévoir côté local TGBT..."
                    className="mt-2 w-full border border-gray-200 rounded-xl p-3 text-[13px] resize-none focus:outline-none focus:ring-2 focus:ring-[#4C1D95]/20 focus:border-[#4C1D95] placeholder:text-gray-400"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-3 mb-5">
                  <span className="text-[12px] px-2.5 py-1 rounded-full bg-gray-50 border border-gray-200 text-gray-600">📅 {nowLabel}</span>
                  <button
                    onClick={() => { onCaptureGeo(); showToast("Position capturée"); }}
                    disabled={constatBusyCategory === "constat_geolocation"}
                    className="text-[12px] px-3 py-1.5 rounded-full bg-[#ede9fe] text-[#6d28d9] border border-[#ddd6fe] hover:bg-[#ddd6fe] transition disabled:opacity-50"
                  >
                    📍 Capturer ma position
                  </button>
                  {geoLabel && (
                    <span className="text-[11px] text-gray-600 bg-[#f5f3ff] border border-[#ede9fe] px-2.5 py-1 rounded-full">{geoLabel}</span>
                  )}
                </div>

                <div className="mb-4">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <span className="text-[13px]">📎</span>
                      <span className="text-[13px] font-medium text-gray-700">Vos preuves de constat ({constatProofs.length})</span>
                    </div>
                    <button
                      onClick={() => setConstatOpen(true)}
                      className="text-[12px] px-3 py-1.5 rounded-full bg-[#ede9fe] text-[#6d28d9] border border-[#ddd6fe] hover:bg-[#ddd6fe] transition flex items-center gap-1"
                    >
                      <span>📷➕</span> Ajouter vos preuves de constat
                    </button>
                  </div>
                  {constatProofs.length > 0 ? (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {constatProofs.slice(0, 6).map((proof) => {
                        const label = CONSTAT_TABS.find((t) => t.category === proof.category)?.label ?? "?";
                        const name = proofName(proof);
                        return (
                          <div key={proof.id} className="flex items-center gap-1.5 bg-white border border-gray-200 rounded-full pl-1 pr-2 py-1 shadow-sm">
                            <div className="w-8 h-8 rounded-full bg-[#EFEAF8] flex items-center justify-center text-[10px] font-bold text-gray-600">
                              {label[0]}
                            </div>
                            <span className="text-[11px] max-w-[90px] truncate">{name.slice(0, 14)}…</span>
                            <button
                              onClick={() => onRemoveConstat(proof.id)}
                              className="w-4 h-4 rounded-full bg-gray-100 hover:bg-gray-200 flex items-center justify-center text-[10px]"
                              aria-label="Retirer"
                            >
                              ✕
                            </button>
                          </div>
                        );
                      })}
                      {constatProofs.length > 6 && (
                        <button onClick={() => setConstatOpen(true)} className="text-[11px] text-[#6d28d9] underline">
                          Voir toutes ({constatProofs.length})
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="mt-3 text-[11px] text-gray-400">Aucune preuve ajoutée — utilisez le bouton violet pour ajouter.</div>
                  )}
                </div>

                <label
                  ref={attestRef}
                  className={`flex items-start gap-2 mt-4 cursor-pointer rounded-lg p-1 -m-1 transition-shadow ${activeNudge === "attest" ? "ring-2 ring-[#F59E0B] bg-[#FFFBEB]" : ""}`}
                >
                  <input
                    type="checkbox"
                    checked={attested}
                    onChange={(e) => onAttestedChange(e.target.checked)}
                    className="mt-0.5 w-4 h-4 rounded border-gray-300 text-[#4C1D95] focus:ring-[#4C1D95]"
                  />
                  <span className="text-[12px] text-gray-600 leading-[1.4]">
                    J&apos;atteste avoir constaté sur site la réalité des travaux et l&apos;exactitude des informations saisies.{" "}
                    <span className="text-[#B42318]">*</span>
                  </span>
                </label>
              </div>
            </div>
          </div>

          {/* Pied */}
          <div className="shrink-0 px-5 md:px-6 py-4 border-t border-gray-200 bg-[#F6F5FA] flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="text-[12px] text-gray-500">
              <div>
                {appreciated}/{total} preuves appréciées
                {total > 0 && (
                  <span className="text-gray-400"> ({validatedCount} validée{validatedCount > 1 ? "s" : ""}, {rejectedCount} rejetée{rejectedCount > 1 ? "s" : ""}, {total - appreciated} en attente)</span>
                )}{" "}
                • Taux site {observedProgress}% • {constatProofs.length} preuve(s) constat
              </div>
              {draftCount > 0 && (
                <div className="mt-0.5 text-[11.5px] text-[#4C1D95] font-medium">
                  {draftCount} décision{draftCount > 1 ? "s" : ""} à enregistrer — rien n&apos;est transmis avant « {hasRejection ? "Enregistrer et renvoyer en révision" : saveLabel} ».
                </div>
              )}
              {blockedReason && (
                <div className={`mt-1 text-[12px] max-w-[46ch] leading-snug ${activeNudge ? "text-[#B42318] font-semibold" : "text-[#92400E]"}`}>{blockedReason}</div>
              )}
              {/* L'erreur serveur s'affiche AUSSI ici, à côté du bouton : en haut du corps
                  défilant, elle passait inaperçue et le bouton semblait ne rien faire. */}
              {error && !blockedReason && (
                <div role="alert" className="mt-1 text-[12px] font-semibold text-[#B42318] max-w-[46ch] leading-snug">{error}</div>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button onClick={requestClose} className="h-9 px-4 rounded-xl border border-gray-200 bg-white text-[13px] text-gray-700 hover:bg-gray-50">
                Annuler
              </button>
              <button
                disabled={saving}
                aria-disabled={!canSave}
                title={blockedReason ?? undefined}
                onClick={handleSave}
                className={`h-9 px-5 rounded-xl text-[13px] font-medium transition ${canSave ? "bg-[#4C1D95] text-white hover:bg-[#3B1578]" : "bg-[#E9E5F2] text-[#6B6478] hover:bg-[#DDD6FE]"}`}
              >
                {saving
                  ? "Envoi..."
                  : hasRejection
                    ? "Enregistrer et renvoyer en révision"
                    : observedProgress >= 100 && !progressReadOnly && saveLabel === "Enregistrer appréciation + constats"
                      ? "Enregistrer et terminer la mission"
                      : saveLabel}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Sous-modale de rejet */}
      {rejecting && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/40">
          <div className="w-[400px] max-w-[92vw] bg-white rounded-2xl shadow-2xl p-5">
            <h4 className="text-[14px] font-bold text-gray-900">Rejeter la preuve</h4>
            <p className="text-[12px] text-gray-500 mt-1 truncate">{proofName(rejecting)}</p>
            <div className="mt-4 space-y-4">
              <div>
                <span className="text-[12px] font-medium text-gray-700">Raison du rejet *</span>
                {/* Pastilles (2026-11-25) : un clic au lieu d'ouvrir une liste déroulante. */}
                <div className="mt-1.5 flex flex-wrap gap-1.5" role="radiogroup" aria-label="Raison du rejet">
                  {CLIENT_REJECT_REASONS.map((reason) => {
                    const active = rejectForm.reason === reason;
                    return (
                      <button
                        key={reason}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => setRejectForm({ ...rejectForm, reason })}
                        className={`text-[11.5px] px-2.5 py-1 rounded-full border transition ${active ? "bg-[#B42318] text-white border-[#B42318]" : "bg-white text-gray-700 border-gray-200 hover:border-[#B42318] hover:text-[#B42318]"}`}
                      >
                        {reason}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div>
                <label className="text-[12px] font-medium text-gray-700">Motif détaillé *</label>
                <textarea
                  rows={3}
                  value={rejectForm.motif}
                  onChange={(e) => setRejectForm({ ...rejectForm, motif: e.target.value })}
                  onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void submitReject(); } }}
                  autoFocus
                  placeholder={rejectForm.reason && rejectForm.reason !== "Autre" ? `Précisez : ${rejectForm.reason.toLowerCase()}…` : "Ex. Photo floue, angle ne montrant pas l'ouvrage…"}
                  maxLength={300}
                  className={`mt-1 w-full border rounded-xl p-2.5 text-[13px] resize-none focus:outline-none focus:ring-2 transition-colors ${rejectForm.motif.length === 0 ? "border-gray-200 focus:ring-[#4C1D95]/20 focus:border-[#4C1D95]" : rejectForm.motif.trim().length < 4 ? "border-[#fecaca] bg-[#FEECEB] focus:ring-[#B42318]/20 focus:border-[#B42318]" : "border-[#4C1D95] bg-[#E7F7EF] focus:ring-[#4C1D95]/20 focus:border-[#4C1D95]"}`}
                />
                <div className="mt-1.5 flex justify-between items-center">
                  <span className={`text-[11px] ${rejectForm.motif.trim().length >= 4 ? "text-[#4C1D95] font-medium" : "text-[#B42318]"}`}>
                    {rejectForm.motif.trim().length >= 4 ? "✓ Motif suffisant" : "4 caractères minimum"}
                  </span>
                  <span className="text-[11px] text-gray-400">{rejectForm.motif.length}/300</span>
                </div>
              </div>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={rejectForm.requestNewProof}
                  onChange={(e) => setRejectForm({ ...rejectForm, requestNewProof: e.target.checked })}
                  className="w-4 h-4 rounded border-gray-300 text-[#4C1D95]"
                />
                <span className="text-[12px] text-gray-700">Demander une nouvelle preuve au prestataire</span>
              </label>
              {rejectError && (
                <div className="rounded-lg border border-[#fecaca] bg-[#FEECEB] px-2.5 py-1.5 text-[12px] text-[#B42318]">{rejectError}</div>
              )}
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button disabled={rejectSubmitting} onClick={() => setRejecting(null)} className="h-9 px-4 rounded-xl bg-gray-100 text-[13px] text-gray-700 hover:bg-gray-200 disabled:opacity-60">
                Annuler
              </button>
              <button
                disabled={!rejectValid || rejectSubmitting}
                onClick={submitReject}
                title={!rejectForm.reason ? "Choisissez une raison" : !rejectValid ? "Motif : 4 caractères minimum" : "Ctrl/⌘ + Entrée"}
                className={`h-9 px-4 rounded-xl text-[13px] font-medium transition-colors ${!rejectValid || rejectSubmitting ? "bg-gray-200 text-gray-400 cursor-not-allowed" : "bg-[#B42318] text-white hover:bg-[#991B1B]"}`}
              >
                {rejectSubmitting ? "Envoi…" : "Rejeter (à enregistrer)"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Sous-modale « Ajouter vos preuves de constat » */}
      {constatOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/40">
          <div className="w-[640px] max-w-[96vw] bg-white rounded-2xl shadow-2xl max-h-[85vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-gray-200 flex items-center justify-between">
              <div>
                <h4 className="text-[14px] font-bold text-gray-900">Ajouter vos preuves de constat</h4>
                <p className="text-[11px] text-gray-500 mt-0.5">Photos / Vidéos / Documents / Géoloc</p>
              </div>
              <button onClick={() => setConstatOpen(false)} className="w-8 h-8 rounded-full bg-gray-50 hover:bg-gray-100 flex items-center justify-center" aria-label="Fermer">
                ✕
              </button>
            </div>

            <div className="px-5 pt-4 flex gap-2">
              {CONSTAT_TABS.map((tab) => (
                <button
                  key={tab.label}
                  onClick={() => setActiveTab(tab.label)}
                  className={`text-[12px] px-3 py-1.5 rounded-full border transition ${activeTab === tab.label ? "bg-[#ede9fe] text-[#6d28d9] border-[#ddd6fe]" : "bg-white text-gray-600 border-gray-200 hover:border-gray-300"}`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="p-5 overflow-y-auto flex-1">
              <div className="flex items-center justify-between mb-4">
                <span className="text-[12px] text-gray-600">
                  {constatInTab.length} preuve(s) dans {activeTab}
                </span>
                {activeTabDef.accept && (
                  <input
                    ref={constatInput}
                    type="file"
                    accept={activeTabDef.accept}
                    style={{ display: "none" }}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (file) onAddConstatFile(activeTabDef.category, file);
                    }}
                  />
                )}
                <button
                  disabled={constatBusyCategory === activeTabDef.category}
                  onClick={() => (activeTabDef.accept ? constatInput.current?.click() : onCaptureGeo())}
                  className="h-8 px-3 rounded-full bg-[#4C1D95] text-white text-[12px] hover:bg-[#3B1578] disabled:opacity-50"
                >
                  {constatBusyCategory === activeTabDef.category ? "Envoi..." : `+ Ajouter ${activeTab}`}
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {constatInTab.length === 0 ? (
                  <div className="col-span-full py-10 text-center border border-dashed border-gray-200 rounded-xl">
                    <div className="text-[12px] text-gray-400">Aucune preuve dans {activeTab}</div>
                    <div className="text-[11px] text-gray-400 mt-1">
                      {activeTabDef.accept ? "Cliquez sur Ajouter pour importer un fichier" : "Cliquez sur Ajouter pour capturer votre position"}
                    </div>
                  </div>
                ) : (
                  constatInTab.map((proof) => {
                    const name = proofName(proof);
                    return (
                      <div key={proof.id} className="border border-gray-200 rounded-xl p-2.5 flex items-center gap-2.5 bg-white">
                        <div className="w-10 h-10 rounded-lg bg-[#EFEAF8] flex items-center justify-center text-[11px] font-bold">
                          {activeTab[0]}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-[12px] font-medium truncate">{name}</div>
                          <div className="text-[10px] text-gray-500">
                            {(formatFileSize(proof.size) ?? "Position GPS")} • {activeTab}
                          </div>
                        </div>
                        <div className="flex gap-1">
                          <button
                            type="button"
                            onClick={() => setViewer({ source: "constat", index: constatInTab.indexOf(proof) })}
                            className="h-7 px-2.5 rounded-full bg-gray-50 border text-[11px] hover:bg-gray-100"
                          >
                            Voir
                          </button>
                          <button
                            onClick={() => onRemoveConstat(proof.id)}
                            className="h-7 px-2.5 rounded-full bg-[#FEECEB] text-[#B42318] border border-[#fecaca] text-[11px] hover:bg-[#FEECEB]"
                          >
                            Supprimer
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            <div className="px-5 py-4 border-t border-gray-200 flex justify-end">
              <button onClick={() => setConstatOpen(false)} className="h-9 px-5 rounded-full bg-[#4C1D95] text-white text-[13px] hover:bg-[#3B1578]">
                Terminé
              </button>
            </div>
          </div>
        </div>
      )}

      {viewer && (() => {
        const list: HistoryAttachment[] = viewer.source === "review" ? proofs : constatInTab;
        if (list.length === 0) return null;
        const index = Math.min(viewer.index, list.length - 1);
        return (
          <ProofViewer
            attachments={list}
            index={index}
            onIndexChange={(i) => setViewer({ ...viewer, index: i })}
            onClose={() => setViewer(null)}
            actions={
              viewer.source !== "review"
                ? undefined
                : (a) => {
                    if (!appreciableIds.has(a.id)) return null;
                    // Tout envoi en cours bloque les boutons (pas seulement celui de CETTE preuve) :
                    // « Valider » passe à la preuve suivante, et un double-clic la validait aussi.
                    const busy = saving || viewerLock;
                    const proof = proofs.find((p) => p.id === a.id);
                    if (!proof) return null;
                    const btn = "inline-flex items-center gap-1.5 h-10 px-5 rounded-full text-[13px] font-semibold transition disabled:opacity-60";
                    if (isDraft(proof.id)) {
                      return (
                        <>
                          <span className={`inline-flex items-center h-10 px-5 rounded-full text-white text-[13px] font-semibold ${proof.appreciation === "validee" ? "bg-[#047857]" : "bg-[#B42318]"}`}>
                            {proof.appreciation === "validee" ? "✓ Validée" : "✕ Rejetée"} · à enregistrer
                          </span>
                          <button type="button" disabled={busy} onClick={() => removeDraft(proof.id)} className={`${btn} bg-white/10 text-white hover:bg-white/20`}>
                            Supprimer la décision
                          </button>
                        </>
                      );
                    }
                    if (proof.appreciation === "rejetee") {
                      return <span className="inline-flex items-center h-10 px-5 rounded-full bg-[#B42318] text-white text-[13px] font-semibold">Preuve rejetée</span>;
                    }
                    if (proof.appreciation === "validee") {
                      return <span className="inline-flex items-center h-10 px-5 rounded-full bg-[#047857] text-white text-[13px] font-semibold">✓ Preuve validée</span>;
                    }
                    return (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            // Décision de brouillon, puis passage à la preuve suivante encore à
                            // apprécier.
                            if (viewerLock) return;
                            setViewerLock(true);
                            const next = proofs.findIndex((p, i) => i > index && !p.appreciation && appreciableIds.has(p.id));
                            validateOne(proof.id);
                            if (next >= 0) setViewer({ ...viewer, index: next });
                            // Courte pause avant de réarmer : le clic suivant doit être un choix
                            // délibéré sur la NOUVELLE preuve affichée, pas un rebond du premier.
                            window.setTimeout(() => setViewerLock(false), 700);
                          }}
                          className={`${btn} bg-[#4C1D95] text-white hover:bg-[#3B1578]`}
                        >
                          ✅ Valider
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            // La fenêtre de rejet s'ouvre sous la visionneuse : on referme celle-ci.
                            setViewer(null);
                            openReject(proof);
                          }}
                          className={`${btn} bg-white text-[#B42318] hover:bg-[#FEECEB]`}
                        >
                          ❌ Rejeter
                        </button>
                      </>
                    );
                  }
            }
          />
        );
      })()}

      {/* Toast */}
      {toast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[100] bg-[#4C1D95] text-white px-4 py-2.5 rounded-full text-[13px] font-medium shadow-lg flex items-center gap-2">
          <span>✓</span> {toast}
        </div>
      )}
    </>
  );
}
