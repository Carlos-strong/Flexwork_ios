// Langues de l'interface (2026-12-18). Le français reste la langue de référence : toute clé
// absente du catalogue anglais s'affiche en français (voir request.ts), ce qui permet de
// traduire l'application écran par écran sans jamais montrer une clé brute.
//
// La langue n'est PAS dans l'adresse (/en/...) : elle vient du cookie NEXT_LOCALE, à défaut de
// la langue préférée du navigateur. Qui pose ce cookie (2026-12-18) :
//   - le sélecteur FR/EN, à tout moment — et, connecté, il enregistre aussi le choix sur le
//     compte (User.locale), lu par les e-mails et notifications envoyés hors requête ;
//   - l'inscription : langue du PAYS d'inscription (src/lib/countries.ts), sauf si la personne
//     avait déjà choisi FR/EN elle-même avant de s'inscrire (voir account-locale.ts) ;
//   - la connexion : la langue enregistrée sur le compte, pour qu'elle suive l'utilisateur
//     d'un appareil à l'autre.

export const LOCALES = ["fr", "en"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "fr";
export const LOCALE_COOKIE = "NEXT_LOCALE";

export const LOCALE_LABELS: Record<Locale, string> = { fr: "Français", en: "English" };

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (LOCALES as readonly string[]).includes(value);
}

/** Première langue gérée dans un en-tête Accept-Language (« en-US,en;q=0.9,fr;q=0.8 »). */
export function localeFromAcceptLanguage(header: string | null | undefined): Locale | null {
  if (!header) return null;
  const ranked = header
    .split(",")
    .map((part) => {
      const [tag, ...params] = part.trim().split(";");
      const q = params.find((p) => p.trim().startsWith("q="));
      return { lang: tag.trim().slice(0, 2).toLowerCase(), q: q ? Number(q.trim().slice(2)) || 0 : 1 };
    })
    .sort((a, b) => b.q - a.q);
  return ranked.map((r) => r.lang).find(isLocale) ?? null;
}

/** Options du cookie de langue : un an, lisible par le navigateur (il compare la langue). */
export const LOCALE_COOKIE_OPTIONS = {
  path: "/",
  maxAge: 60 * 60 * 24 * 365,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
};

/** Locale BCP 47 pour Intl (dates, nombres). */
export function intlLocale(locale: Locale): string {
  return locale === "en" ? "en-GB" : "fr-FR";
}
