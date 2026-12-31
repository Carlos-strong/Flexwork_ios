"use client";

// Vérification du payeur avant tout financement du séquestre (2026-12-11) : identité (KYC) et
// numéro de téléphone du compte. Partagée par le formulaire de financement (FundingCheckout) et
// la recharge du séquestre (EscrowAccountPanel) — mêmes règles que le serveur
// (src/lib/kyc-policy.ts::fundingBlockFor). Le numéro se vérifie sur place, par code SMS
// (POST /api/profile/phone-verification puis …/confirm).

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ShieldAlert } from "lucide-react";

export type Payer = { tel: string; telVerified: boolean; kycStatus: string | null; isDemo?: boolean };

/** +22996158616 → +229 96 15 86 16 (lecture du numéro affiché, rien de plus). */
export function formatTel(tel: string): string {
  const m = /^(\+\d{3})(\d+)$/.exec(tel);
  return m ? `${m[1]} ${m[2].replace(/(\d{2})(?=\d)/g, "$1 ")}` : tel;
}

/** Le payeur peut-il financer ? Identité vérifiée ET numéro vérifié. */
export function isPayerReady(payer: Payer | null | undefined): boolean {
  return !!payer && payer.kycStatus === "verifie" && payer.telVerified;
}

/** Charge le payeur. `undefined` = chargement, `null` = échec. */
export function usePayer() {
  const [payer, setPayer] = useState<Payer | null | undefined>(undefined);
  const reload = useCallback(async () => {
    try {
      const res = await fetch("/api/profile/phone-verification", { cache: "no-store" });
      setPayer(res.ok ? await res.json() : null);
    } catch {
      setPayer(null);
    }
  }, []);
  useEffect(() => {
    reload();
  }, [reload]);
  return { payer, reload };
}

const NETWORK_ERROR = "Connexion interrompue : vérifiez votre réseau, puis réessayez.";
const OTP_ERRORS: Record<string, string> = {
  invalid_code: "Code incorrect.",
  expired: "Ce code a expiré : demandez-en un nouveau.",
  too_many_attempts: "Trop de tentatives : demandez un nouveau code.",
  no_pending_otp: "Aucun code en cours : demandez-en un.",
  too_many_requests: "Trop de demandes de code : réessayez dans quelques minutes.",
  otp_send_failed: "L'envoi du SMS a échoué : réessayez.",
};

async function post(url: string, body?: unknown): Promise<Response | null> {
  try {
    return await fetch(url, {
      method: "POST",
      ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
    });
  } catch {
    return null;
  }
}

/**
 * Bandeau bloquant : rien quand le payeur est en règle ; sinon dit ce qui manque et permet de
 * le régler (lien vers /kyc, ou vérification du numéro par SMS sur place). Peut être placé dans
 * un <form> : aucun bouton n'y est de type submit, et Entrée dans le champ code ne soumet pas.
 */
export function PayerVerificationNotice({ payer, onChange }: { payer: Payer | null | undefined; onChange: () => void }) {
  const [codeSent, setCodeSent] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function sendCode() {
    setBusy(true);
    setError(null);
    const res = await post("/api/profile/phone-verification");
    setBusy(false);
    if (!res) return setError(NETWORK_ERROR);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return setError(OTP_ERRORS[data.error] ?? "L'envoi du code a échoué : réessayez.");
    if (data.alreadyVerified) return onChange();
    setCodeSent(true);
    setCode("");
  }

  async function confirmCode() {
    if (!/^\d{6}$/.test(code)) return setError("Saisissez les 6 chiffres reçus par SMS.");
    setBusy(true);
    setError(null);
    const res = await post("/api/profile/phone-verification/confirm", { code });
    setBusy(false);
    if (!res) return setError(NETWORK_ERROR);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return setError(OTP_ERRORS[data.error] ?? "La vérification a échoué : réessayez.");
    setCodeSent(false);
    onChange();
  }

  if (payer === undefined) return <p className="text-[14px] text-[#9A93A8]">Vérification de votre compte…</p>;
  if (payer === null) {
    return (
      <div role="alert" className="rounded-xl border border-[#FECACA] bg-[#FEECEB] px-3.5 py-3 text-[14px] text-[#B42318]">
        Impossible de vérifier votre compte.{" "}
        <button type="button" onClick={onChange} className="font-semibold underline">Réessayer</button>
      </div>
    );
  }
  if (isPayerReady(payer)) return null;

  const box = "rounded-xl border border-[#FDE68A] bg-[#FFF6E3] px-3.5 py-3 text-[14px] text-[#92400E] flex gap-2.5";
  const btn = "inline-flex h-10 items-center rounded-full bg-[#4C1D95] px-4 text-[14px] font-bold text-white hover:bg-[#3B1578] disabled:opacity-60";

  if (payer.kycStatus !== "verifie") {
    return (
      <div role="alert" className={box}>
        <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5" aria-hidden />
        <div>
          <p className="font-bold">Financement bloqué : identité non vérifiée</p>
          <p className="mt-0.5">
            {payer.kycStatus === "rejete"
              ? "Votre précédente vérification d'identité a été refusée. Renvoyez vos justificatifs pour pouvoir payer."
              : payer.kycStatus === "en_attente"
                ? "Votre vérification d'identité est en cours d'examen. Vous pourrez payer dès qu'elle sera validée."
                : "Votre identité doit être vérifiée avant tout paiement sous séquestre."}
          </p>
          <Link href="/kyc" className="mt-2 inline-flex font-semibold text-[#4C1D95] hover:underline">Vérifier mon identité →</Link>
        </div>
      </div>
    );
  }

  return (
    <div role="alert" className={box}>
      <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="font-bold">Financement bloqué : numéro de téléphone non vérifié</p>
        <p className="mt-0.5">
          Le paiement sera validé sur le <strong>{formatTel(payer.tel)}</strong>. Confirmez que ce numéro est bien le vôtre en saisissant
          le code reçu par SMS.
        </p>
        {!codeSent ? (
          <button type="button" onClick={sendCode} disabled={busy} className={`mt-2.5 ${btn}`}>
            {busy ? "Envoi…" : "Recevoir un code par SMS"}
          </button>
        ) : (
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <label htmlFor="tel-otp" className="sr-only">Code reçu par SMS</label>
            <input
              id="tel-otp"
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="Code à 6 chiffres"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault(); // ne pas soumettre le formulaire de paiement englobant
                  confirmCode();
                }
              }}
              className="w-[170px] h-10 rounded-xl border border-[#E7E2F0] bg-white px-3.5 font-mono tracking-[0.3em] text-[14px] text-[#191224] focus:outline-none focus:border-[#4C1D95] focus:ring-2 focus:ring-[#4C1D95]/15"
            />
            <button type="button" onClick={confirmCode} disabled={busy} className={btn}>
              {busy ? "Vérification…" : "Vérifier"}
            </button>
            <button type="button" onClick={sendCode} disabled={busy} className="text-[13px] font-semibold text-[#4C1D95] hover:underline disabled:opacity-60">
              Renvoyer le code
            </button>
          </div>
        )}
        {error && <p className="mt-2 text-[13px] font-semibold text-[#B42318]">{error}</p>}
      </div>
    </div>
  );
}
