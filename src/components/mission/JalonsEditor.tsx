"use client";

// Offre par jalons du prestataire (2026-12-28), chiffrée comme un devis (2026-12-29) — une ligne =
// une tâche = un paiement : description, quantité, unité, PU HT, montant, échéance, puis main
// d'œuvre et TVA. Le prix proposé est le total TTC.
//
//   - UN jalon  = prix fixe (F2) : un seul séquestre, une seule libération à la fin ;
//   - DEUX ou plus : un modèle par jalons, au choix (J1 par défaut, J3, J4, S1).
// Le nombre de jalons décide donc du modèle ; seul le choix de la variante reste à faire. Un
// modèle imposé par le client à la publication l'emporte (un jalon pour un prix fixe imposé,
// au moins deux pour un modèle par jalons imposé).
//
// OfferLinesEditor (lignes + totaux) sert à la candidature (OfferJalons) et à la révision
// (JalonsRevisionForm). Hors missions au temps et sur devis (page /missions/[id]/devis).

import { useState } from "react";
import {
  DEFAULT_FINANCING_MODE_KEY,
  DEVIS_FIXED_MODE_KEY,
  getFinancingMode,
  listDevisPaymentModes,
} from "@/lib/financing-modes";
import { AutoGrowTextarea } from "@/components/devis/AutoGrowTextarea";
import { QuantityInput } from "@/components/devis/QuantityInput";
import { parseLaborRate } from "@/lib/devis-labor";
import { devisUnitOptions } from "@/lib/devis-units";
import { baseFields, jalonsOf, newOfferRow, offerRowState, offerTotals, rowTotal, splitOfferRow, type OfferJalon, type OfferRow, type OfferRowState } from "@/lib/offer-lines";

/** Variantes de jalons proposées (J1, J3, J4, S1). */
export function jalonVariants() {
  return listDevisPaymentModes().filter((m) => m.family === "jalon");
}

/** Le modèle porté par un modèle imposé est-il un prix fixe ? */
const isFixedKey = (key: string | null | undefined) => getFinancingMode(key ?? "")?.family === "fixe";

/**
 * Modèle de paiement de l'offre : imposé par le client, sinon décidé par le nombre de jalons —
 * un seul : prix fixe ; deux ou plus : la variante choisie.
 */
export function offerModeKey(jalonCount: number, variant: string | null, imposedKey?: string | null): string {
  if (imposedKey) return imposedKey;
  if (jalonCount <= 1) return DEVIS_FIXED_MODE_KEY;
  return variant && getFinancingMode(variant)?.family === "jalon" ? variant : DEFAULT_FINANCING_MODE_KEY;
}

/** Message d'erreur de l'offre, ou null si elle peut partir. */
export function offerError(jalons: OfferJalon[], modeKey: string, imposedKey?: string | null): string | null {
  if (jalons.length === 0) return "Indiquez au moins un jalon : la tâche à réaliser et son prix.";
  const incomplete = jalons.findIndex((j) => !j.titre || !(j.montant > 0) || !Number.isInteger(j.montant));
  if (incomplete >= 0) return `Jalon ${incomplete + 1} : indiquez la tâche, la quantité et le prix unitaire.`;
  if (imposedKey && isFixedKey(imposedKey) && jalons.length > 1) {
    return "Le client a imposé un prix fixe : un seul jalon.";
  }
  if (imposedKey && !isFixedKey(imposedKey) && jalons.length < 2) {
    return "Le client a imposé un paiement par jalons : définissez au moins deux jalons.";
  }
  if ((getFinancingMode(modeKey)?.primitives.retentionRate ?? 0) > 0 && jalons.length < 2) {
    return "Avec une retenue de garantie, définissez au moins deux jalons.";
  }
  return null;
}

export const MAX_JALONS = 30;

const STATE_BADGE: Record<Exclude<OfferRowState, "inchange">, { label: string; className: string }> = {
  modifie: { label: "Modifié", className: "bg-[#FFF6E3] text-[#92400E]" },
  ajoute: { label: "Ajouté", className: "bg-[#E7F7EF] text-[#047857]" },
  retire: { label: "Retiré", className: "bg-[#FEECEB] text-[#B42318]" },
};

const FIELD =
  "h-10 w-full rounded-lg border border-[#E7E2F0] bg-white px-2 text-[14px] text-[#191224] focus:outline-none focus:ring-2 focus:ring-[#4C1D95]/20 focus:border-[#4C1D95]";
const FIELD_LABEL = "mb-1 block text-[12px] text-[#6B6478]";

/** Lignes de l'offre et totaux, aux colonnes du devis. Contrôlé par le parent. */
export function OfferLinesEditor({
  rows,
  onRowsChange,
  laborRate,
  onLaborRateChange,
  tvaRate,
  onTvaRateChange,
  currency,
  cap,
  fixedOnly = false,
  previousTotal,
}: {
  rows: OfferRow[];
  onRowsChange: (rows: OfferRow[]) => void;
  /** Main d'œuvre, en % du sous-total des lignes. */
  laborRate: number;
  onLaborRateChange: (rate: number) => void;
  tvaRate: number;
  onTvaRateChange: (rate: number) => void;
  currency: string;
  /** Plafond du prix (budget publié), null si aucun. */
  cap: number | null;
  /** Prix fixe imposé par le client : une seule ligne. */
  fixedOnly?: boolean;
  /** Révision : total du round précédent — affiche aussi ce qui change ligne par ligne. */
  previousTotal?: number;
}) {
  const revision = previousTotal !== undefined;
  const totals = offerTotals(jalonsOf(rows), laborRate, tvaRate);
  const diff = revision ? totals.totalTTC - previousTotal : 0;
  const over = cap !== null && totals.totalTTC > cap;
  const keptCount = rows.filter((r) => !r.removed).length;
  const money = (n: number) => `${n.toLocaleString("fr-FR")} ${currency}`;
  const setRow = (key: string, patch: Partial<OfferRow>) => onRowsChange(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const move = (i: number, dir: -1 | 1) => {
    const next = [...rows];
    [next[i], next[i + dir]] = [next[i + dir], next[i]];
    onRowsChange(next);
  };
  const iconButton = "h-8 w-8 rounded-lg text-[14px] text-[#4A4258] hover:bg-[#EFEAF8] disabled:opacity-30";

  return (
    <div>
      <ol className="divide-y divide-[#E7E2F0] rounded-lg border border-[#E7E2F0] bg-white">
        {rows.map((r, i) => {
          const n = i + 1;
          const state = offerRowState(r);
          const badge = revision && state !== "inchange" ? STATE_BADGE[state] : null;
          return (
            <li key={r.key} className="p-3">
              <div className="mb-1.5 flex min-h-8 items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-[13px] font-semibold text-[#4A4258]">
                  Jalon {n}
                  {badge && <span className={`rounded-full px-2 py-0.5 text-[12px] ${badge.className}`}>{badge.label}</span>}
                </span>
                <span className="flex items-center gap-1 text-[13px] font-medium">
                  {rows.length > 1 && (
                    <>
                      <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Monter le jalon ${n}`} className={iconButton}>↑</button>
                      <button type="button" onClick={() => move(i, 1)} disabled={i === rows.length - 1} aria-label={`Descendre le jalon ${n}`} className={iconButton}>↓</button>
                    </>
                  )}
                  {r.base && state !== "inchange" && (
                    <button type="button" onClick={() => setRow(r.key, baseFields(r.base!))} aria-label={`Rétablir le jalon ${n}`} className="h-8 px-1.5 text-[#4C1D95] hover:underline">
                      Rétablir
                    </button>
                  )}
                  {!r.removed && !fixedOnly && keptCount < MAX_JALONS && rowTotal(r) > 1 && (
                    <button
                      type="button"
                      onClick={() => onRowsChange(splitOfferRow(rows, r.key))}
                      aria-label={`Scinder le jalon ${n}`}
                      title="Partager ce jalon en deux, au même total"
                      className="h-8 px-1.5 text-[#4C1D95] hover:underline"
                    >
                      Scinder
                    </button>
                  )}
                  {!r.removed && keptCount > 1 && (
                    <button
                      type="button"
                      onClick={() => (r.base ? setRow(r.key, { removed: true }) : onRowsChange(rows.filter((x) => x.key !== r.key)))}
                      aria-label={`Retirer le jalon ${n}`}
                      className="h-8 px-1.5 text-[#B42318] hover:underline"
                    >
                      Retirer
                    </button>
                  )}
                </span>
              </div>
              {!r.removed && (
                <>
                  <AutoGrowTextarea
                    value={r.description}
                    maxLength={200}
                    onChange={(e) => setRow(r.key, { description: e.target.value })}
                    placeholder="Tâche ou livrable (ex. : peinture du salon)"
                    aria-label={`Jalon ${n} : description`}
                    className="block min-h-10 w-full rounded-lg border border-[#E7E2F0] bg-white px-3 py-2 text-[14px] text-[#191224] focus:outline-none focus:ring-2 focus:ring-[#4C1D95]/20 focus:border-[#4C1D95]"
                  />
                  <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-[4.5rem_6rem_minmax(0,1fr)_minmax(0,1fr)_6rem]">
                    <div>
                      <span className={FIELD_LABEL}>Quantité</span>
                      <QuantityInput value={r.quantity} onChange={(quantity) => setRow(r.key, { quantity })} ariaLabel={`Jalon ${n} : quantité`} className={`${FIELD} tabular-nums`} />
                    </div>
                    <div>
                      <span className={FIELD_LABEL}>Unité</span>
                      <select value={r.unit} onChange={(e) => setRow(r.key, { unit: e.target.value })} aria-label={`Jalon ${n} : unité`} className={`${FIELD} py-0`}>
                        {devisUnitOptions(r.unit).map((u) => <option key={u} value={u}>{u}</option>)}
                      </select>
                    </div>
                    <div>
                      <span className={FIELD_LABEL}>Prix unitaire HT</span>
                      <input
                        type="number"
                        min={0}
                        step="any"
                        inputMode="decimal"
                        value={r.unitPrice}
                        onChange={(e) => setRow(r.key, { unitPrice: e.target.value })}
                        aria-label={`Jalon ${n} : prix unitaire HT (${currency})`}
                        className={`${FIELD} text-right tabular-nums`}
                      />
                    </div>
                    <div>
                      <span className={FIELD_LABEL}>Prix total</span>
                      <output className="flex h-10 items-center justify-end rounded-lg bg-[#F6F5FA] px-2 text-[14px] font-semibold tabular-nums text-[#191224]">
                        {rowTotal(r).toLocaleString("fr-FR")}
                      </output>
                    </div>
                    <div className="col-span-2 sm:col-span-1">
                      <span className={FIELD_LABEL}>Échéance</span>
                      <input value={r.echeance} maxLength={60} onChange={(e) => setRow(r.key, { echeance: e.target.value })} placeholder="Ex. S3" aria-label={`Jalon ${n} : échéance`} className={FIELD} />
                    </div>
                  </div>
                </>
              )}
              {revision && r.base && state !== "inchange" && (
                <p className="mt-2 text-[12px] text-[#6B6478]">
                  Avant : <span className={r.removed ? "line-through" : ""}>{r.base.description} · {r.base.quantity.toLocaleString("fr-FR")} {r.base.unit} × {money(r.base.unitPrice)}{r.base.echeance && ` · ${r.base.echeance}`}</span>
                </p>
              )}
            </li>
          );
        })}
      </ol>
      {!fixedOnly && keptCount < MAX_JALONS && (
        <button type="button" onClick={() => onRowsChange([...rows, newOfferRow()])} className="mt-2 h-8 text-[13px] font-semibold text-[#4C1D95] hover:underline">
          + Ajouter un jalon
        </button>
      )}

      <dl className="ml-auto mt-3 space-y-1.5 border-t border-[#E7E2F0] pt-3 text-[14px] sm:max-w-[22rem]">
        <div className="flex items-center justify-between gap-3">
          <dt className="flex items-center gap-1.5 text-[#4A4258]">Main d&apos;œuvre <RateInput value={laborRate} onChange={onLaborRateChange} label="Main d'œuvre en pourcentage du sous-total" /> %</dt>
          <dd className="tabular-nums">{money(totals.laborCost)}</dd>
        </div>
        <div className="flex items-center justify-between gap-3">
          <dt className="text-[#4A4258]">Total HT</dt>
          <dd className="tabular-nums">{money(totals.totalHT)}</dd>
        </div>
        <div className="flex items-center justify-between gap-3">
          <dt className="flex items-center gap-1.5 text-[#4A4258]">TVA <RateInput value={tvaRate} onChange={onTvaRateChange} label="Taux de TVA en pourcentage" /> %</dt>
          <dd className="tabular-nums">{money(totals.tva)}</dd>
        </div>
        <div className="flex items-baseline justify-between gap-3 border-t border-[#E7E2F0] pt-2 font-bold">
          <dt>Total TTC</dt>
          <dd className={`text-[17px] tabular-nums ${over ? "text-[#B42318]" : "text-[#047857]"}`}>{money(totals.totalTTC)}</dd>
        </div>
      </dl>
      <div className="mt-1 space-y-0.5 text-[12px] tabular-nums text-[#6B6478] sm:text-right">
        {diff !== 0 && <p>{diff > 0 ? "+" : "−"}{money(Math.abs(diff))} par rapport à {money(previousTotal!)}</p>}
        {cap !== null && <p className={over ? "text-[#B42318]" : ""}>{money(cap)} TTC maximum (budget de la mission).</p>}
        {keptCount > 1 && totals.totalTTC > totals.totalHT - totals.laborCost && <p>Main d&apos;œuvre et TVA seront réparties sur les jalons au contrat.</p>}
      </div>
    </div>
  );
}

/** Taux saisi librement (« 18 », « 5,5 ») ; reprend la dernière valeur valide en quittant le champ. */
function RateInput({ value, onChange, label }: { value: number; onChange: (rate: number) => void; label: string }) {
  const [text, setText] = useState<string | null>(null);
  return (
    <input
      aria-label={label}
      inputMode="decimal"
      value={text ?? String(value).replace(".", ",")}
      onChange={(e) => {
        setText(e.target.value);
        const rate = parseLaborRate(e.target.value);
        if (rate !== null) onChange(rate);
      }}
      onBlur={() => setText(null)}
      className="h-8 w-14 rounded-md border border-[#E7E2F0] bg-white px-1.5 text-center text-[14px] tabular-nums focus:outline-none focus:ring-2 focus:ring-[#4C1D95]/20 focus:border-[#4C1D95]"
    />
  );
}

/** Éditeur d'une première offre : lignes, totaux et — à partir de deux jalons — la variante de paiement. */
export function OfferJalons({
  variant,
  onVariantChange,
  imposedKey,
  ...lines
}: Omit<Parameters<typeof OfferLinesEditor>[0], "fixedOnly" | "previousTotal"> & {
  variant: string | null;
  onVariantChange: (key: string) => void;
  /** Modèle imposé par le client à la publication, s'il y en a un. */
  imposedKey?: string | null;
}) {
  const multiple = lines.rows.length >= 2;
  const modeKey = offerModeKey(lines.rows.length, variant, imposedKey);
  const mode = getFinancingMode(modeKey);
  const fixedOnly = !!imposedKey && isFixedKey(imposedKey);

  return (
    <fieldset className="min-w-0 rounded-xl border border-[#E7E2F0] bg-[#FBFAFD] p-3 sm:p-4">
      <legend className="px-1 text-[13px] font-semibold text-[#191224]">
        Votre offre <span className="text-[#B42318]">*</span>
      </legend>
      <p className="mb-3 text-[13px] leading-snug text-[#6B6478]">
        {multiple
          ? "Chaque jalon est une tâche livrable, payée à la validation de ses preuves."
          : "Un seul jalon = prix fixe : un seul paiement, libéré à la fin après validation."}
        {!multiple && !fixedOnly && " Ajoutez des jalons pour être payé au fil des livrables."}
      </p>
      <OfferLinesEditor {...lines} fixedOnly={fixedOnly} />

      {/* Modèle de paiement : lu, jamais à choisir pour un seul jalon. */}
      <div className="mt-3 border-t border-[#E7E2F0] pt-3">
        <p className="text-[13px] font-semibold text-[#4A4258]">Modèle de paiement{imposedKey ? " — imposé par le client" : ""}</p>
        {multiple && !imposedKey ? (
          <PaymentVariantChoice modeKey={modeKey} onChange={onVariantChange} />
        ) : (
          <p className="mt-1 text-[13px] text-[#4A4258]">
            <strong className="text-[#191224]">{mode?.family === "fixe" ? "Prix fixe" : mode?.label}</strong>
            {mode ? ` — ${offerDefinition(mode)}` : ""}
          </p>
        )}
      </div>
    </fieldset>
  );
}

/** Choix de la variante de paiement par jalons — candidature et révision (JalonsRevisionForm). */
export function PaymentVariantChoice({ modeKey, onChange }: { modeKey: string; onChange: (key: string) => void }) {
  return (
    <div className="mt-2 space-y-1.5" role="radiogroup" aria-label="Variante de paiement par jalons">
      {jalonVariants().map((m) => (
        <label
          key={m.key}
          className={`flex cursor-pointer gap-2.5 rounded-lg border p-2.5 transition ${
            modeKey === m.key ? "border-[#4C1D95] bg-white" : "border-transparent hover:bg-white"
          }`}
        >
          <input
            type="radio"
            name="offerJalonVariant"
            checked={modeKey === m.key}
            onChange={() => onChange(m.key)}
            className="mt-0.5 accent-[#4C1D95]"
          />
          <span>
            <span className="flex flex-wrap items-center gap-2 text-[14px] font-semibold text-[#191224]">
              {m.label}
              {m.key === DEFAULT_FINANCING_MODE_KEY && (
                <span className="rounded-full bg-[#F0EAFF] px-1.5 py-0.5 text-[11px] font-semibold text-[#4C1D95]">Recommandé</span>
              )}
            </span>
            <span className="mt-0.5 block text-[13px] leading-snug text-[#6B6478]">{offerDefinition(m)}</span>
          </span>
        </label>
      ))}
    </div>
  );
}

/** Définition du catalogue, dite dans les mots de l'offre (« jalon », pas « ligne du devis »). */
export function offerDefinition(m: { definition: string }) {
  return m.definition.replace(
    /^Chaque ligne du devis devient un jalon à son montant réel/,
    "Chaque jalon que vous définissez est payé à son montant réel"
  );
}
