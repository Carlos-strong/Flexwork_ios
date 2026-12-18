import Image from "next/image";
import Link from "next/link";
import { ShieldCheck, Sparkles } from "lucide-react";
import { JobkitoLogo } from "@/components/brand/JobkitoLogo";
import { useTranslations } from "next-intl";

// Panneau gauche de /signin — logo, titre, et un seul diaporama « story » de 3 métiers (15 s)
// avec barre de progression synchronisée et zoom lent (2026-12-15 : les autres cartes du
// collage ont été retirées). Animations dans globals.css (préfixe fw-), coupées si
// l'utilisateur réduit les animations. Sous lg, seul le logo reste : le collage repousserait le formulaire sous la ligne de
// flottaison (audit 2026-10-02).

const SLIDES = [
  { src: "/images/lagos_developer_coworking.webp", label: "slideWeb", pos: "object-[62%_center]" },
  { src: "/images/ankara_video_editor.webp", label: "slideVideo", pos: "object-[55%_center]" },
  { src: "/images/african_designer_studio.webp", label: "slideDesign", pos: "object-[45%_center]" },
] as const;

export function SigninHero() {
  const t = useTranslations("signin.hero");
  const ta = useTranslations("auth");
  return (
    <div className="lg:w-[52%] xl:w-[62%] 2xl:w-[65%] bg-white flex flex-col px-5 py-4 md:px-10 lg:p-12 relative overflow-hidden lg:h-screen lg:sticky lg:top-0 lg:self-start">
      {/* Fond : motif de points + halos violet / émeraude */}
      <div aria-hidden="true" className="hidden lg:block absolute inset-0 pointer-events-none">
        <div className="absolute inset-0 opacity-60 [background-image:radial-gradient(#E7E2F0_1.2px,transparent_1.2px)] [background-size:22px_22px] [mask-image:radial-gradient(ellipse_at_50%_65%,black_20%,transparent_70%)]" />
        <div className="absolute left-1/2 -translate-x-1/2 top-[38%] w-[460px] h-[460px] rounded-full bg-[#6D28D9]/10 blur-[90px]" />
        <div className="absolute left-[18%] top-[62%] w-[260px] h-[260px] rounded-full bg-[#10B981]/10 blur-[80px]" />
      </div>

      {/* Logo */}
      <Link href="/" className="relative z-10 flex items-center gap-2 w-fit">
        <JobkitoLogo className="h-12 lg:h-14" priority />
      </Link>

      {/* Titre — juste sous le logo */}
      <div className="hidden lg:block relative z-10 mt-8 xl:mt-10">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F0EAFF] px-3 py-1 text-[13px] font-semibold text-[#4C1D95] mb-3">
          <Sparkles className="w-3.5 h-3.5" /> {t("countries")}
        </span>
        <p className="font-display text-[#191224] text-[34px] xl:text-[44px] font-semibold leading-[1.08] tracking-tight max-w-[460px] xl:max-w-[300px]">
          {t("titleStart")}{" "}
          <span className="relative whitespace-nowrap">
            <span className="relative z-10">{t("titleHighlight")}</span>
            <span className="absolute left-0 right-0 bottom-[0.08em] h-[0.32em] rounded-sm bg-[#FCD116]/70" />
          </span>
          .
        </p>
        <p className="mt-3 text-[14px] text-[#6B6478] max-w-[380px] xl:max-w-[290px]">
          {t("subtitle")}
        </p>
      </div>

      {/* Diaporama — décoratif, masqué aux lecteurs d'écran. lg : sous le titre, dans la hauteur
          restante. xl+ : à droite du titre (~85 % de la hauteur). Ratio gardé (cqw/cqh). */}
      <div aria-hidden="true" className="hidden lg:flex relative z-10 flex-1 min-h-0 mt-9 items-center justify-center pointer-events-none select-none [container-type:size] xl:absolute xl:inset-0 xl:mt-0 xl:z-0 xl:justify-end xl:pr-[7%]">
        <div className="relative w-[min(96cqw,calc(100cqh*4/5),560px)] xl:w-[min(46cqw,calc(84cqh*4/5))] aspect-[4/5]">
          {/* Grande carte mission : diaporama « story » */}
          <div className="absolute inset-0 z-20 rotate-[2deg]">
            <div className="relative w-full h-full rounded-[28px] overflow-hidden bg-[#191224] shadow-[0_34px_70px_-26px_rgba(76,29,149,0.55)]">
              {SLIDES.map((s, i) => (
                <div key={s.src} className="fw-slide absolute inset-0" style={{ animationDelay: `${i * 5}s` }}>
                  <Image src={s.src} alt="" fill sizes="(min-width: 1280px) 520px, 600px" className={`object-cover fw-kenburns ${s.pos}`} />
                  <span className="absolute top-[4.6rem] left-4 rounded-lg bg-white px-2.5 py-1 text-[13px] font-semibold text-[#191224] shadow">
                    {t(s.label)}
                  </span>
                </div>
              ))}
              <div className="absolute inset-0 bg-gradient-to-b from-black/35 via-transparent to-black/40" />
              {/* Progression synchronisée avec le diaporama */}
              <div className="absolute top-4 left-4 right-4 flex gap-1.5">
                {[1, 2, 3].map((n) => (
                  <span key={n} className="relative h-1 flex-1 rounded-full bg-white/35 overflow-hidden">
                    <span className={`fw-fill-${n} absolute inset-y-0 left-0 bg-white rounded-full`} />
                  </span>
                ))}
              </div>
              <span className="absolute top-9 left-4 inline-flex items-center gap-1.5 rounded-full border-2 border-white/90 bg-black/20 backdrop-blur-sm px-3 py-1 text-[13px] font-semibold text-white">
                <ShieldCheck className="w-3.5 h-3.5" /> {ta("protectedPayment")}
              </span>
            </div>
          </div>
        </div>
      </div>

    </div>
  );
}
