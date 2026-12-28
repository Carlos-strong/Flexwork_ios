// Diapos de la carte prestataire (2026-12-28) — fichier PUR, utilisé par la carte (client) et
// testé seul.
//
// Une diapo est une mosaïque de 3 vignettes au plus : une grande à gauche, deux petites à droite.
//
//   - Le prestataire a téléversé des PHOTOS dans son portfolio : elles passent en premier, 3 par
//     diapo (9 au plus). Une diapo incomplète est complétée par les visuels par défaut.
//   - Sinon, diapos PAR DÉFAUT qui correspondent à sa prestation : une photo du service quand le
//     métier en a une (public/images/services), puis des vignettes illustrées aux couleurs de sa
//     catégorie, une par compétence.
//
// Rien n'est présenté comme une réalisation du prestataire : une vignette par défaut ne porte que
// le nom du métier ou d'une compétence, jamais « projet » ni un client.

export type SlideIcon =
  | "code"
  | "megaphone"
  | "hardhat"
  | "zap"
  | "hammer"
  | "package"
  | "wrench"
  | "sparkles"
  | "heart"
  | "graduation"
  | "spray"
  | "chef"
  | "truck"
  | "sprout"
  | "shield"
  | "briefcase"
  | "factory"
  | "flask"
  | "hand-heart";

export type SlideTile =
  | { kind: "image"; src: string; alt: string; own: boolean }
  | { kind: "art"; label: string; icon: SlideIcon; from: string; to: string };

export type CardTheme = { icon: SlideIcon; from: string; to: string };

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/œ/g, "oe")
    .toLowerCase();

// Ordre significatif : « Assistance sociale et Services à la personne » doit tomber sur
// l'accompagnement, pas sur « services » générique.
const THEMES: [RegExp, CardTheme][] = [
  [/digital|informatique/, { icon: "code", from: "#6D28D9", to: "#4338CA" }],
  [/communication|marketing/, { icon: "megaphone", from: "#BE185D", to: "#7C3AED" }],
  [/btp|construction/, { icon: "hardhat", from: "#C2410C", to: "#78350F" }],
  [/energie|electricite/, { icon: "zap", from: "#CA8A04", to: "#C2410C" }],
  [/manoeuvre|main-d/, { icon: "package", from: "#92400E", to: "#44403C" }],
  [/artisanat/, { icon: "hammer", from: "#B45309", to: "#7C2D12" }],
  [/mecanique|automobile/, { icon: "wrench", from: "#334155", to: "#0F172A" }],
  [/beaute|esthetique/, { icon: "sparkles", from: "#DB2777", to: "#9D174D" }],
  [/sante|bien-etre/, { icon: "heart", from: "#0D9488", to: "#0E7490" }],
  [/education|enseignement|formation/, { icon: "graduation", from: "#2563EB", to: "#4338CA" }],
  [/entretien|nettoyage/, { icon: "spray", from: "#0891B2", to: "#0F766E" }],
  [/hotellerie|restauration|tourisme/, { icon: "chef", from: "#EA580C", to: "#B91C1C" }],
  [/transport|logistique/, { icon: "truck", from: "#1D4ED8", to: "#1E3A8A" }],
  [/agriculture|elevage/, { icon: "sprout", from: "#15803D", to: "#365314" }],
  [/securite|prevention/, { icon: "shield", from: "#1E293B", to: "#B91C1C" }],
  [/industrie|production/, { icon: "factory", from: "#475569", to: "#1E293B" }],
  [/sciences|expertise technique/, { icon: "flask", from: "#0369A1", to: "#312E81" }],
  [/assistance sociale|services a la personne/, { icon: "hand-heart", from: "#C026D3", to: "#7E22CE" }],
  [/droit|conseil|administration|gestion/, { icon: "briefcase", from: "#3730A3", to: "#1E1B4B" }],
];

const DEFAULT_THEME: CardTheme = { icon: "briefcase", from: "#6D28D9", to: "#4C1D95" };

/** Couleurs et pictogramme de la catégorie du métier. */
export function cardTheme(category: string | null | undefined): CardTheme {
  if (!category) return DEFAULT_THEME;
  const c = fold(category);
  return THEMES.find(([re]) => re.test(c))?.[1] ?? DEFAULT_THEME;
}

// Photos de service livrées avec le site, par mot-clé du métier ou du domaine.
const SERVICE_PHOTOS: [RegExp, string][] = [
  [/design|ux|ui\b|graphis|branding|identite/, "/images/services/design-identite.webp"],
  [/video|multimedia|montage/, "/images/services/montage-video.webp"],
  [/marketing|seo|communication|publicite/, "/images/services/marketing-digital.webp"],
  [/developpe|web|mobile|logiciel|cloud|devops|data|cyber|reseau|informatique/, "/images/services/developpement-web.webp"],
  [/plomb/, "/images/services/plomberie.webp"],
  [/carrel/, "/images/services/carrelage.webp"],
  [/electri|solaire|photovolta|eclairage/, "/images/services/electricite.webp"],
  [/maconn|gros oeuvre|beton|chantier|terrassement/, "/images/services/maconnerie.webp"],
];

/** Photo du service, quand le métier (ou le domaine déclaré) en a une. */
export function servicePhoto(...labels: (string | null | undefined)[]): string | null {
  for (const label of labels) {
    if (!label) continue;
    const l = fold(label);
    const hit = SERVICE_PHOTOS.find(([re]) => re.test(l));
    if (hit) return hit[1];
  }
  return null;
}

export const PORTFOLIO_IMAGE_EXT = /\.(jpe?g|png|webp|gif)$/i;
const PORTFOLIO_REL_PATH = /^portfolio\/[^/]+\/[^/]+$/;
export const MAX_PORTFOLIO_SLIDE_IMAGES = 9;

/**
 * Photos du portfolio affichables sur la carte : fichiers IMAGE téléversés (jamais le CV ni un
 * PDF), servis par /api/profile/portfolio-image. Les liens externes ne sont pas repris : rien ne
 * garantit qu'ils mènent à une image, ni qu'elle reste en ligne.
 */
export function portfolioImageUrls(portfolioUrls: string[] | null | undefined): string[] {
  return (portfolioUrls ?? [])
    .filter((p) => PORTFOLIO_REL_PATH.test(p) && PORTFOLIO_IMAGE_EXT.test(p))
    .slice(0, MAX_PORTFOLIO_SLIDE_IMAGES)
    .map((p) => `/api/profile/portfolio-image?p=${encodeURIComponent(p)}`);
}

/** Vignettes par défaut : photo du service (s'il y en a une), puis une vignette par compétence. */
export function defaultTiles(input: { domain?: string | null; category?: string | null; skills: string[] }): SlideTile[] {
  const theme = cardTheme(input.category);
  const label = input.domain || input.category || "Prestation";
  const photo = servicePhoto(input.domain, input.category);
  const lead: SlideTile = photo
    ? { kind: "image", src: photo, alt: label, own: false }
    : { kind: "art", label, ...theme };
  // Deux nuances alternées pour que les petites vignettes se distinguent de la grande.
  const art = input.skills.slice(0, 5).map<SlideTile>((s, i) => ({
    kind: "art",
    label: s,
    icon: theme.icon,
    from: i % 2 === 0 ? theme.to : theme.from,
    to: i % 2 === 0 ? theme.from : theme.to,
  }));
  const tiles = [lead, ...art];
  while (tiles.length < 3) tiles.push({ kind: "art", label, ...theme, from: theme.to, to: theme.from });
  return tiles;
}

/** Diapos de la carte, 3 vignettes chacune. */
export function buildCardSlides(input: {
  portfolioImages: string[];
  name: string;
  domain?: string | null;
  category?: string | null;
  skills: string[];
}): SlideTile[][] {
  const fallback = defaultTiles(input);
  let tiles: SlideTile[];
  if (input.portfolioImages.length > 0) {
    tiles = input.portfolioImages.map((src, i) => ({
      kind: "image" as const,
      src,
      alt: `Réalisation ${i + 1} de ${input.name}`,
      own: true,
    }));
    // Une diapo incomplète est complétée par les visuels du métier (photo d'abord).
    let k = 0;
    while (tiles.length % 3 !== 0 && k < fallback.length) tiles.push(fallback[k++]);
  } else {
    tiles = fallback;
  }
  const slides: SlideTile[][] = [];
  for (let i = 0; i < tiles.length; i += 3) slides.push(tiles.slice(i, i + 3));
  return slides;
}
