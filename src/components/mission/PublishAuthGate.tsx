"use client";

// Porte d'entrée de la publication d'une mission pour un visiteur NON connecté (2026-11-09).
//
// Avant, /missions/new s'ouvrait à tout le monde : le visiteur remplissait les quatre étapes,
// puis la publication échouait (401) et tout était à refaire. Désormais, on lui demande d'abord
// son email ou son téléphone, et on vérifie s'il a déjà un compte :
//   - compte existant → code de connexion envoyé, /verify-otp, puis retour sur CETTE page
//     (même métier pré-rempli, même prestataire invité : toute l'URL suit en `callbackUrl`) ;
//   - aucun compte    → inscription, l'email déjà saisi, puis code, /bienvenue (usage
//     « client » présélectionné) et retour ici pour publier.
//
// Le KYC ne bloque pas la publication (src/lib/kyc-policy.ts) : un compte tout neuf publie
// tout de suite ; la vérification d'identité est exigée plus tard, pour retenir un prestataire,
// signer et verser les fonds.
//
// L'existence du compte est révélée par /api/auth/login/request-otp (404 `account_not_found`),
// déjà le cas sur /signin depuis 2026-11-07 : aucune information nouvelle n'est exposée, et le
// rate-limit par identifiant et par IP de cette route s'applique.

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowRight, Shield, UserCheck } from "lucide-react";
import { useSession } from "next-auth/react";
import { withCallbackUrl } from "@/lib/safe-callback";
import { JobkitoLogo } from "@/components/brand/JobkitoLogo";
import { useTranslations } from "next-intl";

export function PublishAuthGate() {
  const t = useTranslations("publishGate");
  const ta = useTranslations("auth");
  const ts = useTranslations("signin");
  const router = useRouter();
  const [identifier, setIdentifier] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // Lus après le montage : l'URL n'existe pas pendant le rendu serveur.
  const [destination, setDestination] = useState("/missions/new");
  const [invitedName, setInvitedName] = useState<string | null>(null);

  // Filet de sécurité : si cette porte est resservie depuis le cache alors que la session est
  // ouverte (retour arrière après connexion…), on redemande la page au serveur → le tunnel.
  const { status } = useSession();
  useEffect(() => {
    if (status === "authenticated") router.refresh();
  }, [status, router]);

  useEffect(() => {
    setDestination(window.location.pathname + window.location.search);
    const sp = new URLSearchParams(window.location.search);
    if (sp.get("pour")) setInvitedName(sp.get("nom")?.slice(0, 80) || null);
  }, []);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const raw = identifier.trim();
    const value = raw.includes("@") ? raw.toLowerCase() : raw.replace(/\s/g, "");
    if (value.length < 3) {
      setError(t("identifierRequired"));
      return;
    }
    if (!value.includes("@") && !value.startsWith("+")) {
      setError(t("phoneNeedsDial"));
      return;
    }

    setSubmitting(true);
    const res = await fetch("/api/auth/login/request-otp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifier: value }),
    }).catch(() => null);

    if (res?.ok) {
      // Compte existant : le code est parti, on le saisit puis on revient ici.
      router.push(withCallbackUrl(`/verify-otp?identifier=${encodeURIComponent(value)}&purpose=login`, destination));
      return;
    }

    const data = res ? await res.json().catch(() => ({})) : {};
    if (res?.status === 404 && data.error === "account_not_found") {
      // Pas encore de compte : inscription, l'email déjà saisi.
      const signup = value.includes("@") ? `/signup?email=${encodeURIComponent(value)}` : "/signup?nouveau=1";
      router.push(withCallbackUrl(signup, destination));
      return;
    }

    setSubmitting(false);
    setError(
      data.error === "too_many_requests"
        ? ta("errors.tooManyRequests")
        : data.error === "account_inactive"
          ? ta("errors.accountInactive")
          : data.error === "otp_send_failed"
            ? ts("errors.otpSendFailed")
            : ta("errors.generic"),
    );
  }

  return (
    <main className="min-h-screen bg-[#F6F5FA] flex items-start md:items-center justify-center p-4 pt-8 md:p-8">
      <div className="w-full max-w-[480px]">
        <Link href="/" className="inline-flex items-center gap-2 mb-6">
          <JobkitoLogo className="h-11" />
        </Link>

        <div className="bg-white border border-[#E7E2F0] rounded-2xl p-6 md:p-8">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#F0EAFF] text-[#4C1D95] text-[12px] font-semibold">
            <UserCheck className="w-3.5 h-3.5" /> {t("badge")}
          </span>
          <h1 className="mt-3 text-[22px] md:text-[24px] font-bold text-[#191224] leading-tight">{t("title")}</h1>
          <p className="mt-2 text-[14px] text-zinc-600 leading-relaxed">
            {invitedName
              ? t.rich("introNamed", { name: invitedName, b: (c) => <span className="font-semibold text-[#191224]">{c}</span> })
              : t("intro")}{" "}
            {t("introRest")}
          </p>

          {error && (
            <div role="alert" className="mt-5 px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-[14px] text-red-700 font-medium">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-5 space-y-4" noValidate>
            <div>
              <label htmlFor="publish-identifier" className="block text-[14px] font-semibold text-zinc-700 mb-1.5">
                {t("label")}
              </label>
              <input
                id="publish-identifier"
                name="identifier"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                required
                autoComplete="username"
                placeholder={t("placeholder")}
                className="w-full h-11 rounded-xl border border-[#E7E2F0] px-3.5 text-[14px] bg-white focus:outline-none focus:ring-2 focus:ring-[#4C1D95]/20 focus:border-[#4C1D95]"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full h-11 rounded-xl bg-[#6D28D9] text-white text-[14px] font-bold hover:brightness-110 disabled:opacity-50 flex items-center justify-center gap-2"
            >
              {submitting ? t("verifying") : (
                <>
                  {t("continue")} <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>

          <div className="mt-5 flex items-start gap-2.5 rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 text-[14px] text-amber-900 leading-relaxed">
            <Shield className="w-4 h-4 mt-0.5 shrink-0" />
            <span>
              {t("newcomer")}
            </span>
          </div>

          <p className="mt-5 text-center text-[14px] text-zinc-500">
            {ta("noAccountYet")}{" "}
            <Link href={withCallbackUrl("/signup?nouveau=1", destination)} className="font-semibold text-[#4C1D95] hover:underline">
              {ta("createAccount")}
            </Link>
          </p>
        </div>
      </div>
    </main>
  );
}
