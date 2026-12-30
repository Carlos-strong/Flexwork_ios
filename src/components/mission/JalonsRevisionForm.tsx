"use client";

// Révision d'une offre par jalons (2026-12-29) — remplace, le temps de la révision, la grille en
// lecture seule de l'offre : mêmes jalons, modifiables sur place, avec l'ancienne valeur en regard.
// Le modèle de paiement et le délai du round précédent sont conservés sauf changement explicite.
import { useState } from "react";
import type { DevisData } from "@/lib/devis";
import { getFinancingMode } from "@/lib/financing-modes";
import { overBudgetMessage } from "@/lib/fixed-budget";
import { hasRowChanges, jalonsOf, offerTotals, previousRates, revisionRowsOf, type OfferRow } from "@/lib/offer-lines";
import { OfferLinesEditor, PaymentVariantChoice, offerError, offerModeKey } from "@/components/mission/JalonsEditor";
import { PaymentModelBadge } from "@/components/financing/payment-model-picker";

const INPUT =
  "h-10 w-full rounded-lg border border-[#E7E2F0] bg-white px-3 text-[14px] focus:outline-none focus:ring-2 focus:ring-[#4C1D95]/20 focus:border-[#4C1D95]";

export function JalonsRevisionForm({
  missionId,
  devis,
  montant: previousTotal,
  delaiPropose,
  round,
  imposedModeKey,
  currency,
  cap,
  onSubmitted,
}: {
  missionId: string;
  /** Offre du round précédent. */
  devis: DevisData | null;
  montant: number;
  delaiPropose: number | null;
  round: number;
  imposedModeKey: string | null;
  currency: string;
  /** Plafond du prix (budget publié), null si aucun. */
  cap: number | null;
  onSubmitted?: () => void;
}) {
  const previousKey = devis?.financingModeKey ?? null;
  const [rows, setRows] = useState<OfferRow[]>(() => revisionRowsOf(devis, previousTotal));
  const [previous] = useState(() => previousRates(devis));
  const [laborRate, setLaborRate] = useState(previous.laborRate);
  const [tvaRate, setTvaRate] = useState(previous.tvaRate);
  const [variant, setVariant] = useState<string | null>(previousKey && getFinancingMode(previousKey)?.family === "jalon" ? previousKey : null);
  const [choosingModel, setChoosingModel] = useState(false);
  const [delay, setDelay] = useState(delaiPropose ? String(delaiPropose) : "");
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const jalons = jalonsOf(rows);
  const totals = offerTotals(jalons, laborRate, tvaRate);
  const total = totals.totalTTC;
  const modeKey = offerModeKey(jalons.length, variant, imposedModeKey);
  const fixedOnly = !!imposedModeKey && getFinancingMode(imposedModeKey)?.family === "fixe";
  const over = cap !== null && total > cap;
  const delayChanged = delay.trim() !== "" && Number(delay) !== delaiPropose;
  const ratesChanged = laborRate !== previous.laborRate || tvaRate !== previous.tvaRate;
  const changed = hasRowChanges(rows) || ratesChanged || (!!previousKey && modeKey !== previousKey) || delayChanged || message.trim() !== "";

  async function submit() {
    const invalid =
      offerError(jalons, modeKey, imposedModeKey) ??
      (over ? overBudgetMessage(cap!, currency) : null) ??
      (delay.trim() && !(Number.isInteger(Number(delay)) && Number(delay) > 0) ? "Indiquez un délai valide (en jours)." : null);
    if (invalid) {
      setError(invalid);
      return;
    }
    setPending(true);
    setError(null);
    try {
      const res = await fetch(`/api/missions/${missionId}/proposals`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          montant: total,
          delaiPropose: delay.trim() ? Number(delay) : undefined,
          message: message.trim() || undefined,
          financingModeKey: modeKey,
          jalons,
          laborCost: totals.laborCost,
          tvaRate,
        }),
      });
      if (res.ok) {
        onSubmitted?.();
      } else {
        const d = await res.json().catch(() => ({}));
        setError(d.message ?? "Échec de l'envoi de votre révision.");
      }
    } catch {
      setError("Connexion interrompue : votre révision n'est pas partie. Réessayez.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="bg-white border border-[#E7E2F0] rounded-xl overflow-hidden">
      <div className="p-4 lg:p-5 border-b border-[#E7E2F0]">
        <h3 className="text-[14px] font-semibold">Réviser vos jalons — à partir du round {round}</h3>
        <p className="mt-1 text-[13px] text-[#6B6478]">Modifiez seulement ce qui doit changer : le reste de votre offre est conservé.</p>
      </div>
      <div className="p-4 lg:p-5 space-y-4">
        <OfferLinesEditor
          rows={rows}
          onRowsChange={setRows}
          laborRate={laborRate}
          onLaborRateChange={setLaborRate}
          tvaRate={tvaRate}
          onTvaRateChange={setTvaRate}
          currency={currency}
          cap={cap}
          fixedOnly={fixedOnly}
          previousTotal={previousTotal}
        />

        <div className="border-t border-[#E7E2F0] pt-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[13px] font-medium text-[#4A4258]">Modèle de paiement</span>
            <PaymentModelBadge modeKey={modeKey} />
            {imposedModeKey ? (
              <span className="text-[12px] text-[#6B6478]">imposé par le client</span>
            ) : (
              jalons.length >= 2 && (
                <button type="button" aria-expanded={choosingModel} onClick={() => setChoosingModel((v) => !v)} className="text-[13px] font-medium text-[#4C1D95] hover:underline">
                  {choosingModel ? "Fermer" : "Changer"}
                </button>
              )
            )}
          </div>
          {choosingModel && !imposedModeKey && jalons.length >= 2 && <PaymentVariantChoice modeKey={modeKey} onChange={setVariant} />}
        </div>

        <label className="block text-[13px] font-medium text-[#4A4258]">
          Délai (jours)
          <input type="number" min={1} value={delay} onChange={(e) => setDelay(e.target.value)} placeholder={delaiPropose ? String(delaiPropose) : "Délai de la mission"} className={`${INPUT} mt-1 font-normal sm:max-w-[11rem]`} />
        </label>
        <label className="block text-[13px] font-medium text-[#4A4258]">
          Message au client (optionnel)
          <textarea
            value={message}
            onChange={(e) => setMessage(e.target.value.slice(0, 2000))}
            rows={2}
            placeholder="Expliquez ce que vous avez changé"
            className="mt-1 w-full resize-y rounded-lg border border-[#E7E2F0] px-3 py-2 text-[14px] font-normal focus:outline-none focus:ring-2 focus:ring-[#4C1D95]/20 focus:border-[#4C1D95]"
          />
        </label>

        {error && <p role="alert" className="text-[13px] text-[#B42318]">{error}</p>}
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={submit} disabled={pending || !changed} className="h-10 px-5 rounded-full bg-[#4C1D95] text-white text-[14px] font-semibold hover:bg-[#3B1578] transition-colors disabled:opacity-50">
            {pending ? "Envoi..." : "Envoyer la révision"}
          </button>
          {!changed && <span className="text-[13px] text-[#6B6478]">Modifiez un jalon, le délai, ou répondez au client pour envoyer.</span>}
        </div>
      </div>
    </div>
  );
}
