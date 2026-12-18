import { localeForCountry } from "@/lib/countries";
import { DEFAULT_LOCALE, isLocale, localeFromAcceptLanguage, type Locale } from "./config";

/**
 * Langue d'un compte à sa création (2026-12-18).
 *
 * 1. Un choix FR/EN fait AVANT l'inscription (cookie du sélecteur) l'emporte : la personne a
 *    déjà dit ce qu'elle voulait lire, on ne la contredit pas sur la foi de son pays.
 * 2. Sinon, la langue du pays d'inscription (Nigeria → anglais, pays francophones → français).
 * 3. Pays inconnu ou absent : la langue dans laquelle elle voit déjà le site (navigateur),
 *    puis le français.
 *
 * Ce n'est que la valeur de départ : le sélecteur la change ensuite à tout moment.
 */
export function signupLocale(input: {
  chosen?: string | null;
  country?: string | null;
  acceptLanguage?: string | null;
}): Locale {
  if (isLocale(input.chosen)) return input.chosen;
  return localeForCountry(input.country) ?? localeFromAcceptLanguage(input.acceptLanguage) ?? DEFAULT_LOCALE;
}
