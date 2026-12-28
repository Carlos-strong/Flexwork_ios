"use client";

import Link from "next/link";
import { BadgeCheck, Check } from "lucide-react";
import { Avatar } from "@/components/avatar";
import { countryFlag } from "@/lib/country-flag";
import { countryName } from "@/lib/world-countries";

// Carte prestataire — « Talents d'Afrique » (accueil) et résultats de /recherche.
//
// Refaite le 2026-12-28. Elle se lit de haut en bas en 5 zones, sans être chargée :
//
//   1. en-tête de confiance  photo (initiales en secours) · nom + badge vérifié collé au nom ·
//                            métier et ville dessous · « Disponible » à droite, s'il y a lieu
//   2. bio courte            2 à 3 lignes (140 caractères à la saisie, coupée à 3 lignes)
//   3. compétences           4 étiquettes au plus, issues du catalogue du métier
//   4. ligne de preuves      nouveau : identité vérifiée · portfolio · temps de réponse ;
//                            confirmé : note (avis) · missions réalisées
//   5. pied                  prix à gauche, bouton à droite, sous un trait fin
//
// Règles et données : src/lib/provider-card.ts. Rien n'est inventé : sans avis, pas de note ni
// de « 0 avis » ; « Disponible » est masqué plutôt que remplacé par « indisponible ».
//
// Toute la carte est cliquable (le lien du nom la couvre) ; le bouton est un second lien vers la
// même page, au-dessus — un <a> ne peut pas en contenir un autre.

// Ré-exporté pour les imports existants (propositions, devis).
export { countryFlag };

export type PersonCardProps = {
  name: string;
  countryCode?: string | null;
  avatarSrc?: string | null;
  initials: string;
  /** Métier principal déclaré ; repli sur la filière. */
  domain?: string | null;
  /** Filière (« Artisan »…) — repli du métier, et nom accessible. */
  roleLabel: string;
  city?: string | null;
  /** Bio courte du profil (`Profile.description`). */
  bio?: string | null;
  /** 4 compétences au plus (déjà tronquées par src/lib/provider-card.ts). */
  skills?: string[];
  /** Connexion récente et disponibilité déclarée — sinon le badge est masqué. */
  available?: boolean;
  /** Note moyenne réelle (Review), null si aucun avis — jamais fabriquée. */
  rating?: number | null;
  reviewCount?: number;
  missionsDone?: number;
  portfolioCount?: number;
  /** « ~1 h » — null tant que le temps de réponse n'est pas mesurable. */
  responseLabel?: string | null;
  /** Tarif indicatif : « 40 000 FCFA » et « jour » — null : « Sur devis ». */
  price?: { amount: string; unit: string | null } | null;
  href: string;
  ctaLabel?: string;
  className?: string;
};

export function PersonCard({
  name,
  countryCode,
  avatarSrc,
  initials,
  domain,
  roleLabel,
  city,
  bio,
  skills = [],
  available = false,
  rating,
  reviewCount = 0,
  missionsDone = 0,
  portfolioCount = 0,
  responseLabel,
  price,
  href,
  ctaLabel = "Voir le profil",
  className = "",
}: PersonCardProps) {
  const country = countryCode ? (countryName(countryCode) ?? countryCode) : null;
  const place = [city, country].filter(Boolean).join(", ");
  const confirmed = rating != null && reviewCount > 0;

  // Ligne de preuves selon l'ancienneté : un nouveau profil montre ce qui le rend fiable,
  // un profil confirmé ses résultats.
  const proofs: React.ReactNode[] = confirmed
    ? [
        <span key="note" className="font-semibold text-[#191224]">
          <span className="text-[#F5B301]" aria-hidden>
            ★
          </span>{" "}
          Note {rating!.toLocaleString("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} ({reviewCount} avis)
        </span>,
        ...(missionsDone > 0 ? [<span key="done">{missionsDone} mission{missionsDone > 1 ? "s" : ""} réalisée{missionsDone > 1 ? "s" : ""}</span>] : []),
      ]
    : [
        <span key="kyc" className="inline-flex items-center gap-1 font-semibold text-[#047857]">
          <Check size={15} strokeWidth={3} aria-hidden />
          Identité vérifiée
        </span>,
        ...(portfolioCount > 0 ? [<span key="pf">Portfolio : {portfolioCount} projet{portfolioCount > 1 ? "s" : ""}</span>] : []),
        ...(responseLabel ? [<span key="rt">Répond en {responseLabel}</span>] : []),
      ];

  return (
    <div
      className={`group relative flex h-full flex-col rounded-2xl border border-[#E7E2F0] bg-white p-5 shadow-sm transition hover:border-[#6D28D9]/40 hover:shadow-md ${className}`}
    >
      {/* 1. En-tête de confiance */}
      <div className="flex items-start gap-3">
        <div className="relative shrink-0">
          <Avatar src={avatarSrc} initials={initials} size={56} />
          {available && (
            <span className="absolute bottom-0 right-0 h-3.5 w-3.5 rounded-full border-2 border-white bg-[#22C55E]" aria-hidden />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            {/* Le nom passe à la ligne plutôt que d'être coupé : c'est la première chose lue. */}
            <h3 className="flex min-w-0 items-start gap-1.5 text-[17px] font-semibold leading-snug text-[#191224]">
              <Link
                href={href}
                className="line-clamp-2 break-words after:absolute after:inset-0 after:rounded-2xl group-hover:text-[#5B21B6] focus-visible:outline-none"
                style={{ textDecoration: "none", color: "inherit" }}
              >
                {name}
              </Link>
              <BadgeCheck size={19} className="mt-[3px] shrink-0 fill-[#6D28D9] text-white" aria-label="Identité vérifiée" />
            </h3>
            {available && (
              <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[#E7F7EF] px-2.5 py-1 text-[12px] font-semibold text-[#047857]">
                <span className="h-2 w-2 rounded-full bg-[#10B981]" aria-hidden />
                Disponible
              </span>
            )}
          </div>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[14px] leading-snug text-[#6B6478]">
            <span>{domain || roleLabel}</span>
            {place && (
              <>
                {/* Le séparateur suit la ville : passé à la ligne, il ne reste pas seul en bout. */}
                <span>
                  <span aria-hidden className="mr-1.5">·</span>
                  {countryCode && (
                    <span role="img" aria-label={country ?? undefined} className="mr-1">
                      {countryFlag(countryCode)}
                    </span>
                  )}
                  {place}
                </span>
              </>
            )}
          </p>
        </div>
      </div>

      {/* 2. Bio courte */}
      {bio && <p className="mt-4 line-clamp-3 text-[14px] leading-relaxed text-[#4A4258]">{bio}</p>}

      {/* 3. Compétences */}
      {skills.length > 0 && (
        <ul className="mt-4 flex flex-wrap gap-2" aria-label="Compétences">
          {skills.map((s) => (
            <li key={s} className="max-w-full truncate rounded-full bg-[#F0EAFF] px-3 py-1 text-[13px] font-semibold text-[#4C1D95]">
              {s}
            </li>
          ))}
        </ul>
      )}

      {/* 4. Ligne de preuves */}
      <p className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-[#6B6478]">
        {proofs.map((node, i) => (
          <span key={i} className="inline-flex items-center gap-2">
            {i > 0 && <span aria-hidden>·</span>}
            {node}
          </span>
        ))}
      </p>

      {/* 5. Pied : prix et bouton */}
      <div className="mt-auto pt-4">
        <div className="flex items-end justify-between gap-3 border-t border-[#E7E2F0] pt-4">
          <div className="min-w-0">
            {price ? (
              <>
                <p className="text-[12px] text-[#9A93A8]">À partir de</p>
                <p className="text-[19px] font-bold leading-tight text-[#191224]">
                  <span className="whitespace-nowrap">{price.amount}</span>
                  {price.unit && <span className="ml-1 whitespace-nowrap text-[13px] font-normal text-[#9A93A8]">/ {price.unit}</span>}
                </p>
              </>
            ) : (
              <p className="text-[16px] font-semibold text-[#191224]">Sur devis</p>
            )}
          </div>
          <Link
            href={href}
            aria-label={`${ctaLabel} — ${name}`}
            className="relative z-10 shrink-0 rounded-full bg-[#6D28D9] px-5 py-2.5 text-[14px] font-semibold text-white transition hover:bg-[#5B21B6]"
            style={{ textDecoration: "none" }}
          >
            {ctaLabel}
          </Link>
        </div>
      </div>
    </div>
  );
}
