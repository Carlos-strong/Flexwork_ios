import { isLocale, LOCALE_COOKIE } from "./config";

/**
 * Navigation après inscription ou connexion (2026-12-18). Le serveur vient peut-être de changer
 * la langue (pays d'inscription, langue du compte) : le cookie le dit. Une navigation du routeur
 * garde la mise en page racine — et donc les textes de l'ancienne langue dans les composants
 * client —, d'où un rechargement complet dans ce seul cas. Sinon, navigation normale.
 */
export function followLocale(current: string, url: string, push: (url: string) => void) {
  const fromCookie = document.cookie
    .split(";")
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${LOCALE_COOKIE}=`))
    ?.slice(LOCALE_COOKIE.length + 1);
  if (isLocale(fromCookie) && fromCookie !== current) window.location.assign(url);
  else push(url);
}
