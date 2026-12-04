import Image from "next/image";
import Link from "next/link";
import { BadgeCheck, Briefcase, FileSignature, ShieldCheck, Sparkles, Store } from "lucide-react";
import type { CSSProperties } from "react";

// Panneau gauche de /signin (2026-11-28) — collage animé de cartes produit sur fond à motif :
// logo en haut, cartes au centre, titre en bas à gauche.
// - Grande carte : diaporama « story » de 3 métiers (15 s), barre de progression synchronisée.
// - Photos : zoom lent (Ken Burns) ; cartes inclinées qui dérivent ; notifications qui apparaissent.
// Animations dans globals.css (préfixe fw-), coupées si l'utilisateur réduit les animations.
// Chaque carte illustre un fait réel du produit (service, jalons, séquestre, contrat signé,
// identité vérifiée) — aucun chiffre de volume ni note inventée, même règle que le Hero de l'accueil.
// Sous lg, seul le logo reste : le collage repousserait le formulaire sous la ligne de
// flottaison (audit 2026-10-02).

const SLIDES = [
  { src: "/images/lagos_developer_coworking.webp", label: "Développement web", pos: "object-[62%_center]" },
  { src: "/images/ankara_video_editor.webp", label: "Montage vidéo", pos: "object-[55%_center]" },
  { src: "/images/african_designer_studio.webp", label: "Design & identité", pos: "object-[45%_center]" },
];

const rot = (deg: number, delay = 0): CSSProperties =>
  ({ "--fw-rot": `${deg}deg`, animationDelay: `${delay}s` }) as CSSProperties;

export function SigninHero() {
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
        <div className="w-10 h-10 rounded-xl bg-[#6D28D9] flex items-center justify-center text-white font-extrabold text-[15px] rotate-[-6deg]">FW</div>
        <span className="text-[#191224] font-extrabold text-[20px] tracking-tight">FlexWork</span>
      </Link>

      {/* Titre — juste sous le logo */}
      <div className="hidden lg:block relative z-10 mt-8 xl:mt-10">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F0EAFF] px-3 py-1 text-[12px] font-semibold text-[#4C1D95] mb-3">
          <Sparkles className="w-3.5 h-3.5" /> Bénin · Nigeria · Sénégal · Côte d&apos;Ivoire
        </span>
        <p className="font-display text-[#191224] text-[34px] xl:text-[44px] font-semibold leading-[1.08] tracking-tight max-w-[460px] xl:max-w-[300px]">
          Le bon talent,{" "}
          <span className="relative whitespace-nowrap">
            <span className="relative z-10">en confiance</span>
            <span className="absolute left-0 right-0 bottom-[0.08em] h-[0.32em] rounded-sm bg-[#FCD116]/70" />
          </span>
          .
        </p>
        <p className="mt-3 text-[14px] text-[#6B6478] max-w-[380px] xl:max-w-[290px]">
          Identité vérifiée, contrat signé, paiement Mobile Money sous séquestre en FCFA.
        </p>
      </div>

      {/* Collage — décoratif, masqué aux lecteurs d'écran */}
      {/* lg : sous le titre, dans la hauteur restante. xl+ : à droite du titre sur toute la hauteur
          du panneau (~85 %), proportions de la maquette de référence. Le collage garde son ratio
          (container queries : cqw/cqh). */}
      <div aria-hidden="true" className="hidden lg:flex relative z-10 flex-1 min-h-0 mt-9 items-center justify-center pointer-events-none select-none [container-type:size] xl:absolute xl:inset-0 xl:mt-0 xl:z-0 xl:justify-end xl:pr-[7%]">
        <div className="relative w-[min(96cqw,calc(100cqh*520/540),700px)] xl:w-[min(58cqw,calc(84cqh*520/540))] aspect-[520/540]">
          {/* Carte service (arrière gauche, inclinée) */}
          <div className="fw-drift absolute left-[-4%] top-[16%] w-[42%] aspect-[4/5] z-10" style={rot(-7, 0.4)}>
            <div className="relative w-full h-full rounded-[22px] overflow-hidden border-4 border-white shadow-[0_20px_40px_-18px_rgba(25,18,36,0.4)]">
              <Image src="/images/services/design-identite.webp" alt="" fill sizes="220px" className="object-cover fw-kenburns" />
              <div className="absolute inset-x-0 top-0 p-2.5 pb-8 bg-gradient-to-b from-black/50 to-transparent flex justify-start">
                <span className="inline-flex items-center gap-1 rounded-md bg-white/90 px-2 py-0.5 text-[11px] font-semibold text-[#4C1D95]">
                  <Store className="w-3 h-3" /> Service
                </span>
              </div>
            </div>
          </div>

          {/* Grande carte mission : diaporama « story » */}
          <div className="absolute left-[32%] top-0 w-[63%] h-[86%] z-20 rotate-[3deg]">
            <div className="relative w-full h-full rounded-[28px] overflow-hidden bg-[#191224] shadow-[0_34px_70px_-26px_rgba(76,29,149,0.55)]">
              {SLIDES.map((s, i) => (
                <div key={s.src} className="fw-slide absolute inset-0" style={{ animationDelay: `${i * 5}s` }}>
                  <Image src={s.src} alt="" fill sizes="320px" className={`object-cover fw-kenburns ${s.pos}`} />
                  <span className="absolute top-[4.6rem] left-4 rounded-lg bg-white px-2.5 py-1 text-[12px] font-semibold text-[#191224] shadow">
                    {s.label}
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
              <span className="absolute top-9 left-4 inline-flex items-center gap-1.5 rounded-full border-2 border-white/90 bg-black/20 backdrop-blur-sm px-3 py-1 text-[12px] font-semibold text-white">
                <ShieldCheck className="w-3.5 h-3.5" /> Séquestre
              </span>
            </div>
          </div>

          {/* Notification « contrat signé » */}
          <div className="fw-pop-in absolute left-[12%] top-[-7%] z-30">
            <div className="flex items-center gap-2.5 rounded-2xl bg-white/95 backdrop-blur px-3 py-2.5 shadow-[0_16px_36px_-14px_rgba(25,18,36,0.35)] border border-[#E7E2F0]">
              <span className="w-8 h-8 rounded-xl bg-[#F0EAFF] flex items-center justify-center">
                <FileSignature className="w-4 h-4 text-[#6D28D9]" />
              </span>
              <span className="leading-tight">
                <span className="block text-[12px] font-semibold text-[#191224]">Contrat signé</span>
                <span className="block text-[11px] text-[#6B6478]">par les deux parties</span>
              </span>
            </div>
          </div>

          {/* Carte mission (avant, inclinée) */}
          <div className="fw-drift absolute left-[14%] top-[50%] w-[40%] z-30" style={rot(4, 1.2)}>
            <div className="rounded-[20px] bg-white p-3 shadow-[0_24px_48px_-20px_rgba(25,18,36,0.45)] border border-[#E7E2F0]">
              <div className="flex items-center justify-between mb-2.5">
                <span className="w-7 h-7 rounded-lg bg-[#191224] flex items-center justify-center">
                  <Briefcase className="w-4 h-4 text-white" />
                </span>
                <span className="rounded-full bg-[#E7F7EF] px-2 py-0.5 text-[10.5px] font-semibold text-[#047857]">Ouverte</span>
              </div>
              <div className="relative aspect-[4/3] rounded-xl overflow-hidden">
                <Image src="/images/services/developpement-web.webp" alt="" fill sizes="200px" className="object-cover fw-kenburns" />
              </div>
              <div className="mt-3 h-2.5 w-[85%] rounded-full bg-[#EFEAF8]" />
              <div className="mt-2 h-2.5 w-[55%] rounded-full bg-[#EFEAF8]" />
            </div>
          </div>

          {/* Notification « jalon validé » */}
          <div className="fw-pop-in absolute right-[-6%] top-[42%] z-30" style={{ animationDelay: "3.5s" }}>
            <div className="flex items-center gap-2.5 rounded-2xl bg-[#047857] px-3 py-2.5 text-white shadow-[0_16px_36px_-12px_rgba(4,120,87,0.6)]">
              <BadgeCheck className="w-5 h-5" />
              <span className="leading-tight">
                <span className="block text-[12px] font-semibold">Jalon validé</span>
                <span className="block text-[11px] text-white/75">Fonds libérés</span>
              </span>
            </div>
          </div>

          {/* Avatar prestataire vérifié — anneau tournant */}
          <div className="absolute left-[68%] top-[70%] z-40 w-[28%] aspect-square">
            <div className="fw-spin absolute inset-0 rounded-full bg-[conic-gradient(from_0deg,#6D28D9,#10B981,#FCD116,#6D28D9)]" />
            <div className="absolute inset-[5px] rounded-full bg-white p-[4px] shadow-[0_20px_40px_-16px_rgba(76,29,149,0.5)]">
              <div className="relative w-full h-full rounded-full overflow-hidden">
                <Image src="/images/services/marketing-digital.webp" alt="" fill sizes="160px" className="object-cover fw-kenburns" />
              </div>
            </div>
            <span className="absolute -bottom-2 left-1/2 -translate-x-1/2 whitespace-nowrap inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-[#047857] shadow-md border border-[#E7F7EF]">
              <BadgeCheck className="w-3.5 h-3.5" /> Identité vérifiée
            </span>
          </div>
        </div>
      </div>

    </div>
  );
}
