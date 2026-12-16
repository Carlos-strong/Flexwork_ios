"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowRight, Check, Clock } from "lucide-react";
import { currentCallbackUrl, withCallbackUrl } from "@/lib/safe-callback";

// ── P4 — Choix de l'usage (2026-09-23) ────────────────────────────────────────────────────
//
// Dernier écran de l'inscription, après la vérification du code. Il matérialise la décision
// « Option C » : le compte vient de s'ouvrir en CLIENT (le formulaire ne demande plus aucun
// rôle), et c'est ICI — une fois le compte vérifié, jamais avant — que l'usage se déclare.
//
// Pourquoi trois cartes et pas un sélecteur de rôle à l'inscription :
//   - « client » n'est pas un choix, c'est l'état par défaut : la carte le dit (« Défaut »)
//     au lieu de le faire deviner ;
//   - « les deux » est le cas normal d'un artisan qui achète aussi des fournitures — il ne
//     doit pas avoir à créer un second compte ;
//   - un seul compte, jamais deux : c'est la règle « single account » du modèle.
//
// ⚠️ Choisir « prestataire » ou « les deux » ne renseigne PAS le rôle : il faut encore la
// filière (expert digital, artisan, manœuvre…), qui est une décision métier portée par
// /devenir-prestataire. Cet écran déclare l'intention, l'écran suivant la qualifie. Les deux
// sont donc enchaînés — pas fusionnés — et « plus tard » reste possible à tout moment depuis
// le tableau de bord.

type Usage = "client" | "provider" | "both";

const USAGES: { id: Usage; badge: string; title: string; sub: string; desc: string }[] = [
  {
    id: "client",
    badge: "Défaut",
    title: "Je cherche un prestataire",
    sub: "→ Client",
    desc: "Publiez une mission, fonds sécurisés.",
  },
  {
    id: "provider",
    badge: "Recommandé",
    title: "Je propose mes services",
    sub: "→ Prestataire",
    desc: "Proposez vos services, à votre rythme.",
  },
  {
    id: "both",
    badge: "Mixte",
    title: "Les deux",
    sub: "→ Double espace",
    desc: "Basculez entre les deux espaces.",
  },
];

export default function BienvenuePage() {
  const router = useRouter();
  // « Client » est l'état par défaut du compte : la carte est présélectionnée (2026-12-16).
  const [usage, setUsage] = useState<Usage | null>("client");
  // Nom affiché dans « Hello … » : lu depuis /api/users/me (la session ne porte pas le nom).
  const [displayName, setDisplayName] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  // Destination d'origine (2026-11-03) : un visiteur qui a cliqué « Candidater » ou
  // « Commander » sur l'accueil s'est inscrit en chemin — il y retourne une fois l'usage
  // choisi, au lieu d'atterrir sur un tableau de bord vide. Candidater exige l'espace
  // prestataire : depuis une mission, la carte prestataire est présélectionnée.
  const [callbackUrl, setCallbackUrl] = useState<string | null>(null);
  useEffect(() => {
    const cb = currentCallbackUrl();
    setCallbackUrl(cb);
    // Publier une mission (/missions/new) est un usage CLIENT ; ouvrir une mission existante
    // pour y candidater est un usage prestataire.
    if (cb?.startsWith("/missions/new")) setUsage("client");
    else if (cb?.startsWith("/missions/")) setUsage("provider");

    let cancelled = false;
    fetch("/api/users/me")
      .then(async (r) => (r.ok ? ((await r.json()) as { firstname?: string | null; lastname?: string | null }) : null))
      .then((me) => {
        if (cancelled || !me) return;
        const name = [me.firstname?.trim(), me.lastname?.trim()].filter(Boolean).join(" ");
        if (name) setDisplayName(name);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  function continueTo(_usage: Usage) {
    setLeaving(true);
    // « client » mène directement au tableau de bord (ou à la destination d'origine) : rien à
    // activer, c'est déjà l'état du compte. Les deux autres passent par la qualification de la
    // filière, qui relaie la destination d'origine.
    router.push(
      usage === "client" ? callbackUrl ?? "/client/dashboard" : withCallbackUrl("/devenir-prestataire", callbackUrl, "returnTo")
    );
  }

  return (
    <div className="min-h-screen bg-[#F6F5FA] flex items-center justify-center p-4 md:p-8">
      <div className="w-full max-w-[820px] bg-white border border-[#E7E2F0] rounded-xl p-6 md:p-8">
        <h1 className="text-[30px] md:text-[34px] leading-tight font-bold text-[#191224]">
          Hello{displayName && <> <span className="text-[#6D28D9]">{displayName}</span></>} 👋
        </h1>
        <p className="mt-1 text-[17px] font-semibold text-[#191224]">Bienvenue sur Jobkito</p>
        <p className="mt-2 text-[14px] text-slate-500">Comment voulez-vous utiliser Jobkito ?</p>

        <div className="mt-6 grid md:grid-cols-3 gap-3" role="radiogroup" aria-label="Choix de l'usage">
          {USAGES.map((u) => {
            const selected = usage === u.id;
            return (
              <button
                key={u.id}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => setUsage(u.id)}
                className={`relative text-left rounded-xl border p-4 pb-9 transition ${
                  selected
                    ? "border-[#4C1D95] bg-white ring-2 ring-[#4C1D95]/15 shadow-sm"
                    : "border-[#E7E2F0] bg-white hover:border-slate-300"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-[13px] font-semibold text-[#191224]">{u.sub}</span>
                  <span className="text-[11px] px-2 py-0.5 rounded-full bg-[#191224] text-white">{u.badge}</span>
                </div>
                <div className="mt-3 text-[15px] font-bold text-[#191224]">{u.title}</div>
                <div className="mt-1 text-[12px] text-slate-500">{u.desc}</div>
                {selected && (
                  <span className="absolute bottom-3 right-3 inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#6D28D9] text-white">
                    <Check className="h-3.5 w-3.5" strokeWidth={3} aria-hidden />
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="mt-5 rounded-xl bg-[#F0EAFF]/60 border border-[#E7E2F0] px-4 py-3 text-[12px] leading-5 text-slate-600">
          <span className="font-semibold text-[#191224]">Un seul compte, changez à tout moment.</span> Votre espace
          client et votre espace prestataire vivent sur la même identité vérifiée.
        </div>

        <div className="mt-6 flex items-center justify-between">
          <Link
            href={callbackUrl ?? "/client/dashboard"}
            className="h-11 px-4 inline-flex items-center gap-2 rounded-xl border border-[#E7E2F0] text-sm text-slate-700 hover:bg-slate-50"
          >
            <Clock className="h-4 w-4" aria-hidden />
            Plus tard
          </Link>
          <button
            type="button"
            disabled={!usage || leaving}
            onClick={() => continueTo(usage!)}
            className="h-11 px-6 inline-flex items-center gap-2 rounded-full bg-[#6D28D9] text-white text-sm font-semibold hover:bg-[#5B21B6] transition disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {leaving ? "Un instant…" : <>Continuer <ArrowRight className="h-4 w-4" aria-hidden /></>}
          </button>
        </div>
      </div>
    </div>
  );
}
