"use client";

// Onglet 1 — Présentation (20 % du profil prestataire).
//
// Quatre critères, tous exigés pour que l'onglet compte : type de prestataire, photo de
// profil, titre professionnel, bio courte. C'est le barème arbitré, et il est appliqué
// côté serveur (src/lib/provider-profile-completion.ts) — cet écran ne fait que l'afficher.
//
// La photo n'est pas enregistrée par POST /api/profile : elle vit sur `User.avatarPath` et
// passe par /api/profile/avatar, tout de suite appliquée (pas de bouton « Enregistrer » pour
// une image, l'envoi EST l'enregistrement). Les trois autres champs partent ensemble.

import { useRef, useState } from "react";
import { BIO_MAX_CHARS } from "@/lib/provider-card-rules";
import { Avatar } from "@/components/avatar";
import { PROVIDER_KINDS, PROVIDER_KIND_LABELS, providerKindForRole } from "@/lib/provider-options";
import { LANGUAGES, LANGUAGE_LEVELS, MAX_LANGUAGES, readLanguages, type SpokenLanguage } from "@/lib/languages";
import {
  Field,
  ProfileCard,
  SaveRow,
  btnSecondary,
  inputClass,
  PROFILE_ERROR_MESSAGES,
  type ProviderIdentity,
  type ProviderProfile,
} from "@/components/profile/profile-shared";
import { initials } from "@/lib/initials";

export function PresentationTab({
  profile,
  identity,
  onSaved,
  onIdentity,
}: {
  profile: ProviderProfile | null;
  identity: ProviderIdentity | null;
  onSaved: (profile: ProviderProfile) => void;
  onIdentity: (identity: ProviderIdentity) => void;
}) {
  const [providerKind, setProviderKind] = useState(profile?.providerKind ?? "");
  // Type de prestataire (2026-12-18) : déjà répondu à l'activation de l'espace (type
  // d'activité). Il s'affiche donc comme une réponse acquise, modifiable sur demande, au lieu
  // d'une question « À compléter » qui reposait la même question.
  const derivedKind = providerKindForRole(identity?.role);
  const effectiveKind = providerKind || derivedKind || "";
  const [editingKind, setEditingKind] = useState(false);
  const [title, setTitle] = useState(profile?.title ?? "");
  const [description, setDescription] = useState(profile?.description ?? "");
  // Second texte long, distinct de la bio courte : celle-ci tient sur une carte, celui-ci
  // développe la méthode et les réalisations sur le profil complet. Un seul champ ne peut pas
  // servir les deux — court partout, il ne dit rien ; long partout, il noie les cartes.
  const [overview, setOverview] = useState(profile?.overview ?? "");
  // Langues parlées (2026-11-08) — partie de la biographie, comme la photo et la bio.
  const [languages, setLanguages] = useState<SpokenLanguage[]>(() => readLanguages(profile?.languages));
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarMsg, setAvatarMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const bioLength = description.trim().length;
  const overviewLength = overview.trim().length;
  // Seuil du barème serveur (src/lib/provider-profile-completion.ts) pour la bio courte.
  const BIO_MIN = 40;
  // Modifications non enregistrées : comparées à la dernière version renvoyée par le serveur
  // (`profile` est remplacé par la réponse de chaque enregistrement réussi).
  const dirty =
    providerKind !== (profile?.providerKind ?? "") ||
    title.trim() !== (profile?.title ?? "").trim() ||
    description.trim() !== (profile?.description ?? "").trim() ||
    overview.trim() !== (profile?.overview ?? "").trim() ||
    JSON.stringify(languages) !== JSON.stringify(readLanguages(profile?.languages));

  async function handleAvatarSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // permet de resélectionner le même fichier ensuite
    if (!file) return;
    setAvatarBusy(true);
    setAvatarMsg(null);
    const formData = new FormData();
    formData.append("file", file);
    const res = await fetch("/api/profile/avatar", { method: "POST", body: formData });
    setAvatarBusy(false);
    if (res.ok) {
      const data = await res.json();
      if (identity) onIdentity({ ...identity, avatarUrl: data.avatarUrl });
      setAvatarMsg({ text: "Photo de profil mise à jour.", ok: true });
    } else {
      const data = await res.json().catch(() => ({}));
      setAvatarMsg({
        text:
          data.error === "unsupported_file_type"
            ? "Format non supporté — JPG, PNG ou WEBP uniquement."
            : data.error === "file_too_large"
              ? "Fichier trop volumineux — 2 Mo maximum."
              : "Échec de l'envoi de la photo.",
        ok: false,
      });
    }
  }

  async function handleAvatarRemove() {
    setAvatarBusy(true);
    setAvatarMsg(null);
    const res = await fetch("/api/profile/avatar", { method: "DELETE" });
    setAvatarBusy(false);
    if (res.ok) {
      if (identity) onIdentity({ ...identity, avatarUrl: null });
      setAvatarMsg({ text: "Photo de profil retirée.", ok: true });
    } else {
      setAvatarMsg({ text: "Échec de la suppression.", ok: false });
    }
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    const res = await fetch("/api/profile", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        // Chaîne vide et `undefined` ne veulent PAS dire la même chose ici : la route fait un
        // `update({ data })`, donc une clé absente laisse la colonne intacte. Pour VIDER un
        // titre, il faut donc envoyer la chaîne vide — que le barème de complétion compte
        // comme non renseignée (il ignore les chaînes blanches).
        providerKind: effectiveKind || undefined,
        title: title.trim(),
        description: description.trim(),
        overview: overview.trim(),
        languages,
      }),
    });
    setSaving(false);
    if (res.ok) {
      onSaved(await res.json());
      setMsg({ text: "Présentation enregistrée.", ok: true });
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

  // Mise en page (2026-11-07) : trois cartes au lieu de quatre. La photo et le titre forment
  // ensemble l'en-tête de la carte que voient les clients — ils sont réunis ; la présentation
  // détaillée rejoint la bio (son titre de carte répétait mot pour mot celui du champ). Chaque
  // carte porte la coche de ses critères du barème, et chaque compteur est collé à son champ.
  return (
    <form onSubmit={handleSubmit} className="space-y-4 sm:space-y-5">
      <ProfileCard
        title="Photo et titre"
        description="Ce que le client voit en premier, sur vos candidatures, vos offres et votre profil public."
        aside={<Criterion done={!!identity?.avatarUrl && title.trim().length > 0} />}
      >
        <div className="flex items-center gap-4">
          <Avatar src={identity?.avatarUrl ?? null} initials={initials(identity?.firstname, identity?.lastname)} size={64} />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={handleAvatarSelect}
              />
              <button type="button" disabled={avatarBusy} className={btnSecondary} onClick={() => fileRef.current?.click()}>
                {avatarBusy ? "Envoi..." : identity?.avatarUrl ? "Changer la photo" : "Ajouter une photo"}
              </button>
              {identity?.avatarUrl && (
                <button
                  type="button"
                  disabled={avatarBusy}
                  className="h-10 px-3 rounded-full text-[14px] font-medium text-zinc-500 hover:text-red-600 transition"
                  onClick={handleAvatarRemove}
                >
                  Retirer
                </button>
              )}
            </div>
            {/* La photo s'applique dès l'envoi — le dire évite de la croire liée au bouton du bas. */}
            <p className="mt-1.5 text-[13px] text-zinc-500">JPG, PNG ou WEBP · 2 Mo max · enregistrée dès l&apos;envoi</p>
          </div>
        </div>
        {avatarMsg && (
          <p className={`mt-3 text-[13px] ${avatarMsg.ok ? "text-emerald-700" : "text-red-600"}`} role="status">
            {avatarMsg.text}
          </p>
        )}

        <div className="mt-5">
          <Field label="Titre professionnel" htmlFor="title" hint="Une ligne, votre métier et ce qui vous distingue.">
            <input
              id="title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={120}
              className={inputClass}
              placeholder="Ex. : Électricien certifié, installations domestiques"
            />
          </Field>
        </div>
      </ProfileCard>

      <ProfileCard
        title="Type de prestataire"
        description="Déclaratif : cela change la façon dont vous vous présentez, pas vos droits."
        aside={<Criterion done={!!effectiveKind} />}
      >
        {effectiveKind && !editingKind ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="inline-flex items-center rounded-full border border-[#4C1D95] bg-[#4C1D95]/5 px-3.5 py-1.5 text-[14px] font-medium text-[#191224]">
                {PROVIDER_KIND_LABELS[effectiveKind] ?? effectiveKind}
              </span>
              {!providerKind && (
                <p className="mt-1.5 text-[12px] text-zinc-500">Repris du type d&apos;activité choisi à l&apos;ouverture de votre espace.</p>
              )}
            </div>
            <button type="button" onClick={() => setEditingKind(true)} className={btnSecondary}>
              Modifier
            </button>
          </div>
        ) : (
        <div className="grid grid-cols-2 gap-2">
          {PROVIDER_KINDS.map((option) => (
            <label
              key={option.value}
              className={`flex items-center gap-2.5 px-3 sm:px-4 py-3 rounded-xl border text-[14px] leading-tight cursor-pointer transition-colors duration-200 ${
                effectiveKind === option.value
                  ? "border-[#4C1D95] bg-[#4C1D95]/5 text-[#191224] font-medium"
                  : "border-zinc-200 text-zinc-600 hover:bg-zinc-50"
              }`}
            >
              <input
                type="radio"
                name="providerKind"
                value={option.value}
                checked={effectiveKind === option.value}
                onChange={() => setProviderKind(option.value)}
                className="accent-[#4C1D95] shrink-0"
              />
              {option.label}
            </label>
          ))}
        </div>
        )}
      </ProfileCard>

      <ProfileCard title="Présentation" aside={<Criterion done={bioLength >= BIO_MIN} />}>
        <div className="space-y-5">
          <div>
            <CounterLabel htmlFor="description" label="Bio courte">
              {/* Deux bornes : le minimum du barème serveur (une bio d'un mot ne compte pas) et le
                  plafond de la carte, où la bio est coupée à 3 lignes. */}
              <span className={bioLength > BIO_MAX_CHARS ? "text-red-600" : bioLength >= BIO_MIN ? "text-emerald-600" : "text-zinc-400"}>
                {bioLength} / {BIO_MAX_CHARS}
              </span>
            </CounterLabel>
            <textarea
              id="description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
              maxLength={BIO_MAX_CHARS}
              className={textareaClass}
              placeholder="Designer UX/UI spécialisée en applications mobiles. Maquettes prêtes à développer, livrées sur Figma."
            />
            {/* La formule évite les « motivée, sérieuse et passionnée » qui ne disent rien au client :
                ce qu'on fait, puis ce qu'on livre. */}
            <div className="mt-2 rounded-xl border border-[#DDD6FE] bg-[#F7F4FF] p-3 text-[13px] leading-snug text-[#4A4258]">
              <p className="font-semibold text-[#191224]">Formule : [Métier + spécialité]. [Résultat ou livrable + outil].</p>
              <p className="mt-1.5">
                <span className="font-semibold text-[#047857]">✓ Qui vend :</span> « Plombier spécialisé en salles de bain. Rénovation
                complète en 5 jours, garantie 3 mois sur les raccords. »
              </p>
              <p className="mt-1">
                <span className="font-semibold text-[#B42318]">✗ À éviter :</span> « Passionné et sérieux, je réalise tous vos projets avec
                créativité. »
              </p>
              <p className="mt-1.5 text-zinc-500">Affichée sur votre carte (3 lignes au plus) et en tête de votre profil.</p>
            </div>
            {bioLength > BIO_MAX_CHARS && (
              <p className="mt-1.5 text-[13px] font-medium text-red-600">
                Votre bio dépasse {BIO_MAX_CHARS} caractères : raccourcissez-la pour pouvoir enregistrer.
              </p>
            )}
          </div>

          {/* Le modèle en demande 500 caractères pour un profil abouti — mais l'exiger d'emblée
              découragerait : le barème de complétion ne s'appuie pas sur ce champ, et le
              compteur suffit à montrer où l'on en est. */}
          <div>
            <CounterLabel htmlFor="overview" label="Présentation détaillée" optional>
              <span className={overviewLength >= 500 ? "text-emerald-600" : "text-zinc-400"}>
                {overviewLength} / 500 conseillés
              </span>
            </CounterLabel>
            <textarea
              id="overview"
              value={overview}
              onChange={(e) => setOverview(e.target.value)}
              maxLength={5000}
              rows={5}
              className={textareaClass}
              placeholder="Votre méthode, vos réalisations, votre façon de travailler — sans liens ni listes."
            />
            <p className="mt-1.5 text-[13px] leading-snug text-zinc-500">Sur votre profil complet. Commencez court, complétez plus tard.</p>
          </div>
        </div>
      </ProfileCard>

      <ProfileCard
        title="Langues parlées"
        description="Les langues dans lesquelles vous pouvez échanger avec un client et travailler."
      >
        {languages.length > 0 && (
          <ul className="mb-3 space-y-2">
            {languages.map((l, i) => (
              <li key={l.code} className="flex flex-wrap items-center gap-2">
                <span className="min-w-[110px] text-[14px] font-medium text-[#191224]">
                  {LANGUAGES.find((x) => x.code === l.code)?.label ?? l.code}
                </span>
                <select
                  aria-label={`Niveau en ${LANGUAGES.find((x) => x.code === l.code)?.label ?? l.code}`}
                  value={l.niveau}
                  onChange={(e) =>
                    setLanguages((prev) => prev.map((x, j) => (j === i ? { ...x, niveau: e.target.value as SpokenLanguage["niveau"] } : x)))
                  }
                  className={`${inputClass} !w-auto`}
                >
                  {LANGUAGE_LEVELS.map((lv) => (
                    <option key={lv.value} value={lv.value}>
                      {lv.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => setLanguages((prev) => prev.filter((_, j) => j !== i))}
                  className="text-[13px] text-red-500 hover:underline"
                >
                  Retirer
                </button>
              </li>
            ))}
          </ul>
        )}
        {languages.length < MAX_LANGUAGES ? (
          <select
            aria-label="Ajouter une langue"
            value=""
            onChange={(e) => {
              const code = e.target.value;
              if (code) setLanguages((prev) => [...prev, { code, niveau: prev.length === 0 ? "natif" : "courant" }]);
            }}
            className={`${inputClass} sm:max-w-xs`}
          >
            <option value="">+ Ajouter une langue</option>
            {LANGUAGES.filter((x) => !languages.some((l) => l.code === x.code)).map((x) => (
              <option key={x.code} value={x.code}>
                {x.label}
              </option>
            ))}
          </select>
        ) : (
          <p className="text-[13px] text-zinc-500">{MAX_LANGUAGES} langues maximum.</p>
        )}
      </ProfileCard>

      <SaveRow saving={saving} message={msg} dirty={dirty} sticky />
    </form>
  );
}

const textareaClass =
  "w-full px-3 py-2.5 rounded-xl border border-zinc-200 text-[14px] resize-y focus:outline-none focus:ring-2 focus:ring-[#4C1D95]/20 focus:border-[#4C1D95] transition";

/** Libellé d'un champ texte long avec son compteur aligné à droite, au plus près de la saisie. */
function CounterLabel({
  htmlFor,
  label,
  optional,
  children,
}: {
  htmlFor: string;
  label: string;
  optional?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="mb-1.5 flex items-baseline justify-between gap-3">
      <label htmlFor={htmlFor} className="text-[14px] font-medium text-zinc-700">
        {label} {optional && <span className="font-normal text-zinc-400">(facultatif)</span>}
      </label>
      <span className="shrink-0 text-[13px] tabular-nums">
        {children}
      </span>
    </div>
  );
}

/** Pastille « critère du barème rempli / à compléter », en tête de carte. */
function Criterion({ done }: { done: boolean }) {
  return done ? (
    <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[12px] font-medium text-emerald-700">✓ Complet</span>
  ) : (
    <span className="shrink-0 rounded-full bg-zinc-100 px-2 py-0.5 text-[12px] font-medium text-zinc-500">À compléter</span>
  );
}

