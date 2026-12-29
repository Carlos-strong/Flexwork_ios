"use client";

// Révision d'une offre par jalons (2026-12-29) — remplace, le temps de la révision, la grille en
// lecture seule de l'offre : mêmes jalons, modifiables sur place, avec l'ancienne valeur en regard.
// Le modèle de paiement et le délai du round précédent sont conservés sauf changement explicite.
import { useState } from "react";
import type { DevisData } from "@/lib/devis";
import { getFinancingMode } from "@/lib/financing-modes";
import { overBudgetMessage } from "@/lib/fixed-budget";
import { hasJalonChanges, revisedJalonsOf, revisionRowState, revisionRowsOf, type RevisionRow, type RevisionRowState } from "@/lib/jalon-revision";
import { MAX_JALONS, PaymentVariantChoice, offerError, offerModeKey } from "@/components/mission/JalonsEditor";
import { PaymentModelBadge } from "@/components/financing/payment-model-picker";

const STATE_BADGE: Record<Exclude<RevisionRowState, "inchange">, { label: string; className: string }> = {
  modifie: { label: "Modifié", className: "bg-[#FFF6E3] text-[#92400E]" },
  ajoute: { label: "Ajouté", className: "bg-[#E7F7EF] text-[#047857]" },
  retire: { label: "Retiré", className: "bg-[#FEECEB] text-[#B42318]" },
};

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
  const [rows, setRows] = useState<RevisionRow[]>(() => revisionRowsOf(devis, previousTotal));
  const [variant, setVariant] = useState<string | null>(previousKey && getFinancingMode(previousKey)?.family === "jalon" ? previousKey : null);
  const [choosingModel, setChoosingModel] = useState(false);
  const [delay, setDelay] = useState(delaiPropose ? String(delaiPropose) : "");
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const jalons = revisedJalonsOf(rows);
  const total = jalons.reduce((sum, j) => sum + j.montant, 0);
  const diff = total - previousTotal;
  const modeKey = offerModeKey(jalons.length, variant, imposedModeKey);
  const fixedOnly = !!imposedModeKey && getFinancingMode(imposedModeKey)?.family === "fixe";
  const keptCount = rows.filter((r) => !r.removed).length;
  const over = cap !== null && total > cap;
  const delayChanged = delay.trim() !== "" && Number(delay) !== delaiPropose;
  const changed = hasJalonChanges(rows) || (!!previousKey && modeKey !== previousKey) || delayChanged || message.trim() !== "";
  const money = (n: number) => `${n.toLocaleString("fr-FR")} ${currency}`;

  const setRow = (key: string, patch: Partial<RevisionRow>) => setRows((all) => all.map((r) => (r.key === key ? { ...r, ...patch } : r)));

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
        <ol className="divide-y divide-[#EFEAF8] rounded-lg border border-[#E7E2F0]">
          {rows.map((r, i) => {
            const state = revisionRowState(r);
            const badge = state === "inchange" ? null : STATE_BADGE[state];
            return (
              <li key={r.key} className="px-3 py-3">
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-[12px] font-semibold text-[#6B6478]">
                    Jalon {i + 1}
                    {badge && <span className={`rounded-full px-2 py-0.5 text-[11px] ${badge.className}`}>{badge.label}</span>}
                  </span>
                  <span className="flex gap-3 text-[13px] font-medium">
                    {r.base && state !== "inchange" && (
                      <button
                        type="button"
                        onClick={() => setRow(r.key, { titre: r.base!.titre, montant: String(r.base!.montant), removed: false })}
                        aria-label={`Rétablir le jalon ${i + 1}`}
                        className="text-[#4C1D95] hover:underline"
                      >
                        Rétablir
                      </button>
                    )}
                    {!r.removed && keptCount > 1 && (
                      <button
                        type="button"
                        onClick={() => (r.base ? setRow(r.key, { removed: true }) : setRows((all) => all.filter((x) => x.key !== r.key)))}
                        aria-label={`Retirer le jalon ${i + 1}`}
                        className="text-[#B42318] hover:underline"
                      >
                        Retirer
                      </button>
                    )}
                  </span>
                </div>
                {!r.removed && (
                  <div className="grid gap-2 sm:grid-cols-[1fr_11rem]">
                    <input
                      value={r.titre}
                      maxLength={200}
                      onChange={(e) => setRow(r.key, { titre: e.target.value })}
                      placeholder="Tâche ou livrable"
                      aria-label={`Jalon ${i + 1} : tâche ou livrable`}
                      className={INPUT}
                    />
                    <div className="relative">
                      <input
                        type="number"
                        min={1}
                        inputMode="numeric"
                        value={r.montant}
                        onChange={(e) => setRow(r.key, { montant: e.target.value })}
                        placeholder="Montant"
                        aria-label={`Jalon ${i + 1} : montant (${currency})`}
                        className={`${INPUT} pr-14 tabular-nums`}
                      />
                      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[12px] text-[#6B6478]">{currency}</span>
                    </div>
                  </div>
                )}
                {r.base && state !== "inchange" && (
                  <p className="mt-1.5 text-[12px] text-[#6B6478]">
                    Avant : <span className={r.removed ? "line-through" : ""}>{r.base.titre} · {money(r.base.montant)}</span>
                  </p>
                )}
              </li>
            );
          })}
        </ol>
        {!fixedOnly && keptCount < MAX_JALONS && (
          <button
            type="button"
            onClick={() => setRows((all) => [...all, { key: crypto.randomUUID?.() ?? `add-${Date.now()}`, base: null, titre: "", montant: "", removed: false }])}
            className="text-[13px] font-semibold text-[#4C1D95] hover:underline"
          >
            + Ajouter un jalon
          </button>
        )}

        <div className="flex flex-wrap items-baseline justify-between gap-2 border-t border-[#E7E2F0] pt-3">
          <span className="text-[14px] font-semibold">Prix total révisé</span>
          <span className="text-right tabular-nums">
            <span className={`text-[17px] font-bold ${over ? "text-[#B42318]" : "text-[#047857]"}`}>{money(total)}</span>
            {diff !== 0 && (
              <span className="block text-[12px] text-[#6B6478]">
                {diff > 0 ? "+" : "−"}{money(Math.abs(diff))} par rapport à {money(previousTotal)}
              </span>
            )}
          </span>
        </div>
        {cap !== null && (
          <p className={`text-[12px] tabular-nums ${over ? "text-[#B42318]" : "text-[#6B6478]"}`}>{money(cap)} maximum (budget de la mission).</p>
        )}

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
