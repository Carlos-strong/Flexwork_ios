"use client";

import { MissionPayoutBlockers } from "@/components/payout/PayoutBlockers";
import { Fragment, useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { useSession } from "next-auth/react";
import DashboardLayout, { providerNav, type DashboardUser } from "@/components/dashboard/DashboardLayout";
import { useUserIdentity } from "@/components/user-identity";
import { missionsHrefForRole, type Role } from "@/lib/role-dashboard";
import { fetchDedupe } from "@/lib/fetch-dedupe";
import MissionTracker from "@/components/mission-tracker";
import { StartPanel } from "@/components/engagement/StartPanel";
import { cumulativeCheckpointProgress, type Checkpoint } from "@/components/progress-checkpoints";
import { MessageBubble } from "@/components/chat/MessageBubble";
import {
  RowHistoryTable,
  buildHistoryRows,
  normalizeJalonSubmissionStatus,
  normalizeMissionSubmissionStatus,
  type HistoryAttachment,
  type Rejection,
} from "@/components/mission-history-table";
import { readOnlyProofs } from "@/lib/history-rows";
import { canHoldJalonSequential } from "@/lib/jalons";
import ProviderProofSubmissionModal from "@/components/deliverable/ProviderProofSubmissionModal";
import ProviderProofRevisionModal, { type RevisionTarget } from "@/components/deliverable/ProviderProofRevisionModal";
import { ProofBatchModal } from "@/components/proofs/ProofBatchModal";
import { personFullName } from "@/lib/person-name";
import { ChevronDown } from "lucide-react";
import { isScopeAwaitingFunding, scopeStatusBadge } from "@/lib/mission-status";
import { closureMarker, completionBadge } from "@/lib/mission-completion";

type Jalon = {
  id: string; ordre: number; titre: string; montant: number; status: string;
  revisionCount: number; rejectionReason: string | null; declaredProgress: number; observedProgress: number;
  reviewOpenedAt: string | null;
};
type Attachment = {
  id: string;
  category: string;
  note: string | null;
  fileName: string | null;
  createdAt: string;
  url: string | null;
  // Type MIME (2026-09-08, aperçu "Voir" redessiné pour matcher la vue client — voir
  // ReadOnlyProofCategories) — les deux GET le renvoient déjà, seule la balise <source>
  // vidéo l'utilise (optionnel, un navigateur joue généralement la vidéo sans).
  mimeType?: string | null;
  // Taille réelle du fichier stocké (octets) — affichée sous chaque vignette de la modale de
  // soumission. null pour les preuves texte-seules (géolocalisation, note libre).
  size?: number | null;
  // Avis du client sur CETTE preuve (2026-09-05) — servi par GET .../deliverable et
  // GET .../jalons/[jalonId]/attachments, affiché au prestataire (badges + détail du rejet)
  // pour qu'il sache exactement quelle preuve fournir en remplacement.
  appreciation?: string | null; // null | "validee" | "rejetee"
  rejectionReason?: string | null;
  rejectionMotif?: string | null;
  requestNewProof?: boolean;
  // Révision (2026-11-25) : preuve rejetée que celle-ci corrige.
  replacesId?: string | null;
};
type MissionSummary = { titre: string; status: string; currency: string; budget: number; contractPrice: number | null; declaredProgress: number; observedProgress: number; reviewOpenedAt: string | null; clientValidatedAt?: string | null };

const JALON_STATUS_LABEL: Record<string, string> = {
  en_attente: "En attente de financement",
  fonds_sous_sequestre: "Financé — prêt pour le livrable",
  livrable_soumis: "Livrable soumis, en attente du client",
  valide: "Validé — libération en cours",
  rejete: "Rejeté — à resoumettre",
  libere: "Payé",
};

// Pendant, au niveau MISSION ENTIÈRE (contrat sans jalon), de JALON_STATUS_LABEL — mêmes
// intitulés, seuls les statuts atteignables par une mission (DELIVERABLE_SUBMITTABLE_STATUSES,
// src/lib/attachments.ts) sont pertinents ici.
const MISSION_DELIVERABLE_STATUS_LABEL: Record<string, string> = {
  fonds_sous_sequestre: "Financé — prêt pour le livrable",
  en_cours: "Financé — prêt pour le livrable",
  livrable_soumis: "Livrable soumis, en attente du client",
};

// Utilisateur affiché dans le sidebar/navbar le temps que l'identité réelle (UserIdentityProvider)
// soit chargée — même convention que la page devis sœur (missions/[id]/devis/page.tsx).
const FALLBACK_USER: DashboardUser = { initials: "PR", name: "Prestataire", role: "Prestataire", avatarGradient: "from-[#6D28D9] to-[#B42318]" };

// Une "ligne" de la table récapitulative — un jalon réel, ou (contrat sans jalon) la mission
// entière traitée comme une ligne unique #01, pour présenter exactement le même écran dans
// les deux cas (maquette VJR : table # / JALON / PREUVES / STATUT / ACTION, clic sur
// "Soumettre preuve" → modale).
type Row = {
  key: string;
  ordre: number;
  titre: string;
  montant: number;
  currency: string;
  statusLabel: string;
  rejectionNote: string | null;
  canSubmitProofs: boolean;
  /** TOUTES les preuves accumulées sur ce périmètre (historique complet, tous tours
   *  confondus) — alimente le total "N preuves" de la carte et la construction du dropdown
   *  "Historique" (buildHistoryRows). */
  attachments: Attachment[];
  /** Preuves du TOUR COURANT uniquement (non encore décidées par le client) : celles ajoutées
   *  APRÈS le dernier événement de décision (point d'étape confirmé ou rejet). C'est ce lot
   *  que la modale de soumission affiche et compte — une nouvelle soumission ne repart jamais
   *  de l'historique déjà soumis/validé (signalé 2026-09-05). Égal au total tant qu'aucune
   *  décision n'a été rendue (première soumission). */
  openAttachments: Attachment[];
  scope: { kind: "jalon"; jalonId: string; jalon: Jalon } | { kind: "mission" };
};

/** Preuves du tour courant d'un périmètre (jalon ou mission) — celles ajoutées après le
 *  DERNIER événement de décision du client (point d'étape confirmé ou rejet, append-only).
 *  Sans aucun événement, TOUTES les preuves sont du tour courant (première soumission). */
function openProofsSince(attachments: Attachment[], decisions: { createdAt: string }[]): Attachment[] {
  if (decisions.length === 0) return attachments;
  const lastDecision = Math.max(...decisions.map((d) => new Date(d.createdAt).getTime()));
  return attachments.filter((a) => new Date(a.createdAt).getTime() > lastDecision);
}


// Soumission de livrable — réservé au prestataire. Si le contrat a des jalons (paiement
// fractionné, 2026-08-06), la soumission se fait jalon par jalon, avec des preuves typées
// (photo/vidéo/document/géolocalisation/autre) qui s'accumulent avant un envoi explicite pour
// validation (POST .../submit). Sinon (contrat sans jalon), même vue et même triptyque
// accumulation → liste → soumission, mais scopés à la mission entière — POST/GET
// .../deliverable et POST .../deliverable/submit (jalonId toujours null côté serveur).
//
// Présentation (2026-09-02) : reprend la maquette VJR à l'identique — table récapitulative
// # / JALON / PREUVES / STATUT / ACTION, clic sur "Soumettre preuve" (ou "Voir" si des
// preuves existent déjà) ouvre une VRAIE modale par-dessus la page (pas un panneau toujours
// déplié inline comme la version précédente) : titre + montant + statut, les 5 catégories,
// bouton bas dynamique gris/vert selon présence d'au moins une preuve. Une mission sans jalon
// est traitée comme une ligne unique #01 (même écran, même logique). Style harmonisé sur la
// palette Jobkito (#0f172a/#E2E8F0/#008751) — seuls les accents "+ Ajouter"/preuve gardent
// le violet de la maquette (#6d28d9/#ede9fe), qui les distingue visuellement des actions
// principales du reste de l'app (toujours vertes) : ce sont des actions secondaires
// d'accumulation, pas l'action de soumission finale elle-même.
export default function DeliverablePage() {
  const params = useParams();
  const missionId = params.id as string;
  const { data: session } = useSession();
  const userId = (session?.user as { id?: string } | undefined)?.id;
  const role = (session?.user as { role?: Role } | undefined)?.role;
  const missionsHref = missionsHrefForRole(role);

  // Identité réelle partagée — chargée UNE fois au niveau racine (UserIdentityProvider), pas
  // à chaque montage ; photo via /api/users/me (avatarUrl null si absente → initiales).
  const identity = useUserIdentity();
  const user: DashboardUser = identity
    ? { ...FALLBACK_USER, name: identity.name, initials: identity.initials, avatarUrl: identity.avatarUrl ?? null, id: identity.id }
    : { ...FALLBACK_USER, avatarUrl: null, id: userId };

  const [jalons, setJalons] = useState<Jalon[] | null>(null);
  // Jalons séquentiels (règle 18.8/18.9) — sans effet si faux (comportement historique).
  const [jalonsSequential, setJalonsSequential] = useState(false);
  const [mission, setMission] = useState<MissionSummary | null>(null);
  const [attachmentsByJalon, setAttachmentsByJalon] = useState<Record<string, Attachment[]>>({});
  const [missionAttachments, setMissionAttachments] = useState<Attachment[]>([]);
  // Motif du dernier rejet (contrat sans jalon) — symétrique à Jalon.rejectionReason, posé
  // par POST .../escrow/reject (src/app/api/missions/[id]/escrow/reject/route.ts).
  const [missionRejectionReason, setMissionRejectionReason] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [submitting, setSubmitting] = useState<string | null>(null); // `${scope}:${category|"submit"|"progress"}`
  // Preuve (attachmentId) en cours de retrait via le ✕ de la modale — évite un double clic
  // pendant l'appel DELETE.
  const [removing, setRemoving] = useState<string | null>(null);
  const [declaredDraft, setDeclaredDraft] = useState<Record<string, number>>({});
  // Tableau d'historique de chaque ligne replié sous un dropdown (2026-11-27, synchro avec la
  // vue client) — clé = row.key.
  // Tableau « Étapes de la mission » déplié par défaut (2026-12-02) : absent = ouvert.
  const [historyOpen, setHistoryOpen] = useState<Record<string, boolean>>({});
  const [openRowKey, setOpenRowKey] = useState<string | null>(null);
  // Révision (2026-11-25) : ligne dont la modale « Réviser la soumission » est ouverte, et
  // preuve rejetée dont la correction est en cours d'envoi.
  const [revisingKey, setRevisingKey] = useState<string | null>(null);
  // Lecture seule (2026-11-25) : toutes les preuves validées par le client jusqu'à la version
  // ouverte par « Voir » de l'historique — même aperçu que côté client.
  const [readOnlyBatch, setReadOnlyBatch] = useState<{ version: string; rejected: boolean; attachments: HistoryAttachment[] } | null>(null);
  const [revisionBusy, setRevisionBusy] = useState<string | null>(null);
  // Champs propres à la modale de soumission (maquette Flexwork-Modal-Prestataire-
  // Soumission.html) : le commentaire « Difficultés rencontrées » part avec la soumission
  // (POST .../submit, transporté jusqu'au client via la notification), l'attestation « les
  // preuves sont réelles et prises sur site » conditionne le bouton d'envoi. Les deux sont
  // indexés par ligne (jalon ou mission) — deux jalons ouverts n'échangent pas leur texte.
  const [submissionComment, setSubmissionComment] = useState<Record<string, string>>({});
  const [submissionAttested, setSubmissionAttested] = useState<Record<string, boolean>>({});
  // Aperçu LECTURE SEULE d'un lot de preuves historique (bouton "Voir" du dropdown) — distinct
  // de openRowKey : ce lot est déjà écoulé, jamais éditable, donc pas la même modale que la
  // soumission en cours.
  const [viewingBatch, setViewingBatch] = useState<Attachment[] | null>(null);
  // Points d'étape ("validations partielles") posés par le CLIENT — lecture seule ici, le
  // prestataire doit pouvoir voir qu'une étape a été confirmée, pas seulement le client qui
  // l'a posée (voir GET .../checkpoints).
  const [checkpoints, setCheckpoints] = useState<Checkpoint[]>([]);
  // Historique des rejets — pendant de `checkpoints`, lecture seule ici aussi (voir GET
  // .../rejections). Alimente le dropdown "Historique" (buildHistoryRows) pour distinguer une
  // soumission REJETÉE de son remplacement corrigé.
  const [rejections, setRejections] = useState<Rejection[]>([]);
  // Interlocuteur de la bulle de messagerie : le client du contrat de CETTE mission — non
  // ambigu (contrat déjà généré). Absente jusqu'ici de cette page (signalé 2026-09-04, même
  // manque que côté client sur ClientValidationWorkspace) : le prestataire n'avait aucun moyen
  // de discuter avec le client pendant la gestion des livrables sans quitter la page.
  const [interlocutor, setInterlocutor] = useState<{ id: string; name: string; avatarPath: string | null } | null>(null);
  useEffect(() => {
    fetchDedupe(`/api/missions/${missionId}/contract`)
      .then((r) => (r.ok ? r.json() : null))
      .then((c) => {
        if (!c?.client) return;
        const name = personFullName(c.client) || "Client";
        setInterlocutor({ id: c.client.id, name, avatarPath: c.client.avatarPath ?? null });
      })
      .catch(() => {});
  }, [missionId]);

  // Réseau injoignable (serveur arrêté/en recompilation, connexion coupée) — `fetch` REJETTE
  // au lieu de renvoyer une réponse. Sans ce garde, la promesse non gérée remontait en
  // « Unhandled Runtime Error / TypeError: Failed to fetch » (overlay Next) au lieu d'un
  // message lisible. Pendant de onNetworkError dans ValidationClientView.
  const onNetworkError = useCallback(() => {
    setError("Connexion au serveur perdue — vérifiez votre réseau puis réessayez.");
  }, []);

  // ── Chargeurs mémoïsés ────────────────────────────────────────────────────────────────
  // Déclarés AVANT `reload`, qui les appelle : une liste de dépendances est évaluée PENDANT le
  // rendu, donc citer plus bas une `const` non initialisée lèverait « Cannot access
  // 'loadCheckpoints' before initialization ». Tous ne dépendent que de `missionId` et de
  // `onNetworkError` (elle-même stable) : leur identité ne bouge plus, et l'effet de montage
  // cesse d'être relancé par des fonctions recréées à chaque rendu.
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
        setMissionRejectionReason(d.lastRejectionReason ?? null);
      }
    } catch {
      onNetworkError();
    }
  }, [missionId, onNetworkError]);

  const reload = useCallback(() => {
    // Toujours chargée (2026-12-31) : le badge de chaque jalon dépend aussi du statut de la mission.
    fetchDedupe(`/api/missions/${missionId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((m) => m && setMission({ titre: m.titre, status: m.status, currency: m.currency, budget: m.budget, contractPrice: m.contractPrice ?? null, declaredProgress: m.declaredProgress ?? 0, observedProgress: m.observedProgress ?? 0, reviewOpenedAt: m.reviewOpenedAt ?? null }))
      .catch(onNetworkError);
    fetchDedupe(`/api/missions/${missionId}/jalons`)
      .then((r) => (r.ok ? r.json() : { items: [] }))
      .then((d) => {
        const items: Jalon[] = d.items ?? [];
        setJalons(items);
        setJalonsSequential(d.jalonsSequential === true);
        if (items.length > 0) {
          items.filter((j) => j.status === "fonds_sous_sequestre" || j.status === "rejete").forEach((j) => loadAttachments(j.id));
        } else {
          // Contrat sans jalon : preuves rattachées à la mission elle-même (jalonId: null).
          loadMissionAttachments();
        }
      })
      .catch(() => { setJalons([]); onNetworkError(); });
    loadCheckpoints();
    loadRejections();
  }, [missionId, onNetworkError, loadAttachments, loadMissionAttachments, loadCheckpoints, loadRejections]);

  useEffect(() => {
    reload();
  }, [reload]);
  // Resynchronisation quand l'onglet reprend le focus : l'autre partie (client sur
  // /missions/[id]) agit dans SON onglet — les choix de progression, le statut et les preuves
  // de CETTE vue reflètent alors l'état réel (2026-09-05).
  //
  // `[reload]` et non `[missionId]` : l'effet se réabonne exactement quand la mission change
  // (c'est la seule dépendance de `reload`), mais la liste dit maintenant ce que l'effet
  // consomme vraiment — plus besoin de masquer l'avertissement.
  useEffect(() => {
    const onFocus = () => reload();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [reload]);

  // Resynchronise les points d'étape avant d'ouvrir — le client a pu en confirmer un depuis
  // le dernier chargement de cette page (même logique que ValidationClientView.openVerification).
  function openVerification(key: string) {
    setOpenRowKey(key);
    loadCheckpoints();
    loadRejections();
  }

  // Fermeture au clavier (Échap) — même confort que les autres modales du projet
  // (sign-contract-modal.tsx).
  useEffect(() => {
    if (!openRowKey) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpenRowKey(null);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openRowKey]);

  async function uploadProof(jalonId: string, category: string, opts: { file?: File; note?: string; replacesId?: string }): Promise<boolean> {
    setError(null);
    setSubmitting(`${jalonId}:${category}`);
    const formData = new FormData();
    formData.append("category", category);
    if (opts.file) formData.append("file", opts.file);
    if (opts.note) formData.append("note", opts.note);
    if (opts.replacesId) formData.append("replacesId", opts.replacesId);
    const res = await fetch(`/api/missions/${missionId}/jalons/${jalonId}/deliverable`, { method: "POST", body: formData });
    setSubmitting(null);
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(uploadErrorMessage(data.error, "Ce jalon n'est pas encore financé ou déjà soumis."));
      return false;
    }
    loadAttachments(jalonId);
    return true;
  }

  // Pendant de uploadProof ci-dessus, scopé à la mission entière (jalonId toujours null côté
  // serveur) — même route .../deliverable, réécrite le 2026-09-02 pour accumuler au lieu de
  // soumettre directement (voir POST .../deliverable/submit ci-dessous).
  async function uploadMissionProof(category: string, opts: { file?: File; note?: string; replacesId?: string }): Promise<boolean> {
    setError(null);
    setSubmitting(`mission:${category}`);
    const formData = new FormData();
    formData.append("category", category);
    if (opts.file) formData.append("file", opts.file);
    if (opts.note) formData.append("note", opts.note);
    if (opts.replacesId) formData.append("replacesId", opts.replacesId);
    const res = await fetch(`/api/missions/${missionId}/deliverable`, { method: "POST", body: formData });
    setSubmitting(null);
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(uploadErrorMessage(data.error, "La mission n'est pas prête pour la soumission du livrable."));
      return false;
    }
    loadMissionAttachments();
    return true;
  }

  function uploadErrorMessage(code: string | undefined, notReady: string): string {
    if (code === "jalon_not_ready" || code === "mission_not_ready") return notReady;
    if (code === "proof_already_replaced") return "Cette preuve a déjà une correction : retirez-la avant d'en déposer une autre.";
    if (code === "replaced_proof_not_rejected" || code === "replaced_proof_not_found") return "Cette preuve n'est plus à corriger — rechargez la page.";
    return "Échec de l'envoi de la preuve.";
  }

  // ── Révision (2026-11-25) ──────────────────────────────────────────────────────────────
  // Correction d'UNE preuve rejetée : même route d'envoi, avec `replacesId`.
  async function uploadCorrection(row: Row, target: RevisionTarget, opts: { file?: File; note?: string }) {
    setRevisionBusy(target.id);
    const payload = { ...opts, replacesId: target.id };
    if (row.scope.kind === "jalon") await uploadProof(row.scope.jalonId, target.category, payload);
    else await uploadMissionProof(target.category, payload);
    setRevisionBusy(null);
  }

  function captureCorrectionGeolocation(row: Row, target: RevisionTarget) {
    if (!navigator.geolocation) {
      setError("La géolocalisation n'est pas disponible sur cet appareil.");
      return;
    }
    setRevisionBusy(target.id);
    navigator.geolocation.getCurrentPosition(
      (pos) => { void uploadCorrection(row, target, { note: `${pos.coords.latitude},${pos.coords.longitude}` }); },
      () => { setRevisionBusy(null); setError("Position non capturée — vérifiez l'autorisation de géolocalisation."); },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }

  // Retire une preuve du TOUR COURANT (jalon ou mission) depuis la modale — seul le
  // prestataire, uniquement tant que la preuve n'a pas été close par une décision du client
  // (voir DELETE .../deliverable/[attachmentId] et .../jalons/[jalonId]/deliverable/[attachmentId]).
  async function removeProof(scope: Row["scope"], attachmentId: string) {
    const jalonId = scope.kind === "jalon" ? scope.jalonId : null;
    const url = jalonId
      ? `/api/missions/${missionId}/jalons/${jalonId}/deliverable/${attachmentId}`
      : `/api/missions/${missionId}/deliverable/${attachmentId}`;
    if (!window.confirm("Retirer cette preuve du tour en cours ?")) return;
    setError(null);
    setRemoving(attachmentId);
    const res = await fetch(url, { method: "DELETE" });
    setRemoving(null);
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(
        data.error === "proof_locked"
          ? "Cette preuve fait déjà partie de l'historique (validée ou rejetée) — elle n'est plus supprimable."
          : data.error === "forbidden"
            ? "Vous ne pouvez retirer que vos propres preuves."
            : "Échec de la suppression de la preuve."
      );
      return;
    }
    if (jalonId) loadAttachments(jalonId);
    else loadMissionAttachments();
  }

  function captureGeolocation(jalonId: string) {
    if (!navigator.geolocation) {
      setError("La géolocalisation n'est pas disponible sur cet appareil.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => uploadProof(jalonId, "geolocation", { note: `${pos.coords.latitude},${pos.coords.longitude}` }),
      () => setError("Position non capturée — vérifiez l'autorisation de géolocalisation."),
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }

  function captureMissionGeolocation() {
    if (!navigator.geolocation) {
      setError("La géolocalisation n'est pas disponible sur cet appareil.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => uploadMissionProof("geolocation", { note: `${pos.coords.latitude},${pos.coords.longitude}` }),
      () => setError("Position non capturée — vérifiez l'autorisation de géolocalisation."),
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }

  async function saveDeclaredProgress(jalonId: string) {
    const progress = declaredDraft[jalonId];
    if (progress === undefined) return;
    setSubmitting(`${jalonId}:progress`);
    const res = await fetch(`/api/missions/${missionId}/jalons/${jalonId}/declare-progress`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ progress }),
    });
    setSubmitting(null);
    if (!res.ok) {
      setError("Échec de l'enregistrement de la progression.");
      return;
    }
    reload();
  }

  // Pendant de saveDeclaredProgress ci-dessus, scopé à la mission entière — même route que
  // côté client (POST .../declare-progress, jalonId toujours implicite au niveau mission).
  async function saveMissionDeclaredProgress() {
    const progress = declaredDraft.mission;
    if (progress === undefined) return;
    setSubmitting("mission:progress");
    const res = await fetch(`/api/missions/${missionId}/declare-progress`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ progress }),
    });
    setSubmitting(null);
    if (!res.ok) {
      setError("Échec de l'enregistrement de la progression.");
      return;
    }
    reload();
  }

  // La modale de soumission (maquette prestataire) réunit le curseur de taux, le commentaire
  // et l'envoi dans un seul geste : le taux affiché doit donc partir AVEC la soumission —
  // sans cet enregistrement préalable, bouger le curseur puis cliquer « Soumettre » envoyait
  // les preuves sous l'ancien taux déclaré.
  async function submitJalonForValidation(jalonId: string): Promise<boolean> {
    setError(null);
    setSubmitting(`${jalonId}:submit`);
    const declared = declaredDraft[jalonId];
    if (declared !== undefined) {
      await fetch(`/api/missions/${missionId}/jalons/${jalonId}/declare-progress`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ progress: declared }),
      });
    }
    let res: Response;
    try {
      res = await fetch(`/api/missions/${missionId}/jalons/${jalonId}/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ comment: submissionComment[jalonId] ?? "" }),
      });
    } catch {
      setSubmitting(null);
      onNetworkError();
      return false;
    }
    setSubmitting(null);
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.error === "no_proof_attached" ? "Ajoutez au moins une preuve avant de soumettre." : "Échec de la soumission.");
      return false;
    }
    setSubmissionComment((prev) => ({ ...prev, [jalonId]: "" }));
    setSubmissionAttested((prev) => ({ ...prev, [jalonId]: false }));
    setOpenRowKey(null);
    reload();
    return true;
  }

  // Pendant, au niveau mission entière — voir submitJalonForValidation ci-dessus.
  async function submitMissionForValidation(): Promise<boolean> {
    setError(null);
    setSubmitting("mission:submit");
    const declared = declaredDraft.mission;
    if (declared !== undefined) {
      await fetch(`/api/missions/${missionId}/declare-progress`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ progress: declared }),
      });
    }
    let res: Response;
    try {
      res = await fetch(`/api/missions/${missionId}/deliverable/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ comment: submissionComment.mission ?? "" }),
      });
    } catch {
      setSubmitting(null);
      onNetworkError();
      return false;
    }
    setSubmitting(null);
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.error === "no_proof_attached" ? "Ajoutez au moins une preuve avant de soumettre." : "Échec de la soumission.");
      return false;
    }
    setSubmissionComment((prev) => ({ ...prev, mission: "" }));
    setSubmissionAttested((prev) => ({ ...prev, mission: false }));
    setSuccess(true);
    return true;
  }

  if (success) {
    return (
      <div className="min-h-screen bg-[#F6F5FA] text-[#191224] flex items-center justify-center px-4">
        <div className="max-w-[560px] w-full bg-white border border-[#E7E2F0] rounded-xl p-8 text-center">
          <div className="text-[48px] mb-4">✅</div>
          <h1 className="text-[18px] font-bold text-[#4C1D95] mb-2">Livrable soumis avec succès !</h1>
          <p className="text-[14px] text-[#6B6478] mb-5">
            Le client va être notifié. La mission passe en statut &quot;Livrable soumis&quot;.
          </p>
          <div className="flex items-center justify-center gap-3">
            <Link href={`/missions/${missionId}`} className="h-10 px-5 rounded-full bg-[#4C1D95] text-white text-[14px] font-semibold flex items-center hover:bg-[#3B1578]" style={{ textDecoration: "none" }}>
              Voir la mission
            </Link>
            <Link href={missionsHref} className="h-10 px-5 rounded-lg border border-[#E7E2F0] bg-white text-[14px] font-medium flex items-center hover:bg-[#F6F5FA]" style={{ textDecoration: "none" }}>
              Toutes les missions
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (jalons === null) return <div className="min-h-screen bg-[#F6F5FA] flex items-center justify-center text-[14px] text-[#6B6478]">Chargement...</div>;
  if (jalons.length === 0 && mission === null) return <div className="min-h-screen bg-[#F6F5FA] flex items-center justify-center text-[14px] text-[#6B6478]">Chargement...</div>;

  // ── Lignes de la table récapitulative : un jalon réel, ou (sans jalon) la mission entière
  //    traitée comme une ligne unique #01 — même écran dans les deux cas.
  const rows: Row[] =
    jalons.length > 0
      ? jalons.map((j) => {
          // "Soumettre preuve" (en-tête de carte) tant que la progression validée n'atteint pas
          // 100 % : avant le premier envoi (fonds_sous_sequestre), après un REJET (rejete →
          // nouveau cycle) OU pendant une validation PARTIELLE du client (livrable_soumis,
          // 0 < observed < 100 — il reste des preuves à fournir pour finir les 100 %). À 100 %,
          // l'en-tête bascule sur « Mission Clôturée » (signalé 2026-09-05).
          const jalonAttachments = attachmentsByJalon[j.id] ?? [];
          const jalonDecisions = [
            ...checkpoints.filter((c) => c.jalonId === j.id),
            ...rejections.filter((r) => r.jalonId === j.id),
          ];
          // Jalon séquentiel verrouillé (règle 18.9) : le prestataire doit comprendre
          // POURQUOI il ne peut pas encore financer/travailler ce jalon — sans ça,
          // "En attente de financement" ne dit rien du blocage sur le jalon précédent.
          const isLocked =
            j.status === "en_attente" &&
            !canHoldJalonSequential(
              j.status,
              j.ordre,
              jalons.map((sib) => ({ ordre: sib.ordre, status: sib.status })),
              jalonsSequential
            );
          return {
            key: j.id,
            ordre: j.ordre,
            titre: j.titre,
            montant: j.montant,
            currency: "XOF",
            statusLabel: isLocked ? "Verrouillé — en attente de la validation du jalon précédent" : JALON_STATUS_LABEL[j.status] ?? j.status,
            rejectionNote: j.status === "rejete" && j.rejectionReason ? `${j.rejectionReason} (révision n°${j.revisionCount})` : null,
            canSubmitProofs:
              j.status === "fonds_sous_sequestre" ||
              j.status === "rejete" ||
              (j.status === "livrable_soumis" && j.observedProgress > 0 && j.observedProgress < 100),
            attachments: jalonAttachments,
            openAttachments: openProofsSince(jalonAttachments, jalonDecisions),
            scope: { kind: "jalon" as const, jalonId: j.id, jalon: j },
          };
        })
      : mission
        ? (() => {
            // "Soumettre preuve" tant que la progression validée n'atteint pas 100 % : fonds
            // séquestrés / en cours, ou validation PARTIELLE du client (livrable_soumis,
            // 0 < observed < 100). À 100 %, l'en-tête bascule sur « Mission Clôturée ».
            const missionDecisions = [
              ...checkpoints.filter((c) => c.jalonId === null),
              ...rejections.filter((r) => r.jalonId === null),
            ];
            return [{
              key: "mission",
              ordre: 1,
              titre: mission.titre,
              montant: mission.contractPrice ?? mission.budget,
              currency: mission.currency,
              // Validée par le client, versement pas encore confirmé (2026-12-02) : même intitulé
              // que le jalon `valide` — plus « en attente du client ».
              statusLabel:
                mission.status === "livrable_soumis" && mission.clientValidatedAt
                  ? JALON_STATUS_LABEL.valide
                  : MISSION_DELIVERABLE_STATUS_LABEL[mission.status] ?? mission.status,
              rejectionNote: missionRejectionReason,
              canSubmitProofs:
                mission.status === "fonds_sous_sequestre" ||
                mission.status === "en_cours" ||
                (mission.status === "livrable_soumis" && mission.observedProgress > 0 && mission.observedProgress < 100),
              attachments: missionAttachments,
              openAttachments: openProofsSince(missionAttachments, missionDecisions),
              scope: { kind: "mission" as const },
            }];
          })()
        : [];

  // Révision en attente sur une ligne (2026-11-25) : le client a rejeté des preuves de la
  // dernière soumission et aucune autre soumission n'a été envoyée depuis. Cible = les preuves
  // rejetées de cette version ; corrections = preuves du tour courant qui les remplacent.
  function revisionFor(row: Row) {
    if (!row.canSubmitProofs) return null;
    const scopeKey = row.scope.kind === "jalon" ? row.scope.jalonId : null;
    const status =
      row.scope.kind === "jalon" ? normalizeJalonSubmissionStatus(row.scope.jalon.status) : normalizeMissionSubmissionStatus(mission?.status ?? "");
    if (status === "submitted") return null; // révision déjà envoyée : au client de répondre
    const history = buildHistoryRows(
      row.attachments,
      checkpoints.filter((c) => c.jalonId === scopeKey),
      rejections.filter((r) => r.jalonId === scopeKey),
      row.montant,
      row.ordre
    ).filter((r) => r.kind === "preuve");
    let idx = history.length - 1;
    while (idx >= 0 && history[idx].outcome !== "rejetee") idx--;
    if (idx < 0) return null;
    const later = history.slice(idx + 1);
    if (later.some((r) => r.outcome !== "envoyee")) return null;
    const rejected = history[idx];
    const targets = rejected.batchAttachments.filter((a) => a.appreciation === "rejetee");
    if (targets.length === 0) return null;
    const corrections: Record<string, HistoryAttachment | undefined> = {};
    for (const t of targets) corrections[t.id] = row.openAttachments.find((a) => a.replacesId === t.id);
    return {
      versionLabel: rejected.version,
      targets,
      corrections,
      keptCount: rejected.batchAttachments.filter((a) => a.appreciation === "validee").length,
      reviseRowId: later[0]?.id ?? rejected.id,
    };
  }

  const revisingRow = rows.find((r) => r.key === revisingKey) ?? null;
  const revision = revisingRow ? revisionFor(revisingRow) : null;

  const openRow = rows.find((r) => r.key === openRowKey) ?? null;
  // ── Valeurs dérivées consommées par la modale de soumission (maquette prestataire).
  //    Le sous-titre reprend la forme de la maquette (« Livrable initial 1 000€ - Jalon 1/3 »)
  //    avec les vraies données : intitulé + montant + rang du jalon dans le contrat.
  const submissionDraftKey = openRow ? (openRow.scope.kind === "jalon" ? openRow.scope.jalonId : "mission") : "mission";
  const submissionScopeLabel = openRow
    ? `${openRow.titre} ${openRow.montant.toLocaleString("fr-FR")} ${openRow.currency}${jalons.length > 0 ? ` - Jalon ${openRow.ordre}/${jalons.length}` : ""}`
    : "";
  // PLANCHER de la progression déclarée — même calcul de cumul que côté client
  // (ValidationClientView) : le plus haut point d'étape jamais confirmé, PAS le dernier.
  // `observedProgress` porte la dernière valeur posée par le client ; un point d'étape
  // historique en baisse (65% puis 15%, avant que le serveur ne refuse les régressions) la
  // laisse sous le cumul réellement acquis. On prend donc le max des deux : jamais sous ce que
  // le serveur exige (isAboveProgressFloor s'appuie sur observedProgress), jamais sous ce qui
  // est fermement acquis. Les deux vues affichent ainsi le même « déjà validé ».
  const openRowCheckpoints = openRow
    ? checkpoints.filter((c) => c.jalonId === (openRow.scope.kind === "jalon" ? openRow.scope.jalonId : null))
    : [];
  const submissionProgressFloor = openRow
    ? Math.max(
        cumulativeCheckpointProgress(openRowCheckpoints) ?? 0,
        openRow.scope.kind === "jalon" ? openRow.scope.jalon.observedProgress : mission?.observedProgress ?? 0
      )
    : 0;
  const submissionDeclaredProgress = openRow
    ? Math.max(
        declaredDraft[submissionDraftKey] ??
          (openRow.scope.kind === "jalon" ? openRow.scope.jalon.declaredProgress : mission?.declaredProgress ?? 0),
        submissionProgressFloor
      )
    : 0;
  // `submitting` vaut `${scope}:${category}` pendant un upload — la modale n'a besoin que de
  // la catégorie pour griser le bon bouton « +Ajouter ».
  const submissionBusyCategory =
    submitting && submitting.startsWith(`${submissionDraftKey}:`) ? submitting.split(":")[1] : null;
  // Pastille violette « position capturée » — la dernière preuve de géolocalisation du tour
  // courant, pas une valeur simulée.
  const submissionGeoLabel = (() => {
    const geo = openRow?.openAttachments.filter((a) => a.category === "geolocation").slice(-1)[0];
    if (!geo?.note) return null;
    const [latStr, lngStr] = geo.note.split(",");
    const lat = Number(latStr);
    const lng = Number(lngStr);
    return Number.isFinite(lat) && Number.isFinite(lng) ? `${lat.toFixed(4)}N ${lng.toFixed(4)}E` : geo.note;
  })();

  // Vue prestataire "Gestion des livrables — Mode Freelance" dans le chrome par défaut de
  // l'app (sidebar + navbar DashboardLayout, même pattern que missions/[id]/devis/page.tsx) :
  // atteinte depuis la rubrique "Missions" du dashboard prestataire (MissionsSection "Voir").
  return (
    <DashboardLayout
      user={user}
      navItems={providerNav(role ?? "expert_digital")}
      activeNav="missions"
      title="Gestion des livrables"
    >
      {/* Colonne élargie 860 → 1040 px (2026-11-24) : le tableau d'historique (Projet, Version,
          Type, Preuves, % partielle, Détails, Statut, Action) tient sans défilement horizontal. */}
      <div className="fluid-doc [--fw:1040px] mx-auto space-y-4 text-[#191224]">
        {/* En-tête de la mission (titre, contrat, statut) — version compacte (2026-11-24) : message
            d'étape, médiation, barre des phases, fil d'Ariane et carte « Gestion des livrables »
            retirés pour alléger la page. La médiation reste accessible depuis /missions/[id]. */}
        <MissionTracker missionId={missionId} compact hideBadge />
        <StartPanel missionId={missionId} refreshKey={mission?.status} />

        {/* Raisons du versement non effectif (2026-11-29, src/lib/payout-blockers.ts). */}
        <MissionPayoutBlockers missionId={missionId} refreshKey={`${mission?.status}:${mission?.observedProgress}`} />

        {error && !openRow && <div className="rounded-xl border border-[#FECACA] bg-[#FEECEB] p-3 text-[14px] text-[#B42318]">{error}</div>}

        {/* En-tête carte par ligne — refonte complète (2026-09-04, remplace l'ancienne table
            # / JALON / PREUVES / STATUT / PROGRESSION / ACTION). Chaque carte : ligne méta
            (# + domaine + statut + total preuves + actions), titre, montant (+ conversion EUR
            indicative) avec barre de progression à DEUX teintes — pleine de 0 à `firmPercent`
            ("validé ferme" : état confirmé avant le lot de preuves en cours), hachurée de
            `firmPercent` à `totalPercent` ("validé partiel hachuré" : la validation la plus
            récente, pas encore suivie d'une nouvelle soumission qui la "consoliderait"). Le
            dropdown "Historique" (RowHistoryTable) reste inchangé, toujours déplié sous la
            carte via le chevron. */}
        <div className="bg-white border border-[#E7E2F0] rounded-xl overflow-hidden divide-y divide-[#EFEAF8]">
          {rows.map((row) => {
            const rowScopeKey = row.scope.kind === "jalon" ? row.scope.jalonId : null;
            const rowCheckpoints = checkpoints.filter((c) => c.jalonId === rowScopeKey);
            const rowRejections = rejections.filter((r) => r.jalonId === rowScopeKey);
            const historyRows = buildHistoryRows(row.attachments, rowCheckpoints, rowRejections, row.montant, row.ordre);
            // Dropdown "Historique" CÔTÉ PRESTATAIRE : ne liste QUE les versions de SOUMISSION
            // ("01-V1", "01-V2"…), pas les validations ("01-V1-val") ni les rejets
            // ("01-V1-rej") — mêmes lignes que le tableau "Validation" côté client (règle de
            // synchronisation, mission-history-table.tsx : getRowTypeStatus), Type/Statut
            // seuls diffèrent selon la vue. `firmAndPartialPercent` reste calculé sur
            // `historyRows` au COMPLET juste en dessous — la barre reflète le cumul réel, pas
            // seulement ce que cette liste filtrée choisit d'afficher.
            const providerHistoryRows = historyRows.filter((r) => r.kind === "preuve");
            const hasHistory = providerHistoryRows.length > 0;
            const currentStatus =
              row.scope.kind === "jalon"
                ? normalizeJalonSubmissionStatus(row.scope.jalon.status)
                : normalizeMissionSubmissionStatus(mission?.status ?? "");
            const reviewOpenedAt = row.scope.kind === "jalon" ? row.scope.jalon.reviewOpenedAt : (mission?.reviewOpenedAt ?? null);
            // Taux cumulé CONFIRMÉ (monotone) : le plus haut niveau jamais confirmé par un
            // point d'étape — une confirmation en baisse (régression) ne fait pas reculer la
            // barre/l'en-tête (voir cumulativeCheckpointProgress).
            const totalPercent = cumulativeCheckpointProgress(rowCheckpoints) ?? 0;
            // Progression constatée (cumul validé) de CE périmètre — 100 % ⇒ l'en-tête remplace
            // "Soumettre preuve" par le marqueur terminal "Mission Clôturée".
            const observed = row.scope.kind === "jalon" ? row.scope.jalon.observedProgress : (mission?.observedProgress ?? 0);
            // Avis du client sur les preuves du TOUR COURANT (2026-09-05) : le client apprécie
            // chaque preuve (Valider/Rejeter). L'avis est porté par les preuves encore ouvertes
            // (row.openAttachments) — une preuve rejetée doit être remplacée, une validée est
            // acceptée. Un rejet ne clôt PAS le tour (voir proof-appreciation.ts).
            const openRejected = row.openAttachments.filter((a) => a.appreciation === "rejetee");
            const rowRevision = revisionFor(row);
            // Brouillon (2026-12-01) : preuves du tour courant déposées mais pas encore soumises.
            // Un seul modèle partout : l'en-tête, le bandeau et la ligne du tableau mènent tous à
            // la modale de soumission, seul endroit où un brouillon se complète et s'envoie.
            const draftCount =
              row.canSubmitProofs && !rowRevision && currentStatus === "draft" ? row.openAttachments.length : 0;
            // Bandeau synchronisé avec la vue client (2026-11-27) : titre + statut du jalon
            // (ou de la mission sans jalon), « Terminé » dès que ce périmètre est validé à 100 %.
            // « Clôturée » seulement une fois le prestataire crédité, sinon « Terminé » (2026-11-29).
            const rowStatusBadge =
              totalPercent >= 100 || observed >= 100 || mission?.status === "cloturee"
                ? completionBadge(mission?.status)
                : mission && scopeStatusBadge(mission.status, row.scope.kind === "jalon" ? row.scope.jalon.status : null);
            const marker = closureMarker({
              missionStatus: mission?.status,
              scope: row.scope.kind === "jalon" ? "jalon" : "mission",
              scopeStatus: row.scope.kind === "jalon" ? row.scope.jalon.status : (mission?.status ?? ""),
            });
            return (
              <Fragment key={row.key}>
                {/* Simplification (2026-11-24) : l'en-tête de carte (#01, type de prestataire,
                    statut, nombre de preuves, titre, chevron) est retiré — la colonne « Projet »
                    de l'historique porte le nom du jalon, et l'historique est toujours déplié.
                    Restent, au besoin : « Soumettre preuve » / « Mission Clôturée », et les
                    preuves REJETÉES avec leur motif (ce que le prestataire doit corriger). */}
                {(
                  <div className="p-4 lg:p-5 space-y-2.5">
                    {(
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          <h3 className="text-[14px] font-semibold text-[#191224] truncate max-w-full">{row.titre}</h3>
                          {rowStatusBadge && (
                            <span
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[13px] font-medium whitespace-nowrap ${rowStatusBadge.bg} ${rowStatusBadge.text}`}
                            >
                              <span className={`w-1.5 h-1.5 rounded-full ${rowStatusBadge.dot}`} aria-hidden />
                              {rowStatusBadge.label}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0 ml-auto">
                        {row.canSubmitProofs ? (
                          rowRevision ? (
                            <button
                              onClick={() => setRevisingKey(row.key)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#B42318] text-white text-[13px] font-semibold hover:bg-[#991B1B] shrink-0"
                              title="Corriger les preuves rejetées selon les observations du client"
                            >
                              Réviser la soumission {rowRevision.versionLabel}
                            </button>
                          ) : (
                            <button
                              onClick={() => openVerification(row.key)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#4C1D95] text-white text-[13px] font-semibold hover:bg-[#3B1578] shrink-0"
                              title={
                                draftCount > 0
                                  ? "Reprendre le brouillon : compléter puis envoyer vos preuves au client"
                                  : "Ajouter / soumettre des preuves pour finir la progression"
                              }
                            >
                              {draftCount > 0 ? "Continuer la soumission" : "Soumettre preuve"}
                            </button>
                          )
                        ) : observed >= 100 ? (
                          <span
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[13px] font-semibold whitespace-nowrap shrink-0 ${
                              marker.credited ? "bg-[#191224] text-white" : "bg-emerald-50 text-emerald-700 border border-emerald-200"
                            }`}
                            title={marker.title}
                          >
                            {marker.label}
                          </span>
                        ) : null}
                        </div>
                      </div>
                    )}
                    {draftCount > 0 && (
                      <div className="rounded-lg bg-[#F3EEFF] border border-[#DDD6FE] px-3 py-2 text-[13px] text-[#4C1D95] leading-relaxed">
                        <span className="font-semibold">
                          Brouillon — {draftCount} preuve{draftCount > 1 ? "s" : ""} déposée{draftCount > 1 ? "s" : ""}, pas encore
                          envoyée{draftCount > 1 ? "s" : ""} au client.
                        </span>{" "}
                        Cliquez sur « Continuer la soumission » pour les envoyer.
                      </div>
                    )}
                    {row.rejectionNote && <div className="text-[13px] text-[#B42318]">Motif : {row.rejectionNote}</div>}
                    {openRejected.length > 0 && (
                      <div className="space-y-1.5">
                        {openRejected.map((p) => (
                          <div key={p.id} className="rounded-lg bg-[#FEECEB] border border-[#FECACA] px-2.5 py-1.5 text-[13px] text-[#991B1B]">
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <span className="truncate font-medium">{p.fileName ?? p.note ?? `Preuve ${p.category}`}</span>
                              <span className="shrink-0 font-semibold">{p.rejectionReason ?? "Preuve non conforme"}</span>
                            </div>
                            {p.rejectionMotif && <p className="mt-0.5 leading-relaxed">{p.rejectionMotif}</p>}
                            {p.requestNewProof && <p className="mt-0.5 italic">Une nouvelle preuve vous est demandée.</p>}
                          </div>
                        ))}
                        <p className="text-[12px] text-[#92400E]">Cliquez sur « Soumettre preuve » pour fournir une preuve corrigée.</p>
                      </div>
                    )}
                  </div>
                )}
                {/* Tableau toujours affiché (2026-11-25), même avant la toute première soumission :
                    une ligne « 01-V1 · À soumettre » tient alors lieu d'historique. */}
                <button
                  type="button"
                  onClick={() => setHistoryOpen((prev) => ({ ...prev, [row.key]: !(prev[row.key] ?? true) }))}
                  aria-expanded={historyOpen[row.key] ?? true}
                  className="w-full px-4 lg:px-5 py-2.5 flex items-center justify-between gap-2 text-left text-[14px] font-semibold text-[#4A4258] hover:bg-[#F6F5FA]"
                >
                  <span className="min-w-0 truncate">
                    Étapes de la mission — {row.titre}
                    <span className="ml-1.5 font-normal text-[#6B6478]">
                      · {providerHistoryRows.length} version{providerHistoryRows.length > 1 ? "s" : ""} · {totalPercent}%
                    </span>
                  </span>
                  <ChevronDown
                    className={`w-4 h-4 shrink-0 text-[#6B6478] transition-transform ${(historyOpen[row.key] ?? true) ? "rotate-180" : ""}`}
                    aria-hidden
                  />
                </button>
                {(historyOpen[row.key] ?? true) && (
                <div className="bg-[#F6F5FA] overflow-x-auto">
                  {/* Lecture seule (Voir) dans le dropdown : l'action de soumission vit
                      désormais dans l'en-tête de la carte ("Soumettre preuve"), plus dans la
                      colonne ACTION du sous-tableau (signalé 2026-09-05). */}
                  <RowHistoryTable
                    rows={providerHistoryRows}
                    projectLabel={row.titre}
                    projectHref={`/missions/${missionId}/publique`}
                    montant={row.montant}
                    currency={row.currency}
                    totalPercent={totalPercent}
                    onViewBatch={setViewingBatch}
                    onReadOnly={(cumulative, version, outcome) =>
                      setReadOnlyBatch({ version, rejected: outcome === "rejetee", attachments: readOnlyProofs(cumulative, outcome) })
                    }
                    canSubmitProofs={!hasHistory && row.canSubmitProofs}
                    awaitingFunding={isScopeAwaitingFunding(mission?.status, row.scope.kind === "jalon" ? row.scope.jalon.status : null)}
                    submitLabel="Soumettre preuve"
                    onSubmit={() => openVerification(row.key)}
                    emptyVersion={`${String(row.ordre).padStart(2, "0")}-V1`}
                    onRevise={rowRevision ? () => setRevisingKey(row.key) : undefined}
                    onResumeDraft={row.canSubmitProofs ? () => openVerification(row.key) : undefined}
                    reviseRowId={rowRevision?.reviseRowId ?? null}
                    view="prestataire"
                    currentStatus={currentStatus}
                    reviewOpenedAt={reviewOpenedAt}
                  />
                </div>
                )}
              </Fragment>
            );
          })}
        </div>

        <Link href={`/missions/${missionId}`} className="inline-block text-[#6B6478] text-[14px]" style={{ textDecoration: "none" }}>
          ← Retour au détail de la mission
        </Link>
      </div>

      {/* Modale de soumission « Soumettre vos preuves » — reproduction intégrale de la
          maquette Flexwork-Modal-Prestataire-Soumission.html (2026-09-08), branchée sur le
          lot COURANT de la ligne ouverte. Remplace la modale précédente (liste de pastilles
          par catégorie, ProofCategories) : mêmes données, même triptyque
          accumulation → progression déclarée → soumission, présentation de la maquette. */}
      {openRow && (
        <ProviderProofSubmissionModal
          open
          onClose={() => setOpenRowKey(null)}
          scopeLabel={submissionScopeLabel}
          statusLabel={openRow.statusLabel}
          providerName={user.name}
          providerInitials={user.initials}
          proofs={openRow.openAttachments}
          busyCategory={submissionBusyCategory}
          removingId={removing}
          error={error}
          declaredProgress={submissionDeclaredProgress}
          minProgress={submissionProgressFloor}
          onDeclaredProgressChange={(value) =>
            setDeclaredDraft((prev) => ({ ...prev, [submissionDraftKey]: Math.max(value, submissionProgressFloor) }))
          }
          comment={submissionComment[openRow.key] ?? ""}
          onCommentChange={(value) => setSubmissionComment((prev) => ({ ...prev, [openRow.key]: value }))}
          geoLabel={submissionGeoLabel}
          attested={submissionAttested[openRow.key] ?? false}
          onAttestedChange={(value) => setSubmissionAttested((prev) => ({ ...prev, [openRow.key]: value }))}
          onAddFile={(category, file) =>
            openRow.scope.kind === "jalon"
              ? uploadProof(openRow.scope.jalonId, category, { file, note: category === "other" ? file.name : undefined })
              : uploadMissionProof(category, { file, note: category === "other" ? file.name : undefined })
          }
          onCaptureGeo={() =>
            openRow.scope.kind === "jalon" ? captureGeolocation(openRow.scope.jalonId) : captureMissionGeolocation()
          }
          onRemove={(id) => removeProof(openRow.scope, id)}
          onSaveDraft={() => {
            // Les preuves sont déjà persistées au fil de l'eau : « enregistrer en brouillon »
            // ne fige que la progression déclarée, sans soumettre pour validation.
            if (openRow.scope.kind === "jalon") saveDeclaredProgress(openRow.scope.jalonId);
            else saveMissionDeclaredProgress();
            setTimeout(() => setOpenRowKey(null), 600);
          }}
          onSubmit={() => {
            // La progression déclarée du curseur part avec la soumission — sans ça, un
            // prestataire qui bouge le curseur puis soumet directement enverrait ses preuves
            // sous l'ancien taux.
            if (openRow.scope.kind === "jalon") submitJalonForValidation(openRow.scope.jalonId);
            else submitMissionForValidation();
          }}
          submitting={submitting === (openRow.scope.kind === "jalon" ? `${openRow.scope.jalonId}:submit` : "mission:submit")}
          submitDisabledReason={
            openRow.canSubmitProofs ? null : "Ce périmètre n'accepte pas de nouvelle soumission pour le moment."
          }
        />
      )}

      {/* Révision (2026-11-25) : correction des preuves rejetées de la dernière soumission. */}
      {revisingRow && revision && (
        <ProviderProofRevisionModal
          versionLabel={revision.versionLabel}
          scopeLabel={`${revisingRow.titre}${jalons.length > 0 ? ` - Jalon ${revisingRow.ordre}/${jalons.length}` : ""}`}
          targets={revision.targets}
          keptCount={revision.keptCount}
          corrections={revision.corrections}
          busyTargetId={revisionBusy}
          removingId={removing}
          error={error}
          comment={submissionComment[revisingRow.key] ?? ""}
          onCommentChange={(value) => setSubmissionComment((prev) => ({ ...prev, [revisingRow.key]: value }))}
          onReplaceFile={(target, file) => uploadCorrection(revisingRow, target, { file })}
          onReplaceNote={(target, note) => uploadCorrection(revisingRow, target, { note })}
          onCaptureGeo={(target) => captureCorrectionGeolocation(revisingRow, target)}
          onRemoveCorrection={(id) => removeProof(revisingRow.scope, id)}
          submitting={submitting === (revisingRow.scope.kind === "jalon" ? `${revisingRow.scope.jalonId}:submit` : "mission:submit")}
          onSubmit={async () => {
            const ok =
              revisingRow.scope.kind === "jalon"
                ? await submitJalonForValidation(revisingRow.scope.jalonId)
                : await submitMissionForValidation();
            if (ok) setRevisingKey(null);
          }}
          onClose={() => { setRevisingKey(null); setError(null); }}
        />
      )}

      {/* Aperçu LECTURE SEULE d'un lot de preuves historique — ouvert depuis "Voir" dans le
          dropdown "Historique" (2026-09-04). Modale volontairement plus légère que celle de
          soumission ci-dessus (pas de progression, pas de bouton de validation) : ce lot est
          déjà écoulé, il n'y a rien à faire dessus, juste à le consulter. */}
      {viewingBatch && <ProofBatchModal attachments={viewingBatch} onClose={() => setViewingBatch(null)} />}
      {readOnlyBatch && (
        <ProofBatchModal
          attachments={readOnlyBatch.attachments}
          onClose={() => setReadOnlyBatch(null)}
          title={readOnlyBatch.rejected ? "Preuves validées et rejetées" : "Preuves validées définitivement"}
          subtitle={
            readOnlyBatch.rejected
              ? `Lecture seule — toutes vos preuves validées et rejetées par le client jusqu'à la version ${readOnlyBatch.version}, avec le motif de chaque rejet.`
              : `Lecture seule — toutes vos preuves validées par le client jusqu'à la version ${readOnlyBatch.version}. Elles sont acquises et ne peuvent plus être modifiées.`
          }
          emptyMessage={`Aucune preuve appréciée par le client jusqu'à la version ${readOnlyBatch.version}.`}
        />
      )}
      {interlocutor && (identity?.id ?? userId) && (
        <MessageBubble
          missionId={missionId}
          currentUserId={(identity?.id ?? userId) as string}
          interlocutorId={interlocutor.id}
          interlocutorName={interlocutor.name}
          interlocutorAvatarPath={interlocutor.avatarPath}
        />
      )}
    </DashboardLayout>
  );
}
