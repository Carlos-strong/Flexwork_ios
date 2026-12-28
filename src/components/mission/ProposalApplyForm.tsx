"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { candidaturesHrefForRole, type Role } from "@/lib/role-dashboard";
import { saveProposalDraft, loadProposalDraft, clearProposalDraft } from "@/lib/proposal-draft";
import { proposalDraftFromPayload } from "@/lib/proposal-draft-restore";
import { FinancingModeNotice } from "@/components/financing/financing-mode-notice";
import { PaymentModelBadge, PaymentModelPicker } from "@/components/financing/payment-model-picker";
import { imposedModeOf } from "@/lib/client-payment-model";
import { getFinancingMode } from "@/lib/financing-modes";
import { ATTENDANCE_VALIDATION_LABEL, RATE_UNIT_LABEL } from "@/lib/spot-time";
import { exceedsFixedBudget, fixedBudgetCap, overBudgetMessage } from "@/lib/fixed-budget";

/** Une ligne de l'éditeur de jalons — montant en texte tant qu'il est saisi. */
type JalonRow = { titre: string; montant: string };
const EMPTY_JALONS: JalonRow[] = [
  { titre: "", montant: "" },
  { titre: "", montant: "" },
];

/**
 * Le modèle découpe-t-il le prix en jalons définis ligne à ligne (J1, J3, J4, S1) ? C'est alors
 * le prestataire qui définit ses jalons dans sa candidature (2026-12-28), et non plus le client
 * à la génération du contrat.
 */
export function modeSplitsIntoJalons(key: string | null | undefined): boolean {
  const mode = key ? getFinancingMode(key) : null;
  return !!mode && mode.family !== "temps" && (mode.jalonStrategy === "devis_lines" || mode.jalonStrategy === "equal_split");
}

/** Champs de la mission dont le formulaire de candidature (prix fixe / au temps) a besoin. */
export type ApplyFormMission = {
  id: string;
  budget: number;
  currency: string;
  delaiJours: number;
  budgetType: string | null;
  financingModeKey: string | null;
  // Modèle de paiement imposé par le client à la publication (2026-12-18).
  imposedFinancingModeKey?: string | null;
  timeRate: number | null;
  timeMaxQuantity: number | null;
  attendanceValidation: "totale" | "partielle" | null;
};

// Conditions au temps d'une mission S2 : le prestataire y chiffre un TARIF, et le plafond en
// découle. Null hors S2 (ou sur une mission S2 publiée avant que ses conditions existent).
export function timeTermsOf(m: Pick<ApplyFormMission, "financingModeKey" | "timeMaxQuantity" | "timeRate"> | null) {
  const mode = m ? getFinancingMode(m.financingModeKey ?? "") : null;
  if (!m || mode?.family !== "temps" || !mode.rateUnit || !m.timeMaxQuantity) return null;
  return { unit: RATE_UNIT_LABEL[mode.rateUnit], maxQuantity: m.timeMaxQuantity, rate: m.timeRate };
}

/**
 * Formulaire de candidature à prix fixe / au temps (hors mode devis, qui a DevisPanel).
 *
 * Extrait de la fiche mission (2026-12-10) pour servir à deux endroits :
 *  - la fiche mission, pour une PREMIÈRE candidature ;
 *  - la page de mise à jour `/missions/[id]/candidature`, pour modifier une candidature retenue
 *    faute de KYC vérifié. La fiche mission n'en montre alors plus que le résumé (une seule
 *    candidature par mission : rouvrir le formulaire complet sur la fiche laissait croire qu'on
 *    pouvait candidater une seconde fois).
 */
export function ProposalApplyForm({
  mission,
  role,
  openInitially = false,
  hideCancel = false,
  heldRedirectHref,
}: {
  mission: ApplyFormMission;
  role: string | undefined;
  /** Formulaire déjà ouvert (retour avec `?candidater=1`, page de mise à jour). */
  openInitially?: boolean;
  /** Page de mise à jour : le formulaire est tout l'écran, il n'y a rien à refermer. */
  hideCancel?: boolean;
  /** Où aller quand la candidature est (re)mise en attente faute de KYC vérifié. */
  heldRedirectHref: string;
}) {
  const router = useRouter();
  const missionId = mission.id;

  const [applying, setApplying] = useState(openInitially);
  const [applyAmount, setApplyAmount] = useState("");
  const [applyDelay, setApplyDelay] = useState("");
  const [applyMessage, setApplyMessage] = useState("");
  // Modèle de paiement proposé avec le prix (fixe ou par jalons, 2026-10-01) — hors mission au
  // temps, où l'unité tarifaire publiée fixe déjà le régime.
  const [applyModeKey, setApplyModeKey] = useState<string | null>(null);
  // Jalons proposés (modèle par jalons) : tâche ou livrable, et son montant.
  const [jalonRows, setJalonRows] = useState<JalonRow[]>(EMPTY_JALONS);
  const [applySubmitting, setApplySubmitting] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);
  // Refus `kyc_not_verified` : la seule issue est la vérification d'identité — un lien y mène.
  const [applyNeedsKyc, setApplyNeedsKyc] = useState(false);
  // Candidature retenue faute de KYC vérifié, mais ENREGISTRÉE en brouillon côté serveur
  // (src/lib/proposal-drafts.ts) : on le dit au lieu d'afficher un refus (2026-11-09).
  const [kycDraftSaved, setKycDraftSaved] = useState(false);
  const [applySuccessMsg, setApplySuccessMsg] = useState<string | null>(null);
  // Blocage par profil incomplet (garant/assurance manquant) — même mécanisme que la page devis :
  // un brouillon local est enregistré et le candidat est orienté vers l'action à faire.
  const [blockedByProfile, setBlockedByProfile] = useState<string | null>(null);
  const [restoredFromDraft, setRestoredFromDraft] = useState(false);
  // Confirmation de l'enregistrement manuel — distincte d'`applySuccessMsg` (« candidature
  // envoyée », qui verrouille les boutons avant la redirection).
  const [draftSavedMsg, setDraftSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    if (openInitially) setApplying(true);
  }, [openInitially]);

  // Le formulaire n'apparaît qu'une fois le brouillon éventuel restauré : sinon il s'affichait
  // un instant vide, avec « Envoyer ma candidature », pour une candidature déjà enregistrée.
  const [draftChecked, setDraftChecked] = useState(false);

  // Restaure un brouillon : celui de cet appareil, sinon celui du serveur (candidature retenue
  // faute de KYC, enregistrée depuis un autre appareil). Brouillon serveur en attente de la
  // vérification d'identité : quel que soit l'appareil, on le dit, et l'envoi devient une mise
  // à jour.
  useEffect(() => {
    let stale = false;
    const local = loadProposalDraft(missionId);
    fetch(`/api/proposal-drafts?missionId=${encodeURIComponent(missionId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then((d: { kycVerified: boolean; items: { kind: string; payload: Record<string, unknown> }[] } | null) => {
        if (stale) return;
        const item = d?.items.find((i) => i.kind === "proposal");
        const draft = local ?? (item ? proposalDraftFromPayload(item.payload) : null);
        if (draft) {
          if (!local) saveProposalDraft(missionId, draft);
          // Un brouillon enregistré à la main peut n'avoir aucun montant (montant: 0) : le champ
          // reste alors vide, plutôt que d'afficher un « 0 » que le candidat devrait effacer.
          setApplyAmount(draft.montant > 0 ? String(draft.montant) : "");
          setApplyDelay(draft.delaiPropose ? String(draft.delaiPropose) : "");
          setApplyMessage(draft.message);
          if (draft.financingModeKey) setApplyModeKey(draft.financingModeKey);
          if (draft.jalons?.length) setJalonRows(draft.jalons.map((j) => ({ titre: j.titre, montant: j.montant > 0 ? String(j.montant) : "" })));
          setRestoredFromDraft(true);
          setApplying(true);
        }
        if (item && d && !d.kycVerified) setKycDraftSaved(true);
        setDraftChecked(true);
      });
    return () => {
      stale = true;
    };
  }, [missionId]);

  // Mission publiée avant 2026-10-01 avec un mode fixe/jalons : point de départ du choix, que
  // le prestataire reste libre de changer.
  // Modèle imposé par le client (2026-12-18) : il l'emporte sur tout autre choix ou brouillon.
  const imposedMode = imposedModeOf(mission);
  useEffect(() => {
    if (imposedMode && applyModeKey !== imposedMode.key) setApplyModeKey(imposedMode.key);
  }, [imposedMode, applyModeKey]);
  useEffect(() => {
    if (applyModeKey || !mission.financingModeKey) return;
    const legacy = getFinancingMode(mission.financingModeKey);
    if (legacy && legacy.available && legacy.family !== "temps") setApplyModeKey(legacy.key);
  }, [mission.financingModeKey, applyModeKey]);

  const jalonMode = !timeTermsOf(mission) && modeSplitsIntoJalons(applyModeKey);
  // Lignes réellement remplies (une ligne laissée vide est ignorée, pas refusée).
  const filledJalons = jalonRows
    .map((r) => ({ titre: r.titre.trim(), montant: Number(r.montant) || 0 }))
    .filter((j) => j.titre || j.montant > 0);
  const jalonsTotal = filledJalons.reduce((sum, j) => sum + j.montant, 0);
  /** Montant proposé : la somme des jalons en modèle par jalons, sinon le prix saisi. */
  const proposedAmount = () => (jalonMode ? jalonsTotal : Number(applyAmount) || 0);
  const draftJalons = () => (jalonMode && filledJalons.length ? filledJalons : undefined);

  function setJalon(i: number, patch: Partial<JalonRow>) {
    setJalonRows((rows) => rows.map((r, k) => (k === i ? { ...r, ...patch } : r)));
    setDraftSavedMsg(null);
  }

  function saveProposalDraftNow() {
    const montant = proposedAmount();
    const message = applyMessage.trim();
    if (!montant && !message && !filledJalons.length) {
      setApplyError("Renseignez au moins un montant ou un message avant d'enregistrer un brouillon.");
      return;
    }
    const delaiPropose = applyDelay.trim() ? Number(applyDelay) || undefined : undefined;
    saveProposalDraft(missionId, { montant, delaiPropose, message, financingModeKey: applyModeKey ?? undefined, jalons: draftJalons() });
    setApplyError(null);
    setDraftSavedMsg("Brouillon enregistré sur cet appareil.");
  }

  async function submitProposal() {
    const montant = proposedAmount();
    const timeTerms = timeTermsOf(mission);
    if (jalonMode) {
      if (filledJalons.length === 0) {
        setApplyError("Définissez au moins un jalon : la tâche à réaliser et son montant.");
        return;
      }
      const incomplete = filledJalons.findIndex((j) => !j.titre || !(j.montant > 0) || !Number.isInteger(j.montant));
      if (incomplete >= 0) {
        setApplyError(`Jalon ${incomplete + 1} : indiquez la tâche et un montant entier.`);
        return;
      }
      if ((getFinancingMode(applyModeKey ?? "")?.primitives.retentionRate ?? 0) > 0 && filledJalons.length < 2) {
        setApplyError("Avec une retenue de garantie, définissez au moins deux jalons.");
        return;
      }
    } else if (!applyAmount || !(montant > 0)) {
      setApplyError(timeTerms ? "Indiquez un tarif valide." : "Indiquez un montant valide.");
      return;
    }
    if (timeTerms && !Number.isInteger(montant)) {
      setApplyError("Le tarif doit être un nombre entier.");
      return;
    }
    // Prix fixe : le budget publié est un plafond (src/lib/fixed-budget.ts, revérifié serveur).
    if (!timeTerms && exceedsFixedBudget(mission, montant)) {
      setApplyError(overBudgetMessage(mission.budget, mission.currency));
      return;
    }
    const delaiPropose = applyDelay.trim() ? Number(applyDelay) : undefined;
    if (applyDelay.trim() && (!delaiPropose || delaiPropose <= 0)) {
      setApplyError("Indiquez un délai valide (en jours).");
      return;
    }
    if (!timeTerms && !applyModeKey) {
      setApplyError("Choisissez le modèle de paiement : prix fixe ou par jalons.");
      return;
    }
    setApplySubmitting(true);
    setApplyError(null);
    setApplyNeedsKyc(false);
    setBlockedByProfile(null);
    const res = await fetch(`/api/missions/${missionId}/proposals`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      // Au temps, le prix du contrat est le plafond : le serveur le recalcule depuis le tarif, et
      // `montant` n'est envoyé que pour satisfaire le schéma commun.
      body: JSON.stringify(
        timeTerms
          ? { montant: Math.round(montant * timeTerms.maxQuantity), unitRate: montant, delaiPropose, message: applyMessage.trim() || undefined }
          : {
              montant,
              delaiPropose,
              message: applyMessage.trim() || undefined,
              financingModeKey: applyModeKey ?? undefined,
              jalons: jalonMode ? filledJalons : undefined,
            }
      ),
    });
    setApplySubmitting(false);
    if (!res.ok) {
      const data = await res.json().catch(() => ({} as { error?: string; message?: string }));
      // Profil incomplet (garant / assurance RC Pro, src/lib/candidature-guard.ts) : la
      // candidature est gardée en brouillon local et le candidat est orienté vers son profil.
      if (data.error === "garant_required" || data.error === "insurance_required") {
        saveProposalDraft(missionId, { montant, delaiPropose, message: applyMessage.trim(), financingModeKey: applyModeKey ?? undefined, jalons: draftJalons() });
        setBlockedByProfile(data.message ?? "Votre profil doit être complété avant de candidater à cette mission.");
        return;
      }
      if (data.error === "self_dealing_forbidden") {
        setApplyError("Vous ne pouvez pas candidater à votre propre mission.");
        return;
      }
      if (data.error === "age_under_minimum") {
        setApplyError("Vous devez avoir l'âge minimum requis (18 ans) pour candidater à cette mission de chantier.");
        return;
      }
      if (data.error === "kyc_required_for_age") {
        setApplyError("Votre identité doit être vérifiée avant de candidater à une mission de chantier.");
        return;
      }
      const messages: Record<string, string> = {
        already_applied: "Vous avez déjà candidaté à cette mission.",
        payment_mode_imposed: "Le client a imposé le modèle de paiement de cette mission : rechargez la page pour l'appliquer.",
        mission_not_open: "Cette mission n'est plus ouverte aux candidatures.",
        kyc_not_verified: "Votre identité doit être vérifiée avant de candidater.",
        retention_requires_two_jalons: "Avec une retenue de garantie, définissez au moins deux jalons.",
        payment_mode_invalid: "Ce modèle de paiement n'est pas proposé — choisissez prix fixe ou par jalons.",
        over_budget: data.message ?? "Le montant proposé dépasse le budget de la mission.",
      };
      // KYC non vérifié : la candidature est enregistrée en brouillon (serveur, et sur cet
      // appareil) — elle partira telle quelle une fois l'identité vérifiée.
      if (data.error === "kyc_not_verified" && (data as { draftSaved?: boolean }).draftSaved) {
        saveProposalDraft(missionId, { montant, delaiPropose, message: applyMessage.trim(), financingModeKey: applyModeKey ?? undefined, jalons: draftJalons() });
        setKycDraftSaved(true);
        router.push(heldRedirectHref);
        return;
      }
      setApplyError(messages[data.error ?? ""] ?? data.message ?? "Échec de l'envoi de la candidature.");
      setApplyNeedsKyc(data.error === "kyc_not_verified");
      return;
    }
    clearProposalDraft(missionId);
    setJalonRows(EMPTY_JALONS);
    setApplyAmount("");
    setApplyDelay("");
    setApplyMessage("");
    setApplySuccessMsg("Candidature envoyée — redirection vers vos candidatures...");
    setTimeout(() => router.push(candidaturesHrefForRole(role as Role)), 1200);
  }

  const timeTerms = timeTermsOf(mission);
  const cap = fixedBudgetCap(mission);

  if (!draftChecked) return <p className="text-[14px] text-[#6B6478]">Chargement de votre candidature...</p>;

  return (
    <>
      {/* quoteMode={false} : hors mode devis il n'y a aucune ligne à dériver en jalons. */}
      {timeTerms ? (
        <>
          <FinancingModeNotice modeKey={mission.financingModeKey} quoteMode={false} className="mb-3" />
          <p className="mb-3 -mt-1 text-[13px] text-[#4A4258] rounded-lg border border-[#E7E2F0] bg-[#F6F5FA] px-3 py-2">
            <strong className="text-[#191224]">Mode de pointage : {ATTENDANCE_VALIDATION_LABEL[mission.attendanceValidation ?? "partielle"].label}.</strong>{" "}
            {ATTENDANCE_VALIDATION_LABEL[mission.attendanceValidation ?? "partielle"].definition}
          </p>
        </>
      ) : (
        // Fixe ou par jalons : c'est la candidature qui le propose (2026-10-01), le client
        // l'accepte avec le prix. Affiché une fois le formulaire ouvert, avec le montant.
        applying &&
        (imposedMode ? (
          <div className="mb-3 rounded-lg border border-[#E7E2F0] bg-[#F6F5FA] px-3 py-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[13px] font-semibold text-[#191224]">Modèle de paiement imposé par le client</span>
              <PaymentModelBadge modeKey={imposedMode.key} />
            </div>
            <p className="text-[13px] text-[#6B6478] mt-1">{imposedMode.definition}</p>
          </div>
        ) : (
          // quoteMode : en modèle par jalons, c'est le prestataire qui découpe (éditeur ci-dessous).
          <PaymentModelPicker value={applyModeKey} onChange={setApplyModeKey} quoteMode={modeSplitsIntoJalons(applyModeKey)} className="mb-3" />
        ))
      )}

      {kycDraftSaved && (
        <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900 space-y-2 mb-3">
          <p className="font-semibold">Candidature enregistrée — en attente de la vérification de votre identité.</p>
          <p>
            Elle partira au client dès que votre identité sera vérifiée. Vous pouvez encore la modifier.
          </p>
          <Link href="/kyc" className="inline-block font-semibold underline">Vérifier mon identité</Link>
        </div>
      )}

      {restoredFromDraft && !blockedByProfile && !kycDraftSaved && (
        <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-800 mb-3">
          Brouillon restauré — reprenez votre candidature là où vous l&apos;aviez laissée.
        </div>
      )}

      {blockedByProfile && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 space-y-2 mb-3">
          <p className="font-semibold">{blockedByProfile}</p>
          <p>
            Candidature gardée en brouillon. Complétez votre profil, puis revenez.
          </p>
          <Link
            href={`/profile?returnTo=${encodeURIComponent(`/missions/${missionId}`)}`}
            className="inline-block rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-700"
            style={{ textDecoration: "none" }}
          >
            Compléter mon profil
          </Link>
        </div>
      )}

      {!applying ? (
        <>
          <p className="text-[14px] text-[#6B6478] mb-3">Proposez votre prix pour cette mission.</p>
          <button onClick={() => setApplying(true)} className="inline-flex h-10 px-5 rounded-full bg-[#4C1D95] text-white text-[14px] font-semibold items-center hover:bg-[#3B1578]">
            Candidater
          </button>
        </>
      ) : (
        <div className="space-y-3">
          {jalonMode ? (
            <JalonsEditor
              rows={jalonRows}
              currency={mission.currency}
              cap={cap}
              total={jalonsTotal}
              equalSplit={getFinancingMode(applyModeKey ?? "")?.jalonStrategy === "equal_split"}
              onChange={setJalon}
              onAdd={() => setJalonRows((rows) => [...rows, { titre: "", montant: "" }])}
              onRemove={(i) => setJalonRows((rows) => rows.filter((_, k) => k !== i))}
            />
          ) : (
          <div>
            <label className="block text-[13px] font-medium text-[#4A4258] mb-1">
              {timeTerms ? `Votre tarif par ${timeTerms.unit.one} (${mission.currency}) *` : `Votre prix (${mission.currency}) *`}
            </label>
            <input
              type="number"
              min={1}
              max={timeTerms ? undefined : cap ?? undefined}
              step={500}
              value={applyAmount}
              onChange={(e) => { setApplyAmount(e.target.value); setDraftSavedMsg(null); }}
              placeholder={timeTerms ? String(mission.timeRate ?? "Ex: 7500") : mission.budget ? String(mission.budget) : "Ex: 85000"}
              className="w-full h-10 px-3 rounded-lg border border-[#E7E2F0] text-[14px] focus:outline-none focus:ring-2 focus:ring-[#4C1D95]/20 focus:border-[#4C1D95]"
            />
            {!timeTerms && cap !== null && (
              <p className={`text-[12px] mt-1 tabular-nums ${exceedsFixedBudget(mission, Number(applyAmount)) ? "text-[#B42318]" : "text-[#6B6478]"}`}>
                Prix fixe : {cap.toLocaleString("fr-FR")} {mission.currency} maximum (budget de la mission).
              </p>
            )}
            {timeTerms && (
              <p className="text-[12px] text-[#6B6478] mt-1 tabular-nums">
                {Number(applyAmount) > 0
                  ? `Plafond du contrat : ${Math.round(Number(applyAmount) * timeTerms.maxQuantity).toLocaleString("fr-FR")} ${mission.currency} (${timeTerms.maxQuantity} ${timeTerms.unit.many} maximum). Payé au temps réel.`
                  : `Mission au temps : ${timeTerms.maxQuantity} ${timeTerms.unit.many} maximum. Le client dépose le plafond avant le début.`}
              </p>
            )}
          </div>
          )}
          <div>
            <label className="block text-[13px] font-medium text-[#4A4258] mb-1">Votre délai (en jours) — optionnel</label>
            <input
              type="number"
              min={1}
              value={applyDelay}
              onChange={(e) => { setApplyDelay(e.target.value); setDraftSavedMsg(null); }}
              placeholder={mission.delaiJours ? String(mission.delaiJours) : "Ex: 30"}
              className="w-full h-10 px-3 rounded-lg border border-[#E7E2F0] text-[14px] focus:outline-none focus:ring-2 focus:ring-[#4C1D95]/20 focus:border-[#4C1D95]"
            />
            <p className="text-[12px] text-[#9A93A8] mt-1">
              Sans indication, le délai de la mission ({mission.delaiJours} jours) s&apos;appliquera au contrat.
            </p>
          </div>
          <div>
            <label className="block text-[13px] font-medium text-[#4A4258] mb-1">Message (optionnel)</label>
            <textarea
              value={applyMessage}
              onChange={(e) => { setApplyMessage(e.target.value.slice(0, 2000)); setDraftSavedMsg(null); }}
              rows={3}
              placeholder="Présentez-vous, votre expérience, votre disponibilité..."
              className="w-full px-3 py-2 rounded-lg border border-[#E7E2F0] text-[14px] resize-y focus:outline-none focus:ring-2 focus:ring-[#4C1D95]/20 focus:border-[#4C1D95]"
            />
          </div>
          {applySuccessMsg && <p className="text-[13px] text-emerald-700">{applySuccessMsg}</p>}
          {draftSavedMsg && !applySuccessMsg && <p className="text-[13px] text-emerald-700">{draftSavedMsg}</p>}
          {applyError && (
            <p className="text-[13px] text-red-600">
              {applyError}
              {applyNeedsKyc && (
                <>
                  {" "}
                  <Link href="/kyc" className="font-semibold underline">Vérifier mon identité</Link>
                </>
              )}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button disabled={applySubmitting || !!applySuccessMsg} onClick={submitProposal} className="h-10 px-5 rounded-full bg-[#047857] text-white text-[14px] font-semibold hover:bg-[#065F46] disabled:opacity-50">
              {applySubmitting ? "Envoi..." : kycDraftSaved ? "Mettre à jour ma candidature" : "Envoyer ma candidature"}
            </button>
            <button disabled={applySubmitting || !!applySuccessMsg} onClick={saveProposalDraftNow} className="h-10 px-5 rounded-lg border border-[#E7E2F0] bg-white text-[14px] font-medium hover:bg-[#F6F5FA] disabled:opacity-50">
              Enregistrer brouillon
            </button>
            {!hideCancel && (
              <button disabled={applySubmitting || !!applySuccessMsg} onClick={() => { setApplying(false); setApplyError(null); setApplyNeedsKyc(false); }} className="h-10 px-5 rounded-lg border border-[#E7E2F0] bg-white text-[14px] font-medium hover:bg-[#F6F5FA]">
                Annuler
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );
}

const MAX_JALONS = 30;

/** Éditeur des jalons d'une candidature par jalons : une ligne = une tâche = un paiement. */
function JalonsEditor({
  rows,
  currency,
  cap,
  total,
  equalSplit,
  onChange,
  onAdd,
  onRemove,
}: {
  rows: JalonRow[];
  currency: string;
  cap: number | null;
  total: number;
  equalSplit: boolean;
  onChange: (i: number, patch: Partial<JalonRow>) => void;
  onAdd: () => void;
  onRemove: (i: number) => void;
}) {
  const over = cap !== null && total > cap;
  const input =
    "h-10 rounded-lg border border-[#E7E2F0] bg-white px-3 text-[14px] focus:outline-none focus:ring-2 focus:ring-[#4C1D95]/20 focus:border-[#4C1D95]";
  return (
    <fieldset className="rounded-xl border border-[#E7E2F0] bg-[#FBFAFD] p-3 sm:p-4">
      <legend className="px-1 text-[13px] font-semibold text-[#191224]">Vos jalons *</legend>
      <p className="mb-3 text-[12px] text-[#6B6478]">
        Découpez la mission en tâches livrables une à une. Chaque jalon est payé à la validation de ses preuves.
        {equalSplit && " Avec ce modèle, les montants seront égalisés : vos lignes fixent le nombre de jalons."}
      </p>
      <ol className="space-y-2">
        {rows.map((r, i) => (
          <li key={i} className="grid grid-cols-[auto_1fr] items-start gap-2 sm:grid-cols-[auto_1fr_10rem_auto]">
            <span className="mt-2.5 flex h-5 w-5 items-center justify-center rounded-full bg-[#F0EAFF] text-[11px] font-bold text-[#4C1D95]">{i + 1}</span>
            <input
              value={r.titre}
              maxLength={200}
              onChange={(e) => onChange(i, { titre: e.target.value })}
              placeholder={i === 0 ? "Ex. : maquettes des écrans" : "Tâche ou livrable"}
              aria-label={`Jalon ${i + 1} : tâche ou livrable`}
              className={`${input} w-full`}
            />
            <div className="col-start-2 flex items-center gap-2 sm:col-start-auto sm:contents">
              <div className="relative flex-1 sm:flex-none">
                <input
                  type="number"
                  min={1}
                  step={500}
                  inputMode="numeric"
                  value={r.montant}
                  onChange={(e) => onChange(i, { montant: e.target.value })}
                  placeholder="Montant"
                  aria-label={`Jalon ${i + 1} : montant (${currency})`}
                  className={`${input} w-full pr-14 tabular-nums`}
                />
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[12px] text-[#9A93A8]">{currency}</span>
              </div>
              <button
                type="button"
                onClick={() => onRemove(i)}
                disabled={rows.length <= 1}
                aria-label={`Retirer le jalon ${i + 1}`}
                className="h-10 shrink-0 rounded-lg px-2 text-[13px] text-[#B42318] hover:bg-red-50 disabled:invisible"
              >
                Retirer
              </button>
            </div>
          </li>
        ))}
      </ol>
      {rows.length < MAX_JALONS && (
        <button type="button" onClick={onAdd} className="mt-2 text-[13px] font-semibold text-[#4C1D95] hover:underline">
          + Ajouter un jalon
        </button>
      )}
      <div className="mt-3 flex flex-wrap items-baseline justify-between gap-2 border-t border-[#E7E2F0] pt-3">
        <span className="text-[13px] text-[#4A4258]">Votre prix total</span>
        <span className={`text-[16px] font-bold tabular-nums ${over ? "text-[#B42318]" : "text-[#191224]"}`}>
          {total.toLocaleString("fr-FR")} {currency}
        </span>
      </div>
      {cap !== null && (
        <p className={`mt-1 text-[12px] tabular-nums ${over ? "text-[#B42318]" : "text-[#6B6478]"}`}>
          {cap.toLocaleString("fr-FR")} {currency} maximum (budget de la mission).
        </p>
      )}
    </fieldset>
  );
}
