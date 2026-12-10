"use client";

// Onglet 4 — Localisation (15 % du profil prestataire).
//
// Critères du barème : pays + ville + rayon + disponibilité. Les modes de travail et les zones
// couvertes sont là mais HORS barème — exiger un champ facultatif le rendrait obligatoire par
// la bande, et un prestataire à distance n'a rien à dire sur les zones qu'il couvre.
//
// La ville est un texte libre : la plateforme n'a pas de référentiel de villes, et en inventer
// un incomplet (Cotonou, Porto-Novo, et rien d'autre) obligerait un prestataire de Parakou à
// choisir entre une ville fausse et pas de ville du tout.

import { useMemo, useState } from "react";
import { ANYWHERE_INTERNATIONAL, ANYWHERE_INTERNATIONAL_LABEL, COUNTRIES } from "@/lib/countries";
import { countryFlag } from "@/lib/country-flag";
import { diplomaCountryGroups, internationalLabels } from "@/lib/world-countries";
import { allCitiesFor } from "@/lib/cities";
import { AVAILABILITIES, DEPLACEMENTS, MAX_COVERAGE_ZONES, WORK_MODES } from "@/lib/provider-options";
import {
  Field,
  ProfileCard,
  SaveRow,
  btnSecondary,
  inputClass,
  PROFILE_ERROR_MESSAGES,
  type ProviderProfile,
} from "@/components/profile/profile-shared";

export function LocalisationTab({
  profile,
  onSaved,
}: {
  profile: ProviderProfile | null;
  onSaved: (profile: ProviderProfile) => void;
}) {
  const [zonePays, setZonePays] = useState(profile?.zonePays ?? "BJ");
  const [zoneRayonKm, setZoneRayonKm] = useState(profile?.zoneRayonKm ? String(profile.zoneRayonKm) : "");
  // Quartier : le complément de `zoneVille` à l'échelle où les interventions se situent
  // réellement — on ne traverse pas une ville pour un dépannage.
  const [quartier, setQuartier] = useState(profile?.quartier ?? "");
  const [deplacement, setDeplacement] = useState<string[]>(profile?.deplacement ?? []);
  const [workModes, setWorkModes] = useState<string[]>(profile?.workModes ?? []);
  // Zones couvertes (2026-12-10) : une seule liste remplace le champ « Ville » et l'ancienne carte
  // « Zones couvertes ». La PREMIÈRE zone reste la zone principale, enregistrée dans `zoneVille`
  // (lue par les cartes de recherche, le profil public et le barème de complétion) ; les
  // suivantes vont dans `coverageZones`, comme avant.
  const [zones, setZones] = useState<string[]>(() =>
    [...new Set([profile?.zoneVille?.trim(), ...(profile?.coverageZones ?? [])].filter((z): z is string => !!z))],
  );
  const [zoneDraft, setZoneDraft] = useState("");
  // Intervention à l'international (2026-12-10) : pays couverts EN PLUS du pays de rattachement.
  // La bascule ne fait qu'ouvrir la liste ; désactivée, la liste est vidée à l'enregistrement.
  const [international, setInternational] = useState((profile?.internationalCountries ?? []).length > 0);
  const [internationalCountries, setInternationalCountries] = useState<string[]>(profile?.internationalCountries ?? []);
  // Liste déroulante + bouton (+) : la liste mondiale (pays de la plateforme d'abord), sans le
  // pays de rattachement ni les pays déjà ajoutés.
  const [countryDraft, setCountryDraft] = useState("");
  const countryGroups = useMemo(() => diplomaCountryGroups(), []);

  function changeZonePays(code: string) {
    setZonePays(code);
    // Le pays de rattachement n'est pas « à l'international ».
    setInternationalCountries((prev) => prev.filter((c) => c !== code));
    // Les zones couvertes suivent le pays (2026-12-10) : on ne garde que celles du nouveau pays.
    // Les villes de l'ancien pays, et les saisies libres faites pour lui, sont retirées.
    const nextCities = new Set(allCitiesFor(code));
    setZones((prev) => prev.filter((z) => nextCities.has(z)));
    setCitySelect("");
    setZoneDraft("");
  }

  function addCountry() {
    const code = countryDraft;
    if (!code) return;
    setInternationalCountries((prev) => {
      if (prev.includes(code)) return prev;
      // « Partout » et des pays précis s'excluent : ajouter l'un retire l'autre.
      if (code === ANYWHERE_INTERNATIONAL) return [code];
      return [...prev.filter((c) => c !== ANYWHERE_INTERNATIONAL), code];
    });
    setCountryDraft("");
  }

  function removeCountry(code: string) {
    setInternationalCountries((prev) => prev.filter((c) => c !== code));
  }
  const [availability, setAvailability] = useState(profile?.availability ?? "");
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);

  function toggleWorkMode(value: string) {
    setWorkModes((prev) => (prev.includes(value) ? prev.filter((v) => v !== value) : [...prev, value]));
  }

  // Zone principale + MAX_COVERAGE_ZONES zones supplémentaires, comme avant la fusion.
  const maxZones = MAX_COVERAGE_ZONES + 1;

  // Villes du pays sélectionné (src/lib/cities.ts), sans celles déjà ajoutées. « Autre ville… »
  // ouvre la saisie libre ; un pays sans liste n'a que la saisie libre.
  const OTHER_CITY = "__autre__";
  const cities = useMemo(() => allCitiesFor(zonePays), [zonePays]);
  const [citySelect, setCitySelect] = useState("");
  const freeEntry = cities.length === 0 || citySelect === OTHER_CITY;
  const zoneValue = (freeEntry ? zoneDraft : citySelect).trim();

  function addZone() {
    const value = zoneValue;
    if (!value || zones.length >= maxZones) return;
    if (!zones.includes(value)) setZones([...zones, value]);
    setZoneDraft("");
    setCitySelect("");
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    const res = await fetch("/api/profile", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        zonePays,
        zoneVille: zones[0] ?? "",
        // `undefined` quand le champ est vide : `zoneRayonKm` est un entier positif en base,
        // et envoyer 0 serait refusé par le schéma (à raison — un rayon nul n'est pas une
        // zone d'intervention).
        zoneRayonKm: zoneRayonKm ? Number(zoneRayonKm) : undefined,
        workModes,
        coverageZones: zones.slice(1),
        internationalCountries: international ? internationalCountries.filter((c) => c !== zonePays) : [],
        quartier: quartier.trim(),
        deplacement,
        availability: availability || undefined,
      }),
    });
    setSaving(false);
    if (res.ok) {
      onSaved(await res.json());
      setMsg({ text: "Localisation enregistrée.", ok: true });
      return;
    }
    const data = await res.json().catch(() => ({}));
    setMsg({
      text:
        PROFILE_ERROR_MESSAGES[data.error] ??
        (res.status >= 500 ? "Erreur serveur inattendue — réessayez dans un instant." : "Échec de l'enregistrement."),
      ok: false,
    });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <ProfileCard
        title="Zone d'intervention"
        description="Pays de rattachement, zones couvertes, jusqu'où vous vous déplacez, et les autres pays où vous intervenez."
      >
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Pays" htmlFor="zonePays">
            <select id="zonePays" value={zonePays} onChange={(e) => changeZonePays(e.target.value)} className={inputClass}>
              {COUNTRIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.flag} {c.name}
                </option>
              ))}
            </select>
          </Field>

          <Field label="Zones couvertes" htmlFor={cities.length > 0 ? "zoneCity" : "zoneDraft"} hint="La première zone est votre zone principale.">
            <div className="flex gap-2">
              {cities.length > 0 && (
                <select
                  id="zoneCity"
                  aria-label="Ville du pays sélectionné"
                  value={citySelect}
                  onChange={(e) => setCitySelect(e.target.value)}
                  className={inputClass}
                >
                  <option value="">Choisir une ville…</option>
                  {cities
                    .filter((c) => !zones.includes(c))
                    .map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  <option value={OTHER_CITY}>Autre ville…</option>
                </select>
              )}
              {cities.length === 0 && (
              <input
                id="zoneDraft"
                value={zoneDraft}
                onChange={(e) => setZoneDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addZone();
                  }
                }}
                maxLength={100}
                className={inputClass}
                placeholder="Nom de la ville"
              />
              )}
              <button
                type="button"
                onClick={addZone}
                disabled={!zoneValue || zones.length >= maxZones}
                className={`${btnSecondary} whitespace-nowrap disabled:opacity-50`}
              >
                Ajouter
              </button>
            </div>
            {cities.length > 0 && citySelect === OTHER_CITY && (
              <input
                id="zoneDraft"
                aria-label="Autre ville"
                autoFocus
                value={zoneDraft}
                onChange={(e) => setZoneDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addZone();
                  }
                }}
                maxLength={100}
                className={`${inputClass} mt-2`}
                placeholder="Nom de la ville ou localité"
              />
            )}
            {zones.length > 0 && (
              <ul className="mt-2 flex flex-wrap gap-2">
                {zones.map((zone, i) => (
                  <li key={zone} className="flex items-center gap-2 rounded-full bg-zinc-50 px-3 py-1.5 text-[13px] text-zinc-700">
                    {zone}
                    {i === 0 && <span className="text-[11px] font-semibold text-[#4C1D95]">principale</span>}
                    <button
                      type="button"
                      onClick={() => setZones(zones.filter((z) => z !== zone))}
                      aria-label={`Retirer ${zone}`}
                      className="text-red-500 hover:underline"
                    >
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Field>

          <Field label="Rayon d'intervention (km)" htmlFor="zoneRayonKm" hint="Laissez vide si vous intervenez sans limite.">
            <input
              id="zoneRayonKm"
              type="number"
              min={1}
              max={500}
              value={zoneRayonKm}
              onChange={(e) => setZoneRayonKm(e.target.value)}
              className={inputClass}
              placeholder="20"
            />
          </Field>

          <Field label="Quartier" htmlFor="quartier" hint="Facultatif — précise où vous intervenez dans votre zone principale.">
            <input
              id="quartier"
              value={quartier}
              onChange={(e) => setQuartier(e.target.value)}
              maxLength={120}
              className={inputClass}
              placeholder="Fidjrossè"
            />
          </Field>
        </div>

        <div className="mt-5 border-t border-zinc-100 pt-4">
          <label className="flex items-start justify-between gap-4 cursor-pointer">
            <span>
              <span className="block text-[13.5px] font-semibold text-zinc-800">J&apos;interviens aussi à l&apos;international</span>
              <span className="block text-[12px] font-normal text-zinc-500 mt-0.5">
                Vos missions peuvent se dérouler dans d&apos;autres pays que votre pays de rattachement.
              </span>
            </span>
            <input
              type="checkbox"
              role="switch"
              checked={international}
              onChange={(e) => setInternational(e.target.checked)}
              className="peer sr-only"
            />
            <span
              aria-hidden
              className={`relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition peer-focus-visible:ring-2 peer-focus-visible:ring-[#4C1D95]/40 ${
                international ? "bg-[#4C1D95]" : "bg-zinc-200"
              }`}
            >
              <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${international ? "left-[22px]" : "left-0.5"}`} />
            </span>
          </label>

          {international && (
            <div className="mt-3">
              <label htmlFor="internationalCountry" className="block text-[12.5px] font-medium text-zinc-700 mb-2">
                Pays d&apos;intervention : partout, ou ajoutez les pays un par un
              </label>
              <div className="flex gap-2">
                <select
                  id="internationalCountry"
                  value={countryDraft}
                  onChange={(e) => setCountryDraft(e.target.value)}
                  className={inputClass}
                >
                  <option value="">Choisir un pays…</option>
                  {!internationalCountries.includes(ANYWHERE_INTERNATIONAL) && (
                    <option value={ANYWHERE_INTERNATIONAL}>🌍 {ANYWHERE_INTERNATIONAL_LABEL}</option>
                  )}
                  {countryGroups.map((g) => (
                    <optgroup key={g.label} label={g.label}>
                      {g.countries
                        .filter((c) => c.code !== zonePays && !internationalCountries.includes(c.code))
                        .map((c) => (
                          <option key={c.code} value={c.code}>
                            {countryFlag(c.code)} {c.name}
                          </option>
                        ))}
                    </optgroup>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={addCountry}
                  disabled={!countryDraft}
                  aria-label="Ajouter ce pays à la liste"
                  title="Ajouter ce pays à la liste"
                  className="h-11 w-11 shrink-0 rounded-full bg-[#4C1D95] text-white text-[20px] font-bold leading-none transition hover:bg-[#3B1578] disabled:opacity-40"
                >
                  +
                </button>
              </div>

              {internationalCountries.length > 0 && (
                <ul className="mt-3 flex flex-wrap gap-2" aria-label="Pays d'intervention à l'international">
                  {internationalCountries.map((code) => (
                    <li key={code} className="flex items-center gap-2 rounded-full bg-[#F3EFFC] px-3 py-1.5 text-[13px] font-medium text-[#4C1D95]">
                      {code === ANYWHERE_INTERNATIONAL ? "🌍" : countryFlag(code)} {internationalLabels([code])[0]}
                      <button
                        type="button"
                        onClick={() => removeCountry(code)}
                        aria-label={`Retirer ${internationalLabels([code])[0]}`}
                        className="text-[#4C1D95]/60 hover:text-red-600"
                      >
                        ×
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {internationalCountries.includes(ANYWHERE_INTERNATIONAL) && (
                <p className="mt-2 text-[12px] text-zinc-500">Couvre tous les pays : ajouter un pays précis remplacera ce choix.</p>
              )}
              {internationalCountries.length === 0 && (
                <p className="mt-2 text-[12px] text-[#B45309]">
                  Choisissez « Partout à l&apos;international » ou au moins un pays, sinon l&apos;option ne sera pas enregistrée.
                </p>
              )}
            </div>
          )}
        </div>
      </ProfileCard>

      <ProfileCard title="Modes de travail" description="Comment vous acceptez d'intervenir. Aligné sur les modes proposés par les missions.">
        <div className="flex flex-wrap gap-2">
          {WORK_MODES.map((option) => (
            <button
              key={option.value}
              type="button"
              onClick={() => toggleWorkMode(option.value)}
              aria-pressed={workModes.includes(option.value)}
              className={`h-9 px-4 rounded-full text-[13px] font-medium border transition ${
                workModes.includes(option.value)
                  ? "bg-[#4C1D95] border-[#4C1D95] text-white"
                  : "bg-white border-zinc-200 text-zinc-600 hover:bg-zinc-50"
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </ProfileCard>

      <ProfileCard
        title="Déplacement"
        description="Comment vous vous rendez sur place. Déclaratif : cela informe le client, cela ne conditionne aucun droit."
      >
        <div className="flex flex-wrap gap-2">
          {DEPLACEMENTS.map((option) => (
            <button
              key={option.value}
              type="button"
              onClick={() =>
                setDeplacement((prev) =>
                  prev.includes(option.value) ? prev.filter((v) => v !== option.value) : [...prev, option.value]
                )
              }
              aria-pressed={deplacement.includes(option.value)}
              className={`h-9 px-4 rounded-full text-[13px] font-medium border transition ${
                deplacement.includes(option.value)
                  ? "bg-[#4C1D95] border-[#4C1D95] text-white"
                  : "bg-white border-zinc-200 text-zinc-600 hover:bg-zinc-50"
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </ProfileCard>

      <ProfileCard title="Disponibilité" description="Déclaratif : vous pourrez le changer à tout moment.">
        <Field label="Disponibilité" htmlFor="availability">
          <select
            id="availability"
            value={availability}
            onChange={(e) => setAvailability(e.target.value)}
            className={inputClass}
          >
            <option value="">Non précisée</option>
            {AVAILABILITIES.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </Field>
      </ProfileCard>

      <SaveRow saving={saving} message={msg} />
    </form>
  );
}
