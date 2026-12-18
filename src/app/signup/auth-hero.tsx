import { Shield, Zap, Users } from "lucide-react";
import { JobkitoLogo } from "@/components/brand/JobkitoLogo";
import { useTranslations } from "next-intl";

// Panneau de branding statique — aucun state/hook requis, donc rendu côté
// serveur (pas de "use client") pour ne pas alourdir le bundle JS envoyé
// au navigateur pour /signup.
// Faits produits réels, pas des chiffres de volume : la plateforme n'a ni « 500K+ talents »
// ni note de satisfaction à revendiquer (voir la règle appliquée au Hero de l'accueil :
// un chiffre affiché doit pouvoir être recalculé). L'escrow libère les fonds après
// validation, et l'identité (KYC) est le seul fait vérifié par la plateforme.

// Sous lg (mobile, tablette), seul le bandeau titre reste : l'argumentaire complet repoussait
// le formulaire sous la ligne de flottaison (audit 2026-10-02).
export function AuthHero() {
  const t = useTranslations("signup.hero");
  const ta = useTranslations("auth");
  const FEATURES = [
    { icon: <Zap className="w-4 h-4" />, label: t("featureMomo"), sub: t("featureMomoSub") },
    { icon: <Shield className="w-4 h-4" />, label: ta("protectedPayment"), sub: t("featureEscrowSub") },
    { icon: <Users className="w-4 h-4" />, label: ta("verifiedIdentity"), sub: t("featureKycSub") },
  ];
  return (
    <div className="lg:w-[45%] xl:w-[42%] bg-[#191224] text-white flex flex-col justify-between p-6 md:p-10 lg:p-12 relative overflow-hidden">
      {/* Decorative gradient orbs */}
      <div className="absolute top-[-20%] right-[-10%] w-[400px] h-[400px] rounded-full bg-[#6D28D9]/10 blur-[80px]" />
      <div className="absolute bottom-[-10%] left-[-20%] w-[300px] h-[300px] rounded-full bg-[#4C1D95]/10 blur-[60px]" />

      <div className="relative z-10">
        {/* Logo */}
        <div className="flex items-center gap-2 mb-5 lg:mb-16">
          <JobkitoLogo onDark className="h-11" priority />
        </div>

        <h1 className="text-[24px] md:text-[34px] lg:text-[38px] font-extrabold leading-tight lg:mb-4">
          {t.rich("titleVerified", { v: (c) => <span className="text-[#6D28D9]">{c}</span> })}
          <br />
          {t.rich("titleSecured", { s: (c) => <span className="text-[#FCD116]">{c}</span> })}
        </h1>
        <p className="hidden lg:block text-white/60 text-[15px] leading-relaxed max-w-[420px] mb-8">
          {t("subtitle")}
        </p>

        {/* Feature pills */}
        <div className="hidden lg:block space-y-4">
          {FEATURES.map((f, i) => (
            <div key={i} className="flex items-start gap-3 p-3 rounded-xl bg-white/[0.05] border border-white/[0.06]">
              <div className="w-8 h-8 rounded-full bg-[#6D28D9]/20 flex items-center justify-center shrink-0 mt-0.5">
                <span className="text-[#6D28D9]">{f.icon}</span>
              </div>
              <div>
                <div className="text-[14px] font-semibold">{f.label}</div>
                <div className="text-[13px] text-white/60 mt-0.5">{f.sub}</div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Parcours réel — pas de témoignage ni de chiffre inventé ici.
          Remis à jour le 2026-09-23 (« Option C ») : l'inscription ne demande plus de choisir
          une filière, et le KYC n'est plus présenté comme une étape d'entrée mais comme la
          condition de la mise en relation — ce qu'il est réellement (§9). */}
      <div className="hidden lg:block relative z-10 mt-8 p-4 rounded-2xl bg-white/[0.04] border border-white/[0.06]">
        <p className="text-[13px] font-semibold text-white/80 mb-2">{t("howTitle")}</p>
        <ol className="space-y-1.5 text-[13px] text-white/70">
          <li>{t("how1")}</li>
          <li>{t("how2")}</li>
          <li>{t("how3")}</li>
        </ol>
      </div>

      {/* Footer */}
      <div className="hidden lg:flex relative z-10 mt-6 items-center gap-2 text-[13px] text-white/50">
        <span>© 2026 Jobkito</span> <span>•</span> <span>{t("footerVerified")}</span> <span>•</span> <span>{ta("protectedPayment")}</span>
      </div>
    </div>
  );
}
