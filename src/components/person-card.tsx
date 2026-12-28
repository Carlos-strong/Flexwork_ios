"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import {
  BadgeCheck,
  Briefcase,
  ChefHat,
  ChevronLeft,
  ChevronRight,
  Code2,
  Factory,
  FlaskConical,
  GraduationCap,
  HandHeart,
  Hammer,
  HardHat,
  HeartPulse,
  Megaphone,
  Package,
  Shield,
  ShieldCheck,
  Sparkles,
  SprayCan,
  Sprout,
  Truck,
  Wrench,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { Avatar } from "@/components/avatar";
import { countryFlag } from "@/lib/country-flag";
import { countryName } from "@/lib/world-countries";
import { CARD_MAX_SKILLS } from "@/lib/provider-card-rules";
import { buildCardSlides, type SlideIcon, type SlideTile } from "@/lib/provider-card-slides";

// Carte prestataire — « Talents d'Afrique » (accueil) et résultats de /recherche.
//
// Refaite le 2026-12-28 (seconde maquette). De haut en bas :
//
//   1. en-tête      photo (initiales en secours, point vert si disponible) · nom + coche ·
//                   « ★ 4,9 (27 avis) · Lomé, Togo » — sans avis : métier · ville ;
//                   à droite « Pro vérifié » (badge accordé) sinon « Disponible », s'il y a lieu
//   2. titre + bio  titre du profil en gras, bio courte coupée à 2 lignes
//   3. compétences  3 étiquettes, puis « +N » pour les suivantes
//   4. diapos       photos téléversées du portfolio, sinon visuels du métier
//                   (src/lib/provider-card-slides.ts) — une image entière par diapo, flèches, points
//   5. pied         « À partir de 40 000 FCFA / jour » · « Paiement sécurisé jusqu'à validation »,
//                   bouton à droite
//
// Rien n'est inventé : sans avis, pas de note ni de « 0 avis » ; « Disponible » est masqué plutôt
// que remplacé par « indisponible » ; une vignette par défaut ne se présente pas comme un projet.
//
// Toute la carte est cliquable (le lien du nom la couvre) ; les diapos et le bouton passent
// au-dessus — la diapo pour pouvoir glisser d'une image à l'autre sans ouvrir le profil.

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
  /** Titre du profil ; repli sur le métier. */
  title?: string | null;
  /** Bio courte du profil (`Profile.description`). */
  bio?: string | null;
  /** Compétences du profil (la carte en montre 3, puis « +N »). */
  skills?: string[];
  /** Nombre total de compétences, pour « +N ». */
  skillCount?: number;
  /** Badge « Pro vérifié » accordé (Profile.badgeStatus). */
  verifiedPro?: boolean;
  /** Connexion récente et disponibilité déclarée — sinon le badge est masqué. */
  available?: boolean;
  /** Note moyenne réelle (Review), null si aucun avis — jamais fabriquée. */
  rating?: number | null;
  reviewCount?: number;
  /** « ~1 h » — null tant que le temps de réponse n'est pas mesurable. */
  responseLabel?: string | null;
  /** Photos téléversées du portfolio (URL servies par /api/profile/portfolio-image). */
  portfolioImages?: string[];
  /** Catégorie du métier : visuels par défaut. */
  category?: string | null;
  /** Tarif indicatif : « 40 000 FCFA » et « jour » — null : « Sur devis ». */
  price?: { amount: string; unit: string | null } | null;
  href: string;
  ctaLabel?: string;
  className?: string;
};

const ICONS: Record<SlideIcon, LucideIcon> = {
  code: Code2,
  megaphone: Megaphone,
  hardhat: HardHat,
  zap: Zap,
  hammer: Hammer,
  package: Package,
  wrench: Wrench,
  sparkles: Sparkles,
  heart: HeartPulse,
  graduation: GraduationCap,
  spray: SprayCan,
  chef: ChefHat,
  truck: Truck,
  sprout: Sprout,
  shield: Shield,
  briefcase: Briefcase,
  factory: Factory,
  flask: FlaskConical,
  "hand-heart": HandHeart,
};

export function PersonCard({
  name,
  countryCode,
  avatarSrc,
  initials,
  domain,
  roleLabel,
  city,
  title,
  bio,
  skills = [],
  skillCount,
  verifiedPro = false,
  available = false,
  rating,
  reviewCount = 0,
  responseLabel,
  portfolioImages = [],
  category,
  price,
  href,
  ctaLabel = "Voir le profil",
  className = "",
}: PersonCardProps) {
  const country = countryCode ? (countryName(countryCode) ?? countryCode) : null;
  const place = [city, country].filter(Boolean).join(", ");
  const confirmed = rating != null && reviewCount > 0;
  const shown = skills.slice(0, CARD_MAX_SKILLS);
  const more = Math.max(0, (skillCount ?? skills.length) - shown.length);
  const heading = title || domain || roleLabel;
  const slides = buildCardSlides({ portfolioImages, name, domain: domain || roleLabel, category, skills });

  // Ligne sous le nom : la note quand elle existe, sinon le métier (ou le temps de réponse).
  const lead: React.ReactNode = confirmed ? (
    <span className="inline-flex items-center gap-1 font-semibold text-[#191224]">
      <span className="text-[#F5B301]" aria-hidden>
        ★
      </span>
      {rating!.toLocaleString("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
      <span className="font-normal text-[#6B6478]">({reviewCount} avis)</span>
    </span>
  ) : responseLabel ? (
    <span>Répond en {responseLabel}</span>
  ) : (
    <span>{domain || roleLabel}</span>
  );

  return (
    <div
      className={`group relative flex h-full flex-col rounded-2xl border border-[#E7E2F0] bg-white p-5 shadow-sm transition hover:border-[#6D28D9]/40 hover:shadow-md ${className}`}
    >
      {/* 1. En-tête */}
      <div className="flex items-start gap-3">
        <div className="relative shrink-0">
          <Avatar src={avatarSrc} initials={initials} size={52} />
          {available && (
            <span
              className="absolute bottom-0 right-0 h-3.5 w-3.5 rounded-full border-2 border-white bg-[#22C55E]"
              aria-label="Disponible"
              role="img"
            />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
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
            {verifiedPro ? (
              <span className="shrink-0 rounded-full bg-[#F0EAFF] px-2.5 py-1 text-[12px] font-semibold text-[#5B21B6]">Pro vérifié</span>
            ) : (
              available && (
                <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[#E7F7EF] px-2.5 py-1 text-[12px] font-semibold text-[#047857]">
                  <span className="h-2 w-2 rounded-full bg-[#10B981]" aria-hidden />
                  Disponible
                </span>
              )
            )}
          </div>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[14px] leading-snug text-[#6B6478]">
            {lead}
            {place && (
              // Le séparateur suit la ville : passé à la ligne, il ne reste pas seul en bout.
              <span>
                <span aria-hidden className="mr-1.5">·</span>
                {countryCode && (
                  <span role="img" aria-label={country ?? undefined} className="mr-1">
                    {countryFlag(countryCode)}
                  </span>
                )}
                {place}
              </span>
            )}
          </p>
        </div>
      </div>

      {/* 2. Titre et bio */}
      <p className="mt-4 line-clamp-2 text-[16px] font-bold leading-snug text-[#191224]">{heading}</p>
      {bio && <p className="mt-1.5 line-clamp-2 text-[14px] leading-relaxed text-[#4A4258]">{bio}</p>}

      {/* 3. Compétences */}
      {shown.length > 0 && (
        <ul className="mt-3.5 flex flex-wrap gap-2" aria-label="Compétences">
          {shown.map((s) => (
            <li key={s} className="max-w-full truncate rounded-full bg-[#F0EAFF] px-3 py-1 text-[13px] font-semibold text-[#4C1D95]">
              {s}
            </li>
          ))}
          {more > 0 && (
            <li className="rounded-full bg-[#F1F0F4] px-3 py-1 text-[13px] font-semibold text-[#6B6478]" aria-label={`${more} autres compétences`}>
              +{more}
            </li>
          )}
        </ul>
      )}

      {/* 4. Diapos */}
      <CardSlides slides={slides} href={href} name={name} />

      {/* 5. Pied */}
      <div className="mt-auto pt-4">
        <div className="flex items-center justify-between gap-3 border-t border-[#E7E2F0] pt-4">
          <div className="min-w-0">
            {price ? (
              <p className="text-[13px] leading-tight text-[#6B6478]">
                <span className="whitespace-nowrap">À partir de</span>{" "}
                <span className="whitespace-nowrap text-[17px] font-bold text-[#191224]">{price.amount}</span>
                {price.unit && <span className="whitespace-nowrap"> / {price.unit}</span>}
              </p>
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
        <p className="mt-2 flex items-center gap-1 text-[12px] text-[#6B6478]">
          <ShieldCheck size={14} className="shrink-0 text-[#059669]" aria-hidden />
          Paiement sécurisé jusqu&apos;à validation
        </p>
      </div>
    </div>
  );
}

/**
 * Carrousel : une image par diapo, montrée EN ENTIER (object-contain) sur un fond flouté de la
 * même image — rien n'est recadré. Défilement natif (glisser au doigt), flèches et points.
 */
function CardSlides({ slides, href, name }: { slides: SlideTile[]; href: string; name: string }) {
  const track = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  if (slides.length === 0) return null;

  const go = (i: number) => {
    const el = track.current;
    if (!el) return;
    const next = (i + slides.length) % slides.length;
    el.scrollTo({ left: next * el.clientWidth, behavior: "smooth" });
  };
  const arrow =
    "absolute top-1/2 -translate-y-1/2 flex h-8 w-8 items-center justify-center rounded-full bg-white/90 text-[#191224] shadow transition hover:bg-white sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100";

  return (
    <div className="relative z-10 mt-4">
      <div className="relative">
        <div
          ref={track}
          className="flex snap-x snap-mandatory overflow-x-auto rounded-xl [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          onScroll={(e) => {
            const el = e.currentTarget;
            setIndex(Math.round(el.scrollLeft / Math.max(1, el.clientWidth)));
          }}
          aria-roledescription="carrousel"
          aria-label={`Aperçu des prestations de ${name}`}
        >
          {slides.map((tile, i) => (
            <Link
              key={i}
              href={href}
              tabIndex={-1}
              aria-hidden={i !== index}
              className="block w-full shrink-0 snap-start"
              style={{ textDecoration: "none" }}
            >
              <Slide tile={tile} eager={i === 0} />
            </Link>
          ))}
        </div>
        {slides.length > 1 && (
          <>
            <button type="button" onClick={() => go(index - 1)} aria-label="Image précédente" className={`${arrow} left-2`}>
              <ChevronLeft size={18} aria-hidden />
            </button>
            <button type="button" onClick={() => go(index + 1)} aria-label="Image suivante" className={`${arrow} right-2`}>
              <ChevronRight size={18} aria-hidden />
            </button>
            <span className="pointer-events-none absolute right-2 top-2 rounded-full bg-black/55 px-2 py-0.5 text-[11px] font-semibold text-white">
              {index + 1}/{slides.length}
            </span>
          </>
        )}
      </div>
      {slides.length > 1 && (
        <div className="mt-2.5 flex justify-center gap-1.5">
          {slides.map((_, i) => (
            <button
              key={i}
              type="button"
              onClick={() => go(i)}
              aria-label={`Image ${i + 1} sur ${slides.length}`}
              aria-current={i === index}
              className={`h-1.5 rounded-full transition-all ${i === index ? "w-4 bg-[#6D28D9]" : "w-1.5 bg-[#D9D3E5] hover:bg-[#B9AFCC]"}`}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function Slide({ tile, eager }: { tile: SlideTile; eager: boolean }) {
  const [failed, setFailed] = useState(false);
  const box = "relative aspect-[16/10] w-full overflow-hidden rounded-xl";
  if (tile.kind === "image" && !failed) {
    return (
      <div className={`${box} bg-[#F1F0F4]`}>
        {/* Fond : la même image, floutée, pour habiller les bandes autour d'une photo entière. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={tile.src} alt="" aria-hidden className="absolute inset-0 h-full w-full scale-110 object-cover opacity-60 blur-xl" draggable={false} />
        {/* Photo de portfolio (route dynamique) ou visuel du site : <img> simple, comme Avatar. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={tile.src}
          alt={tile.alt}
          loading={eager ? "eager" : "lazy"}
          decoding="async"
          onError={() => setFailed(true)}
          className="relative h-full w-full object-contain"
          draggable={false}
        />
      </div>
    );
  }
  const art =
    tile.kind === "art" ? tile : { label: tile.alt, icon: "briefcase" as SlideIcon, from: "#6D28D9", to: "#4C1D95" };
  const Icon = ICONS[art.icon];
  return (
    <div className={`${box} flex flex-col justify-end p-4 text-white`} style={{ backgroundImage: `linear-gradient(135deg, ${art.from}, ${art.to})` }}>
      <Icon aria-hidden strokeWidth={1.5} className="absolute -right-4 -top-4 h-32 w-32 text-white/25" />
      <span className="relative line-clamp-2 text-[17px] font-semibold leading-tight">{art.label}</span>
    </div>
  );
}
