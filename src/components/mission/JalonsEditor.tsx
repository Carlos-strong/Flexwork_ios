"use client";

// Offre par jalons du prestataire (2026-12-28) — TOUTE candidature à une mission à prix fixe se
// chiffre en jalons : une ligne = une tâche = un paiement, le prix proposé est la somme des lignes.
//
//   - UN jalon  = prix fixe (F2) : un seul séquestre, une seule libération à la fin ;
//   - DEUX ou plus : un modèle par jalons, au choix (J1 par défaut, J3, J4, S1).
// Le nombre de jalons décide donc du modèle ; seul le choix de la variante reste à faire. Un
// modèle imposé par le client à la publication l'emporte (un jalon pour un prix fixe imposé,
// au moins deux pour un modèle par jalons imposé).
//
// Utilisé par la candidature (ProposalApplyForm) ; la révision demandée par le client repart de la
// grille existante (JalonsRevisionForm). Hors missions au temps (tarif ×
// quantité) et sur devis (formulaire de devis, déjà ligne par ligne).

import {
  DEFAULT_FINANCING_MODE_KEY,
  DEVIS_FIXED_MODE_KEY,
  getFinancingMode,
  listDevisPaymentModes,
} from "@/lib/financing-modes";

/** Une ligne de l'éditeur — montant en texte tant qu'il est saisi. */
export type JalonRow = { titre: string; montant: string };
export type ProposedJalon = { titre: string; montant: number };

/** Point de départ : un seul jalon, au titre de la mission — un prix fixe, à un montant près. */
export function initialJalonRows(titre?: string | null): JalonRow[] {
  return [{ titre: titre?.trim().slice(0, 200) ?? "", montant: "" }];
}

/** Lignes réellement remplies (une ligne laissée vide est ignorée, pas refusée). */
export function filledJalonsOf(rows: JalonRow[]): ProposedJalon[] {
  return rows.map((r) => ({ titre: r.titre.trim(), montant: Number(r.montant) || 0 })).filter((j) => j.titre || j.montant > 0);
}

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
export function offerError(jalons: ProposedJalon[], modeKey: string, imposedKey?: string | null): string | null {
  if (jalons.length === 0) return "Indiquez au moins un jalon : la tâche à réaliser et son montant.";
  const incomplete = jalons.findIndex((j) => !j.titre || !(j.montant > 0) || !Number.isInteger(j.montant));
  if (incomplete >= 0) return `Jalon ${incomplete + 1} : indiquez la tâche et un montant entier.`;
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

/**
 * Éditeur de l'offre : les jalons, leur total, et — à partir de deux jalons — le choix de la
 * variante. Contrôlé : le parent garde `rows` et `variant`.
 */
export function OfferJalons({
  rows,
  onRowsChange,
  variant,
  onVariantChange,
  imposedKey,
  currency,
  cap,
}: {
  rows: JalonRow[];
  onRowsChange: (rows: JalonRow[]) => void;
  variant: string | null;
  onVariantChange: (key: string) => void;
  /** Modèle imposé par le client à la publication, s'il y en a un. */
  imposedKey?: string | null;
  currency: string;
  /** Plafond du prix (budget publié), null si aucun. */
  cap: number | null;
}) {
  const filled = filledJalonsOf(rows);
  const total = filled.reduce((sum, j) => sum + j.montant, 0);
  const modeKey = offerModeKey(Math.max(filled.length, rows.length), variant, imposedKey);
  const mode = getFinancingMode(modeKey);
  const fixedOnly = !!imposedKey && isFixedKey(imposedKey);
  const multiple = rows.length >= 2;
  const over = cap !== null && total > cap;
  const input =
    "h-10 rounded-lg border border-[#E7E2F0] bg-white px-3 text-[14px] focus:outline-none focus:ring-2 focus:ring-[#4C1D95]/20 focus:border-[#4C1D95]";

  const setRow = (i: number, patch: Partial<JalonRow>) => onRowsChange(rows.map((r, k) => (k === i ? { ...r, ...patch } : r)));

  return (
    <fieldset className="rounded-xl border border-[#E7E2F0] bg-[#FBFAFD] p-3 sm:p-4">
      <legend className="px-1 text-[13px] font-semibold text-[#191224]">
        Votre offre <span className="text-[#B42318]">*</span>
      </legend>
      <p className="mb-3 text-[12px] leading-snug text-[#6B6478]">
        {multiple
          ? "Chaque jalon est une tâche livrable, payée à la validation de ses preuves."
          : "Un seul jalon = prix fixe : un seul paiement, libéré à la fin après validation."}
        {!multiple && !fixedOnly && " Ajoutez des jalons pour être payé au fil des livrables."}
      </p>

      <ol className="space-y-2">
        {rows.map((r, i) => (
          <li key={i} className="grid grid-cols-[auto_1fr] items-start gap-2 sm:grid-cols-[auto_1fr_10rem_auto]">
            <span className="mt-2.5 flex h-5 w-5 items-center justify-center rounded-full bg-[#F0EAFF] text-[11px] font-bold text-[#4C1D95]">{i + 1}</span>
            <input
              value={r.titre}
              maxLength={200}
              onChange={(e) => setRow(i, { titre: e.target.value })}
              placeholder={i === 0 ? "Tâche ou livrable (ex. : maquettes des écrans)" : "Tâche ou livrable"}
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
                  onChange={(e) => setRow(i, { montant: e.target.value })}
                  placeholder="Montant"
                  aria-label={`Jalon ${i + 1} : montant (${currency})`}
                  className={`${input} w-full pr-14 tabular-nums`}
                />
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[12px] text-[#9A93A8]">{currency}</span>
              </div>
              <button
                type="button"
                onClick={() => onRowsChange(rows.filter((_, k) => k !== i))}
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
      {!fixedOnly && rows.length < MAX_JALONS && (
        <button
          type="button"
          onClick={() => onRowsChange([...rows, { titre: "", montant: "" }])}
          className="mt-2 text-[13px] font-semibold text-[#4C1D95] hover:underline"
        >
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

      {/* Modèle de paiement : lu, jamais à choisir pour un seul jalon. */}
      <div className="mt-3 border-t border-[#E7E2F0] pt-3">
        <p className="text-[12px] font-semibold uppercase tracking-wide text-[#6B6478]">
          Modèle de paiement{imposedKey ? " — imposé par le client" : ""}
        </p>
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
function offerDefinition(m: { definition: string }) {
  return m.definition.replace(
    /^Chaque ligne du devis devient un jalon à son montant réel/,
    "Chaque jalon que vous définissez est payé à son montant réel"
  );
}
