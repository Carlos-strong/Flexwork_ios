"use client";

import { useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { PROFESSIONAL_TYPE_LABELS } from "@/lib/provider-options";
import { useSession } from "next-auth/react";
import DashboardLayout, { providerNav, type DashboardUser } from "@/components/dashboard/DashboardLayout";
import { fetchDedupe } from "@/lib/fetch-dedupe";
import { useUserIdentity } from "@/components/user-identity";
import { providerUrl } from "@/lib/provider-urls";
import { Avatar } from "@/components/avatar";
import { MISSION_STATUS_STYLE } from "@/lib/mission-status";
import { canProviderReviseDevis } from "@/lib/devis";
import type { DevisLineItemInput } from "@/lib/devis";
import { computeDevisData } from "@/lib/devis";
import { saveDevisDraft, loadDevisDraft, clearDevisDraft, restorableDateDebut } from "@/lib/devis-draft";
import { candidaturesHrefForRole, type Role } from "@/lib/role-dashboard";
import type { DevisProposalPayload } from "@/components/devis/types";
import { countryFlag } from "@/components/person-card";
import { PaymentModelPicker, PaymentModelBadge } from "@/components/financing/payment-model-picker";
import { getFinancingMode } from "@/lib/financing-modes";
import { clientJalonsOf, imposedModeOf, withClientJalons } from "@/lib/client-payment-model";
import { uuid } from "@/lib/uuid";
import { splitLine } from "@/lib/offer-lines";
import { DEFAULT_DEVIS_UNIT, devisUnitOptions, normalizeDevisUnit } from "@/lib/devis-units";
import { QuantityInput } from "@/components/devis/QuantityInput";
import { AutoGrowTextarea } from "@/components/devis/AutoGrowTextarea";
import { DEFAULT_DELAY_DAYS, DEFAULT_LABOR_RATE, MAX_DELAY_DAYS, delayDays, formatDelay, laborAmount, laborRateFrom, parseLaborRate } from "@/lib/devis-labor";
import { personFullName } from "@/lib/person-name";
import { devisDraftFromPayload } from "@/lib/proposal-draft-restore";
import { heldCandidatureHref } from "@/components/dashboard/nav";
import { PAYMENT_RELIABILITY_LABEL, type PaymentReliability } from "@/lib/client-abandons-rules";

// Rapatrié depuis src/components/dashboard/types.ts, supprimé le 16/09/2026 : cette page en
// était le seul consommateur restant, le fichier ne portait plus que cette constante, et son
// autre table (STATUS_LABEL) était une copie de plus des libellés de statut — sans `remboursee`,
// comme les deux autres. La table des risques de /admin/risk est distincte et le reste.
const RISK_BADGE: Record<string, { label: string; bg: string; text: string }> = {
  low: { label: "Risque faible", bg: "bg-green-50", text: "text-green-700" },
  medium: { label: "Risque moyen", bg: "bg-amber-50", text: "text-amber-700" },
  high: { label: "Risque élevé", bg: "bg-red-50", text: "text-red-700" },
};

// Reproduction fidèle de la maquette Offre-Candidature-Vjr — seule la barre de navigation de gauche
// change (vraie sidebar prestataire, DashboardLayout, au lieu de celle fictive de la
// maquette). Toute la logique de soumission (jalons, calcul HT/TVA/TTC, brouillon local,
// blocage garant/assurance) reprend exactement celle de DevisForm — reskin, pas réécriture.
// Voir /Users/apple/.claude/plans/binary-giggling-puffin.md pour le détail des écarts
// assumés (pas de fabrication de données absentes du modèle).

type MissionDetail = {
  id: string;
  titre: string;
  description: string;
  domaine: string;
  currency: string;
  status: string;
  budgetType: string | null;
  financingModeKey: string | null;
  // Modèle de paiement imposé et jalons définis par le client (2026-12-18).
  imposedFinancingModeKey?: string | null;
  clientJalons?: unknown;
  professionalType: string | null;
  requiredLevel: string | null;
  tags: string[];
  mode: string;
  riskLevel: string;
  maxRevisionRounds: number;
  dateExpiration: string | null;
  createdAt: string;
  isOwner: boolean;
  client: { id: string; firstname: string | null; lastname: string | null; avatarPath: string | null; country: string | null } | null;
  clientStats: {
    averageRating: number | null;
    missionsCompleted: number;
    memberSince: string | null;
    kycVerified: boolean;
    paymentReliability?: PaymentReliability | null;
  };
};

type AttachmentItem = { id: string; fileName: string | null; uploaderEmail: string | null; createdAt: string; url: string };

type EditableItem = DevisLineItemInput & { id: string };

// Sous-total HT des lignes — base de la main d'œuvre en pourcentage.
const linesSubtotal = (lines: { quantity: number; unitPrice: number }[]) => lines.reduce((sum, l) => sum + l.quantity * l.unitPrice, 0);

const PROFESSIONAL_TYPE_LABEL: Record<string, string> = PROFESSIONAL_TYPE_LABELS;

const FALLBACK_USER: DashboardUser = { initials: "PR", name: "Prestataire", role: "Prestataire", avatarGradient: "from-[#6D28D9] to-[#B42318]" };

/**
 * Formate une date de champ `<input type="date">` (`yyyy-mm-dd`) en `jj/mm/aaaa`, PAR DÉCOUPAGE
 * DE CHAÎNE et jamais via `new Date(...)`.
 *
 * `new Date("2026-09-16")` est parsé comme un instant UTC puis rendu dans le fuseau local :
 * sous tout fuseau négatif, `toLocaleDateString("fr-FR")` affiche la VEILLE (« 15/09/2026 »).
 * Une date de calendrier saisie à la main n'a pas d'heure ni de fuseau — la convertir en
 * instant est une erreur de nature, pas un défaut d'affichage. Et le décalage ne restait pas
 * cosmétique : la chaîne fautive était concaténée aux `notes` du devis, donc ENREGISTRÉE en
 * base et relue telle quelle par le client.
 */
function formatDateSaisie(value: string): string {
  const [annee, mois, jour] = value.split("-");
  return annee && mois && jour ? `${jour}/${mois}/${annee}` : value;
}

export default function OffreCandidaturePage() {
  const params = useParams();
  const missionId = params.id as string;
  const router = useRouter();
  const { data: session, status: sessionStatus } = useSession();
  const userId = (session?.user as { id?: string } | undefined)?.id;
  const role = (session?.user as { role?: Role } | undefined)?.role;
  const isClient = role === "client";

  // Identité réelle partagée — chargée UNE fois au niveau racine (UserIdentityProvider), PAS
  // à chaque montage. Photo via /api/users/me (avatarUrl null si absente → initiales).
  const identity = useUserIdentity();
  const user: DashboardUser = identity ? { ...FALLBACK_USER, name: identity.name, initials: identity.initials, avatarUrl: identity.avatarUrl ?? null, id: identity.id } : { ...FALLBACK_USER, avatarUrl: null, id: userId };

  const [mission, setMission] = useState<MissionDetail | null>(null);
  const [myProposal, setMyProposal] = useState<DevisProposalPayload | null | undefined>(undefined);
  const [attachments, setAttachments] = useState<AttachmentItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchDedupe(`/api/missions/${missionId}`).then((r) => (r.ok ? r.json() : null)).then(setMission).finally(() => setLoading(false));
    fetchDedupe(`/api/missions/${missionId}/my-proposal`).then((r) => (r.ok ? r.json() : null)).then(setMyProposal).catch(() => setMyProposal(null));
    fetchDedupe(`/api/missions/${missionId}/attachments`).then((r) => (r.ok ? r.json() : { items: [] })).then((d) => setAttachments(d.items ?? [])).catch(() => {});
  }, [missionId]);

  // Accès réservé au prestataire, sur une mission en mode devis, avec le droit de
  // soumettre/réviser — mêmes gardes que canProviderReviseDevis (DevisPanel), pas de
  // duplication de règle. Redirection silencieuse vers le détail de la mission sinon.
  useEffect(() => {
    if (sessionStatus === "unauthenticated") { router.push("/signin"); return; }
    if (!mission || myProposal === undefined) return;
    if (isClient || mission.budgetType !== "QUOTE") { router.push(`/missions/${missionId}`); return; }
    const allowed = canProviderReviseDevis({ hasDevis: !!myProposal?.devisData, revisionRequested: !!myProposal?.revisionRequestedAt });
    if (!allowed) router.push(`/missions/${missionId}`);
  }, [sessionStatus, mission, myProposal, isClient, missionId, router]);

  // ── État du formulaire (mêmes champs/logique que DevisForm, reskinnés) ──
  const devis = myProposal?.devisData ?? null;
  const [items, setItems] = useState<EditableItem[] | null>(null);
  const [delay, setDelay] = useState<string | null>(null);
  const [dateDebut, setDateDebut] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [tvaRate, setTvaRate] = useState(0);
  // Texte du champ TVA pendant la saisie (null hors saisie : on affiche le taux enregistré).
  // Saisie libre « 18 », « 5,5 » — un <input type="number"> refusait la virgule française et
  // ses flèches mangeaient la largeur de la case.
  const [tvaRateText, setTvaRateText] = useState<string | null>(null);
  // Main d'œuvre en POURCENTAGE du sous-total des lignes (2026-12-19), 30 % par défaut ; le
  // montant envoyé au serveur en découle (src/lib/devis-labor.ts).
  const [laborRate, setLaborRate] = useState(DEFAULT_LABOR_RATE);
  const [laborRateText, setLaborRateText] = useState(String(DEFAULT_LABOR_RATE));
  // Modèle de paiement (fixe ou par jalons) — c'est CE devis qui le fixe (2026-10-01), le
  // client l'accepte avec lui. Remplace l'ancien sélecteur « Prix fixe / Taux horaire », qui
  // n'était que cosmétique.
  const [paymentModeKey, setPaymentModeKey] = useState<string | null>(null);
  const [highlightProfile, setHighlightProfile] = useState(false); // cosmétique — aucun effet réel
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; msg: string } | null>(null);
  const [blockedByProfile, setBlockedByProfile] = useState<string | null>(null);
  const [restoredFromDraft, setRestoredFromDraft] = useState(false);
  // Devis retenu faute de KYC vérifié mais ENREGISTRÉ en brouillon côté serveur
  // (src/lib/proposal-drafts.ts) — il partira tel quel une fois l'identité vérifiée.
  const [kycDraftSaved, setKycDraftSaved] = useState(false);
  // Date de début du brouillon écartée car déjà passée — sert l'avertissement, effacé dès que
  // le prestataire en saisit une nouvelle.
  const [expiredDateDebut, setExpiredDateDebut] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);

  // Échap ferme l'aperçu, comme n'importe quelle modale de l'application (la modale de
  // validation client le gère déjà) : seul le clic sur le fond fonctionnait ici, ce qui
  // laisse sans issue au clavier.
  useEffect(() => {
    if (!previewOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setPreviewOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [previewOpen]);
  // Bascule d'onglets mobile (Détails/Devis/Client) — sur lg: et plus, les 3 sections restent
  // toujours affichées (mise en page 2 colonnes) ; en dessous, une seule à la fois pour
  // éviter un défilement interminable sur petit écran.
  const [mobileTab, setMobileTab] = useState<"details" | "devis" | "client">("details");

  const itemsRef = useRef(items);
  itemsRef.current = items;
  // Brouillon SERVEUR (devis retenu faute de KYC, éventuellement saisi sur un autre appareil) :
  // repris quand cet appareil n'a pas de brouillon local et que le formulaire est encore vierge.
  useEffect(() => {
    if (myProposal !== null || devis?.lineItems?.length || loadDevisDraft(missionId)) return;
    let stale = false;
    fetch(`/api/proposal-drafts?missionId=${encodeURIComponent(missionId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { kycVerified: boolean; items: { kind: string; payload: Record<string, unknown> }[] } | null) => {
        const item = d?.items.find((i) => i.kind === "devis");
        if (stale || !item) return;
        const restored = devisDraftFromPayload(item.payload);
        if (restored.lineItems.length === 0) return;
        // Saisie déjà commencée sur cet écran : on ne l'écrase pas.
        const current = itemsRef.current;
        const blank = !current || (current.length === 1 && !current[0].description && !current[0].unitPrice);
        if (!blank) return;
        saveDevisDraft(missionId, restored);
        setItems(restored.lineItems.map((i, idx) => ({ id: String(idx), ...i, unit: normalizeDevisUnit(i.unit) })));
        setDelay(restored.delay);
        const date = restorableDateDebut(restored);
        setDateDebut(date.value);
        if (date.expired) setExpiredDateDebut(date.expiredValue ?? null);
        setMessage(restored.notes);
        setTvaRate(restored.tvaRate);
        restoreLaborRate(laborRateFrom(linesSubtotal(restored.lineItems), restored.laborCost));
        setPaymentModeKey(restored.financingModeKey ?? null);
        setRestoredFromDraft(true);
        setKycDraftSaved(!d!.kycVerified);
      })
      .catch(() => {});
    return () => {
      stale = true;
    };
  }, [myProposal, devis, missionId]);

  // Devis en attente de la vérification d'identité (brouillon serveur) : on le dit, quel que
  // soit l'appareil d'où le formulaire a été restauré, et l'envoi devient une mise à jour.
  useEffect(() => {
    if (myProposal !== null) return;
    let stale = false;
    fetch(`/api/proposal-drafts?missionId=${encodeURIComponent(missionId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { kycVerified: boolean; items: { kind: string }[] } | null) => {
        if (!stale && d && !d.kycVerified && d.items.some((i) => i.kind === "devis")) setKycDraftSaved(true);
      })
      .catch(() => {});
    return () => {
      stale = true;
    };
  }, [myProposal, missionId]);

  // Initialise le formulaire une fois myProposal connu (devis existant = révision, sinon
  // brouillon local éventuel, sinon 1 ligne vide) — équivalent de l'initialiseur de DevisForm.
  useEffect(() => {
    if (myProposal === undefined || items !== null) return;
    if (devis?.lineItems?.length) {
      setItems(devis.lineItems.map((i, idx) => ({ id: String(idx), description: i.description, quantity: i.quantity, unit: normalizeDevisUnit(i.unit), unitPrice: i.unitPrice, echeance: i.echeance })));
      setDelay(devis.delay);
      setMessage(devis.notes);
      setTvaRate(devis.tvaRate);
      restoreLaborRate(laborRateFrom(linesSubtotal(devis.lineItems), devis.laborCost));
      setPaymentModeKey(devis.financingModeKey ?? null);
      return;
    }
    const draft = loadDevisDraft(missionId);
    if (draft) {
      setItems(draft.lineItems.map((i, idx) => ({ id: String(idx), ...i, unit: normalizeDevisUnit(i.unit) })));
      setDelay(draft.delay);
      // Règle et motif dans restorableDateDebut : une date déjà passée n'est pas restaurée,
      // et le prestataire doit alors en choisir une nouvelle AVANT de pouvoir soumettre —
      // d'où l'avertissement dédié plutôt qu'un champ silencieusement vide.
      const dateFromDraft = restorableDateDebut(draft);
      setDateDebut(dateFromDraft.value);
      if (dateFromDraft.expired) setExpiredDateDebut(dateFromDraft.expiredValue ?? null);
      setMessage(draft.notes);
      setTvaRate(draft.tvaRate);
      restoreLaborRate(laborRateFrom(linesSubtotal(draft.lineItems), draft.laborCost));
      setPaymentModeKey(draft.financingModeKey ?? null);
      setRestoredFromDraft(true);
      return;
    }
    setItems([{ id: "1", description: "", quantity: 1, unit: DEFAULT_DEVIS_UNIT, unitPrice: 0 }]);
    setDelay(formatDelay(DEFAULT_DELAY_DAYS));
    setMessage("");
  }, [myProposal, devis, missionId, items]);

  // Mission publiée avant 2026-10-01 avec un mode fixe/jalons : il sert de point de départ,
  // que le prestataire reste libre de changer.
  useEffect(() => {
    if (paymentModeKey || !mission?.financingModeKey) return;
    const legacy = getFinancingMode(mission.financingModeKey);
    if (legacy && legacy.available && legacy.family !== "temps") setPaymentModeKey(legacy.key);
  }, [mission, paymentModeKey]);
  // Modèle imposé par le client (2026-12-18) : il remplace tout autre choix, brouillon compris.
  const imposedMode = mission ? imposedModeOf(mission) : null;
  useEffect(() => {
    if (imposedMode && paymentModeKey !== imposedMode.key) setPaymentModeKey(imposedMode.key);
  }, [imposedMode, paymentModeKey]);
  // Jalons définis par le client : en tête du tableau, description verrouillée ; le prestataire
  // les chiffre et peut ajouter ses propres lignes après. Réappliqué à chaque (ré)initialisation
  // des lignes (devis existant, brouillon local ou serveur) — withClientJalons est idempotent.
  const clientJalons = mission ? clientJalonsOf(mission) : null;
  const lockedCount = clientJalons?.length ?? 0;
  useEffect(() => {
    if (!items || !clientJalons?.length) return;
    const head = items.slice(0, clientJalons.length);
    const aligned = head.length === clientJalons.length && head.every((it, i) => it.description === clientJalons[i].description);
    if (aligned) return;
    const next = withClientJalons(items, clientJalons, (j) => ({
      id: uuid(), description: j.description, quantity: 1, unit: DEFAULT_DEVIS_UNIT, unitPrice: 0, echeance: j.echeance,
    }));
    setItems(next.items);
  }, [items, clientJalons]);
  const isJalonModel = !!paymentModeKey && getFinancingMode(paymentModeKey)?.family === "jalon";
  // Une ligne n'est un JALON que dans un devis par jalons ; en prix fixe, c'est un simple poste.
  const lineWord = isJalonModel ? "jalon" : "poste";
  const needsTwoLines = !!paymentModeKey && (getFinancingMode(paymentModeKey)?.primitives.retentionRate ?? 0) > 0;

  const laborCost = laborAmount(linesSubtotal(items ?? []), laborRate);
  const delayValue = delayDays(delay);
  const totals = items ? computeDevisData(items.map((i) => ({ description: i.description, quantity: i.quantity, unit: i.unit, unitPrice: i.unitPrice, echeance: i.echeance })), delay ?? "", message ?? "", tvaRate, laborCost) : null;

  // Scinder une ligne en deux, au même total (2026-12-30, splitLine).
  function splitItem(id: string) {
    setItems((prev) =>
      (prev ?? []).flatMap((i) => {
        if (i.id !== id) return [i];
        const [a, b] = splitLine(i);
        return [{ ...i, ...a }, { ...i, ...b, id: uuid() }];
      })
    );
  }

  function addItem() {
    setItems((prev) => [...(prev ?? []), { id: uuid(), description: "", quantity: 1, unit: DEFAULT_DEVIS_UNIT, unitPrice: 0 }]);
  }
  function updateItem(id: string, patch: Partial<EditableItem>) {
    setItems((prev) => (prev ?? []).map((i) => (i.id === id ? { ...i, ...patch } : i)));
  }
  function moveItem(idx: number, dir: -1 | 1) {
    setItems((prev) => {
      if (!prev) return prev;
      const next = [...prev];
      const target = idx + dir;
      if (target < 0 || target >= next.length) return prev;
      [next[idx], next[target]] = [next[target], next[idx]];
      return next;
    });
  }
  function confirmDelete() {
    if (!deleteId) return;
    setItems((prev) => ((prev?.length ?? 0) > 1 ? (prev ?? []).filter((i) => i.id !== deleteId) : prev));
    setDeleteId(null);
  }

  const validItems = (items ?? []).every((i) => i.description.trim() && i.unitPrice > 0);
  const messageValid = (message ?? "").trim().length >= 20;
  const linesOk = !needsTwoLines || (items?.length ?? 0) >= 2;
  const canSubmitForm = validItems && delayValue !== null && !!dateDebut && messageValid && !!paymentModeKey && linesOk;

  async function submit() {
    if (!items || !delay) return;
    if (delayValue === null) { setFeedback({ ok: false, msg: "Indiquez le délai d'exécution en nombre de jours." }); return; }
    if (!paymentModeKey) { setFeedback({ ok: false, msg: "Choisissez le modèle de paiement : prix fixe ou par jalons." }); return; }
    if (!linesOk) { setFeedback({ ok: false, msg: "La retenue de garantie exige au moins deux jalons." }); return; }
    if (!validItems) { setFeedback({ ok: false, msg: `Vérifiez les ${lineWord}s (description + prix unitaire > 0).` }); return; }
    if (!dateDebut) { setFeedback({ ok: false, msg: "Indiquez une date de début souhaitée." }); return; }
    if (!messageValid) { setFeedback({ ok: false, msg: "Le message au client doit contenir au moins 20 caractères." }); return; }

    // La date de début n'a pas de champ dédié côté serveur (devisSchema) — plutôt que de
    // l'inventer silencieusement, elle est intégrée au vrai message envoyé au client
    // (`notes`), qui la verra donc réellement, sans fabriquer de structure de donnée.
    const notesWithStartDate = `Date de début souhaitée : ${formatDateSaisie(dateDebut)}\n\n${(message ?? "").trim()}`;
    const lineItemsPayload = items.map((i) => ({ description: i.description.trim(), quantity: i.quantity, unit: i.unit, unitPrice: i.unitPrice, echeance: i.echeance?.trim() || undefined }));

    setPending(true);
    setFeedback(null);
    setBlockedByProfile(null);
    setKycDraftSaved(false);
    const res = await fetch(`/api/missions/${missionId}/devis`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lineItems: lineItemsPayload, delay: delay.trim(), notes: notesWithStartDate, tvaRate: Number(tvaRate) || 0, laborCost: Number(laborCost) || 0, financingModeKey: paymentModeKey }),
    });
    setPending(false);

    if (res.ok) {
      clearDevisDraft(missionId);
      setFeedback({ ok: true, msg: "Devis soumis — redirection vers vos candidatures..." });
      setTimeout(() => router.push(candidaturesHrefForRole(role)), 1200);
      return;
    }
    const d = await res.json().catch(() => ({}));
    // KYC non vérifié : le devis est enregistré en brouillon (serveur, et sur cet appareil).
    if (d.error === "kyc_not_verified" && d.draftSaved) {
      saveDevisDraft(missionId, { lineItems: lineItemsPayload, delay: delay.trim(), dateDebut, notes: message ?? "", tvaRate: Number(tvaRate) || 0, laborCost: Number(laborCost) || 0, financingModeKey: paymentModeKey ?? undefined });
      setKycDraftSaved(true);
      // Direction la page des brouillons, avec l'avertissement de non-envoi (2026-11-09).
      router.push(heldCandidatureHref(role, missionId));
      return;
    }
    if (d.error === "garant_required" || d.error === "insurance_required") {
      saveDevisDraft(missionId, { lineItems: lineItemsPayload, delay: delay.trim(), dateDebut, notes: message ?? "", tvaRate: Number(tvaRate) || 0, laborCost: Number(laborCost) || 0, financingModeKey: paymentModeKey ?? undefined });
      setBlockedByProfile(d.message ?? "Votre profil doit être complété avant de candidater à cette mission.");
      return;
    }
    const paymentErrors: Record<string, string> = {
      payment_mode_required: "Choisissez le modèle de paiement : prix fixe ou par jalons.",
      payment_mode_imposed: "Le client a imposé le modèle de paiement de cette mission : rechargez la page pour l'appliquer.",
      client_jalons_missing: "Les jalons définis par le client doivent rester en tête du devis, dans leur ordre : rechargez la page.",
      retention_requires_two_lines: "La retenue de garantie exige au moins deux jalons.",
    };
    setFeedback({ ok: false, msg: d.message ?? paymentErrors[d.error] ?? d.error ?? "Échec de la soumission." });
  }

  function restoreLaborRate(rate: number) {
    setLaborRate(rate);
    setLaborRateText(String(rate).replace(".", ","));
  }
  // Champ du taux de TVA, partagé entre le tableau et la vue mobile. Mêmes réglages que le champ
  // de main d'œuvre : `px-1.5` explicite, sinon le padding global des champs (14 px de chaque
  // côté, globals.css) ne laissait plus de place à la valeur dans une case de 48 à 56 px.
  function tvaRateInput(size: string) {
    return (
      <input
        aria-label="Taux de TVA en pourcentage"
        inputMode="decimal"
        value={tvaRateText ?? String(tvaRate).replace(".", ",")}
        onChange={(e) => {
          setTvaRateText(e.target.value);
          const rate = parseLaborRate(e.target.value);
          if (rate !== null) setTvaRate(rate);
        }}
        onBlur={() => setTvaRateText(null)}
        className={`${size} py-0 px-1.5 text-center rounded-md border border-[#E7E2F0] bg-white text-[13px] text-[#191224]`}
      />
    );
  }
  // Champ du taux de main d'œuvre, partagé entre le tableau et la vue mobile.
  function laborRateInput(size: string) {
    return (
      <input
        aria-label="Main d'œuvre en pourcentage du sous-total"
        inputMode="decimal"
        value={laborRateText}
        onChange={(e) => {
          setLaborRateText(e.target.value);
          const rate = parseLaborRate(e.target.value);
          if (rate !== null) setLaborRate(rate);
        }}
        onBlur={() => setLaborRateText(String(laborRate).replace(".", ","))}
        className={`${size} py-0 px-1.5 text-center rounded-md border border-[#E7E2F0] bg-white text-[13px] text-[#191224]`}
      />
    );
  }

  function saveDraftNow() {
    if (!items || !delay) return;
    saveDevisDraft(missionId, {
      lineItems: items.map((i) => ({ description: i.description, quantity: i.quantity, unit: i.unit, unitPrice: i.unitPrice, echeance: i.echeance })),
      delay,
      dateDebut,
      notes: message ?? "",
      tvaRate,
      laborCost,
      financingModeKey: paymentModeKey ?? undefined,
    });
    setFeedback({ ok: true, msg: "Brouillon enregistré sur cet appareil." });
  }

  if (loading || !mission || items === null || totals === null) {
    return (
      <div className="min-h-screen bg-[#F6F5FA] flex items-center justify-center">
        <div className="w-8 h-8 py-0 border-[3px] border-[#4C1D95] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  const st = MISSION_STATUS_STYLE[mission.status as keyof typeof MISSION_STATUS_STYLE] ?? MISSION_STATUS_STYLE.brouillon;
  const risk = RISK_BADGE[mission.riskLevel] ?? RISK_BADGE.low;
  const clientName = mission.client ? personFullName(mission.client) || "Client" : "Client";
  const clientInitials = clientName.split(" ").slice(0, 2).map((w) => w[0] ?? "").join("").toUpperCase() || "?";

  return (
    <DashboardLayout
      user={user}
      navItems={providerNav(role ?? "expert_digital")}
      // Cette page sert deux parcours sous la même URL : candidater à une mission ouverte
      // (venu de « Missions disponibles », pas encore de proposition → "missions") ou réviser
      // un devis déjà soumis (venu de « Mes candidatures » ou du bloc Documents Contractuels
      // en négociation, myProposal déjà chargé → "candidatures"). Auparavant "missions" restait
      // actif dans ce 2ᵉ cas, déplaçant à tort le bandeau hors de sa rubrique d'origine
      // (signalé 2026-09-04, même cause que /missions/[id]/proposals — voir MissionPageShell).
      activeNav={myProposal ? "candidatures" : "missions"}
      title="Offre de candidature"
    >
      <div className="page-width flex flex-col lg:flex-row gap-6 pb-[96px] lg:pb-0">
        <main className="flex-1 min-w-0">
          {/* Fil d'Ariane */}
          <div className="flex items-center gap-1.5 text-[14px] text-[#6B6478] mb-4 flex-wrap">
            <Link href={providerUrl(role ?? "expert_digital", "missions")} className="hover:text-[#191224]" style={{ textDecoration: "none" }}>Missions</Link>
            <span>›</span>
            <span className="hover:text-[#191224]">{mission.domaine}</span>
            <span>›</span>
            <span className="text-[#191224] font-medium">{mission.titre}</span>
          </div>

          {/* En-tête mission */}
          <div className="bg-white border border-[#E7E2F0] rounded-xl shadow-sm p-5 lg:p-6 mb-6">
            <div className="flex flex-wrap gap-2 mb-3">
              <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full ${st.bg} ${st.text} text-[12px] font-bold tracking-wide`}>
                <span className={`w-1.5 h-1.5 rounded-full ${st.dot}`} /> {st.label.toUpperCase()}
              </span>
              <span className="inline-flex px-2.5 py-1 rounded-full bg-[#F3E8FF] text-[#7C3AED] text-[12px] font-semibold">Mode Devis</span>
              {mission.dateExpiration && (
                <span className="inline-flex px-2.5 py-1 rounded-full bg-[#FFF6E3] text-[#D97706] text-[12px] font-semibold border border-[#FDE68A]">
                  Expiration {new Date(mission.dateExpiration).toLocaleDateString("fr-FR")}
                </span>
              )}
            </div>
            <h1 className="text-[22px] lg:text-[26px] font-bold leading-tight tracking-tight mb-3">{mission.titre}</h1>
            <div className="flex flex-wrap items-center gap-4 text-[14px] text-[#6B6478]">
              <span>Publié le {new Date(mission.createdAt).toLocaleDateString("fr-FR")}</span>
              <span>Réf {mission.id.slice(-8).toUpperCase()}</span>
            </div>
          </div>

          {/* Bascule d'onglets — mobile uniquement */}
          <div className="lg:hidden flex gap-1 p-1 bg-white border border-[#E7E2F0] rounded-xl mb-4">
            {([
              ["details", "Détails"],
              ["devis", "Devis"],
              ["client", "Client"],
            ] as const).map(([id, label]) => (
              <button
                key={id}
                onClick={() => setMobileTab(id)}
                className={`flex-1 py-2 text-sm font-medium rounded-lg transition ${mobileTab === id ? "bg-[#191224] text-white" : "text-[#6B6478]"}`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className={mobileTab === "details" ? "block" : "hidden lg:block"}>
          {/* Contexte client */}
          <div className="bg-white border border-[#E7E2F0] rounded-xl shadow-sm p-5 lg:p-6 mb-6">
            <h2 className="text-[14px] font-semibold tracking-tight mb-3">Contexte client</h2>
            <p className="text-[14px] leading-6 text-[#3F3850] mb-4 whitespace-pre-wrap">{mission.description}</p>
            {attachments.length > 0 && (
              <div className="flex flex-wrap gap-2 mb-4">
                {attachments.map((a) => (
                  <a key={a.id} href={a.url} target="_blank" rel="noreferrer" className="flex items-center gap-2 px-3 py-2 rounded-lg bg-[#F6F5FA] border border-[#E7E2F0] text-[13px]" style={{ textDecoration: "none", color: "inherit" }}>
                    <span className="font-medium">{a.fileName ?? "Fichier"}</span>
                  </a>
                ))}
              </div>
            )}
            <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
              <div className="p-3 rounded-lg bg-[#F6F5FA] border border-[#E7E2F0]">
                <div className="text-[12px] text-[#6B6478] uppercase tracking-wide font-semibold">Domaine</div>
                <div className="text-[14px] font-semibold mt-1">{mission.domaine}</div>
              </div>
              <div className="p-3 rounded-lg bg-[#F6F5FA] border border-[#E7E2F0]">
                <div className="text-[12px] text-[#6B6478] uppercase tracking-wide font-semibold">Négociation</div>
                <div className="text-[14px] font-semibold mt-1">{mission.maxRevisionRounds} révision{mission.maxRevisionRounds > 1 ? "s" : ""} max</div>
              </div>
              <div className="p-3 rounded-lg bg-[#FEFCE8] border border-[#FDE68A]">
                <div className="text-[12px] text-[#92400E] uppercase tracking-wide font-semibold">Échéance offre</div>
                <div className="text-[14px] font-semibold mt-1 text-[#92400E]">{mission.dateExpiration ? new Date(mission.dateExpiration).toLocaleDateString("fr-FR") : "Non communiquée"}</div>
              </div>
            </div>
          </div>

          {/* Détails réels de la mission (remplace la carte "Détails BTP" fabriquée de la maquette) */}
          <div className="bg-white border border-[#E7E2F0] rounded-xl shadow-sm p-5 lg:p-6 mb-6">
            <h2 className="text-[14px] font-semibold tracking-tight mb-4">Détails de la mission</h2>
            <div className="grid grid-cols-2 lg:grid-cols-3 gap-4 text-[14px]">
              <div>
                <div className="text-[#6B6478] text-[12px] uppercase font-semibold tracking-wide">Profil recherché</div>
                <div className="font-medium mt-1">{mission.professionalType ? (PROFESSIONAL_TYPE_LABEL[mission.professionalType] ?? mission.professionalType) : "Non spécifié"}{mission.requiredLevel ? ` — ${mission.requiredLevel}` : ""}</div>
              </div>
              <div>
                <div className="text-[#6B6478] text-[12px] uppercase font-semibold tracking-wide">Mode</div>
                <div className="font-medium mt-1 capitalize">{mission.mode}</div>
              </div>
              <div>
                <div className="text-[#6B6478] text-[12px] uppercase font-semibold tracking-wide">Palier de risque</div>
                <div className="mt-1"><span className={`inline-flex px-2 py-0.5 rounded-full text-[13px] font-semibold ${risk.bg} ${risk.text}`}>{risk.label}</span></div>
              </div>
              {mission.tags.length > 0 && (
                <div className="col-span-2 lg:col-span-3">
                  <div className="text-[#6B6478] text-[12px] uppercase font-semibold tracking-wide mb-1.5">Compétences</div>
                  <div className="flex flex-wrap gap-1.5">
                    {mission.tags.map((t) => (
                      <span key={t} className="px-2 py-0.5 rounded-full bg-[#F6F5FA] border border-[#E7E2F0] text-[13px]">{t}</span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
          </div>

          <div className={mobileTab === "devis" ? "block" : "hidden lg:block"}>
          {/* Devis à soumettre */}
          <div className="bg-white border border-[#E7E2F0] rounded-xl shadow-sm p-5 lg:p-6 mb-6">
            <div className="flex items-center justify-between flex-wrap gap-3 mb-5">
              <h2 className="text-[15px] font-semibold tracking-tight">Devis à soumettre</h2>
              <div className="flex items-center gap-2">
                <button onClick={() => setPreviewOpen(true)} className="h-8 py-0 px-3 rounded-lg border border-[#E7E2F0] bg-white text-[13px] font-medium hover:bg-[#F6F5FA]">Aperçu</button>
              </div>
            </div>

            {kycDraftSaved && (
              <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900 space-y-2 mb-4">
                <p className="font-semibold">Devis enregistré — en attente de la vérification de votre identité.</p>
                <p>
                  Il partira au client dès que votre identité sera vérifiée. Vous pouvez encore le modifier.
                </p>
                <Link href="/kyc" className="inline-block font-semibold underline">Vérifier mon identité</Link>
              </div>
            )}
            {restoredFromDraft && !blockedByProfile && !kycDraftSaved && (
              <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-800 mb-4">
                Brouillon restauré — reprenez votre devis là où vous l&apos;aviez laissé.
              </div>
            )}
            {blockedByProfile && (
              <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 space-y-2 mb-4">
                <p className="font-semibold">{blockedByProfile}</p>
                <p>Devis gardé en brouillon. Complétez votre profil, puis revenez.</p>
                <Link href={`/profile?returnTo=${encodeURIComponent(`/missions/${missionId}/devis`)}`} className="inline-block rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-700" style={{ textDecoration: "none" }}>
                  Compléter mon profil
                </Link>
              </div>
            )}

            {/* Le modèle de paiement dicte ce qu'est une ligne : par jalons, une ligne = un jalon
                payé séparément ; en prix fixe, le découpage reste descriptif. C'est le devis qui
                le fixe (2026-10-01) — choisi AVANT de remplir le tableau, donc juste au-dessus. */}
            {imposedMode ? (
              <div className="mb-4 rounded-xl border border-[#E7E2F0] bg-[#F6F5FA] p-3.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[13px] font-semibold text-[#191224]">Modèle de paiement imposé par le client</span>
                  <PaymentModelBadge modeKey={imposedMode.key} />
                </div>
                <p className="text-[13px] text-[#6B6478] mt-1">{imposedMode.definition}</p>
                {lockedCount > 0 && (
                  <p className="text-[13px] text-[#6B6478] mt-1">
                    Le client a défini {lockedCount === 1 ? "le premier jalon" : `les ${lockedCount} premiers jalons`} : chiffrez-{lockedCount === 1 ? "le" : "les"}, puis ajoutez vos propres jalons si besoin.
                  </p>
                )}
              </div>
            ) : (
              <PaymentModelPicker value={paymentModeKey} onChange={setPaymentModeKey} quoteMode className="mb-4" />
            )}

            {/* Demande de révision du client — affichée ICI, sur le formulaire où le prestataire
                rédige la nouvelle version. Elle n'existait que dans la cloche et l'e-mail, alors
                que le bouton « Voir » de la liste des devis mène directement à cette page : le
                prestataire arrivait devant le tableau sans la consigne à laquelle il doit
                répondre. Le round en cours est rappelé, la demande valant pour celui-ci. */}
            {myProposal?.revisionRequestedAt && (
              <div className="mb-4 rounded-xl border border-[#FDE68A] bg-[#FFF6E3] p-3.5">
                <div className="text-[13px] font-semibold text-[#92400E]">
                  Révision demandée par le client
                  {typeof myProposal.roundActuel === "number" && ` — round ${myProposal.roundActuel + 1}`}
                </div>
                <p className="text-[14px] text-[#92400E] mt-1 leading-relaxed whitespace-pre-wrap">
                  {myProposal.revisionRequestMessage?.trim()
                    ? `« ${myProposal.revisionRequestMessage.trim()} »`
                    : "Ajustez votre devis puis renvoyez-le."}
                </p>
              </div>
            )}

            <div className="hidden lg:block w-full overflow-x-auto border border-[#E7E2F0] rounded-xl">
              <div className="min-w-[720px]">
                <table className="w-full table-fixed text-[14px]">
                  <thead className="bg-[#F6F5FA] text-[12px] uppercase tracking-wide font-semibold text-[#6B6478] border-b border-[#E7E2F0]">
                    <tr>
                      <th className="text-left pl-4 pr-1 py-2.5 w-[44px]">#</th>
                      <th className="text-left px-3 py-2.5">Description</th>
                      <th className="text-center px-1.5 py-2.5 w-[76px]">Qté</th>
                      <th className="text-center px-1.5 py-2.5 w-[92px]">Unité</th>
                      <th className="text-right px-1.5 py-2.5 w-[100px]">PU HT</th>
                      <th className="text-right px-2 py-2.5 w-[96px]">Montant</th>
                      <th className="text-center px-1.5 py-2.5 w-[80px]">Échéance</th>
                      <th className="w-[104px]" />
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((item, idx) => (
                      <tr key={item.id} className="border-b border-[#EFEAF8] hover:bg-[#FBFDFC] group">
                        <td className="pl-4 pr-1 py-2.5 font-mono text-[13px] font-semibold">{String(idx + 1).padStart(2, "0")}</td>
                        <td className="px-2 py-2">
                          <AutoGrowTextarea
                            aria-label={`Description du ${lineWord} ${idx + 1}`}
                            value={item.description}
                            onChange={(e) => updateItem(item.id, { description: e.target.value })}
                            readOnly={idx < lockedCount}
                            title={idx < lockedCount ? `Jalon défini par le client : ${item.description}` : item.description || undefined}
                            placeholder={`Description du ${lineWord}...`}
                            className={`block w-full min-h-8 py-1.5 px-2 rounded-md border text-[14px] focus:outline-none focus:ring-2 focus:ring-[#4C1D95]/20 focus:border-[#4C1D95] ${idx < lockedCount ? "border-transparent bg-[#F6F5FA] text-[#3F3850] cursor-default" : !item.description.trim() ? "border-[#FCA5A5] bg-[#FEECEB]" : "border-[#E7E2F0] bg-white"}`}
                          />
                        </td>
                        <td className="px-1.5 py-2">
                          <QuantityInput value={item.quantity} onChange={(quantity) => updateItem(item.id, { quantity })} className="w-full h-8 py-0 px-2 text-center tabular-nums rounded-md border border-[#E7E2F0] bg-white text-[14px] text-[#191224] focus:outline-none focus:border-[#4C1D95]" />
                        </td>
                        <td className="px-1.5 py-2">
                          <select value={item.unit} onChange={(e) => updateItem(item.id, { unit: e.target.value })} className="w-full h-8 py-0 pl-2 pr-1 rounded-md border border-[#E7E2F0] bg-white text-[14px] focus:outline-none focus:border-[#4C1D95]">
                            {devisUnitOptions(item.unit).map((u) => <option key={u} value={u}>{u}</option>)}
                          </select>
                        </td>
                        <td className="px-1.5 py-2">
                          <input type="number" min={0} step={0.01} value={item.unitPrice || ""} onChange={(e) => updateItem(item.id, { unitPrice: Math.max(0, parseFloat(e.target.value) || 0) })} className={`w-full h-8 py-0 text-right rounded-md border text-[14px] focus:outline-none focus:ring-2 focus:ring-[#047857]/20 focus:border-[#047857] px-2 ${item.unitPrice <= 0 ? "border-[#FCA5A5] bg-[#FEECEB]" : "border-[#E7E2F0] bg-white"}`} />
                        </td>
                        <td className="px-2 py-2 text-right font-medium font-mono text-[14px]">{Math.round(item.quantity * item.unitPrice).toLocaleString("fr-FR")}</td>
                        <td className="px-1.5 py-2">
                          <input value={item.echeance ?? ""} onChange={(e) => updateItem(item.id, { echeance: e.target.value })} placeholder="Ex. S3" className="w-full h-8 py-0 px-1.5 text-center rounded-md border border-[#E7E2F0] bg-white text-[12px] font-medium focus:outline-none focus:border-[#4C1D95]" />
                        </td>
                        <td className="px-1.5 py-2">
                          <div className="flex items-center gap-1 justify-end opacity-0 group-hover:opacity-100 transition">
                            <button onClick={() => moveItem(idx, -1)} disabled={idx <= lockedCount} className="w-6 h-6 py-0 rounded bg-white border border-[#E7E2F0] flex items-center justify-center hover:bg-[#F6F5FA] disabled:opacity-30">↑</button>
                            <button onClick={() => moveItem(idx, 1)} disabled={idx < lockedCount || idx === items.length - 1} className="w-6 h-6 py-0 rounded bg-white border border-[#E7E2F0] flex items-center justify-center hover:bg-[#F6F5FA] disabled:opacity-30">↓</button>
                            <button onClick={() => splitItem(item.id)} disabled={idx < lockedCount || item.quantity * item.unitPrice <= 1} aria-label={`Scinder le ${lineWord} ${idx + 1}`} title="Scinder en deux, au même total" className="w-6 h-6 py-0 rounded bg-white border border-[#E7E2F0] flex items-center justify-center hover:bg-[#F6F5FA] disabled:opacity-30">÷</button>
                            <button onClick={() => setDeleteId(item.id)} disabled={idx < lockedCount || items.length <= 1} className="w-6 h-6 py-0 rounded bg-white border border-[#FECACA] text-[#EF4444] flex items-center justify-center hover:bg-[#FEECEB] disabled:opacity-30">✕</button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-[#F6F5FA]">
                    <tr className="border-t border-[#E7E2F0]">
                      <td colSpan={5} className="px-4 py-2.5 text-right text-[13px] font-medium text-[#6B6478]">
                        <span className="inline-flex items-center gap-1.5">
                          Main d&apos;œuvre
                          {laborRateInput("w-16 h-7")}
                          % du sous-total
                        </span>
                      </td>
                      <td className="px-2 py-2.5 text-right font-mono">{laborCost.toLocaleString("fr-FR")}</td>
                      <td colSpan={2} />
                    </tr>
                    <tr className="border-t border-[#E7E2F0]">
                      <td colSpan={5} className="px-4 py-2.5 text-right text-[13px] font-medium text-[#6B6478]">Total HT</td>
                      <td className="px-3 py-2.5 text-right font-mono font-semibold">{totals.totalHT.toLocaleString("fr-FR")}</td>
                      <td colSpan={2} />
                    </tr>
                    <tr>
                      <td colSpan={5} className="px-4 py-2 text-right text-[13px] font-medium text-[#6B6478]">
                        <span className="inline-flex items-center gap-1.5">
                          TVA {tvaRateInput("w-16 h-7")} %
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-[#6B6478]">{totals.tva.toLocaleString("fr-FR")}</td>
                      <td colSpan={2} />
                    </tr>
                    <tr className="border-t border-[#E7E2F0] bg-white">
                      <td colSpan={5} className="px-4 py-3 text-right text-[14px] font-bold">Total TTC</td>
                      <td className="px-3 py-3 text-right font-mono font-bold text-[15px] text-[#047857]">{totals.totalTTC.toLocaleString("fr-FR")}</td>
                      <td colSpan={2} />
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>

            {/* Jalons — cartes empilées, mobile uniquement (même état, même logique que le
                tableau ci-dessus — juste une présentation adaptée au tactile : boutons
                toujours visibles, pas de survol). */}
            <div className="lg:hidden space-y-3">
              {items.map((item, idx) => (
                <div key={item.id} className="bg-[#F6F5FA] border border-[#E7E2F0] rounded-xl p-3">
                  <div className="flex justify-between items-start">
                    <span className="text-xs font-semibold text-[#4C1D95] px-2 py-0.5 bg-[#F0EAFF] rounded-full">#{String(idx + 1).padStart(2, "0")}</span>
                    <div className="flex gap-1">
                      <button onClick={() => moveItem(idx, -1)} disabled={idx <= lockedCount} className="w-7 h-7 py-0 rounded-lg border border-[#E7E2F0] bg-white text-[11px] disabled:opacity-30">▲</button>
                      <button onClick={() => moveItem(idx, 1)} disabled={idx < lockedCount || idx === items.length - 1} className="w-7 h-7 py-0 rounded-lg border border-[#E7E2F0] bg-white text-[11px] disabled:opacity-30">▼</button>
                      <button onClick={() => splitItem(item.id)} disabled={idx < lockedCount || item.quantity * item.unitPrice <= 1} aria-label={`Scinder le ${lineWord} ${idx + 1}`} title="Scinder en deux, au même total" className="w-7 h-7 py-0 rounded-lg border border-[#E7E2F0] bg-white text-xs disabled:opacity-30">÷</button>
                      <button onClick={() => setDeleteId(item.id)} disabled={idx < lockedCount || items.length <= 1} className="w-7 h-7 py-0 rounded-lg border border-[#E7E2F0] bg-white text-red-500 text-xs disabled:opacity-30">✕</button>
                    </div>
                  </div>
                  <AutoGrowTextarea
                    aria-label={`Description du ${lineWord} ${idx + 1}`}
                    value={item.description}
                    onChange={(e) => updateItem(item.id, { description: e.target.value })}
                    readOnly={idx < lockedCount}
                    placeholder={`Description du ${lineWord}...`}
                    className={`block mt-2 w-full text-sm font-medium border rounded-lg px-3 py-2 ${idx < lockedCount ? "border-transparent bg-white text-[#3F3850]" : !item.description.trim() ? "border-[#FCA5A5] bg-[#FEECEB]" : "border-[#E7E2F0] bg-white"}`}
                  />
                  <div className="grid grid-cols-2 min-[420px]:grid-cols-4 gap-2 mt-3">
                    <div>
                      <div className="text-[11px] text-[#6B6478] uppercase tracking-widest">Qté</div>
                      <QuantityInput value={item.quantity} onChange={(quantity) => updateItem(item.id, { quantity })} className="mt-1 w-full h-9 py-0 rounded-lg border border-[#E7E2F0] bg-white px-2 text-sm tabular-nums text-[#191224]" />
                    </div>
                    <div>
                      <div className="text-[11px] text-[#6B6478] uppercase tracking-widest">Unité</div>
                      <select aria-label="Unité" value={item.unit} onChange={(e) => updateItem(item.id, { unit: e.target.value })} className="mt-1 w-full h-9 py-0 rounded-lg border border-[#E7E2F0] bg-white px-2 text-sm">
                        {devisUnitOptions(item.unit).map((u) => <option key={u} value={u}>{u}</option>)}
                      </select>
                    </div>
                    <div>
                      <div className="text-[11px] text-[#6B6478] uppercase tracking-widest">PU HT</div>
                      <input type="number" min={0} step={0.01} value={item.unitPrice || ""} onChange={(e) => updateItem(item.id, { unitPrice: Math.max(0, parseFloat(e.target.value) || 0) })} className={`mt-1 w-full h-9 py-0 rounded-lg border px-2 text-sm ${item.unitPrice <= 0 ? "border-[#FCA5A5] bg-[#FEECEB]" : "border-[#E7E2F0]"}`} />
                    </div>
                    <div>
                      <div className="text-[11px] text-[#6B6478] uppercase tracking-widest">Montant</div>
                      <div className="mt-1 h-9 py-0 flex items-center justify-end font-medium text-sm bg-white border border-[#E7E2F0] rounded-lg px-2">{Math.round(item.quantity * item.unitPrice).toLocaleString("fr-FR")}</div>
                    </div>
                  </div>
                  <div className="mt-2">
                    <div className="text-[11px] text-[#6B6478] uppercase tracking-widest">Échéance</div>
                    <input value={item.echeance ?? ""} onChange={(e) => updateItem(item.id, { echeance: e.target.value })} placeholder="Ex. S3" className="mt-1 w-full h-9 py-0 rounded-lg border border-[#E7E2F0] px-2 text-sm" />
                  </div>
                </div>
              ))}

              {/* Totaux — équivalent mobile du tfoot du tableau desktop */}
              <div className="bg-white border border-[#E7E2F0] rounded-xl p-3 space-y-2 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-[#6B6478] flex items-center gap-1.5">Main d&apos;œuvre {laborRateInput("w-14 h-8")} %</span>
                  <span className="font-medium">{laborCost.toLocaleString("fr-FR")}</span>
                </div>
                <div className="flex justify-between"><span className="text-[#6B6478]">Total HT</span><span className="font-medium">{totals.totalHT.toLocaleString("fr-FR")}</span></div>
                <div className="flex items-center justify-between">
                  <span className="text-[#6B6478] flex items-center gap-1.5">TVA {tvaRateInput("w-14 h-8")} %</span>
                  <span className="text-[#6B6478]">{totals.tva.toLocaleString("fr-FR")}</span>
                </div>
                <div className="flex justify-between text-[16px] font-bold pt-2 border-t border-[#E7E2F0]"><span>Total TTC</span><span className="text-[#047857]">{totals.totalTTC.toLocaleString("fr-FR")}</span></div>
              </div>
            </div>

            <div className="flex items-center gap-2 mt-3">
              <button onClick={addItem} className="h-8 py-0 px-3 rounded-lg border border-dashed border-[#9A93A8] text-[13px] font-medium hover:border-[#4C1D95] hover:text-[#4C1D95]">+ Ajouter {lineWord}</button>
              <span className="text-[12px] text-[#9A93A8]">{items.length} {lineWord}s • Calcul live</span>
              {needsTwoLines && items.length < 2 && (
                <span className="text-[12px] text-[#B45309]">La retenue de garantie exige au moins deux jalons.</span>
              )}
            </div>

            <div className="grid lg:grid-cols-2 gap-4 mt-6">
              <div>
                <label htmlFor="devis-delay" className="text-[12px] font-semibold tracking-wide uppercase text-[#6B6478] mb-1.5 block">Délai d&apos;exécution (jours)</label>
                {/* Nombre de jours (2026-12-19) : il est repris tel quel comme délai du contrat. */}
                <div className={`flex items-center h-10 rounded-lg border bg-white focus-within:border-[#4C1D95] ${delayValue === null ? "border-[#FCA5A5]" : "border-[#E7E2F0]"}`}>
                  <input
                    id="devis-delay"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={MAX_DELAY_DAYS}
                    step={1}
                    value={delayValue ?? ""}
                    onChange={(e) => {
                      const n = parseInt(e.target.value, 10);
                      setDelay(Number.isFinite(n) && n >= 1 ? formatDelay(Math.min(n, MAX_DELAY_DAYS)) : "");
                    }}
                    placeholder="Ex. 21"
                    className="flex-1 min-w-0 h-full py-0 px-3 !border-0 !shadow-none bg-transparent text-[14px] focus:outline-none"
                  />
                  <span className="pr-3 text-[14px] text-[#6B6478]">jour{(delayValue ?? 0) > 1 ? "s" : ""}</span>
                </div>
                {delayValue !== null && delayValue >= 7 && (
                  <p className="mt-1 text-[12px] text-[#9A93A8]">
                    Soit environ {Math.round((delayValue / 7) * 10) / 10} semaine{delayValue >= 14 ? "s" : ""}.
                  </p>
                )}
              </div>
              <div>
                <label className="text-[12px] font-semibold tracking-wide uppercase text-[#6B6478] mb-1.5 block">Date début souhaitée</label>
                <input type="date" value={dateDebut} onChange={(e) => { setDateDebut(e.target.value); if (e.target.value) setExpiredDateDebut(null); }} className={`w-full h-10 px-3 rounded-lg border bg-white text-[14px] focus:outline-none focus:border-[#4C1D95] ${!dateDebut ? "border-[#FCA5A5]" : "border-[#E7E2F0]"}`} />
                {expiredDateDebut && (
                  <p className="mt-1.5 text-[12px] leading-4 text-[#B45309] bg-[#FFF6E3] border border-[#FDE68A] rounded-lg px-2.5 py-2">
                    {/* Voir `formatDateSaisie` en tête de fichier pour le motif : une date de
                        calendrier ne passe jamais par `new Date(...)`. */}
                    La date de début de votre brouillon ({formatDateSaisie(expiredDateDebut)}) est passée. Choisissez une nouvelle date.
                  </p>
                )}
              </div>
            </div>

            <div className="mt-4">
              <label className="text-[12px] font-semibold tracking-wide uppercase text-[#6B6478] mb-1.5 flex items-center justify-between">
                <span>Message au client *</span>
                <span className={`text-[12px] font-normal ${(message ?? "").length < 20 ? "text-[#EF4444]" : "text-[#9A93A8]"}`}>{(message ?? "").length} caractères • min 20</span>
              </label>
              <textarea
                value={message ?? ""}
                onChange={(e) => setMessage(e.target.value)}
                rows={5}
                placeholder="Présentez votre approche, références similaires, garanties..."
                className={`w-full rounded-lg border p-3 text-[14px] leading-6 resize-none focus:outline-none focus:ring-2 focus:ring-[#4C1D95]/20 focus:border-[#4C1D95] ${(message ?? "").trim().length < 20 ? "border-[#FCA5A5] bg-[#FEECEB]" : "border-[#E7E2F0] bg-white"}`}
              />
            </div>

            <label className="mt-5 flex items-start gap-3 p-3 rounded-lg bg-[#F6F5FA] border border-[#E7E2F0] cursor-pointer">
              <input type="checkbox" checked={highlightProfile} onChange={(e) => setHighlightProfile(e.target.checked)} className="mt-0.5 w-4 h-4 rounded border-[#D4CCE3] text-[#4C1D95]" />
              <span className="text-[14px] leading-5">
                <span className="font-semibold">Mettre en avant mon profil avec réalisations</span>
              </span>
            </label>
          </div>
          </div>
        </main>

        {/* Panneau latéral droit */}
        <aside className={`w-full lg:w-[380px] shrink-0 space-y-4 ${mobileTab === "client" ? "block" : "hidden lg:block"}`}>
          <div className="bg-white border border-[#E7E2F0] rounded-xl shadow-sm p-5">
            <Link href={mission.client ? `/profil/${mission.client.id}?returnTo=${encodeURIComponent(`/missions/${missionId}/devis`)}` : "#"} className="flex items-start gap-3" style={{ textDecoration: "none", color: "inherit" }}>
              <Avatar src={mission.client?.avatarPath ? `/api/users/${mission.client.id}/avatar` : null} initials={clientInitials} size={44} gradient="from-[#191224] to-[#3F3850]" />
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <div className="font-semibold text-[14px]">{clientName} {mission.client?.country && <span>{countryFlag(mission.client.country)}</span>}</div>
                  {mission.clientStats.kycVerified ? (
                    <span className="px-2 py-0.5 rounded-full bg-[#F0EAFF] text-[#4C1D95] text-[11px] font-bold">KYC Validé</span>
                  ) : (
                    <span
                      title="Le client peut publier avant sa vérification ; aucun contrat ni paiement n'est possible tant qu'elle n'est pas faite."
                      className="px-2 py-0.5 rounded-full bg-[#FFF6E3] text-[#92400E] text-[11px] font-bold"
                    >
                      Identité non vérifiée
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-3 text-[13px] text-[#6B6478] mt-1 flex-wrap">
                  <span>{mission.clientStats.missionsCompleted} mission{mission.clientStats.missionsCompleted > 1 ? "s" : ""} clôturée{mission.clientStats.missionsCompleted > 1 ? "s" : ""}</span>
                  {mission.clientStats.averageRating != null && <span><span className="text-[#F7C948]">★</span> {mission.clientStats.averageRating.toFixed(1)}</span>}
                  {mission.clientStats.memberSince && <span>Membre {new Date(mission.clientStats.memberSince).getFullYear()}</span>}
                </div>
                {mission.clientStats.paymentReliability && (
                  <div
                    className={`mt-1 text-[13px] ${mission.clientStats.paymentReliability === "honores" ? "text-[#047857]" : "text-[#92400E]"}`}
                    title="Sur les 12 derniers mois : sélections annulées faute de contre-signature ou de financement par le client"
                  >
                    {PAYMENT_RELIABILITY_LABEL[mission.clientStats.paymentReliability]}
                  </div>
                )}
              </div>
            </Link>
            <div className="mt-3 p-2.5 rounded-lg bg-[#F6F5FA] border border-[#E7E2F0] text-[13px] text-[#4A4258]">
              Vous êtes payé dès que le client valide le travail.
            </div>
          </div>

          <div className="bg-white border border-[#E7E2F0] rounded-xl shadow-sm p-5">
            <h3 className="font-semibold text-[14px] mb-4 flex items-center justify-between">
              Récap Devis
              <span className="text-[12px] font-normal px-2 py-0.5 rounded-full bg-[#EFEAF8] text-[#6B6478]">{!paymentModeKey ? "Modèle à choisir" : isJalonModel ? "Par jalons" : "Prix fixe"}</span>
            </h3>
            <div className="space-y-2.5 text-[14px]">
              <div className="flex justify-between"><span className="text-[#6B6478]">Montant TTC</span><span className="font-bold font-mono text-[15px] text-[#047857]">{totals.totalTTC.toLocaleString("fr-FR")} {mission.currency}</span></div>
              <div className="flex justify-between"><span className="text-[#6B6478]">Total HT</span><span className="font-medium font-mono">{totals.totalHT.toLocaleString("fr-FR")}</span></div>
              <div className="flex justify-between"><span className="text-[#6B6478]">TVA ({tvaRate}%)</span><span className="font-mono text-[#6B6478]">{totals.tva.toLocaleString("fr-FR")}</span></div>
              <div className="h-px bg-[#E7E2F0] my-2" />
              <div className="flex justify-between"><span className="text-[#6B6478]">{isJalonModel ? "Jalons" : "Postes"}</span><span className="font-medium">{items.length}</span></div>
              <div className="flex justify-between"><span className="text-[#6B6478]">Délai</span><span className="font-medium">{delay}</span></div>
            </div>
          </div>

          <div className="rounded-xl border border-[#FDE68A] bg-[#FFF6E3] p-4">
            <div className="text-[14px] leading-5 text-[#92400E]">
              <div className="font-semibold mb-1">Exclusivité candidature</div>
              En soumettant ce devis, vous ne pouvez pas avoir une autre négociation active en parallèle sur une autre mission.
            </div>
          </div>

          <div className="bg-white border border-[#E7E2F0] rounded-xl shadow-sm p-5">
            <button
              disabled={!canSubmitForm || pending}
              onClick={submit}
              className={`w-full h-11 rounded-lg font-semibold text-[14px] transition ${canSubmitForm && !pending ? "bg-[#4C1D95] hover:bg-[#3B1578] text-white shadow-sm" : "bg-[#E7E2F0] text-[#9A93A8] cursor-not-allowed"}`}
            >
              {pending ? "Envoi..." : `${kycDraftSaved ? "Mettre à jour mon devis" : "Soumettre mon devis"} – ${totals.totalTTC.toLocaleString("fr-FR")} ${mission.currency}`}
            </button>
            <button onClick={saveDraftNow} className="w-full mt-2.5 h-10 rounded-lg border border-[#E7E2F0] bg-white text-[14px] font-medium hover:bg-[#F6F5FA]">
              Enregistrer brouillon
            </button>
            {!canSubmitForm && (
              <div className="mt-3 p-2.5 rounded-lg bg-[#FEECEB] border border-[#FECACA] text-[12px] text-[#B42318] leading-4">
                {/* Seulement ce qui manque encore : un rappel figé listait aussi ce qui était
                    déjà fait (le modèle, imposé par le client, par exemple). */}
                {[
                  !paymentModeKey && "Choisissez le modèle de paiement",
                  !linesOk && "Au moins deux jalons (retenue de garantie)",
                  !validItems && `Vérifiez les ${lineWord}s (description + prix > 0)`,
                  !messageValid && "Message min 20 caractères",
                  !dateDebut && "Date de début requise",
                  delayValue === null && "Délai en jours requis",
                ]
                  .filter(Boolean)
                  .map((m) => `• ${m}`)
                  .join(" ")}
              </div>
            )}
            {feedback && <p className={`mt-3 text-sm ${feedback.ok ? "text-emerald-700" : "text-red-600"}`}>{feedback.msg}</p>}
          </div>
        </aside>
      </div>

      {/* Barre d'action fixe — mobile uniquement, pour garder le total et l'action de
          soumission accessibles sans avoir à faire défiler jusqu'au panneau latéral droit
          (masqué hors de l'onglet "Client" sur petit écran). */}
      <div className="lg:hidden fixed bottom-0 inset-x-0 bg-white border-t border-[#E7E2F0] p-3 z-20 flex items-center justify-between gap-3">
        <div>
          <div className="text-[12px] text-[#6B6478]">Total TTC</div>
          <div className="font-bold">{totals.totalTTC.toLocaleString("fr-FR")} {mission.currency}</div>
        </div>
        <div className="flex gap-2">
          <button onClick={() => setPreviewOpen(true)} className="h-10 px-4 rounded-lg border border-[#E7E2F0] text-sm">👁</button>
          <button
            disabled={!canSubmitForm || pending}
            onClick={submit}
            className={`h-10 px-5 rounded-lg text-sm font-medium ${canSubmitForm && !pending ? "bg-[#4C1D95] text-white" : "bg-[#E7E2F0] text-[#9A93A8] cursor-not-allowed"}`}
          >
            {pending ? "Envoi..." : kycDraftSaved ? "Mettre à jour" : "Soumettre"}
          </button>
        </div>
      </div>

      {/* Modale confirmation suppression jalon */}
      {deleteId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-[#191224]/50" onClick={() => setDeleteId(null)} />
          <div className="relative bg-white rounded-xl border border-[#E7E2F0] shadow-xl w-full max-w-[360px] p-5">
            <h4 className="font-semibold text-[14px] mb-1">Supprimer ce {lineWord} ?</h4>
            <p className="text-[13px] text-[#6B6478] leading-5 mb-4">Cette action recalcule automatiquement le total.</p>
            <div className="flex gap-2 justify-end">
              <button onClick={() => setDeleteId(null)} className="h-9 py-0 px-4 rounded-lg border border-[#E7E2F0] bg-white text-[14px] font-medium">Annuler</button>
              <button onClick={confirmDelete} className="h-9 py-0 px-4 rounded-lg bg-[#EF4444] text-white text-[14px] font-medium hover:bg-[#B42318]">Supprimer</button>
            </div>
          </div>
        </div>
      )}

      {/* Modale aperçu — écran uniquement, aucun PDF généré */}
      {previewOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 lg:p-8">
          <div className="absolute inset-0 bg-[#191224]/60" onClick={() => setPreviewOpen(false)} />
          <div className="relative bg-white rounded-xl border border-[#E7E2F0] shadow-2xl w-full max-w-[780px] max-h-[90vh] overflow-hidden flex flex-col">
            <div className="h-14 px-6 border-b border-[#E7E2F0] flex items-center justify-between shrink-0">
              <span className="font-semibold text-[14px]">Aperçu du devis</span>
              <button onClick={() => setPreviewOpen(false)} className="w-8 h-8 py-0 rounded-lg border border-[#E7E2F0] flex items-center justify-center hover:bg-[#F6F5FA]">✕</button>
            </div>
            <div className="overflow-auto p-8 bg-[#F6F5FA]">
              <div className="bg-white border border-[#E7E2F0] rounded-lg p-8 shadow-sm">
                <div className="flex justify-between items-start mb-8">
                  <div>
                    <div className="text-[12px] tracking-widest font-bold text-[#9A93A8] uppercase">Devis • Jobkito</div>
                    <div className="text-[20px] font-bold mt-1">{mission.titre}</div>
                    <div className="text-[13px] text-[#6B6478] mt-1">Réf {mission.id.slice(-8).toUpperCase()} • {new Date().toLocaleDateString("fr-FR")}</div>
                    <PaymentModelBadge modeKey={paymentModeKey} className="mt-2" />
                  </div>
                  <div className="text-right">
                    <div className="text-[13px] text-[#6B6478]">Total TTC</div>
                    <div className="text-[22px] font-bold font-mono text-[#047857]">{totals.totalTTC.toLocaleString("fr-FR")} {mission.currency}</div>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-[13px] border border-[#E7E2F0] rounded-lg overflow-hidden">
                    <thead className="bg-[#F6F5FA] text-[11px] uppercase tracking-wide font-semibold text-[#6B6478]">
                      <tr><th className="text-left p-2.5">#</th><th className="text-left p-2.5">Prestation</th><th className="text-right p-2.5">Montant HT</th></tr>
                    </thead>
                    <tbody>
                      {items.map((it, idx) => (
                        <tr key={it.id} className="border-t border-[#EFEAF8]">
                          <td className="p-2.5 font-mono">{String(idx + 1).padStart(2, "0")}</td>
                          <td className="p-2.5">{it.description || <span className="text-[#9A93A8] italic">— description vide —</span>}</td>
                          <td className="p-2.5 text-right font-mono">{(it.quantity * it.unitPrice).toLocaleString("fr-FR")}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="mt-6 grid grid-cols-2 gap-6 text-[13px]">
                  <div className="p-3 rounded-lg bg-[#F6F5FA] border border-[#E7E2F0]">
                    <div className="font-semibold mb-1">Conditions</div>
                    <div className="text-[#6B6478] leading-5">Délai {delay} {dateDebut && `• Début ${formatDateSaisie(dateDebut)}`}</div>
                  </div>
                  <div className="p-3 rounded-lg bg-[#F6F5FA] border border-[#E7E2F0]">
                    <div className="font-semibold mb-1">Message</div>
                    <div className="text-[#6B6478] leading-5 whitespace-pre-wrap line-clamp-4">{message}</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </DashboardLayout>
  );
}
