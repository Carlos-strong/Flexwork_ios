import { cookies, headers } from "next/headers";
import { getRequestConfig } from "next-intl/server";
import { DEFAULT_LOCALE, LOCALE_COOKIE, isLocale, localeFromAcceptLanguage, type Locale } from "./config";
import fr from "./messages/fr.json";

type Messages = Record<string, unknown>;

// Catalogue anglais posé PAR-DESSUS le français : une clé pas encore traduite s'affiche en
// français plutôt qu'en clé brute (« signin.title ») ou en erreur.
function deepMerge(base: Messages, over: Messages): Messages {
  const out: Messages = { ...base };
  for (const [k, v] of Object.entries(over)) {
    const b = out[k];
    out[k] =
      v && typeof v === "object" && !Array.isArray(v) && b && typeof b === "object"
        ? deepMerge(b as Messages, v as Messages)
        : v;
  }
  return out;
}

export async function resolveLocale(): Promise<Locale> {
  const fromCookie = cookies().get(LOCALE_COOKIE)?.value;
  if (isLocale(fromCookie)) return fromCookie;
  return localeFromAcceptLanguage(headers().get("accept-language")) ?? DEFAULT_LOCALE;
}

export default getRequestConfig(async () => {
  const locale = await resolveLocale();
  const messages =
    locale === "fr" ? fr : deepMerge(fr, (await import(`./messages/${locale}.json`)).default as Messages);
  return { locale, messages, timeZone: "Africa/Porto-Novo" };
});
