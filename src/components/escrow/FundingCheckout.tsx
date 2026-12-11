"use client";

// Écran de paiement du financement (2026-11-24) — page /missions/[id]/escrow, côté client.
//
// Parcours : contre-signature du contrat → cette page → montant dû (prérempli, VERROUILLÉ),
// choix du moyen de paiement (carte bancaire ou Mobile Money) → « Payer » → fonds sous séquestre.
//
// Le montant n'est jamais saisi librement : le serveur ne séquestre que le prix du contrat
// (src/lib/escrow.ts::requestContractHold) ou le montant d'un jalon (…/jalons/[id]/hold). Le
// client choisit seulement QUOI financer (le contrat entier, ou un jalon en attente).
//
// Données de paiement : elles ne quittent JAMAIS le navigateur. Aucune route de la plateforme
// ne reçoit de numéro de carte ni de numéro Mobile Money — Flexwork ne détient ni les fonds ni
// les moyens de paiement. En développement (PSP virtuelle), le formulaire est vérifié
// localement puis l'autorisation passe par /api/psp-virtual/operate, qui confirme le HOLD par
// le chemin webhook signé habituel. En production, la saisie se fait chez le PSP agréé.

//
// Payeur vérifié (2026-12-11) : le numéro Mobile Money n'est plus saisi — c'est celui du compte,
// affiché verrouillé. Tant que l'identité (KYC) ou ce numéro n'est pas vérifié, le formulaire le
// dit dès l'ouverture et le paiement est bloqué (le serveur refuse aussi : fundingBlockFor,
// src/lib/kyc-policy.ts). Le numéro se vérifie ici même, par code SMS.

import { useMemo, useState } from "react";
import { BadgeCheck, CreditCard, Lock, ShieldCheck, Smartphone } from "lucide-react";
import { releasableBeforeRetention, retentionAmount } from "@/lib/jalons";
import { notifyEscrowChanged } from "@/lib/escrow-events";
import { PayerVerificationNotice, formatTel, isPayerReady, usePayer } from "@/components/escrow/PayerVerification";

export type CheckoutJalon = { id: string; ordre: number; titre: string; montant: number; status: string };

type Method = "mobile_money" | "card";
const OPERATORS = ["MTN MoMo", "Moov Money", "Celtiis Cash"] as const;

// Même règle que src/lib/psp-virtual.ts::isVirtualPspEnabled (NODE_ENV est inliné côté client).
const SANDBOX = process.env.NODE_ENV !== "production" && (process.env.NEXT_PUBLIC_APP_ENV ?? "development") !== "production";

const NETWORK_ERROR =
  "Connexion interrompue : vérifiez votre réseau, puis réessayez. Si la demande était déjà partie, elle ne sera pas débitée une seconde fois.";

function holdError(code: string | undefined, message?: string): string {
  switch (code) {
    case "kyc_not_verified":
    case "phone_not_verified":
      return message ?? "Votre compte doit être vérifié avant tout paiement sous séquestre.";
    case "hold_already_requested":
      return "Un paiement est déjà en cours d'autorisation : il ne sera pas débité une seconde fois.";
    case "psp_not_enabled":
      return "Le montage PSP n'est pas encore activé pour cette zone (prérequis juridique en cours de validation).";
    case "effective_insurance_required":
      return "Une assurance effective est requise avant de démarrer cette mission à risque élevé.";
    case "site_manager_required":
      return "Désignez d'abord le responsable chantier (vérification OPR) : le séquestre ne peut pas être financé sans lui.";
    case "contract_not_signed":
      return "Le contrat doit être signé par les deux parties avant le financement.";
    case "funding_deadline_expired":
      return "Le délai de financement est dépassé : la sélection a été annulée. Aucun montant n'a été débité.";
    case "mission_closed":
      return "Cette mission n'est plus finançable (annulée ou close). Aucun montant n'a été débité.";
    case "operation_not_pending":
      return "Ce paiement a déjà été traité.";
    default:
      return "Le paiement n'a pas abouti. Aucun montant n'a été débité ; vous pouvez réessayer.";
  }
}

const digits = (v: string) => v.replace(/\D/g, "");

function luhn(num: string): boolean {
  let sum = 0;
  for (let i = 0; i < num.length; i++) {
    let d = Number(num[num.length - 1 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return num.length >= 13 && num.length <= 19 && sum % 10 === 0;
}

function expiryValid(v: string): boolean {
  const m = /^(\d{2})\s*\/\s*(\d{2})$/.exec(v.trim());
  if (!m) return false;
  const month = Number(m[1]);
  const year = 2000 + Number(m[2]);
  if (month < 1 || month > 12) return false;
  const now = new Date();
  return year > now.getFullYear() || (year === now.getFullYear() && month >= now.getMonth() + 1);
}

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

export function FundingCheckout({
  missionId,
  titre,
  currency,
  contractTotal,
  jalons,
  pendingHoldReference,
  retentionRate,
  onSplit,
  onFunded,
}: {
  missionId: string;
  titre: string;
  currency: string;
  contractTotal: number;
  /** Jalons EN ATTENTE de financement — vide pour un contrat sans jalon (financement global). */
  jalons: CheckoutJalon[];
  /** HOLD global déjà créé à la contre-signature et en attente d'autorisation (PSP virtuelle). */
  pendingHoldReference: string | null;
  retentionRate: number;
  onSplit?: (jalonId: string) => void;
  onFunded: (result: { amount: number; confirmed: boolean }) => void;
}) {
  const perJalon = jalons.length > 0;
  const [scope, setScope] = useState<string>(perJalon ? jalons[0].id : "whole");
  const [method, setMethod] = useState<Method>("mobile_money");
  const [operator, setOperator] = useState<(typeof OPERATORS)[number]>(OPERATORS[0]);
  const [cardNumber, setCardNumber] = useState("");
  const [cardExpiry, setCardExpiry] = useState("");
  const [cardCvc, setCardCvc] = useState("");
  const [cardHolder, setCardHolder] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Payeur : numéro du compte et états de vérification (identité, téléphone).
  const { payer, reload: loadPayer } = usePayer();
  const payerReady = isPayerReady(payer);

  const selectedJalon = perJalon ? jalons.find((j) => j.id === scope) ?? jalons[0] : null;
  const amount = selectedJalon ? selectedJalon.montant : contractTotal;
  const money = (n: number) => `${n.toLocaleString("fr-FR")} ${currency === "XOF" ? "FCFA" : currency}`;

  const formError = useMemo(() => {
    if (!payerReady) return "Votre compte doit être vérifié avant le paiement.";
    if (!SANDBOX) return null; // saisie chez le PSP agréé
    if (method === "mobile_money") return null; // numéro du compte, vérifié
    if (!cardHolder.trim()) return "Saisissez le nom du titulaire de la carte.";
    if (!luhn(digits(cardNumber))) return "Numéro de carte invalide.";
    if (!expiryValid(cardExpiry)) return "Date d'expiration invalide (MM/AA).";
    if (!/^\d{3,4}$/.test(cardCvc)) return "Cryptogramme invalide (3 ou 4 chiffres).";
    return null;
  }, [payerReady, method, cardHolder, cardNumber, cardExpiry, cardCvc]);

  async function pay(e: React.FormEvent) {
    e.preventDefault();
    if (formError) {
      setError(formError);
      return;
    }
    setError(null);
    setBusy(true);
    try {
      // 1. Instruction HOLD — sauf si celle de la contre-signature attend déjà son autorisation.
      let reference: string | null = !selectedJalon ? pendingHoldReference : null;
      let status: string | null = null;
      if (!reference) {
        let res = await post(selectedJalon ? `/api/missions/${missionId}/jalons/${selectedJalon.id}/hold` : `/api/missions/${missionId}/escrow/hold`);
        // Contrat à jalons financé en une fois (`upfront`) : le serveur exige le HOLD global.
        if (res && res.status === 409 && selectedJalon) {
          const data = await res.clone().json().catch(() => ({}));
          if (data.error === "use_contract_hold") res = await post(`/api/missions/${missionId}/escrow/hold`);
        }
        if (!res) return setError(NETWORK_ERROR);
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          // Vérification retirée entre-temps (autre onglet, décision admin) : l'écran se recale.
          if (data.error === "kyc_not_verified" || data.error === "phone_not_verified") loadPayer();
          return setError(holdError(data.error, data.message));
        }
        reference = data.pspRedirect?.reference ?? null;
        status = data.status ?? null;
      }

      // 2. Autorisation du paiement. PSP virtuelle : confirmée ici (webhook signé derrière).
      //    Production : le PSP agréé confirme par webhook — le financement est alors « en cours ».
      if (reference && SANDBOX) {
        const res = await post("/api/psp-virtual/operate", { action: "authorize", pspReference: reference });
        if (!res) return setError(NETWORK_ERROR);
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          return setError(holdError(data.error));
        }
        status = "confirmed";
      }
      // Le compte du séquestre (EscrowAccountPanel) charge ses propres chiffres : sans ce signal,
      // il affichait « Non financé — 0 » juste après un financement confirmé, jusqu'au
      // rechargement de la page.
      notifyEscrowChanged();
      onFunded({ amount, confirmed: status === "confirmed" });
    } finally {
      setBusy(false);
    }
  }

  const input =
    "w-full h-11 rounded-xl border border-[#E7E2F0] bg-white px-3.5 text-[14px] text-[#191224] placeholder:text-[#9A93A8] focus:outline-none focus:border-[#4C1D95] focus:ring-2 focus:ring-[#4C1D95]/15";
  const label = "block text-[12px] font-semibold text-[#4A4258] mb-1.5";

  return (
    <form onSubmit={pay} className="bg-white border border-[#E7E2F0] rounded-2xl overflow-hidden" noValidate>
      <div className="px-5 py-4 border-b border-[#EFEAF8] flex items-center justify-between gap-3">
        <div>
          <h2 className="font-display font-bold text-[17px] text-[#191224]">Financer la mission</h2>
          <p className="text-[12.5px] text-[#6B6478] mt-0.5 truncate">{titre}</p>
        </div>
        <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-[#047857]">
          <Lock className="w-3.5 h-3.5" aria-hidden /> Paiement sécurisé
        </span>
      </div>

      <div className="p-5 space-y-5">
        {/* Ce qui est financé — jalons en attente, ou le contrat entier. */}
        {perJalon && (
          <fieldset>
            <legend className={label}>Jalon à financer</legend>
            <div className="space-y-2">
              {jalons.map((j) => {
                const active = j.id === scope;
                return (
                  <div
                    key={j.id}
                    className={`flex items-center gap-3 rounded-xl border px-3.5 py-3 transition-colors ${
                      active ? "border-[#4C1D95] bg-[#F7F3FF]" : "border-[#E7E2F0] bg-white hover:border-[#4C1D95]/40"
                    }`}
                  >
                    <label className="flex flex-1 min-w-0 items-center gap-3 cursor-pointer">
                      <input type="radio" name="scope" value={j.id} checked={active} onChange={() => setScope(j.id)} className="accent-[#4C1D95]" />
                      <span className="min-w-0 flex-1">
                        <span className="block text-[13.5px] font-semibold text-[#191224] truncate">
                          #{j.ordre} — {j.titre}
                        </span>
                        {retentionAmount(j.montant, retentionRate) > 0 && (
                          <span className="block text-[11px] text-[#92400E]">
                            {releasableBeforeRetention(j.montant, retentionRate).toLocaleString("fr-FR")} libérés à la validation,{" "}
                            {retentionAmount(j.montant, retentionRate).toLocaleString("fr-FR")} retenus en garantie
                          </span>
                        )}
                      </span>
                      <span className="shrink-0 text-[13.5px] font-bold text-[#047857]">{money(j.montant)}</span>
                    </label>
                    {onSplit && (
                      <button type="button" onClick={() => onSplit(j.id)} className="shrink-0 text-[12px] font-semibold text-[#4C1D95] hover:underline">
                        Scinder
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </fieldset>
        )}

        {/* Montant — prérempli et verrouillé : c'est le montant dû au contrat (ou au jalon). */}
        <div>
          <label htmlFor="funding-amount" className={label}>Montant à financer</label>
          <div className="relative">
            <input
              id="funding-amount"
              readOnly
              aria-readonly="true"
              value={amount.toLocaleString("fr-FR")}
              className={`${input} pr-24 bg-[#F6F5FA] font-bold text-[18px] text-[#047857] cursor-default`}
            />
            <span className="absolute right-3.5 top-1/2 -translate-y-1/2 inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#6B6478]">
              {currency === "XOF" ? "FCFA" : currency} <Lock className="w-3.5 h-3.5" aria-hidden />
            </span>
          </div>
          <p className="mt-1.5 text-[11.5px] text-[#6B6478]">
            {selectedJalon ? "Montant du jalon fixé au contrat." : "Prix fixé au contrat signé par les deux parties."}
          </p>
        </div>

        {/* Vérification du payeur — affichée d'emblée et bloquante (le serveur refuse aussi). */}
        <PayerVerificationNotice payer={payer} onChange={() => { setError(null); loadPayer(); }} />

        {/* Moyen de paiement */}
        <fieldset>
          <legend className={label}>Moyen de paiement</legend>
          <div className="grid grid-cols-2 gap-2" role="radiogroup">
            {([
              { id: "mobile_money", label: "Mobile Money", Icon: Smartphone },
              { id: "card", label: "Carte bancaire", Icon: CreditCard },
            ] as const).map(({ id, label: l, Icon }) => {
              const active = method === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => { setMethod(id); setError(null); }}
                  className={`flex items-center justify-center gap-2 h-12 rounded-xl border text-[13.5px] font-bold transition-colors ${
                    active ? "border-[#4C1D95] bg-[#F7F3FF] text-[#4C1D95]" : "border-[#E7E2F0] bg-white text-[#4A4258] hover:border-[#4C1D95]/40"
                  }`}
                >
                  <Icon className="w-4 h-4" aria-hidden /> {l}
                </button>
              );
            })}
          </div>
        </fieldset>

        {!SANDBOX ? (
          <p className="rounded-xl bg-[#F6F5FA] border border-[#E7E2F0] px-3.5 py-3 text-[12.5px] text-[#4A4258]">
            {method === "card"
              ? "Vos informations de carte sont saisies chez notre prestataire de paiement agréé — jamais sur Flexwork."
              : `Vous confirmerez le débit sur votre téléphone${payer ? ` (${formatTel(payer.tel)})` : ""}, auprès de votre opérateur Mobile Money.`}
          </p>
        ) : method === "mobile_money" ? (
          <div className="grid sm:grid-cols-[180px_1fr] gap-3">
            <div>
              <label htmlFor="mm-operator" className={label}>Opérateur</label>
              <select id="mm-operator" value={operator} onChange={(e) => setOperator(e.target.value as typeof operator)} className={input}>
                {OPERATORS.map((o) => <option key={o}>{o}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="mm-phone" className={label}>Numéro Mobile Money</label>
              {/* Numéro du compte, jamais saisi : c'est lui qui recevra la demande de validation. */}
              <div className="relative">
                <input
                  id="mm-phone"
                  type="tel"
                  readOnly
                  aria-readonly="true"
                  value={payer ? formatTel(payer.tel) : ""}
                  placeholder="Chargement…"
                  className={`${input} pr-28 bg-[#F6F5FA] font-semibold cursor-default`}
                />
                {payer?.telVerified && (
                  <span className="absolute right-3.5 top-1/2 -translate-y-1/2 inline-flex items-center gap-1 text-[13px] font-semibold text-[#047857]">
                    <BadgeCheck className="w-4 h-4" aria-hidden /> Vérifié
                  </span>
                )}
              </div>
              <p className="mt-1.5 text-[13px] text-[#6B6478]">La demande de validation du paiement sera envoyée à ce numéro.</p>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div>
              <label htmlFor="card-holder" className={label}>Titulaire de la carte</label>
              <input id="card-holder" autoComplete="cc-name" placeholder="Nom tel qu'indiqué sur la carte" value={cardHolder} onChange={(e) => setCardHolder(e.target.value)} className={input} />
            </div>
            <div>
              <label htmlFor="card-number" className={label}>Numéro de carte</label>
              <input
                id="card-number"
                inputMode="numeric"
                autoComplete="cc-number"
                placeholder="4242 4242 4242 4242"
                value={cardNumber}
                onChange={(e) => setCardNumber(digits(e.target.value).slice(0, 19).replace(/(\d{4})(?=\d)/g, "$1 "))}
                className={`${input} font-mono tracking-wide`}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="card-expiry" className={label}>Expiration</label>
                <input
                  id="card-expiry"
                  inputMode="numeric"
                  autoComplete="cc-exp"
                  placeholder="MM/AA"
                  value={cardExpiry}
                  onChange={(e) => {
                    const d = digits(e.target.value).slice(0, 4);
                    setCardExpiry(d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d);
                  }}
                  className={input}
                />
              </div>
              <div>
                <label htmlFor="card-cvc" className={label}>Cryptogramme</label>
                <input id="card-cvc" inputMode="numeric" autoComplete="cc-csc" placeholder="123" value={cardCvc} onChange={(e) => setCardCvc(digits(e.target.value).slice(0, 4))} className={input} />
              </div>
            </div>
          </div>
        )}

        {SANDBOX && (
          <p className="text-[11px] text-[#9A93A8]">
            Environnement de test : aucun débit réel. Les informations saisies restent dans votre navigateur et ne sont envoyées à aucun serveur.
          </p>
        )}

        {error && (
          <div role="alert" className="rounded-xl border border-[#FECACA] bg-[#FEECEB] px-3.5 py-3 text-[13px] text-[#B42318]">
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={busy || !payerReady}
          title={!payerReady && payer !== undefined ? "Vérifiez votre compte pour pouvoir payer." : undefined}
          className="w-full h-12 rounded-full bg-[#047857] text-white text-[15px] font-bold hover:bg-[#065F46] transition-colors disabled:opacity-60 disabled:cursor-not-allowed inline-flex items-center justify-center gap-2"
        >
          <ShieldCheck className="w-4 h-4" aria-hidden />
          {busy ? "Paiement en cours…" : payerReady || payer === undefined ? `Payer ${money(amount)}` : "Paiement bloqué — compte à vérifier"}
        </button>
        <p className="text-center text-[11.5px] text-[#6B6478]">
          Les fonds sont séquestrés chez notre prestataire de paiement agréé et libérés au prestataire uniquement à la validation
          {perJalon ? " de chaque jalon" : " du livrable"}. Flexwork n&apos;est pas bénéficiaire de ce paiement.
        </p>
      </div>
    </form>
  );
}
