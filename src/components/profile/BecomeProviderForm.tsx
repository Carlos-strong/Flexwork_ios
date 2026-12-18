"use client";

// Écran P4 — Choix du rôle (décision « Option C »).
//
// ── Ce que cet écran change ─────────────────────────────────────────────────────────────
//
// Le rôle est CLIENT par défaut, et il l'est pour tout le monde. Devenir prestataire est une
// ACTION explicite, pas un état déduit : un compte qui a ouvert un formulaire par curiosité
// n'a pas demandé à candidater. Avant cette route, il n'existait aucun chemin — `role`
// n'était écrit qu'à la création du compte, et un client qui voulait proposer ses services
// devait ouvrir un SECOND compte, avec une seconde vérification d'identité.
//
// ── Ce que cet écran ne promet pas ──────────────────────────────────────────────────────
//
// Ouvrir l'espace prestataire n'accorde AUCUNE vérification : le KYC reste à faire, et c'est
// lui — pas ce choix — qui autorise à candidater. Le texte le dit, pour qu'un utilisateur ne
// découvre pas le KYC au moment de sa première candidature.

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { PROVIDER_ROLES, PROVIDER_ROLE_LABELS } from "@/lib/provider-options";
import { withCallbackUrl } from "@/lib/safe-callback";

// Les libellés viennent de la source unique (PROVIDER_ROLE_LABELS) ; seules les descriptions
// vivent ici. Elles décrivent une FAÇON D'EXERCER, pas un métier : « Prestataire indépendant »
// ne dit plus « digital », et « Entreprise » ne dit plus « BTP » (renommage 2026-09-24).
const ROLE_DESCRIPTIONS: Record<string, string> = {
  expert_digital: "Vous travaillez à votre compte : conseil, études, développement, design, rédaction — à distance ou en hybride.",
  expert_btp_autres: "Vous engagez une structure : chantiers, études et suivi de travaux, expertise technique, avec une équipe.",
  artisan: "Plomberie, électricité, maçonnerie, peinture, carrelage — interventions sur site.",
  manoeuvre: "Aide, manutention, préparation de chantier — contrats au temps ou à la journée.",
};

const BECOME_ERRORS: Record<string, string> = {
  unauthenticated: "Votre session a expiré — reconnectez-vous.",
  invalid_payload: "Choisissez le type d'activité qui vous correspond.",
  already_provider: "Votre espace prestataire est déjà ouvert.",
  profile_below_minimum_age: "L'âge minimum requis pour cette filière n'est pas atteint.",
  // Un âge INCONNU n'est pas un âge insuffisant (2026-09-24). La date de naissance n'est
  // saisissable par personne côté utilisateur : elle est relevée sur la pièce d'identité par
  // l'équipe KYC. Sur les trois filières chantier, ce refus est donc la PREMIÈRE marche à
  // franchir — il doit dire quoi faire, et où.
  kyc_required_for_age:
    "Votre identité doit d'abord être vérifiée : la date de naissance est relevée sur votre pièce d'identité par l'équipe KYC. Ouvrez votre dossier — la filière s'activera ensuite.",
  // Identité DÉJÀ vérifiée, date manquante : renvoyer vers le dossier n'aurait aucun sens, il
  // n'y a plus rien à y déposer.
  birth_date_missing:
    "Votre identité est vérifiée, mais la date de naissance n'a pas été relevée sur votre pièce. Elle est obligatoire pour cette filière : signalez-le au support pour qu'elle soit complétée.",
};

// Vers où envoyer celui dont l'identité manque. Sans ce lien, le refus est une impasse : rien
// dans la navigation ne mène au dossier depuis cet écran.
const BECOME_ERROR_LINKS: Record<string, string> = {
  kyc_required_for_age: "/kyc",
};

// Choix fait sur /bienvenue, s'il y en a un (voir src/app/devenir-prestataire/page.tsx).
export type ProviderUsage = "provider" | "both";

const USAGE_TITLES: Record<ProviderUsage, string> = {
  provider: "Prestataire",
  both: "Client et prestataire",
};

export function BecomeProviderForm({
  returnTo = null,
  usage = null,
}: { returnTo?: string | null; usage?: ProviderUsage | null } = {}) {
  const router = useRouter();
  const [providerType, setProviderType] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok: boolean; href?: string } | null>(null);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!providerType) {
      setMsg({ text: "Choisissez le type d'activité qui vous correspond.", ok: false });
      return;
    }
    setSubmitting(true);
    setMsg(null);
    const res = await fetch("/api/profile/become-provider", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ providerType }),
    });
    if (res.ok) {
      // Direction l'onglet Domaines : c'est lui qui crée le profil, et donc la clé de
      // rapprochement dont tout le reste dépend. Présentation se remplit très bien après.
      // Arrivé ici depuis une mission (« Candidater » sur l'accueil) : retour sur la mission.
      // Navigation complète, pas router.push : la session en mémoire porte encore le rôle
      // client, et la page mission n'afficherait pas le formulaire de candidature.
      if (returnTo) {
        window.location.assign(returnTo);
        return;
      }
      router.push("/profile?tab=domaines&bienvenue=1");
      return;
    }
    const data = await res.json().catch(() => ({}));
    setSubmitting(false);
    setMsg({
      text: BECOME_ERRORS[data.error] ?? "Échec de l'activation. Réessayez dans un instant.",
      ok: false,
      href: BECOME_ERROR_LINKS[data.error],
    });
  }

  return (
    <div className="min-h-screen bg-zinc-50 py-10 px-4">
      <div className="mx-auto fluid-form [--fw:720px] space-y-5">
        {/* Le choix de /bienvenue est REPRIS (2026-12-18). L'ancien bloc « Vous êtes
            actuellement : CLIENT (PAR DÉFAUT) » contredisait l'utilisateur qui venait de choisir
            « Prestataire », et le « Bienvenue, votre compte est prêt » répétait l'écran précédent. */}
        <div>
          {usage ? (
            <>
              <p className="text-[13px] font-medium text-zinc-500">Vous avez choisi :</p>
              <h1 className="mt-1 inline-flex items-center rounded-full bg-[#4C1D95] px-4 py-1.5 text-[14px] font-semibold uppercase tracking-wider text-white">
                {USAGE_TITLES[usage]}
              </h1>
              <p className="mt-3 text-[14px] text-zinc-500">
                {usage === "both"
                  ? "Dernière étape : indiquez votre type d'activité. Vous pourrez toujours publier des missions comme client."
                  : "Dernière étape : indiquez votre type d'activité."}
              </p>
            </>
          ) : (
            <>
              <h1 className="text-[22px] font-bold text-[#191224]">Proposer mes services</h1>
              <p className="mt-1 text-[14px] text-zinc-500">
                Ouvrez votre espace prestataire. Votre compte client reste actif.
              </p>
            </>
          )}
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="bg-white rounded-[20px] border border-gray-100 p-6">
            <h2 className="text-[15px] font-semibold text-[#191224]">Votre type d&apos;activité</h2>
            <p className="mt-1 text-[13px] text-zinc-500">
              L&apos;espace prestataire permet de répondre aux missions et de publier des offres. Il faudra aussi vérifier votre identité.
            </p>

            <fieldset className="mt-4 space-y-2">
              <legend className="sr-only">Type d&apos;activité</legend>
              {PROVIDER_ROLES.map((role) => (
                <label
                  key={role}
                  className={`flex cursor-pointer items-start gap-3 rounded-xl border px-4 py-3 transition ${
                    providerType === role ? "border-[#4C1D95] bg-[#4C1D95]/5" : "border-zinc-200 hover:bg-zinc-50"
                  }`}
                >
                  <input
                    type="radio"
                    name="providerType"
                    value={role}
                    checked={providerType === role}
                    onChange={() => setProviderType(role)}
                    className="mt-0.5 accent-[#4C1D95]"
                  />
                  <span>
                    <span className="block text-[14px] font-medium text-[#191224]">
                      {PROVIDER_ROLE_LABELS[role] ?? role}
                    </span>
                    <span className="mt-0.5 block text-[13px] text-zinc-500">{ROLE_DESCRIPTIONS[role]}</span>
                  </span>
                </label>
              ))}
            </fieldset>

            <div className="mt-5 flex flex-wrap items-center gap-2">
              <button
                type="submit"
                disabled={submitting}
                className="h-10 px-5 rounded-full bg-[#4C1D95] text-white text-[14px] font-semibold hover:bg-[#3B1578] transition disabled:opacity-50"
              >
                {submitting ? "Activation..." : "Activer l'espace prestataire"}
              </button>
              {/* Venu de /bienvenue : on revient sur le choix, pas vers un « rester client » qui
                  le contredirait. Sinon (lien depuis une mission, le tableau de bord) : plus tard. */}
              <Link
                href={usage ? withCallbackUrl("/bienvenue", returnTo) : "/client/dashboard"}
                className="h-10 px-5 rounded-full bg-white border border-zinc-200 text-[14px] font-medium text-zinc-600 flex items-center hover:bg-zinc-50"
                style={{ textDecoration: "none" }}
              >
                {usage ? "← Modifier mon choix" : "Plus tard"}
              </Link>
            </div>
            {msg && (
              <div className={`mt-3 rounded-xl px-4 py-3 text-[13px] ${msg.ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`}>
                <p>{msg.text}</p>
                {msg.href && (
                  <Link href={msg.href} className="mt-2 inline-block font-semibold underline">
                    Vérifier mon identité →
                  </Link>
                )}
              </div>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
