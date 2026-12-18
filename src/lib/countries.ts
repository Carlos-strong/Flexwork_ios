// Source unique pays ⇄ indicatif téléphonique.
//
// Extrait de src/app/signup/page.tsx (2026-09-23), où le commentaire d'origine notait déjà
// que deux listes divergentes avaient laissé NG absent des pays et BF/NE absents des
// indicatifs. Le profil client édite les mêmes champs que l'inscription : il lit la même
// liste plutôt que d'en recopier une troisième.
import type { Locale } from "@/i18n/config";

export type Country = {
  code: string;
  dial: string;
  flag: string;
  name: string;
  // Langue proposée par défaut aux comptes de ce pays (2026-12-18) : langue officielle d'usage
  // administratif et commercial. Ce n'est qu'un point de départ — l'utilisateur en change
  // librement ensuite (sélecteur FR/EN, enregistré sur User.locale).
  locale: Locale;
  // Exemple de numéro NATIONAL, tel qu'on le compose dans le pays (sans l'indicatif). Bénin :
  // 10 chiffres commençant par 01 depuis la renumérotation de 2024.
  phonePlaceholder: string;
};

export const COUNTRIES: readonly Country[] = [
  { code: "BJ", dial: "+229", flag: "🇧🇯", name: "Bénin", locale: "fr", phonePlaceholder: "0176543234" },
  { code: "TG", dial: "+228", flag: "🇹🇬", name: "Togo", locale: "fr", phonePlaceholder: "90123456" },
  { code: "SN", dial: "+221", flag: "🇸🇳", name: "Sénégal", locale: "fr", phonePlaceholder: "771234567" },
  { code: "CI", dial: "+225", flag: "🇨🇮", name: "Côte d'Ivoire", locale: "fr", phonePlaceholder: "0701234567" },
  { code: "BF", dial: "+226", flag: "🇧🇫", name: "Burkina Faso", locale: "fr", phonePlaceholder: "70123456" },
  { code: "NE", dial: "+227", flag: "🇳🇪", name: "Niger", locale: "fr", phonePlaceholder: "90123456" },
  { code: "NG", dial: "+234", flag: "🇳🇬", name: "Nigeria", locale: "en", phonePlaceholder: "8012345678" },
];

/** Langue par défaut d'un pays d'inscription ; `null` pour un pays hors de la liste. */
export function localeForCountry(code: string | null | undefined): Locale | null {
  if (!code) return null;
  return COUNTRIES.find((c) => c.code === code.toUpperCase())?.locale ?? null;
}

/**
 * « Partout à l'international » : valeur de `Profile.internationalCountries` qui couvre TOUS les
 * pays, au lieu d'en préciser certains. Elle se suffit à elle-même (jamais combinée à un pays).
 */
export const ANYWHERE_INTERNATIONAL = "INTL";
export const ANYWHERE_INTERNATIONAL_LABEL = "Partout à l'international";
