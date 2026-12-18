"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { safeCallbackUrl, withCallbackUrl } from "@/lib/safe-callback";
import { signIn, getSession } from "next-auth/react";
import Link from "next/link";
import { KeyRound, ArrowRight, Info, Shield, Users, CreditCard, Mail, RefreshCw, PencilLine } from "lucide-react";
import { ROLE_DASHBOARD } from "@/lib/role-dashboard";
import { otpErrorView, otpScreenError, resendMessage, type OtpErrorView, type ResendKey } from "@/lib/otp-messages";
import { useLocale, useTranslations } from "next-intl";
import { followLocale } from "@/i18n/follow-locale";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { JobkitoLogo } from "@/components/brand/JobkitoLogo";
import { suggestEmail } from "@/lib/email-typo";

// Refus de POST /api/auth/signup/email, chacun avec son message (otp.changeEmail.errors).
const EMAIL_CHANGE_ERRORS = [
  "signup_session_expired",
  "invalid_email",
  "same_email",
  "email_domain_invalid",
  "account_already_exists",
  "already_verified",
  "too_many_requests",
  "network",
  "generic",
] as const;
type EmailChangeError = (typeof EMAIL_CHANGE_ERRORS)[number];
function isEmailChangeError(value: unknown): value is EmailChangeError {
  return typeof value === "string" && (EMAIL_CHANGE_ERRORS as readonly string[]).includes(value);
}

// Vérification OTP — étape commune signup/login.
// Aligné sur formulaires-flexwork-tous-profils.html.
// Après signup → /kyc, après login → dashboard du rôle, résolu via getSession().
function VerifyOtpForm() {
  const t = useTranslations("otp");
  const ta = useTranslations("auth");
  const params = useSearchParams();
  const router = useRouter();
  const locale = useLocale();
  const identifier = params.get("identifier") ?? "";
  // Seuls deux usages existent ; toute autre valeur d'URL retombe sur la connexion.
  const purpose: "login" | "signup" = params.get("purpose") === "signup" ? "signup" : "login";
  // Inscription dont l'email de code n'est pas parti (/api/auth/signup → otpSent: false).
  const notSent = params.get("sent") === "0";

  const [code, setCode] = useState("");
  // Correction de l'adresse d'une inscription (2026-12-18) : un code qui n'arrive pas vient
  // souvent d'une faute dans l'adresse. Le compte n'est pas encore vérifié, l'adresse se corrige
  // ici et un nouveau code part — au lieu de rester bloqué (« compte déjà existant »).
  const [editingEmail, setEditingEmail] = useState(false);
  const [newEmail, setNewEmail] = useState("");
  const [changingEmail, setChangingEmail] = useState(false);
  const [emailChangeError, setEmailChangeError] = useState<EmailChangeError | null>(null);
  const [error, setError] = useState<OtpErrorView | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Renvoi du code (connexion) : compte à rebours anti-spam côté client, miroir du
  // rate-limit serveur (/api/auth/login/request-otp). Démarre à 30s — le code vient d'être
  // envoyé depuis /signin — puis « Renvoyer un code » se réactive à 0.
  const [resendIn, setResendIn] = useState(notSent ? 0 : 30);
  const [resending, setResending] = useState(false);
  const [resendMsg, setResendMsg] = useState<{ key: ResendKey | "notSent"; ok: boolean } | null>(
    notSent ? { key: "notSent", ok: false } : null,
  );

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setInterval(() => setResendIn((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(t);
  }, [resendIn]);

  // Soumission centralisée : utilisée par le formulaire ET par l'auto-submit à 6 chiffres.
  async function submitCode(value: string) {
    setError(null);
    setSubmitting(true);

    // L'id du provider est "otp" (src/auth.ts) — "credentials" est le type générique,
    // pas l'id ; signIn("credentials", …) cible un provider inexistant et NextAuth
    // renvoie vers /signin avec un callbackUrl pointant sur cette page elle-même.
    //
    // Erreurs PRÉCISES (2026-11-09) : le motif du refus arrive dans `result.code`
    // (src/auth.ts, OtpSigninError) — code faux, expiré, bloqué, compte désactivé… — et une
    // panne réseau n'est plus une promesse rejetée qui laissait le bouton sur « Vérification... ».
    let result: Awaited<ReturnType<typeof signIn>> | undefined;
    try {
      result = await signIn("otp", { identifier, code: value, purpose, redirect: false });
    } catch {
      setSubmitting(false);
      setError(otpErrorView("network", purpose));
      return;
    }

    setSubmitting(false);
    if (!result || result.error) {
      const view = otpErrorView(otpScreenError(result), purpose);
      setError(view);
      if (view.resendNow) setResendIn(0);
      // Le code refusé est effacé : on ressaisit dans des cases vides, depuis la première.
      setCode("");
      inputsRef.current[0]?.focus();
      return;
    }

    // Session ouverte : le cache du routeur client garde les pages rendues SANS session (porte
    // d'identification de /missions/new, 2026-11-09) — on l'invalide avant d'y retourner.
    router.refresh();
    // La connexion a pu remettre la langue du compte (cookie posé par src/auth.ts) : dans ce
    // cas, rechargement complet vers la destination plutôt que navigation du routeur.
    const go = (url: string) => followLocale(locale, url, router.push);

    if (purpose === "signup") {
      // Écran P4 — et non plus l'assistant KYC (2026-09-23, décision « Option C »).
      //
      // Le compte vient de s'ouvrir en CLIENT : P4 est exactement l'écran qui le dit
      // (« Vous êtes actuellement CLIENT par défaut ») et qui offre la seule action
      // explicite possible — ouvrir l'espace prestataire, ou continuer en client.
      //
      // L'ancien envoi direct vers /kyc faisait de la vérification d'identité une porte
      // d'entrée obligatoire, ce que le modèle refuse (§9 : le KYC ne conditionne QUE des
      // actions précises — publier, candidater). Il transformait aussi un écran de
      // déclaration en péage : l'utilisateur n'avait rien choisi qu'il puisse comprendre.
      //
      // La destination d'origine (bouton « Candidater » / « Commander » de l'accueil) suit :
      // /bienvenue y renvoie une fois l'usage choisi.
      go(withCallbackUrl("/bienvenue", params.get("callbackUrl")));
      return;
    }

    // Mesuré en réel (curl, à chaud, plusieurs passes) : GET /api/auth/session
    // (~170-220ms) est systématiquement plus rapide que de naviguer vers /dashboard, un
    // Server Component qui ne fait qu'auth()+redirect() (~245-290ms) — même en lisant le
    // JWT localement, cette page traverse tout le pipeline de résolution de route/RSC de
    // Next (résolution de module, correspondance de layout), plus lourd qu'un handler
    // d'API minimal. Et ça évite une double navigation visible (/dashboard puis
    // /dashboard/{role}) pour une seule transition directe vers l'URL finale.
    // Retour à la page d'origine (?callbackUrl=, relayé par /signin) avant le tableau de bord.
    const callbackUrl = safeCallbackUrl(params.get("callbackUrl"));
    if (callbackUrl) {
      go(callbackUrl);
      return;
    }

    const session = await getSession().catch(() => null);
    // Les admins ont role="client" en DB mais isAdmin=true — priorité à isAdmin, sinon
    // ils atterrissent sur /dashboard/client comme n'importe quel client (même correctif
    // que src/app/dashboard/page.tsx, dupliqué ici car cette page évite ce relais serveur).
    if (session?.user?.isAdmin) {
      go("/admin");
      return;
    }
    const role = session?.user?.role;
    go(role ? ROLE_DASHBOARD[role] ?? "/client/dashboard" : "/client/dashboard");
  }

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    void submitCode(code);
  }

  // Saisie en SIX cases (2026-09-23), une par chiffre. La case unique précédente affichait
  // « 123456 » en `tracking-[0.5em]` : il fallait relire mentalement ce qu'on venait de taper,
  // et se tromper d'un chiffre ne se voyait qu'au rejet du code. Six cases se relisent d'un
  // coup d'œil, et la progression est automatique — plus besoin de viser la case suivante.
  const inputsRef = useRef<Array<HTMLInputElement | null>>([]);

  // Point d'entrée unique de la saisie : normalise, borne à 6, avance le focus, et déclenche
  // la vérification dès que les six chiffres sont là. Utilisé par la frappe, le collage et
  // l'effacement, pour qu'aucun chemin ne puisse produire un état incohérent.
  function commitDigits(next: string) {
    setCode(next);
    if (next.length === 6 && !submitting) {
      void submitCode(next);
      return;
    }
    inputsRef.current[Math.min(next.length, 5)]?.focus();
  }

  function handleDigitChange(index: number, raw: string) {
    const typed = raw.replace(/\D/g, "");
    if (typed.length === 0) {
      // Effacement : on retire le chiffre de cette case, sans toucher aux suivants.
      setCode((c) => c.slice(0, index) + c.slice(index + 1));
      return;
    }
    commitDigits((code.slice(0, index) + typed + code.slice(index + typed.length)).slice(0, 6));
  }

  function handleDigitKeyDown(index: number, e: React.KeyboardEvent<HTMLInputElement>) {
    // Retour arrière sur une case vide : reculer d'une case, comportement attendu d'un code.
    if (e.key === "Backspace" && !code[index] && index > 0) {
      e.preventDefault();
      inputsRef.current[index - 1]?.focus();
    }
    if (e.key === "ArrowLeft" && index > 0) inputsRef.current[index - 1]?.focus();
    if (e.key === "ArrowRight" && index < 5) inputsRef.current[index + 1]?.focus();
  }

  // Collage d'un code reçu par email : les six chiffres arrivent d'un bloc, on ne force pas
  // l'utilisateur à les retaper case par case.
  function handlePaste(e: React.ClipboardEvent<HTMLInputElement>) {
    const pasted = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
    if (!pasted) return;
    e.preventDefault();
    commitDigits(pasted);
  }

  async function handleChangeEmail(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (changingEmail) return;
    setChangingEmail(true);
    setEmailChangeError(null);
    let data: { email?: string; otpSent?: boolean; error?: unknown } = {};
    let ok = false;
    try {
      const res = await fetch("/api/auth/signup/email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: newEmail }),
      });
      ok = res.ok;
      data = await res.json().catch(() => ({}));
    } catch {
      data = { error: "network" };
    }
    setChangingEmail(false);
    if (!ok || !data.email) {
      setEmailChangeError(isEmailChangeError(data.error) ? data.error : "generic");
      return;
    }
    // Nouvelle adresse dans l'URL : c'est elle que la vérification et le renvoi utilisent.
    const sent = data.otpSent === false ? "&sent=0" : "";
    setEditingEmail(false);
    setNewEmail("");
    setCode("");
    setError(null);
    setResendMsg(data.otpSent === false ? { key: "notSent", ok: false } : null);
    setResendIn(data.otpSent === false ? 0 : 30);
    router.replace(withCallbackUrl(`/verify-otp?identifier=${encodeURIComponent(data.email)}&purpose=signup${sent}`, params.get("callbackUrl")));
  }

  async function handleResend() {
    if (resending || resendIn > 0) return;
    setResending(true);
    setResendMsg(null);
    let outcome: { ok: true } | { ok: false; error?: string | null };
    try {
      const res = await fetch("/api/auth/login/request-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // `purpose` transmis (2026-09-23) : sans lui, un renvoi en inscription créait un code
        // `login` que la vérification (`purpose=signup`, src/auth.ts) ne trouvait jamais.
        body: JSON.stringify({ identifier, purpose }),
      });
      outcome = res.ok ? { ok: true } : { ok: false, error: (await res.json().catch(() => ({})))?.error };
    } catch {
      outcome = { ok: false, error: "network" };
    }
    setResending(false);
    setResendMsg(resendMessage(outcome));
    // Un nouveau code remplace l'erreur du précédent.
    if (outcome.ok) {
      setError(null);
      setCode("");
      inputsRef.current[0]?.focus();
    }
    setResendIn(30);
  }

  return (
    <div className="min-h-screen bg-[#F6F5FA] flex flex-col lg:flex-row">
      {/* ================================================================ */}
      {/* LEFT — Hero / Branding                                             */}
      {/* ================================================================ */}
      <div className="lg:w-[45%] xl:w-[42%] bg-[#191224] text-white flex flex-col justify-between p-6 md:p-10 lg:p-12 relative overflow-hidden">
        {/* Decorative orbs */}
        <div className="absolute top-[-15%] right-[-10%] w-[350px] h-[350px] rounded-full bg-[#6D28D9]/8 blur-[100px]" />
        <div className="absolute bottom-[-10%] left-[-15%] w-[250px] h-[250px] rounded-full bg-[#4C1D95]/8 blur-[80px]" />

        <div className="relative z-10">
          {/* Logo */}
          <Link href="/signin" className="flex items-center gap-2 mb-10 md:mb-14">
            <JobkitoLogo onDark className="h-11" priority />
          </Link>

          {/* Country flags + tagline */}
          <div className="flex items-center gap-2 mb-4">
            <span className="text-lg">🇧🇯 🇳🇬 🇸🇳 🇨🇮</span>
            <span className="text-[12px] text-white/50 ml-1">{t("otherCountries")}</span>
          </div>
          <h1 className="text-[26px] md:text-[32px] lg:text-[36px] font-extrabold leading-tight mb-3">
            {t("heroTitle1")}<br />
            <span className="text-[#6D28D9]">{t("heroTitle2")}</span>
          </h1>
          <p className="text-white/50 text-[14px] leading-relaxed max-w-[380px]">
            {t("heroSubtitle")}
          </p>
        </div>

        {/* Pas de chiffres inventés ici (« 500K+ », « 4.9/5 », « 100% ») : chaque case décrit
            un fait produit — KYC, Mobile Money FCFA, séquestre, OTP (même règle que le Hero). */}
        <div className="relative z-10 grid grid-cols-2 gap-3 mt-6">
          {[
            { icon: <Users className="w-4 h-4" />, value: "KYC", label: t("statKyc") },
            { icon: <CreditCard className="w-4 h-4" />, value: "MoMo", label: t("statMomo") },
            { icon: <Shield className="w-4 h-4" />, value: "Escrow", label: t("statEscrow") },
            { icon: <Mail className="w-4 h-4" />, value: "OTP", label: t("statOtp") },
          ].map((s, i) => (
            <div key={i} className="p-3 rounded-xl bg-white/[0.04] border border-white/[0.05]">
              <div className="text-[#6D28D9] mb-1">{s.icon}</div>
              <div className="text-[16px] font-bold">{s.value}</div>
              <div className="text-[11px] text-white/40">{s.label}</div>
            </div>
          ))}
        </div>

        {/* Footer */}
        <div className="relative z-10 mt-6 text-[12px] text-white/25">
          {t("heroFooter")}
        </div>
      </div>

      {/* ================================================================ */}
      {/* RIGHT — Saisie du code                                             */}
      {/* ================================================================ */}
      <div className="flex-1 flex items-center justify-center p-4 md:p-8 lg:p-12">
        <div className="w-full max-w-[440px]">
          <div className="flex justify-end mb-2">
            <LanguageSwitcher />
          </div>
          {/* Header */}
          <div className="text-center mb-8">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-[#F0EAFF] border border-[#6D28D9]/20 flex items-center justify-center mb-4">
              <KeyRound className="w-7 h-7 text-[#6D28D9]" />
            </div>
            <h1 className="text-[24px] md:text-[28px] font-bold text-[#191224]">{t("title")}</h1>
            <p className="text-[14px] text-zinc-500 mt-1.5">
              {t.rich("sentTo", { identifier, b: (c) => <strong className="text-zinc-700">{c}</strong> })}
            </p>
            {purpose !== "signup" && (
              <Link href="/signin" className="inline-flex items-center justify-center gap-1 mt-2 text-[13px] text-[#4C1D95] font-semibold hover:underline">
                <PencilLine className="w-3.5 h-3.5" /> {t("changeIdentifier")}
              </Link>
            )}
            {purpose === "signup" && identifier && !editingEmail && (
              <button
                type="button"
                onClick={() => {
                  setEditingEmail(true);
                  setNewEmail(identifier);
                  setEmailChangeError(null);
                }}
                className="inline-flex items-center justify-center gap-1 mt-2 text-[13px] text-[#4C1D95] font-semibold hover:underline"
              >
                <PencilLine className="w-3.5 h-3.5" /> {t("changeEmail.open")}
              </button>
            )}
            {purpose === "signup" && editingEmail && (
              <form onSubmit={handleChangeEmail} className="mt-4 text-left rounded-xl border border-[#E7E2F0] bg-white p-4">
                <label htmlFor="newEmail" className="block text-[13px] font-medium text-zinc-700">{t("changeEmail.label")}</label>
                <input
                  id="newEmail"
                  type="email"
                  required
                  autoComplete="email"
                  autoFocus
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  className="mt-1.5 w-full h-11 rounded-xl border border-[#E7E2F0] px-3.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#4C1D95]/20 focus:border-[#4C1D95]"
                />
                {suggestEmail(newEmail) && (
                  <button
                    type="button"
                    onClick={() => setNewEmail(suggestEmail(newEmail) ?? newEmail)}
                    className="mt-2 text-left text-[13px] text-zinc-600 hover:text-[#191224]"
                  >
                    {t.rich("changeEmail.suggestion", {
                      email: suggestEmail(newEmail) ?? "",
                      b: (c) => <span className="font-semibold text-[#4C1D95] underline">{c}</span>,
                    })}
                  </button>
                )}
                {emailChangeError && (
                  <p role="alert" className="mt-2 text-[13px] text-red-700">
                    {t(`changeEmail.errors.${emailChangeError}`)}
                    {emailChangeError === "signup_session_expired" && (
                      <>
                        {" "}
                        <Link href={withCallbackUrl("/signup", params.get("callbackUrl"))} className="font-semibold underline">{ta("createAccount")}</Link>
                      </>
                    )}
                  </p>
                )}
                <div className="mt-3 flex gap-2 justify-end">
                  <button type="button" onClick={() => setEditingEmail(false)} className="h-9 px-4 rounded-full border border-zinc-200 text-[13px] text-zinc-600 hover:bg-zinc-50">
                    {t("changeEmail.cancel")}
                  </button>
                  <button type="submit" disabled={changingEmail} className="h-9 px-4 rounded-full bg-[#4C1D95] text-white text-[13px] font-semibold hover:bg-[#3B1578] disabled:opacity-50">
                    {changingEmail ? t("changeEmail.sending") : t("changeEmail.submit")}
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* Info hint */}
          <div className="mb-6 px-4 py-3 rounded-xl bg-[#F0EAFF] border border-[#4C1D95]/15 text-[14px] text-zinc-700 flex items-start gap-2.5">
            <Info className="w-4 h-4 text-[#4C1D95] shrink-0 mt-0.5" />
            <span>{t("expiryHint")}</span>
          </div>

          {/* Error */}
          {!identifier && (
            <div role="alert" className="mb-5 px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-[14px] text-red-700 font-medium">
              {t("missingIdentifier")}{" "}
              <Link href="/signin" className="font-semibold underline hover:no-underline">{t("restartSignin")}</Link>
            </div>
          )}

          {error && (
            <div role="alert" className="mb-5 px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-[14px] text-red-700 font-medium">
              {t(`errors.${error.code}`)}
              {error.offerSignup && (
                <p className="mt-2 font-normal">
                  {ta("noAccountYet")}{" "}
                  <Link href={withCallbackUrl("/signup", params.get("callbackUrl"))} className="font-semibold underline hover:no-underline">{ta("createAccount")}</Link>
                </p>
              )}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-5">
            {/* Code input — six cases, voir commitDigits */}
            <div>
              <label className="block text-[14px] font-semibold text-zinc-700 mb-2">{t("codeLabel")}</label>
              <div className="flex justify-center gap-2">
                {Array.from({ length: 6 }).map((_, i) => (
                  <input
                    key={i}
                    ref={(el) => {
                      inputsRef.current[i] = el;
                    }}
                    value={code[i] ?? ""}
                    onChange={(e) => handleDigitChange(i, e.target.value)}
                    onKeyDown={(e) => handleDigitKeyDown(i, e)}
                    onPaste={i === 0 ? handlePaste : undefined}
                    type="text"
                    inputMode="numeric"
                    autoComplete={i === 0 ? "one-time-code" : "off"}
                    maxLength={1}
                    required
                    autoFocus={i === 0}
                    aria-label={t("digitLabel", { n: i + 1 })}
                    className="w-12 h-12 rounded-xl border border-[#E7E2F0] bg-white text-center text-[20px] font-bold text-[#191224] focus:outline-none focus:border-[#4C1D95] focus:ring-2 focus:ring-[#4C1D95]/20 transition"
                  />
                ))}
              </div>
              <p className="flex items-center justify-center gap-1 mt-2 text-[12px] text-zinc-400">
                <span className="text-[#4C1D95]">✓</span> {t("codeHint")}
              </p>
            </div>

            {/* Submit */}
            <button
              type="submit"
              disabled={submitting || !identifier}
              className="w-full h-12 rounded-xl bg-[#6D28D9] text-white text-[15px] font-bold hover:brightness-110 active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed transition-all shadow-[0_4px_16px_rgba(109,40,217,0.3)] flex items-center justify-center gap-2"
            >
              {submitting ? (
                t("verifying")
              ) : (
                <>
                  {t("submit")}
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>

            {/* Renvoi — le canal est l'email, pour l'inscription comme pour la connexion.
                Jusqu'ici l'inscription renvoyait vers « Contacter le support » alors que le
                serveur savait déjà émettre un nouveau code : elle laissait l'utilisateur
                sans recours pour une simple non-réception. */}
            <div className="text-center pt-1 space-y-1.5">
              {resendMsg && (
                <p role="status" className={`text-[14px] font-medium ${resendMsg.ok ? "text-[#047857]" : "text-red-700"}`}>
                  {resendMsg.key === "notSent" ? t("notSent") : t(`resendResult.${resendMsg.key}`)}
                </p>
              )}
              <button
                type="button"
                onClick={handleResend}
                disabled={resending || resendIn > 0 || !identifier}
                className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-[#4C1D95] hover:underline disabled:text-zinc-400 disabled:no-underline disabled:cursor-not-allowed"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${resending ? "animate-spin" : ""}`} />
                {resending
                  ? t("resending")
                  : resendIn > 0
                    ? t("resendIn", { seconds: resendIn })
                    : t("resend")}
              </button>
            </div>
          </form>

          {/* Trust badges */}
          <div className="flex items-center justify-center gap-6 mt-8 pt-6 border-t border-zinc-100">
            {[
              { icon: "👥", label: ta("verifiedIdentity") },
              { icon: "💳", label: ta("protectedPayment") },
            ].map((b, i) => (
              <div key={i} className="flex items-center gap-1.5 text-[12px] text-zinc-400">
                <span>{b.icon}</span> {b.label}
              </div>
            ))}
          </div>

          {/* Footer links */}
          <div className="flex items-center justify-center gap-4 mt-4">
            {/* Chemins explicites — même correctif que la page de connexion (2026-09-16). */}
            {[
              { label: ta("privacy"), href: "/confidentialite" },
              { label: ta("terms"), href: "/cgu" },
              { label: ta("support"), href: "/contact" },
            ].map((l) => (
              <Link key={l.href} href={l.href} className="text-[12px] text-zinc-400 hover:text-zinc-600">{l.label}</Link>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function VerifyOtpPage() {
  const t = useTranslations("otp");
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#F6F5FA] flex items-center justify-center"><div className="text-[14px] text-zinc-500">{t("loading")}</div></div>}>
      <VerifyOtpForm />
    </Suspense>
  );
}
