import Image from 'next/image'
import Link from 'next/link'
import { getLocale, getTranslations } from 'next-intl/server'
import { ArrowRight, BadgeCheck, Check, Clock, FileSignature, Lock, MapPin, ShieldCheck, Star } from 'lucide-react'
import { HeroSearch } from '@/components/afrilance/HeroSearch'
import { getLatestMissions, publishedAgo, type LatestMission } from '@/lib/latest-missions'
import { parseHeroTitle } from '@/lib/frontend-config'

// Hero de l'accueil (maquette 2026-12-19, FR et EN) — composant serveur.
//
// Ordinateur : titre en trois lignes à gauche, recherche à onglets ; à droite, des cartes
// flottantes. Mobile : mise en page dédiée (badge, titre, recherche, photo, garanties).
//
// Cartes vitrine (2026-12-19, choix du client) : deux profils d'EXEMPLE aux détails fictifs
// (nom, note, avis), illustrés par les photos du site et marqués « Exemple » — la plateforme ne
// compte pas encore assez de prestataires vérifiés pour une vitrine réelle. Ils mènent à la
// recherche du métier, jamais à un profil. Le compteur de prestataires vérifiés n'est plus
// affiché. La carte mission, elle, reste la dernière mission réellement publiée.
//
// Les textes viennent des traductions (home.hero) et non plus de l'éditeur de contenu, saisi
// en français seulement : le titre doit suivre la langue du visiteur.

type Showcase = {
  key: 'showcase1' | 'showcase2'
  name: string
  rating: string
  reviews: number
  photo: string
  /** Position du visage dans la photo, en fraction de sa largeur et de sa hauteur (720 × 960). */
  face: [number, number]
  search: string
}

const SHOWCASE: Showcase[] = [
  { key: 'showcase1', name: 'Sarah L.', rating: '5,0', reviews: 48, photo: '/images/services/design-identite.webp', face: [0.37, 0.29], search: 'Design' },
  { key: 'showcase2', name: 'Ben Carlos', rating: '4,9', reviews: 32, photo: '/images/services/electricite.webp', face: [0.35, 0.25], search: 'Électricité' },
]

/** Titre mobile : *mot* en italique violet. */
function MobileTitle({ text }: { text: string }) {
  return (
    <>
      {text.split('\n').map((line, i, all) => (
        <span key={i}>
          {line.split(/\*(.+?)\*/g).map((part, j) =>
            j % 2 === 1 ? (
              <em key={j} className="font-serif font-normal italic text-[#6D28D9]">
                {part}
              </em>
            ) : (
              <span key={j}>{part}</span>
            ),
          )}
          {i < all.length - 1 && <br />}
        </span>
      ))}
    </>
  )
}

// Vignette cadrée sur le visage : la photo, agrandie, est décalée pour centrer le visage.
const THUMB = 68
const ZOOM = 2.4
function ShowcasePhoto({ src, face }: { src: string; face: [number, number] }) {
  const w = THUMB * ZOOM
  const h = (w * 960) / 720
  return (
    <span className="relative block overflow-hidden rounded-xl bg-[#EDE8F7]" style={{ width: THUMB, height: THUMB }}>
      <Image
        src={src}
        alt=""
        width={w}
        height={h}
        sizes="200px"
        className="absolute max-w-none"
        style={{ width: w, height: h, left: THUMB / 2 - face[0] * w, top: THUMB / 2 - face[1] * h }}
      />
    </span>
  )
}

export default async function Hero() {
  const [t, locale, missions] = await Promise.all([getTranslations('home.hero'), getLocale(), getLatestMissions(1)])
  const intl = locale === 'en' ? 'en-GB' : 'fr-FR'
  const mission: LatestMission | undefined = missions[0]
  const titleLines = parseHeroTitle(t('titleLines'))

  const trust = [
    { Icon: ShieldCheck, label: t('trustIdentity') },
    { Icon: FileSignature, label: t('trustContract') },
    { Icon: Lock, label: t('trustEscrow') },
  ]

  const missionMode = (m: LatestMission) => (m.mode === 'distance' ? t('remote') : m.mode === 'hybride' ? t('hybrid') : t('onSite'))
  const missionBudget = (m: LatestMission) =>
    m.isQuote ? t('onQuote') : `${m.budget.toLocaleString(intl)} ${m.currency === 'XOF' ? 'FCFA' : m.currency}`

  return (
    <section className="relative overflow-hidden bg-[radial-gradient(ellipse_at_top_right,#EDE5FF_0%,#F7F4FE_45%,#FFFFFF_75%)]">
      {/* Filets décoratifs, comme la maquette. */}
      <svg aria-hidden className="pointer-events-none absolute -top-10 right-[8%] hidden lg:block h-[520px] w-[520px] text-[#D9CCFF]" viewBox="0 0 400 400" fill="none">
        <path d="M60 10 C 140 140, 200 220, 390 300" stroke="currentColor" strokeWidth="1.5" />
        <path d="M120 0 C 180 120, 250 200, 400 240" stroke="currentColor" strokeWidth="1" />
      </svg>

      {/* ── Ordinateur ─────────────────────────────────────────────────────────────── */}
      <div className="hidden lg:block page-shell relative py-14 xl:py-16">
        <div className="grid grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)] gap-8 items-center">
          <div>
            <h1 className="text-[46px] xl:text-[56px] leading-[1.04] font-bold tracking-[-0.02em] text-[#191224] [&>span]:whitespace-nowrap">
              {titleLines.map((line, i) => (
                <span key={i} className="block">
                  {line.map((part, j) => (
                    <span key={j} className={part.highlight ? 'text-[#6D28D9]' : undefined}>
                      {part.text}
                    </span>
                  ))}
                </span>
              ))}
            </h1>
            <p className="mt-6 max-w-[540px] text-[17px] leading-relaxed text-[#4A4258]">{t('subtitle')}</p>
            <ul className="mt-6 flex flex-wrap gap-x-6 gap-y-3">
              {trust.map(({ Icon, label }) => (
                <li key={label} className="flex items-center gap-2.5 text-[14px] font-medium text-[#191224]">
                  <span className="grid h-9 w-9 place-items-center rounded-xl bg-white border border-[#E7E2F0] text-[#6D28D9] shadow-sm" aria-hidden>
                    <Icon className="h-[18px] w-[18px]" />
                  </span>
                  {label}
                </li>
              ))}
            </ul>
            <HeroSearch variant="desktop" />
          </div>

          {/* Cartes flottantes : données réelles uniquement. */}
          <div className="relative h-[620px]">
            {SHOWCASE.map((p, i) => (
              <Link
                key={p.key}
                href={`/recherche?domaine=${encodeURIComponent(p.search)}`}
                className={`absolute w-[340px] rounded-2xl bg-white/95 backdrop-blur border border-[#EDE8F7] p-4 shadow-[0_18px_40px_-18px_rgba(76,29,149,0.35)] hover:-translate-y-0.5 transition ${
                  i === 0 ? 'top-0 right-6 pb-9' : 'top-[196px] right-0'
                }`}
                style={{ textDecoration: 'none' }}
              >
                <span className="absolute top-2 left-2 z-10 rounded-full bg-[#191224]/70 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white">
                  {t('example')}
                </span>
                <div className="flex gap-4">
                  <div className="relative shrink-0 self-start">
                    <ShowcasePhoto src={p.photo} face={p.face} />
                    <span className="absolute -bottom-1 -right-1 h-4 w-4 rounded-full bg-[#22C55E] ring-2 ring-white" aria-hidden />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[16px] font-bold text-[#191224] truncate">{p.name}</div>
                        <div className="text-[13px] text-[#6B6478] truncate">{t(`${p.key}Role`)}</div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="flex items-center justify-end gap-1 text-[15px] font-bold text-[#191224]">
                          <Star className="h-4 w-4 fill-[#6D28D9] text-[#6D28D9]" aria-hidden />
                          {locale === 'en' ? p.rating.replace(',', '.') : p.rating}
                        </div>
                        <div className="text-[12px] text-[#9A93A8]">{t('reviews', { count: p.reviews })}</div>
                        <div className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-semibold text-[#047857]">
                          <span className="h-1.5 w-1.5 rounded-full bg-[#22C55E]" aria-hidden />
                          {t('available')}
                        </div>
                      </div>
                    </div>
                    <div className="mt-1.5 flex items-center gap-1.5 text-[13px] font-medium text-[#191224]">
                      <BadgeCheck className="h-4 w-4 text-[#2563EB]" aria-hidden />
                      {t('identityVerified')}
                    </div>
                    <span className="mt-2 inline-flex items-center gap-1 rounded-full bg-[#F3EFFC] px-2.5 py-1 text-[12px] font-medium text-[#4A4258]">
                      <MapPin className="h-3.5 w-3.5 text-[#6D28D9]" aria-hidden />
                      {t(`${p.key}Place`)}
                    </span>
                  </div>
                </div>
                {i === 0 && (
                  <span className="absolute -bottom-4 right-4 z-10 inline-flex items-center gap-2 rounded-xl border border-[#EDE8F7] bg-white px-3 py-1.5 shadow-sm">
                    <span className="grid h-5 w-5 place-items-center rounded-full bg-[#22C55E] text-white" aria-hidden>
                      <Check className="h-3 w-3" />
                    </span>
                    <span className="leading-tight">
                      <span className="block text-[12px] font-bold text-[#191224]">{t('missionAccepted')}</span>
                      <span className="block text-[11px] text-[#6B6478]">{t('contractSigned')}</span>
                    </span>
                  </span>
                )}
              </Link>
            ))}

            {mission && (
              <Link
                href={`/missions/${mission.id}`}
                className="absolute top-[372px] right-0 w-[380px] rounded-2xl bg-white border border-[#EDE8F7] p-4 shadow-[0_18px_40px_-18px_rgba(76,29,149,0.35)] hover:-translate-y-0.5 transition"
                style={{ textDecoration: 'none' }}
              >
                <div className="flex gap-3">
                  <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-[#F0EAFF] text-[22px]" aria-hidden>
                    {mission.icon ?? '🧰'}
                  </span>
                  <div className="min-w-0">
                    <div className="text-[15px] font-bold text-[#191224] line-clamp-1">{mission.titre}</div>
                    <div className="mt-1 flex items-center gap-3 text-[12px] text-[#6B6478]">
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5" aria-hidden />
                        {missionMode(mission)}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5" aria-hidden />
                        {publishedAgo(mission.createdAt, new Date(), locale)}
                      </span>
                    </div>
                  </div>
                </div>
                <div className="mt-3 flex items-center justify-between gap-2">
                  <span className="rounded-full bg-[#F3EFFC] px-2.5 py-1 text-[12px] font-medium text-[#4A4258]">{missionBudget(mission)}</span>
                  <span className="inline-flex items-center gap-1 rounded-full border border-[#D9CCFF] px-3 py-1 text-[12px] font-semibold text-[#5B21B6]">
                    {t('viewMission')}
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                  </span>
                </div>
              </Link>
            )}

            <div className="absolute bottom-0 -left-6 w-[290px] rounded-2xl bg-white border border-[#EDE8F7] p-4 shadow-[0_18px_40px_-18px_rgba(76,29,149,0.35)]">
              <div className="flex items-center gap-3">
                <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-[#6D28D9] text-white" aria-hidden>
                  <Lock className="h-5 w-5" />
                </span>
                <div>
                  <div className="text-[15px] font-bold text-[#191224]">{t('protectedPayment')}</div>
                  <div className="text-[12px] text-[#6B6478]">{t('fundsInEscrow')}</div>
                </div>
              </div>
              <div className="mt-2.5 flex items-center gap-1.5 text-[12px] font-medium text-[#047857]">
                <Check className="h-3.5 w-3.5" aria-hidden />
                {t('securedUntil')}
              </div>
            </div>

          </div>
        </div>
      </div>

      {/* ── Mobile ─────────────────────────────────────────────────────────────────── */}
      <div className="lg:hidden page-shell relative pt-6 pb-8">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E2D9FA] bg-white/80 px-3 py-1.5 text-[13px] font-semibold text-[#4C1D95]">
          <span aria-hidden>🌍</span>
          {t('mobileBadge')}
        </span>
        <h1 className="mt-4 text-[40px] sm:text-[48px] leading-[1.05] font-bold tracking-[-0.02em] text-[#191224]">
          <MobileTitle text={t('mobileTitle')} />
        </h1>
        <p className="mt-3 text-[15px] leading-relaxed text-[#4A4258]">{t('mobileSubtitle')}</p>

        <HeroSearch variant="mobile" />

        <div className="relative mt-6 h-[190px] sm:h-[240px] overflow-hidden rounded-2xl">
          <div className="absolute inset-0 grid grid-cols-2">
            <div className="relative">
              <Image src="/images/services/maconnerie.webp" alt="" fill sizes="50vw" className="object-cover" />
            </div>
            <div className="relative">
              <Image src="/images/services/design-identite.webp" alt="" fill sizes="50vw" className="object-cover" />
            </div>
          </div>
          <span className="sr-only">{t('escrowPhotoAlt')}</span>
          <span className="absolute bottom-3 left-3 inline-flex items-center gap-1.5 rounded-full bg-white/95 px-3 py-1.5 text-[12px] font-semibold text-[#191224] shadow">
            <ShieldCheck className="h-4 w-4 text-[#6D28D9]" aria-hidden />
            {t('imageBadge')}
          </span>
        </div>

        <ul className="mt-4 flex flex-wrap justify-between gap-2 text-[13px] text-[#4A4258]">
          {[t('trustIdentity'), t('trustContract'), t('trustEscrowShort')].map((label) => (
            <li key={label} className="inline-flex items-center gap-1.5">
              <Check className="h-4 w-4 text-[#6D28D9]" aria-hidden />
              {label}
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
