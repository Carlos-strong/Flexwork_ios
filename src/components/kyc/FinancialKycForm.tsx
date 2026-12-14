"use client";

// Écran P8 — KYC financier : compte de versement Mobile Money.
//
// ── Pourquoi cet écran existe ───────────────────────────────────────────────────────────
//
// Le schéma ne prévoyait AUCUN moyen d'être payé : ni IBAN, ni Mobile Money. Un prestataire
// pouvait signer, exécuter, voir son séquestre validé — et la plateforme n'avait nulle part où
// envoyer l'argent. L'arbitrage est explicite : pas d'IBAN, les versements passent par PSP
// Mobile Money.
//
// ── Ce qui est demandé, et ce qui ne l'est pas ──────────────────────────────────────────
//
// La PIÈCE D'IDENTITÉ n'est pas redemandée : elle a déjà été téléversée au KYC, cet écran
// n'affiche que son état. Ce qui est propre au dossier financier, c'est le compte de versement
// et le JUSTIFICATIF DE DOMICILE — parce que c'est là que va l'argent.
//
// Le titulaire est SAISI, jamais déduit du compte connecté : un prestataire peut être payé sur
// le compte d'un tiers, et cette différence est exactement ce que l'Admin KYC doit voir.

// ── Parcours de soumission (2026-12-01) ─────────────────────────────────────────────────
//
// Processus standard en quatre temps, le même pour un premier dossier, un dossier rejeté et
// la modification d'un compte déjà vérifié :
//
//   1. Saisie       — erreurs champ par champ (à la sortie du champ, puis à l'envoi), règles
//                     PARTAGÉES avec la route (validatePayoutForm) ; le bouton reste actif et
//                     dit ce qui manque au lieu d'être grisé sans explication.
//   2. Vérification — récapitulatif en lecture seule + certification, puis « Confirmer
//                     l'envoi ». Rien ne part tant que ce n'est pas confirmé.
//   3. Instruction  — dossier en LECTURE SEULE (statut, date d'envoi). Le modifier est une
//                     action explicite qui remplace la demande en cours.
//   4. Décision     — vérifié (versements possibles) ou rejeté (motif, formulaire rouvert).

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  MOBILE_MONEY_OPERATORS,
  PAYOUT_HOLDER_MAX,
  PAYOUT_STATUS_LABELS,
  isSamePayoutAccount,
  mobileMoneyOperatorLabel,
  validatePayoutForm,
  type PayoutFormErrors,
  type PayoutFormField,
} from "@/lib/mobile-money";

type PayoutState = {
  status: "non_renseigne" | "en_attente" | "verifie" | "rejete";
  operator: string | null;
  number: string | null;
  holder: string | null;
  submittedAt: string | null;
  reviewedAt: string | null;
  refusalReason: string | null;
  identityReady: boolean;
  identityDocsCount: number;
  identityDocsExpected: number;
  addressProof: { id: string; status: string; fileName?: string; uploadedAt?: string } | null;
  ready: boolean;
};

type Mode = "edit" | "review" | "view";

const STATUS_CLASSES: Record<string, string> = {
  non_renseigne: "bg-zinc-100 text-zinc-600",
  en_attente: "bg-amber-100 text-amber-800",
  verifie: "bg-[#047857]/10 text-[#047857]",
  rejete: "bg-red-100 text-red-700",
};

const FIELD_ORDER: PayoutFormField[] = ["operator", "number", "holder", "addressProof"];
const FIELD_DOM_ID: Record<PayoutFormField, string> = {
  operator: "operator",
  number: "number",
  holder: "holder",
  addressProof: "address-proof-button",
};

const STEPS = ["Saisie", "Vérification", "Instruction", "Décision"] as const;

function formatDate(value: string | null | undefined): string | null {
  if (!value) return null;
  return new Date(value).toLocaleString("fr-FR", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function FinancialKycForm() {
  const [state, setState] = useState<PayoutState | null>(null);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<Mode>("edit");
  const [operator, setOperator] = useState("");
  const [number, setNumber] = useState("");
  const [holder, setHolder] = useState("");
  const [proofId, setProofId] = useState<string | null>(null);
  const [proofName, setProofName] = useState<string | null>(null);
  const [touched, setTouched] = useState<Partial<Record<PayoutFormField, boolean>>>({});
  const [serverErrors, setServerErrors] = useState<PayoutFormErrors>({});
  const [certified, setCertified] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok: boolean; href?: string } | null>(null);
  // Pop-up de validation (2026-12-14) : confirme l'envoi du dossier dès la soumission réussie.
  const [submittedPopup, setSubmittedPopup] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // Recharge le dossier et repositionne le formulaire sur les valeurs ENREGISTRÉES.
  function applyState(data: PayoutState) {
    setState(data);
    setOperator(data.operator ?? "");
    setNumber(data.number ?? "");
    setHolder(data.holder ?? "");
    setProofId(data.addressProof?.id ?? null);
    setProofName(data.addressProof?.fileName ?? null);
    setTouched({});
    setServerErrors({});
    setCertified(false);
    // Dossier en instruction ou vérifié : lecture seule. Non renseigné ou rejeté : saisie.
    setMode(data.status === "en_attente" || data.status === "verifie" ? "view" : "edit");
  }

  // `isStale` (2026-11-09) : un chargement abandonné ne doit rien écrire. Sans cette garde, la
  // réponse d'un chargement en double (effet rejoué par React en développement, remontage du
  // composant) arrivait APRÈS que le formulaire s'est affiché et écrasait ce que l'utilisateur
  // venait de saisir. Constaté par le test D-05 sur un serveur lent.
  async function load(isStale: () => boolean = () => false) {
    try {
      const res = await fetch("/api/kyc/payout");
      if (isStale()) return;
      if (res.ok) {
        const data = (await res.json()) as PayoutState;
        if (isStale()) return;
        applyState(data);
      } else {
        setMsg({ text: "Impossible de charger votre dossier. Rechargez la page.", ok: false });
      }
    } catch {
      if (!isStale()) setMsg({ text: "Connexion impossible. Vérifiez votre réseau puis rechargez la page.", ok: false });
    }
    if (!isStale()) setLoading(false);
  }

  useEffect(() => {
    let stale = false;
    void load(() => stale);
    return () => {
      stale = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const values = { operator, number, holder, addressProofDocId: proofId };
  const clientErrors = validatePayoutForm(values);
  // Erreur affichée = erreur serveur (prioritaire, jusqu'à la prochaine saisie du champ), sinon
  // erreur locale une fois le champ touché.
  const fieldError = (f: PayoutFormField) => serverErrors[f] ?? (touched[f] ? clientErrors[f] : undefined);
  const touch = (f: PayoutFormField) => setTouched((t) => ({ ...t, [f]: true }));
  const clearServer = (f: PayoutFormField) =>
    setServerErrors((e) => {
      if (!e[f]) return e;
      const next = { ...e };
      delete next[f];
      return next;
    });

  const hasAccount = !!state && (state.status === "en_attente" || state.status === "verifie");
  const unchanged =
    hasAccount &&
    isSamePayoutAccount(
      { operator: state!.operator ?? "", number: state!.number ?? "", holder: state!.holder ?? "", addressProofDocId: state!.addressProof?.id ?? null },
      values,
    );

  async function uploadProof(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    touch("addressProof");
    setUploading(true);
    setMsg(null);
    const formData = new FormData();
    formData.append("file", file);
    let res: Response;
    try {
      res = await fetch("/api/kyc/payout/document", { method: "POST", body: formData });
    } catch {
      setUploading(false);
      setServerErrors((er) => ({ ...er, addressProof: "Connexion impossible — réessayez le téléversement." }));
      return;
    }
    setUploading(false);
    if (res.ok) {
      const data = await res.json();
      setProofId(data.id);
      setProofName(file.name);
      clearServer("addressProof");
      setMsg({ text: "Justificatif téléversé.", ok: true });
      return;
    }
    const data = await res.json().catch(() => ({}));
    setServerErrors((er) => ({
      ...er,
      addressProof:
        data.error === "unsupported_file_type"
          ? "Formats acceptés : JPG, PNG, WEBP ou PDF."
          : data.error === "file_too_large"
            ? "Fichier trop volumineux — 5 Mo maximum."
            : "Échec du téléversement — réessayez.",
    }));
  }

  // Étape 1 → 2 : contrôle complet, focus sur le premier champ fautif, sinon récapitulatif.
  function goToReview(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setMsg(null);
    setTouched({ operator: true, number: true, holder: true, addressProof: true });
    const firstInvalid = FIELD_ORDER.find((f) => clientErrors[f] || serverErrors[f]);
    if (firstInvalid) {
      document.getElementById(FIELD_DOM_ID[firstInvalid])?.focus();
      return;
    }
    if (!state?.identityReady) {
      setMsg({
        text: "Complétez d'abord votre vérification d'identité : le dossier financier la référence, il ne la remplace pas.",
        ok: false,
        href: "/kyc",
      });
      return;
    }
    if (unchanged) {
      setMsg({ text: "Aucune modification : votre dossier enregistré est identique.", ok: false });
      return;
    }
    setCertified(false);
    setMode("review");
  }

  // Étape 2 → 3 : envoi effectif.
  async function confirmSubmit() {
    if (!certified || submitting) return;
    setSubmitting(true);
    setMsg(null);
    let res: Response;
    try {
      res = await fetch("/api/kyc/payout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ operator, number: number.trim(), holder: holder.trim(), addressProofDocId: proofId }),
      });
    } catch {
      setSubmitting(false);
      setMsg({ text: "Connexion impossible — votre dossier n'a pas été envoyé. Réessayez.", ok: false });
      return;
    }
    setSubmitting(false);
    if (res.ok) {
      const data = await res.json().catch(() => ({}));
      await load();
      setMsg(
        data.unchanged
          ? { text: "Aucune modification : votre dossier enregistré est identique.", ok: true }
          : { text: "Dossier envoyé. Un administrateur KYC va vérifier votre compte de versement.", ok: true },
      );
      if (!data.unchanged) setSubmittedPopup(true);
      return;
    }
    const data = await res.json().catch(() => ({}));
    setMode("edit");
    if (data.error === "invalid_payload" && Array.isArray(data.fields)) {
      const errs: PayoutFormErrors = {};
      for (const f of data.fields as PayoutFormField[]) {
        errs[f] =
          validatePayoutForm(values)[f] ??
          (f === "number" ? "Numéro refusé — vérifiez le format." : f === "holder" ? "Nom du titulaire refusé." : "Valeur refusée.");
      }
      setServerErrors(errs);
      const first = FIELD_ORDER.find((f) => errs[f]);
      if (first) setTimeout(() => document.getElementById(FIELD_DOM_ID[first])?.focus(), 0);
      setMsg({ text: "Certains champs ont été refusés. Corrigez-les puis renvoyez.", ok: false });
      return;
    }
    if (data.error === "address_proof_required") {
      setServerErrors((er) => ({ ...er, addressProof: "Justificatif introuvable — téléversez-le de nouveau." }));
      setProofId(null);
      return;
    }
    if (data.error === "identity_required") {
      setMsg({
        text: "Complétez d'abord votre vérification d'identité : le dossier financier la référence, il ne la remplace pas.",
        ok: false,
        href: "/kyc",
      });
      return;
    }
    setMsg({ text: "Échec de l'envoi du dossier. Réessayez dans un instant.", ok: false });
  }

  function startEditing() {
    setMsg(null);
    setTouched({});
    setServerErrors({});
    setMode("edit");
  }

  function cancelEditing() {
    if (state) applyState(state);
    setMsg(null);
  }

  const inputClass = (invalid: boolean) =>
    `w-full h-10 px-3 rounded-xl border text-[14px] focus:outline-none focus:ring-2 transition ${
      invalid
        ? "border-[#B42318] focus:ring-[#B42318]/20 focus:border-[#B42318]"
        : "border-zinc-200 focus:ring-[#4C1D95]/20 focus:border-[#4C1D95]"
    }`;

  const FieldError = ({ field }: { field: PayoutFormField }) => {
    const err = fieldError(field);
    return err ? (
      <p id={`${FIELD_DOM_ID[field]}-error`} role="alert" className="mt-1 text-[13px] text-[#B42318]">
        {err}
      </p>
    ) : null;
  };
  const describedBy = (f: PayoutFormField, hint?: string) =>
    [fieldError(f) ? `${FIELD_DOM_ID[f]}-error` : null, hint].filter(Boolean).join(" ") || undefined;

  if (loading) {
    return <div className="rounded-[20px] border border-gray-100 bg-white p-6 text-[14px] text-zinc-500">Chargement...</div>;
  }

  const status = state?.status ?? "non_renseigne";
  const verified = status === "verifie";
  // Étape courante du parcours (1-indexée) : saisie, vérification, instruction, décision.
  const step = mode === "edit" ? 1 : mode === "review" ? 2 : status === "en_attente" ? 3 : 4;
  const visibleErrorCount = FIELD_ORDER.filter((f) => fieldError(f)).length;

  const recap: { label: string; value: string }[] = [
    { label: "Opérateur", value: mobileMoneyOperatorLabel(operator) },
    { label: "Numéro Mobile Money", value: number.trim() },
    { label: "Titulaire du compte", value: holder.trim() },
    { label: "Justificatif de domicile", value: proofName ?? "Justificatif joint" },
  ];

  return (
    <div className="space-y-5">
      {submittedPopup && <SubmittedPopup onClose={() => setSubmittedPopup(false)} />}
      <div className="bg-white rounded-[20px] border border-gray-100 p-6">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-[15px] font-semibold text-[#191224]">Compte de versement</h2>
          <span className={`rounded-full px-3 py-1 text-[13px] font-semibold ${STATUS_CLASSES[status]}`}>
            {PAYOUT_STATUS_LABELS[status]}
          </span>
        </div>

        {/* Étapes du parcours */}
        <ol className="mt-4 grid grid-cols-4 gap-1.5" aria-label="Étapes de la vérification">
          {STEPS.map((label, i) => {
            const n = i + 1;
            const done = n < step || (n === 4 && step === 4);
            const current = n === step;
            return (
              <li key={label} aria-current={current ? "step" : undefined} className="min-w-0">
                <div className={`h-1 rounded-full ${done || current ? "bg-[#4C1D95]" : "bg-zinc-200"}`} />
                <div className={`mt-1 truncate text-[12px] ${current ? "font-semibold text-[#4C1D95]" : done ? "text-zinc-600" : "text-zinc-400"}`}>
                  {n}. {label}
                </div>
              </li>
            );
          })}
        </ol>

        {/* Identité : état seul, aucune ressaisie. */}
        <div className={`mt-4 rounded-xl px-4 py-3 text-[13px] ${state?.identityReady ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800"}`}>
          {state?.identityReady ? (
            <>✓ Votre vérification d&apos;identité est complète ({state.identityDocsCount}/{state.identityDocsExpected} pièces).</>
          ) : (
            <>
              Votre vérification d&apos;identité est incomplète ({state?.identityDocsCount ?? 0}/
              {state?.identityDocsExpected ?? 4} pièces).{" "}
              <Link href="/kyc" className="font-semibold underline">
                La compléter
              </Link>{" "}
              — elle est requise avant l&apos;envoi du dossier financier.
            </>
          )}
        </div>

        {status === "rejete" && mode === "edit" && (
          <p className="mt-3 rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-[13px] text-red-700">
            Votre dossier a été rejeté{state?.reviewedAt ? ` le ${formatDate(state.reviewedAt)}` : ""}.
            {state?.refusalReason ? <> Motif : {state.refusalReason}.</> : null} Corrigez les informations puis renvoyez-le.
          </p>
        )}

        {/* ── Étape 3/4 : lecture seule ─────────────────────────────────────────────── */}
        {mode === "view" && state && (
          <div className="mt-5 space-y-4">
            <p
              className={`rounded-xl border px-4 py-3 text-[13px] ${
                verified ? "bg-emerald-50 border-emerald-200 text-emerald-800" : "bg-amber-50 border-amber-200 text-amber-800"
              }`}
            >
              {verified ? (
                <>
                  Votre compte est vérifié{state.reviewedAt ? ` depuis le ${formatDate(state.reviewedAt)}` : ""} : les versements
                  peuvent y être adressés.
                </>
              ) : (
                <>
                  Demande transmise{state.submittedAt ? ` le ${formatDate(state.submittedAt)}` : ""}, en cours d&apos;instruction par un
                  administrateur KYC. Vous serez notifié de la décision.
                </>
              )}
            </p>
            <dl className="divide-y divide-zinc-100 rounded-xl border border-zinc-100">
              {recap.map((r) => (
                <div key={r.label} className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-2.5">
                  <dt className="text-[13px] text-zinc-500">{r.label}</dt>
                  <dd className="text-[14px] font-medium text-[#191224] break-all">{r.value}</dd>
                </div>
              ))}
            </dl>
            <div>
              <button
                type="button"
                onClick={startEditing}
                className="h-10 px-5 rounded-full border border-zinc-200 text-[14px] font-medium hover:bg-zinc-100 transition"
              >
                {verified ? "Modifier le compte" : "Modifier ma demande"}
              </button>
              <p className="mt-1.5 text-[12px] text-zinc-400">
                {verified
                  ? "Une modification renvoie le dossier en instruction : une validation portait sur un numéro précis, elle ne vaut pas pour le suivant."
                  : "Une modification remplace la demande en cours d'instruction."}
              </p>
            </div>
          </div>
        )}

        {/* ── Étape 1 : saisie ────────────────────────────────────────────────────────── */}
        {mode === "edit" && (
          <form onSubmit={goToReview} noValidate className="mt-5 space-y-4">
            {visibleErrorCount > 0 && (
              <p role="alert" className="rounded-xl bg-red-50 border border-red-200 px-4 py-2.5 text-[13px] text-red-700">
                {visibleErrorCount === 1 ? "1 champ à corriger." : `${visibleErrorCount} champs à corriger.`}
              </p>
            )}

            <div>
              <label htmlFor="operator" className="block text-[14px] font-medium text-zinc-700 mb-1.5">
                Opérateur <span className="text-[#B42318]">*</span>
              </label>
              <select
                id="operator"
                value={operator}
                onChange={(e) => {
                  setOperator(e.target.value);
                  clearServer("operator");
                  touch("operator");
                }}
                onBlur={() => touch("operator")}
                className={inputClass(!!fieldError("operator"))}
                aria-required="true"
                aria-invalid={!!fieldError("operator")}
                aria-describedby={describedBy("operator")}
              >
                <option value="">Sélectionner un opérateur</option>
                {MOBILE_MONEY_OPERATORS.map((op) => (
                  <option key={op.value} value={op.value}>
                    {op.label}
                  </option>
                ))}
              </select>
              <FieldError field="operator" />
            </div>

            <div>
              <label htmlFor="number" className="block text-[14px] font-medium text-zinc-700 mb-1.5">
                Numéro Mobile Money <span className="text-[#B42318]">*</span>
              </label>
              <input
                id="number"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                value={number}
                onChange={(e) => {
                  setNumber(e.target.value);
                  clearServer("number");
                }}
                onBlur={() => touch("number")}
                className={inputClass(!!fieldError("number"))}
                placeholder="+229 01 96 12 34 56"
                maxLength={25}
                aria-required="true"
                aria-invalid={!!fieldError("number")}
                aria-describedby={describedBy("number")}
              />
              <FieldError field="number" />
            </div>

            <div>
              <label htmlFor="holder" className="block text-[14px] font-medium text-zinc-700 mb-1.5">
                Titulaire du compte <span className="text-[#B42318]">*</span>
              </label>
              <input
                id="holder"
                autoComplete="name"
                value={holder}
                onChange={(e) => {
                  setHolder(e.target.value);
                  clearServer("holder");
                }}
                onBlur={() => touch("holder")}
                className={inputClass(!!fieldError("holder"))}
                placeholder="Tel qu'inscrit auprès de l'opérateur"
                maxLength={PAYOUT_HOLDER_MAX}
                aria-required="true"
                aria-invalid={!!fieldError("holder")}
                aria-describedby={describedBy("holder", "holder-hint")}
              />
              <FieldError field="holder" />
              <p id="holder-hint" className="mt-1 text-[12px] text-zinc-400">
                Indiquez le nom exact du titulaire : s&apos;il diffère de votre pièce d&apos;identité, l&apos;administrateur
                KYC le verra lors de l&apos;instruction.
              </p>
            </div>

            <div>
              <span className="block text-[14px] font-medium text-zinc-700 mb-1.5">
                Justificatif de domicile <span className="text-[#B42318]">*</span>
              </span>
              <input
                ref={fileRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,application/pdf"
                className="hidden"
                onChange={uploadProof}
              />
              <div className="flex flex-wrap items-center gap-2">
                <button
                  id="address-proof-button"
                  type="button"
                  disabled={uploading}
                  onClick={() => fileRef.current?.click()}
                  aria-describedby={describedBy("addressProof", "address-proof-hint")}
                  className={`h-10 px-5 rounded-full border text-[14px] font-medium hover:bg-zinc-100 transition disabled:opacity-50 ${
                    fieldError("addressProof") ? "border-[#B42318]" : "border-zinc-200"
                  }`}
                >
                  {uploading ? "Envoi..." : proofId ? "Remplacer le justificatif" : "Téléverser un justificatif"}
                </button>
                {proofId && <span className="text-[13px] text-emerald-700 break-all">✓ {proofName ?? "Justificatif joint"}</span>}
              </div>
              <p id="address-proof-hint" className="mt-1 text-[12px] text-zinc-400">
                Facture d&apos;eau ou d&apos;électricité, attestation de résidence… JPG, PNG, WEBP ou PDF, 5 Mo maximum.
              </p>
              <FieldError field="addressProof" />
            </div>

            <div className="flex flex-wrap gap-2.5 pt-1">
              <button
                type="submit"
                disabled={uploading}
                className="h-10 px-5 rounded-full bg-[#4C1D95] text-white text-[14px] font-semibold hover:bg-[#3B1578] transition disabled:opacity-50"
              >
                {verified ? "Soumettre la modification" : "Vérifier mon compte"}
              </button>
              {hasAccount && (
                <button
                  type="button"
                  onClick={cancelEditing}
                  className="h-10 px-5 rounded-full border border-zinc-200 text-[14px] font-medium hover:bg-zinc-100 transition"
                >
                  Annuler
                </button>
              )}
            </div>
          </form>
        )}

        {/* ── Étape 2 : récapitulatif et confirmation ───────────────────────────────── */}
        {mode === "review" && (
          <div className="mt-5 space-y-4">
            <div>
              <h3 className="text-[14px] font-semibold text-[#191224]">Vérifiez vos informations avant l&apos;envoi</h3>
              <p className="mt-0.5 text-[13px] text-zinc-500">
                Les versements seront adressés à ce compte une fois le dossier validé par un administrateur KYC.
              </p>
            </div>
            <dl className="divide-y divide-zinc-100 rounded-xl border border-zinc-100">
              {recap.map((r) => (
                <div key={r.label} className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-2.5">
                  <dt className="text-[13px] text-zinc-500">{r.label}</dt>
                  <dd className="text-[14px] font-medium text-[#191224] break-all">{r.value}</dd>
                </div>
              ))}
            </dl>
            {verified && (
              <p className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 text-[13px] text-amber-800">
                Votre compte actuel est vérifié. En confirmant, le dossier repasse en instruction et aucun versement ne
                pourra être adressé tant que le nouveau compte n&apos;est pas validé.
              </p>
            )}
            <label className="flex items-start gap-2 cursor-pointer">
              <input
                id="payout-certify"
                type="checkbox"
                checked={certified}
                onChange={(e) => setCertified(e.target.checked)}
                className="mt-0.5 w-4 h-4 rounded border-gray-300 text-[#4C1D95] focus:ring-[#4C1D95]"
              />
              <span className="text-[13px] text-zinc-600 leading-[16px]">
                Je certifie l&apos;exactitude de ces informations et que ce compte peut recevoir mes versements.
              </span>
            </label>
            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={confirmSubmit}
                disabled={!certified || submitting}
                title={!certified ? "Cochez la certification pour confirmer l'envoi" : undefined}
                className="h-10 px-5 rounded-full bg-[#4C1D95] text-white text-[14px] font-semibold hover:bg-[#3B1578] transition disabled:opacity-50"
              >
                {submitting ? "Envoi..." : "Confirmer l'envoi"}
              </button>
              <button
                type="button"
                onClick={() => setMode("edit")}
                disabled={submitting}
                className="h-10 px-5 rounded-full border border-zinc-200 text-[14px] font-medium hover:bg-zinc-100 transition disabled:opacity-50"
              >
                Modifier
              </button>
            </div>
            {!certified && <p className="text-[12px] text-zinc-400">Cochez la certification pour confirmer l&apos;envoi.</p>}
          </div>
        )}

        {msg && (
          <p
            role={msg.ok ? "status" : "alert"}
            className={`mt-3 rounded-xl px-4 py-3 text-[13px] ${msg.ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`}
          >
            {msg.text}
            {msg.href && (
              <>
                {" "}
                <Link href={msg.href} className="font-semibold underline">
                  Compléter mon identité
                </Link>
              </>
            )}
          </p>
        )}
      </div>

      <div className="bg-white rounded-[20px] border border-gray-100 p-6">
        <h2 className="text-[15px] font-semibold text-[#191224]">Pourquoi ces informations</h2>
        <p className="mt-2 text-[14px] text-zinc-600">
          Les paiements passent par Mobile Money — MTN, Moov ou Celtiis. La plateforme ne demande pas d&apos;IBAN : les
          versements sont adressés à l&apos;opérateur, et le compte doit être contrôlé avant le premier paiement.
        </p>
      </div>
    </div>
  );
}

/**
 * Pop-up de validation affichée après la soumission du formulaire de vérification financière
 * (2026-12-14). Le dossier est reçu et passe en instruction : l'utilisateur sait qu'il n'a plus
 * rien à faire et quand il sera prévenu. Retour vers la page d'origine (`?returnTo=`) s'il y en a une.
 */
function SubmittedPopup({ onClose }: { onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const [returnTo, setReturnTo] = useState<string | null>(null);
  useEffect(() => {
    closeRef.current?.focus();
    const r = new URLSearchParams(window.location.search).get("returnTo");
    // Chemin interne uniquement (même règle que safeCallbackUrl côté serveur).
    if (r && r.startsWith("/") && !r.startsWith("//")) setReturnTo(r);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="kyc-financier-ok-title"
        className="w-full max-w-[420px] rounded-[20px] bg-white p-6 text-center shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-[24px] text-emerald-600" aria-hidden>
          ✓
        </div>
        <h2 id="kyc-financier-ok-title" className="mt-3 text-[17px] font-bold text-[#191224]">
          Dossier envoyé avec succès
        </h2>
        <p className="mt-2 text-[14px] leading-relaxed text-zinc-600">
          Votre vérification financière a bien été soumise. Un administrateur va contrôler votre compte de versement
          Mobile Money ; vous serez notifié dès qu&apos;il sera validé.
        </p>
        <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:justify-center">
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className="h-10 rounded-full bg-[#4C1D95] px-5 text-[14px] font-semibold text-white hover:bg-[#3B1578]"
          >
            Compris
          </button>
          {returnTo && (
            <Link
              href={returnTo}
              className="inline-flex h-10 items-center justify-center rounded-full border border-zinc-200 px-5 text-[14px] font-semibold text-[#191224] hover:bg-zinc-50"
              style={{ textDecoration: "none" }}
            >
              Revenir à la page précédente
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
