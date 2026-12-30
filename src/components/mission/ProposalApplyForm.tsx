"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { candidaturesHrefForRole, type Role } from "@/lib/role-dashboard";
import { saveProposalDraft, loadProposalDraft, clearProposalDraft } from "@/lib/proposal-draft";
import { proposalDraftFromPayload } from "@/lib/proposal-draft-restore";
import { FinancingModeNotice } from "@/components/financing/financing-mode-notice";
import { imposedModeOf } from "@/lib/client-payment-model";
import { getFinancingMode } from "@/lib/financing-modes";
import { ATTENDANCE_VALIDATION_LABEL, RATE_UNIT_LABEL } from "@/lib/spot-time";
import { exceedsFixedBudget, fixedBudgetCap, overBudgetMessage } from "@/lib/fixed-budget";
import { OfferJalons, offerError, offerModeKey } from "@/components/mission/JalonsEditor";
import { initialOfferRows, jalonsOf, offerTotals, rowsFromJalons, type OfferRow } from "@/lib/offer-lines";
import { laborRateFrom } from "@/lib/devis-labor";

/** Champs de la mission dont le formulaire de candidature (prix fixe / au temps) a besoin. */
export type ApplyFormMission = {
  id: string;
  /** Titre de la mission : intitulé proposé du premier jalon. */
  titre?: string;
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
  // Offre par jalons (2026-12-28), hors mission au temps : un jalon = prix fixe, deux ou plus =
  // la variante de jalons choisie (src/components/mission/JalonsEditor.tsx).
  const [jalonRows, setJalonRows] = useState<OfferRow[]>(() => initialOfferRows(mission.titre));
  // Aucune main d'œuvre ni TVA ajoutée d'office : le budget de la mission est un plafond TTC.
  const [laborRate, setLaborRate] = useState(0);
  const [tvaRate, setTvaRate] = useState(0);
  const [jalonVariant, setJalonVariant] = useState<string | null>(() => {
    // Mission publiée avant 2026-10-01 avec un mode à jalons : point de départ de la variante.
    const legacy = mission.financingModeKey ? getFinancingMode(mission.financingModeKey) : null;
    return legacy?.available && legacy.family === "jalon" ? legacy.key : null;
  });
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
          if (draft.financingModeKey && getFinancingMode(draft.financingModeKey)?.family === "jalon") setJalonVariant(draft.financingModeKey);
          // Brouillon antérieur aux jalons : son montant devient l'unique jalon (prix fixe).
          if (draft.jalons?.length) {
            setJalonRows(rowsFromJalons(draft.jalons));
            setLaborRate(laborRateFrom(draft.jalons.reduce((sum, j) => sum + j.montant, 0), draft.laborCost ?? 0));
            setTvaRate(draft.tvaRate ?? 0);
          } else if (draft.montant > 0) setJalonRows([{ ...initialOfferRows(mission.titre)[0], unitPrice: String(draft.montant) }]);
          setRestoredFromDraft(true);
          setApplying(true);
        }
        if (item && d && !d.kycVerified) setKycDraftSaved(true);
        setDraftChecked(true);
      });
    return () => {
      stale = true;
    };
  }, [missionId, mission.titre]);

  // Modèle imposé par le client (2026-12-18) : il l'emporte sur le nombre de jalons.
  const imposedMode = imposedModeOf(mission);
  const offerMode = !timeTermsOf(mission);
  const filledJalons = jalonsOf(jalonRows);
  const totals = offerTotals(filledJalons, laborRate, tvaRate);
  const modeKey = offerModeKey(filledJalons.length, jalonVariant, imposedMode?.key);
  /** Montant proposé : le total TTC de l'offre ; au temps, le tarif saisi. */
  const proposedAmount = () => (offerMode ? totals.totalTTC : Number(applyAmount) || 0);
  const draftOffer = () => (offerMode && filledJalons.length ? { jalons: filledJalons, laborCost: totals.laborCost, tvaRate } : {});
  const draftModeKey = () => (offerMode ? modeKey : undefined);

  function saveProposalDraftNow() {
    const montant = proposedAmount();
    const message = applyMessage.trim();
    if (!montant && !message && !filledJalons.length) {
      setApplyError("Renseignez au moins un montant ou un message avant d'enregistrer un brouillon.");
      return;
    }
    const delaiPropose = applyDelay.trim() ? Number(applyDelay) || undefined : undefined;
    saveProposalDraft(missionId, { montant, delaiPropose, message, financingModeKey: draftModeKey(), ...draftOffer() });
    setApplyError(null);
    setDraftSavedMsg("Brouillon enregistré sur cet appareil.");
  }

  async function submitProposal() {
    const montant = proposedAmount();
    const timeTerms = timeTermsOf(mission);
    if (offerMode) {
      const err = offerError(filledJalons, modeKey, imposedMode?.key);
      if (err) {
        setApplyError(err);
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
              financingModeKey: modeKey,
              jalons: filledJalons,
              laborCost: totals.laborCost,
              tvaRate,
            }
      ),
    });
    setApplySubmitting(false);
    if (!res.ok) {
      const data = await res.json().catch(() => ({} as { error?: string; message?: string }));
      // Profil incomplet (garant / assurance RC Pro, src/lib/candidature-guard.ts) : la
      // candidature est gardée en brouillon local et le candidat est orienté vers son profil.
      if (data.error === "garant_required" || data.error === "insurance_required") {
        saveProposalDraft(missionId, { montant, delaiPropose, message: applyMessage.trim(), financingModeKey: draftModeKey(), ...draftOffer() });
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
        payment_mode_invalid: "Ce modèle de paiement n'est pas proposé.",
        fixed_price_single_jalon: "Un prix fixe se propose en un seul jalon.",
        over_budget: data.message ?? "Le montant proposé dépasse le budget de la mission.",
      };
      // KYC non vérifié : la candidature est enregistrée en brouillon (serveur, et sur cet
      // appareil) — elle partira telle quelle une fois l'identité vérifiée.
      if (data.error === "kyc_not_verified" && (data as { draftSaved?: boolean }).draftSaved) {
        saveProposalDraft(missionId, { montant, delaiPropose, message: applyMessage.trim(), financingModeKey: draftModeKey(), ...draftOffer() });
        setKycDraftSaved(true);
        router.push(heldRedirectHref);
        return;
      }
      setApplyError(messages[data.error ?? ""] ?? data.message ?? "Échec de l'envoi de la candidature.");
      setApplyNeedsKyc(data.error === "kyc_not_verified");
      return;
    }
    clearProposalDraft(missionId);
    setJalonRows(initialOfferRows(mission.titre));
    setLaborRate(0);
    setTvaRate(0);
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
      ) : null}
      {/* Prix fixe ou jalons : c'est l'offre du prestataire qui le décide (nombre de jalons), le
          client l'accepte avec le prix — voir OfferJalons. */}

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
          {offerMode ? (
            <OfferJalons
              rows={jalonRows}
              onRowsChange={(rows) => {
                setJalonRows(rows);
                setDraftSavedMsg(null);
              }}
              laborRate={laborRate}
              onLaborRateChange={setLaborRate}
              tvaRate={tvaRate}
              onTvaRateChange={setTvaRate}
              variant={jalonVariant}
              onVariantChange={setJalonVariant}
              imposedKey={imposedMode?.key ?? null}
              currency={mission.currency}
              cap={cap}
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

