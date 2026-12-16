"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeftRight, ArrowRight, BriefcaseBusiness, Check, HelpCircle, Info, Star, UserSearch, type LucideIcon } from "lucide-react";
import { JobkitoLogo } from "@/components/brand/JobkitoLogo";
import { Avatar } from "@/components/avatar";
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
//
// Mise en page (2026-12-16) : maquette « Hello … / Bienvenue sur Jobkito » — barre de marque,
// titre centré, trois cartes à icône, badges différenciés (Défaut / ★ Recommandé / Mixte).
// « Client » reste présélectionné : c'est l'état réel du compte, et présélectionner
// « Prestataire » enverrait un client pressé vers la qualification de filière. Depuis une
// mission (callbackUrl), « Prestataire » est présélectionné, comme avant.

type Usage = "client" | "provider" | "both";

const USAGES: {
  id: Usage;
  badge: string;
  badgeClass: string;
  badgeStar?: boolean;
  title: string;
  sub: string;
  desc: string;
  icon: LucideIcon;
  iconClass: string;
}[] = [
  {
    id: "client",
    badge: "Défaut",
    badgeClass: "bg-slate-100 text-slate-600",
    title: "Je cherche un prestataire",
    sub: "Client",
    desc: "Publiez une mission, fonds sécurisés.",
    icon: UserSearch,
    iconClass: "bg-[#F0EAFF] text-[#4C1D95]",
  },
  {
    id: "provider",
    badge: "Recommandé",
    badgeClass: "bg-[#6D28D9] text-white",
    badgeStar: true,
    title: "Je propose mes services",
    sub: "Prestataire",
    desc: "Proposez vos services, à votre rythme.",
    icon: BriefcaseBusiness,
    iconClass: "bg-[#F0EAFF] text-[#4C1D95]",
  },
  {
    id: "both",
    badge: "Mixte",
    badgeClass: "bg-[#E6F0FF] text-[#1D4ED8]",
    title: "Les deux",
    sub: "Double espace",
    desc: "Basculez entre les deux espaces.",
    icon: ArrowLeftRight,
    iconClass: "bg-[#E6F0FF] text-[#1D4ED8]",
  },
];

function initialsOf(name: string | null): string {
  if (!name) return "…";
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
}

export default function BienvenuePage() {
  const router = useRouter();
  // « Client » est l'état par défaut du compte : la carte est présélectionnée (2026-12-16).
  const [usage, setUsage] = useState<Usage | null>("client");
  // Nom affiché dans « Hello … » : lu depuis /api/users/me (la session ne porte pas le nom).
  const [displayName, setDisplayName] = useState<string | null>(null);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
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
      .then(async (r) =>
        r.ok ? ((await r.json()) as { firstname?: string | null; lastname?: string | null; avatarUrl?: string | null }) : null
      )
      .then((me) => {
        if (cancelled || !me) return;
        const name = [me.firstname?.trim(), me.lastname?.trim()].filter(Boolean).join(" ");
        if (name) setDisplayName(name);
        setAvatarUrl(me.avatarUrl ?? null);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  function continueTo() {
    setLeaving(true);
    // « client » mène directement au tableau de bord (ou à la destination d'origine) : rien à
    // activer, c'est déjà l'état du compte. Les deux autres passent par la qualification de la
    // filière, qui relaie la destination d'origine.
    router.push(
      usage === "client" ? callbackUrl ?? "/client/dashboard" : withCallbackUrl("/devenir-prestataire", callbackUrl, "returnTo")
    );
  }

  return (
    <div className="relative min-h-screen overflow-hidden bg-[#FAF9FD]">
      {/* Halos décoratifs de la maquette — purement visuels. */}
      <div aria-hidden className="pointer-events-none absolute -top-40 -right-32 h-[420px] w-[420px] rounded-full bg-[#EDE5FF] opacity-70 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute -bottom-48 -left-40 h-[460px] w-[460px] rounded-full bg-[#F1ECFB] opacity-80 blur-3xl" />

      <header className="relative z-10 flex items-center justify-between border-b border-[#EFEBF6] bg-white/70 px-4 py-3 backdrop-blur md:px-8">
        <Link href="/" aria-label="Accueil Jobkito">
          <JobkitoLogo variant="wordmark" className="h-7" priority />
        </Link>
        <div className="flex items-center gap-3">
          <Link href="/faq" aria-label="Aide" className="inline-flex h-8 w-8 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100">
            <HelpCircle className="h-[18px] w-[18px]" aria-hidden />
          </Link>
          <div className="flex items-center gap-2">
            <Avatar src={avatarUrl} initials={initialsOf(displayName)} size={30} gradient="from-[#191224] to-[#2E2140]" />
            {displayName && <span className="hidden text-[13px] font-medium text-[#191224] sm:inline">{displayName}</span>}
          </div>
        </div>
      </header>

      <main className="relative z-10 mx-auto flex w-full max-w-[860px] flex-col items-center px-4 py-10 md:py-16">
        <h1 className="text-center text-[30px] font-extrabold leading-tight text-[#191224] md:text-[38px]">
          Hello{displayName ? ` ${displayName}` : ""} <span aria-hidden>👋</span>
        </h1>
        <p className="mt-1 text-center text-[19px] font-bold text-[#191224] md:text-[22px]">
          Bienvenue sur <span className="text-[#6D28D9]">Jobkito</span>
        </p>
        <p className="mt-2 text-center text-[14px] text-slate-500">Comment voulez-vous utiliser Jobkito ?</p>

        <div className="mt-8 grid w-full gap-3 md:grid-cols-3 md:gap-4" role="radiogroup" aria-label="Choix de l'usage">
          {USAGES.map((u) => {
            const selected = usage === u.id;
            const Icon = u.icon;
            return (
              <button
                key={u.id}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => setUsage(u.id)}
                className={`relative flex flex-col items-center rounded-2xl border p-4 pb-8 text-center transition ${
                  selected
                    ? "border-[#6D28D9] bg-[#F7F3FF] ring-2 ring-[#6D28D9]/15 shadow-sm"
                    : "border-[#E7E2F0] bg-white hover:border-[#CFC4E6]"
                }`}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="text-[12px] font-semibold text-[#191224]">→ {u.sub}</span>
                  <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${u.badgeClass}`}>
                    {u.badgeStar && <Star className="h-3 w-3 fill-current" aria-hidden />}
                    {u.badge}
                  </span>
                </div>
                <span className={`mt-5 inline-flex h-14 w-14 items-center justify-center rounded-full ${u.iconClass}`}>
                  <Icon className="h-7 w-7" strokeWidth={1.7} aria-hidden />
                </span>
                <span className="mt-4 text-[15px] font-bold leading-snug text-[#191224]">{u.title}</span>
                <span className="mt-1 text-[12.5px] text-slate-500">{u.desc}</span>
                {selected && (
                  <span className="absolute bottom-3 right-3 inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#6D28D9] text-white">
                    <Check className="h-3.5 w-3.5" strokeWidth={3} aria-hidden />
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <p className="mt-5 inline-flex items-center gap-1.5 text-[12.5px] text-slate-500">
          <Info className="h-3.5 w-3.5" aria-hidden />
          Un seul compte, changez à tout moment.
        </p>

        <div className="mt-6 flex items-center justify-center gap-3">
          <Link
            href={callbackUrl ?? "/client/dashboard"}
            className="inline-flex h-11 items-center rounded-xl border border-[#E7E2F0] bg-white px-5 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Plus tard
          </Link>
          <button
            type="button"
            disabled={!usage || leaving}
            onClick={continueTo}
            className="inline-flex h-11 items-center gap-2 rounded-xl bg-[#6D28D9] px-6 text-sm font-semibold text-white transition hover:bg-[#5B21B6] disabled:cursor-not-allowed disabled:opacity-40"
          >
            {leaving ? "Un instant…" : <>Continuer <ArrowRight className="h-4 w-4" aria-hidden /></>}
          </button>
        </div>
      </main>
    </div>
  );
}
