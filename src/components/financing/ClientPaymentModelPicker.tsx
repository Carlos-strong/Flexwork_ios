"use client";

import { useTranslations } from "next-intl";
import { DEFAULT_FINANCING_MODE_KEY, DEVIS_FIXED_MODE_KEY, getFinancingMode, listDevisPaymentModes } from "@/lib/financing-modes";
import { MAX_CLIENT_JALONS, type ClientJalon } from "@/lib/client-payment-model";

// Modèle de paiement choisi par le CLIENT à la publication (2026-12-18) — voir
// src/lib/client-payment-model.ts. Trois réponses : prix fixe, par jalons (avec sa variante),
// ou laisser le prestataire proposer (règle du 2026-10-01). Au devis et par jalons, le client
// peut en plus définir les jalons, que le prestataire chiffre et complète.

/** Valeur du choix : clé d'un mode, PROVIDER_PROPOSES, ou "" tant que rien n'est choisi. */
export const PROVIDER_PROPOSES = "PROVIDER";

/** Modes qu'un client peut imposer — ceux qu'un devis peut choisir (libellés traduits). */
export const CLIENT_MODEL_KEYS = ["F2", "J1", "J3", "J4", "S1"] as const;
export type ClientModelKey = (typeof CLIENT_MODEL_KEYS)[number];
export const isClientModelKey = (k: unknown): k is ClientModelKey => (CLIENT_MODEL_KEYS as readonly unknown[]).includes(k);

export type ClientPaymentModelValue = {
  model: string;
  jalonsBy: "client" | "provider";
  jalons: ClientJalon[];
};

export function ClientPaymentModelPicker({
  value,
  onChange,
  quoteMode,
}: {
  value: ClientPaymentModelValue;
  onChange: (v: ClientPaymentModelValue) => void;
  quoteMode: boolean;
}) {
  const t = useTranslations("missionWizard.pay");
  const set = (patch: Partial<ClientPaymentModelValue>) => onChange({ ...value, ...patch });
  const mode = value.model && value.model !== PROVIDER_PROPOSES ? getFinancingMode(value.model) : null;
  const family = value.model === PROVIDER_PROPOSES ? "provider" : mode ? (mode.family === "fixe" ? "fixe" : "jalon") : null;
  const jalonModes = listDevisPaymentModes().filter((m) => m.family === "jalon").map((m) => m.key).filter(isClientModelKey);

  const tile = (active: boolean) =>
    `text-left p-3 rounded-xl border transition ${
      active ? "border-[#4C1D95] bg-[#4C1D95]/[0.05] ring-1 ring-[#4C1D95]/30" : "border-zinc-200 bg-white hover:border-zinc-300"
    }`;
  const setJalon = (i: number, patch: Partial<ClientJalon>) =>
    set({ jalons: value.jalons.map((j, k) => (k === i ? { ...j, ...patch } : j)) });

  return (
    <fieldset>
      <legend className="block text-[14px] font-semibold text-zinc-800 mb-1.5">
        {t("paymentModel")} <span className="text-[#B42318]">*</span>
      </legend>
      <p className="text-[13px] text-zinc-500 mb-2">{t("paymentModelHint")}</p>

      <div className="grid sm:grid-cols-3 gap-2">
        <button type="button" aria-pressed={family === "fixe"} onClick={() => set({ model: DEVIS_FIXED_MODE_KEY })} className={tile(family === "fixe")}>
          <span className="block text-[14px] font-semibold text-zinc-900">{t("modelFixed")}</span>
          <span className="block text-[13px] text-zinc-500 mt-0.5">{t("modelFixedHint")}</span>
        </button>
        <button
          type="button"
          aria-pressed={family === "jalon"}
          onClick={() => family !== "jalon" && set({ model: DEFAULT_FINANCING_MODE_KEY })}
          className={tile(family === "jalon")}
        >
          <span className="block text-[14px] font-semibold text-zinc-900">{t("modelMilestones")}</span>
          <span className="block text-[13px] text-zinc-500 mt-0.5">{t("modelMilestonesHint")}</span>
        </button>
        <button type="button" aria-pressed={family === "provider"} onClick={() => set({ model: PROVIDER_PROPOSES })} className={tile(family === "provider")}>
          <span className="block text-[14px] font-semibold text-zinc-900">{t("modelProvider")}</span>
          <span className="block text-[13px] text-zinc-500 mt-0.5">{t("modelProviderHint")}</span>
        </button>
      </div>

      {family === "fixe" && <p className="mt-2 text-[13px] text-zinc-600">{t("models.F2.definition")}</p>}

      {family === "jalon" && (
        <div className="mt-3 space-y-1.5" role="radiogroup" aria-label={t("modelMilestones")}>
          {jalonModes.map((key) => (
            <label
              key={key}
              className={`flex gap-2.5 p-2.5 rounded-lg border cursor-pointer transition ${
                value.model === key ? "border-[#4C1D95] bg-white" : "border-transparent hover:bg-zinc-50"
              }`}
            >
              <input
                type="radio"
                name="clientPaymentVariant"
                checked={value.model === key}
                onChange={() => set({ model: key })}
                className="mt-0.5 w-4 h-4 accent-[#4C1D95]"
              />
              <span>
                <span className="text-[14px] font-semibold text-zinc-900">{t(`models.${key}.label`)}</span>
                {key === DEFAULT_FINANCING_MODE_KEY && (
                  <span className="ml-2 text-[11px] px-2 py-0.5 rounded-full bg-[#F0EAFF] text-[#4C1D95] font-semibold">{t("recommended")}</span>
                )}
                <span className="block text-[13px] text-zinc-500 mt-0.5">{t(`models.${key}.definition`)}</span>
              </span>
            </label>
          ))}
        </div>
      )}

      {/* Qui découpe le travail en jalons : au devis seulement — ce sont les lignes du devis. */}
      {family === "jalon" && quoteMode && (
        <div className="mt-4">
          <span className="block text-[14px] font-semibold text-zinc-800 mb-1.5">{t("jalonsBy")}</span>
          <div className="grid sm:grid-cols-2 gap-2">
            <button
              type="button"
              aria-pressed={value.jalonsBy === "client"}
              onClick={() => set({ jalonsBy: "client", jalons: value.jalons.length ? value.jalons : [{ description: "" }] })}
              className={tile(value.jalonsBy === "client")}
            >
              <span className="block text-[14px] font-semibold text-zinc-900">{t("jalonsByClient")}</span>
              <span className="block text-[13px] text-zinc-500 mt-0.5">{t("jalonsByClientHint")}</span>
            </button>
            <button type="button" aria-pressed={value.jalonsBy === "provider"} onClick={() => set({ jalonsBy: "provider" })} className={tile(value.jalonsBy === "provider")}>
              <span className="block text-[14px] font-semibold text-zinc-900">{t("jalonsByProvider")}</span>
              <span className="block text-[13px] text-zinc-500 mt-0.5">{t("jalonsByProviderHint")}</span>
            </button>
          </div>

          {value.jalonsBy === "client" && (
            <ol className="mt-3 space-y-2">
              {value.jalons.map((j, i) => (
                <li key={i} className="flex flex-col sm:flex-row gap-2 sm:items-center">
                  <span className="text-[13px] font-semibold text-[#4C1D95] w-16 shrink-0">{t("jalonN", { n: i + 1 })}</span>
                  <input
                    aria-label={t("jalonN", { n: i + 1 })}
                    value={j.description}
                    maxLength={200}
                    onChange={(e) => setJalon(i, { description: e.target.value })}
                    placeholder={t("jalonPlaceholder")}
                    className="flex-1 h-10 rounded-xl border border-zinc-200 px-3 text-[14px] focus:outline-none focus:ring-2 focus:ring-[#4C1D95]/20 focus:border-[#4C1D95]"
                  />
                  <input
                    aria-label={t("jalonEcheance", { n: i + 1 })}
                    value={j.echeance ?? ""}
                    maxLength={60}
                    onChange={(e) => setJalon(i, { echeance: e.target.value })}
                    placeholder={t("jalonEcheancePlaceholder")}
                    className="sm:w-40 h-10 rounded-xl border border-zinc-200 px-3 text-[14px] focus:outline-none focus:ring-2 focus:ring-[#4C1D95]/20 focus:border-[#4C1D95]"
                  />
                  <button
                    type="button"
                    onClick={() => set({ jalons: value.jalons.filter((_, k) => k !== i) })}
                    disabled={value.jalons.length <= 1}
                    aria-label={t("removeJalon", { n: i + 1 })}
                    className="h-10 w-10 shrink-0 rounded-xl border border-zinc-200 text-zinc-500 hover:text-[#B42318] disabled:opacity-30"
                  >
                    ✕
                  </button>
                </li>
              ))}
              {value.jalons.length < MAX_CLIENT_JALONS && (
                <li>
                  <button
                    type="button"
                    onClick={() => set({ jalons: [...value.jalons, { description: "" }] })}
                    className="text-[14px] font-semibold text-[#4C1D95] hover:underline"
                  >
                    {t("addJalon")}
                  </button>
                </li>
              )}
            </ol>
          )}
        </div>
      )}

      {family === "jalon" && !quoteMode && <p className="mt-3 text-[13px] text-zinc-500">{t("jalonsAtContract")}</p>}
    </fieldset>
  );
}

/** Ce que la publication envoie : le modèle imposé (ou rien) et, le cas échéant, les jalons. */
export function clientPaymentPayload(v: ClientPaymentModelValue, quoteMode: boolean) {
  if (!v.model || v.model === PROVIDER_PROPOSES) return { imposedFinancingModeKey: null, clientJalons: null };
  const mode = getFinancingMode(v.model);
  const jalons =
    quoteMode && mode?.family === "jalon" && v.jalonsBy === "client"
      ? v.jalons.map((j) => ({ description: j.description.trim(), ...(j.echeance?.trim() ? { echeance: j.echeance.trim() } : {}) }))
      : null;
  return { imposedFinancingModeKey: v.model, clientJalons: jalons };
}

/** Erreur à afficher avant de continuer, ou null. */
export function clientPaymentError(v: ClientPaymentModelValue, quoteMode: boolean): "paymentModel" | "clientJalons" | null {
  if (!v.model) return "paymentModel";
  const p = clientPaymentPayload(v, quoteMode);
  if (p.clientJalons && (p.clientJalons.length === 0 || p.clientJalons.some((j) => !j.description))) return "clientJalons";
  return null;
}
