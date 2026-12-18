"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { currentCallbackUrl, withCallbackUrl } from "@/lib/safe-callback";
import Link from "next/link";
import { Lock, Mail } from "lucide-react";
import { COUNTRIES, type Country } from "@/lib/countries";
import type frMessages from "@/i18n/messages/fr.json";
import { useLocale, useTranslations } from "next-intl";
import { followLocale } from "@/i18n/follow-locale";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { suggestEmail } from "@/lib/email-typo";

// ── Écran d'inscription P2 (identité) — 2026-09-23 ─────────────────────────────────────────
//
// « Étape 1/2 — Identité » : l'identité, le contact, le consentement. L'ancien écran
// d'accueil P1 a été retiré le 2026-12-16 : « Rejoindre » mène directement au formulaire.
//
// L'écran P3 (« Étape 2/2 — Vérification ») vit sur /verify-otp, et P4 (choix de l'usage) sur
// /bienvenue : trois routes, parce qu'un rechargement de page au milieu d'un tunnel ne doit
// pas faire perdre ce qui a été saisi.
//
// Ce qui a changé par rapport à l'ancien formulaire, et pourquoi :
//
//  1. **Plus de champ mot de passe.** Déjà retiré côté champs, mais l'écran le dit maintenant
//     (« Sans mot de passe • OTP uniquement ») : l'utilisateur qui cherche où le saisir
//     comprend qu'il n'y en a pas, au lieu de croire à un oubli.
//  2. **Le consentement porte une VERSION et une DATE.** « J'accepte les CGU » ne dit pas quel
//     texte a été accepté ; l'écran affiche donc la version en vigueur et sa date d'entrée en
//     application, lues depuis `CURRENT_TERMS` — la même source que celle qui alimente le
//     consentement chaîné enregistré côté serveur (src/lib/terms.ts).
//  3. **Les deux boutons « Google » et « Facebook » ont été retirés.** Ils étaient affichés et
//     inertes : `src/auth.ts` n'a qu'un provider, `otp`. Un bouton de connexion sociale qui ne
//     connecte à rien est un mensonge d'interface — il reviendra quand le provider existera.
//  4. **L'avertissement « email grand public » ne bloque pas.** Il conseille une adresse
//     professionnelle (un donneur d'ordre se méfie d'un contact gratuit) et accepte au second
//     clic : bloquer sur le domaine de messagerie écarterait la majorité des artisans, sans
//     rien protéger.

type CountryCode = keyof (typeof frMessages)["countries"];

type ErrorKind = "account_exists" | "duplicate" | "too_many_requests" | "email_domain" | "network" | "generic" | null;

// Plus de conseil « adresse pro » (2026-12-18) : il bloquait l'envoi au premier clic pour toute
// adresse Gmail, Yahoo ou Outlook — c'est-à-dire pour presque tout le monde — sans rien
// apporter. Ce qui compte est que l'adresse REÇOIVE le code : faute de frappe proposée à la
// correction ici, domaine vérifié par le serveur, adresse corrigeable sur /verify-otp.

const fieldClass =
  "mt-1.5 w-full h-11 rounded-xl border border-[#E7E2F0] px-3.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#4C1D95]/20 focus:border-[#4C1D95] transition";
const labelClass = "text-[13px] font-medium text-zinc-700";

export function InscriptionScreens() {
  const t = useTranslations("signup");
  const ta = useTranslations("auth");
  const tc = useTranslations("countries");
  const locale = useLocale();
  // Nom du pays dans la langue de l'interface ; repli sur le nom de la liste pour un pays
  // ajouté à src/lib/countries.ts sans traduction.
  const countryName = (c: Country) => (tc.has(c.code as CountryCode) ? tc(c.code as CountryCode) : c.name);
  const router = useRouter();
  const [error, setError] = useState<ErrorKind>(null);
  const [submitting, setSubmitting] = useState(false);
  const [country, setCountry] = useState("BJ");
  const [email, setEmail] = useState("");
  // Adresse relue à la sortie du champ : la suggestion n'apparaît pas pendant la frappe.
  const [checkedEmail, setCheckedEmail] = useState("");
  const [rejectedDomain, setRejectedDomain] = useState("");
  // Arrivée depuis la porte de publication d'une mission (2026-11-09) : `?email=` (identifiant
  // inconnu, déjà saisi) ou `?nouveau=1` — on passe directement au formulaire, email pré-rempli.
  const [fromUnknownEmail, setFromUnknownEmail] = useState<string | null>(null);
  // Liens « Se connecter » : la destination d'origine suit (lue après le montage).
  const [signinHref, setSigninHref] = useState("/signin");
  useEffect(() => {
    setSigninHref(withCallbackUrl("/signin", currentCallbackUrl()));
    const sp = new URLSearchParams(window.location.search);
    const prefill = sp.get("email")?.trim().slice(0, 254);
    if (prefill && prefill.includes("@")) {
      setEmail(prefill);
      setFromUnknownEmail(prefill);
    }
  }, []);

  const selectedCountry = COUNTRIES.find((c) => c.code === country) ?? COUNTRIES[0];
  const emailSuggestion = checkedEmail === email ? suggestEmail(email) : null;

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);

    const form = new FormData(e.currentTarget);
    setSubmitting(true);

    const telRaw = ((form.get("phone") as string) || "").replace(/\s/g, "");
    const tel = telRaw.startsWith("+") ? telRaw : `${selectedCountry.dial}${telRaw}`;

    const payload = {
      firstname: form.get("firstname") || undefined,
      lastname: form.get("lastname") || undefined,
      email: form.get("email"),
      tel,
      // Pas de `role` : le compte s'ouvre en CLIENT (défaut de la base). L'usage se déclare
      // sur /bienvenue, une fois le compte vérifié.
      country: form.get("country") || undefined,
      city: form.get("city") || undefined,
      locality: form.get("locality") || undefined,
      address: form.get("address") || undefined,
      // Lu depuis la case, jamais écrit en dur : le serveur l'exige (signupSchema) et
      // horodate l'acceptation.
      cgvAccepted: form.get("cgvAccepted") === "on",
    };

    let res: Response;
    try {
      res = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
    } catch {
      setSubmitting(false);
      setError("network");
      return;
    }

    setSubmitting(false);
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      if (data.error === "account_already_exists") setError("account_exists");
      else if (data.error === "duplicate_account_suspected") setError("duplicate");
      else if (data.error === "too_many_requests") setError("too_many_requests");
      else if (data.error === "email_domain_invalid") {
        setRejectedDomain(String(payload.email ?? "").split("@").pop() ?? "");
        setError("email_domain");
      }
      else setError("generic");
      return;
    }

    // Email tel qu'ENREGISTRÉ (minuscules) et état de l'envoi du code : si l'email n'est pas
    // parti, /verify-otp le dit et propose le renvoi tout de suite (2026-11-09).
    const created = (await res.json().catch(() => ({}))) as { email?: string; otpSent?: boolean };
    const email = created.email ?? String(payload.email);
    const sent = created.otpSent === false ? "&sent=0" : "";
    // Destination d'origine (/signup?callbackUrl=, relayée par /signin) : suit jusqu'à /bienvenue.
    // Le compte a pu recevoir la langue de son pays (cookie posé par /api/auth/signup).
    followLocale(locale, withCallbackUrl(`/verify-otp?identifier=${encodeURIComponent(email)}&purpose=signup${sent}`, currentCallbackUrl()), router.push);
  }

  // ── P2 — Étape 1/2 : identité ───────────────────────────────────────────────────────────
  return (
    <div className="flex-1 flex flex-col items-center justify-center p-4 md:p-8 lg:p-12">
      <div className="w-full max-w-[560px] flex justify-end mb-2">
        <LanguageSwitcher />
      </div>
      <div className="w-full max-w-[560px] bg-white border border-[#E7E2F0] rounded-xl p-6 md:p-8">
        <div className="flex items-center justify-between mb-6 gap-3">
          <h2 className="text-[18px] font-semibold text-[#191224]">{t("step")}</h2>
          <span className="shrink-0 text-[12px] px-2 py-1 rounded-full bg-slate-100 text-zinc-600">
            {t("noPassword")}
          </span>
        </div>

        {fromUnknownEmail && !error && (
          <div role="status" className="mb-5 px-4 py-3 rounded-xl bg-[#F0EAFF] border border-[#4C1D95]/20 text-[14px] text-zinc-700">
            {t.rich("unknownEmail", {
              email: fromUnknownEmail,
              b: (c) => <span className="font-semibold text-[#191224]">{c}</span>,
            })}
          </div>
        )}
        {error === "account_exists" && (
          <div role="alert" className="mb-5 px-4 py-3 rounded-xl bg-amber-50 border border-amber-200 text-[14px]">
            <div className="font-bold text-amber-800 mb-1">{t("accountExistsTitle")}</div>
            <p className="text-zinc-700">{t("accountExists")}</p>
            <Link href={signinHref} className="inline-flex items-center gap-1 mt-2 text-[#4C1D95] font-semibold hover:underline">
              {t("goSignIn")}
            </Link>
          </div>
        )}
        {error === "duplicate" && (
          <div role="alert" className="mb-5 px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-[14px] text-red-700 font-medium">
            {t("duplicate")}
          </div>
        )}
        {error === "too_many_requests" && (
          <div role="alert" className="mb-5 px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-[14px] text-red-700 font-medium">
            {ta("errors.tooManyRequests")}
          </div>
        )}
        {error === "email_domain" && (
          <div role="alert" className="mb-5 px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-[14px] text-red-700 font-medium">
            {t("emailDomainInvalid", { domain: rejectedDomain })}
          </div>
        )}
        {error === "network" && (
          <div role="alert" className="mb-5 px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-[14px] text-red-700 font-medium">
            {ta("errors.network")}
          </div>
        )}
        {error === "generic" && (
          <div role="alert" className="mb-5 px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-[14px] text-red-700 font-medium">
            {t("generic")}
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <div className="grid md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="firstname" className={labelClass}>{t("firstname")} <span className="text-[#B42318]">*</span></label>
              <input id="firstname" name="firstname" type="text" required autoComplete="given-name" placeholder="Koffi" className={fieldClass} />
            </div>
            <div>
              <label htmlFor="lastname" className={labelClass}>{t("lastname")} <span className="text-[#B42318]">*</span></label>
              <input id="lastname" name="lastname" type="text" required autoComplete="family-name" placeholder="Adjovi" className={fieldClass} />
            </div>
            <div>
              <label htmlFor="country" className={labelClass}>{t("country")} <span className="text-[#B42318]">*</span></label>
              <select
                id="country"
                name="country"
                required
                autoComplete="country"
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                className={fieldClass}
              >
                {COUNTRIES.map((c) => (
                  <option key={c.code} value={c.code}>{c.flag} {countryName(c)}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="city" className={labelClass}>{t("city")} <span className="text-[#B42318]">*</span></label>
              <input id="city" name="city" type="text" required autoComplete="address-level2" placeholder="Cotonou" className={fieldClass} />
            </div>
            <div className="md:col-span-2">
              <label htmlFor="phone" className={labelClass}>{t("phone")} <span className="text-[#B42318]">*</span></label>
              <div className="mt-1.5 flex items-stretch h-11 rounded-xl border border-[#E7E2F0] bg-white overflow-hidden focus-within:ring-2 focus-within:ring-[#4C1D95]/20 focus-within:border-[#4C1D95] transition">
                <span
                  className="flex items-center gap-1.5 pl-3.5 pr-2.5 border-r border-[#E7E2F0] bg-[#F6F5FA] text-sm font-medium text-zinc-600 shrink-0"
                  title={t("dialCodeOf", { country: countryName(selectedCountry) })}
                >
                  <span aria-hidden="true">{selectedCountry.flag}</span>
                  <span>{selectedCountry.dial}</span>
                </span>
                <input
                  id="phone"
                  name="phone"
                  type="tel"
                  required
                  autoComplete="tel-national"
                  placeholder={selectedCountry.phonePlaceholder}
                  className="flex-1 min-w-0 h-full px-3.5 text-sm bg-transparent focus:outline-none"
                />
              </div>
              <p className="mt-1 text-[12px] text-zinc-400">
                {t("dialHint", { dial: selectedCountry.dial })}
              </p>
            </div>
            <div className="md:col-span-2">
              <label htmlFor="email" className={labelClass}>{t("email")} <span className="text-[#B42318]">*</span></label>
              <input
                id="email"
                name="email"
                type="email"
                required
                autoComplete="email"
                placeholder={t("emailPlaceholder")}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                onBlur={(e) => setCheckedEmail(e.target.value)}
                className={fieldClass}
              />
              {emailSuggestion && (
                <button
                  type="button"
                  onClick={() => {
                    setEmail(emailSuggestion);
                    setCheckedEmail(emailSuggestion);
                  }}
                  className="mt-2 text-left text-[13px] text-zinc-600 hover:text-[#191224]"
                >
                  {t.rich("emailSuggestion", {
                    email: emailSuggestion,
                    b: (c) => <span className="font-semibold text-[#4C1D95] underline">{c}</span>,
                  })}
                </button>
              )}
            </div>
          </div>

          <input type="hidden" name="locality" value="" />
          <input type="hidden" name="address" value="" />

          <label className="mt-5 flex items-start gap-2 cursor-pointer">
            <input type="checkbox" name="cgvAccepted" required className="mt-0.5 w-4 h-4 rounded border-zinc-300 text-[#4C1D95] focus:ring-[#4C1D95]" />
            <span className="text-[13px] text-zinc-500 leading-relaxed">
              {/* La version des CGU et sa date ne sont plus affichées : elles restent ENREGISTRÉES
                  avec l'acceptation (src/lib/terms.ts), qui est la preuve qui compte. */}
              {t.rich("consent", {
                terms: (c) => <Link href="/cgu" className="text-[#4C1D95] underline font-medium">{c}</Link>,
                privacy: (c) => <Link href="/confidentialite" className="text-[#4C1D95] underline font-medium">{c}</Link>,
              })}
            </span>
          </label>

          <div className="mt-6 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => {
                if (window.history.length > 1) router.back();
                else router.push("/");
              }}
              className="h-11 px-4 rounded-xl border border-[#E7E2F0] text-sm text-zinc-700 hover:bg-zinc-50"
            >
              {t("back")}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="h-11 px-6 rounded-full bg-[#4C1D95] text-white text-sm font-semibold hover:bg-[#3B1578] transition disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {submitting ? t("creating") : t("submit")}
            </button>
          </div>
        </form>

        {/* Où va l'utilisateur ensuite — une ligne. */}
        <p className="mt-6 flex items-center gap-2 rounded-xl bg-[#F6F5FA] border border-[#E7E2F0] px-4 py-2.5 text-[13px] text-zinc-600">
          <Mail className="w-4 h-4 shrink-0 text-[#4C1D95]" aria-hidden />
          <span>{t("nextLine")}</span>
        </p>

        {/* Sécurité du compte, et non plus le séquestre : la mention du paiement revient déjà sur
            une trentaine d'écrans. Deux faits vrais : connexion par code, site en HTTPS. */}
        <div className="flex items-center justify-center gap-2 pt-5 mt-5 border-t border-zinc-100 text-[12px] text-zinc-400">
          <Lock className="w-3.5 h-3.5 text-[#4C1D95]" aria-hidden />
          {t("securityFooter")}
        </div>
      </div>
    </div>
  );
}
