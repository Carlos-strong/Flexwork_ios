import Image from 'next/image'
import Link from 'next/link'
import { getLocale, getTranslations } from 'next-intl/server'
import { ArrowRight, BadgeCheck, Check, Clock, FileSignature, Lock, MapPin, ShieldCheck, Star } from 'lucide-react'
import { HeroSearch } from '@/components/afrilance/HeroSearch'
import { getPlatformStats } from '@/lib/platform-stats'
import { getFeaturedProviders, type FeaturedProvider } from '@/lib/featured-providers'
import { getLatestMissions, publishedAgo, type LatestMission } from '@/lib/latest-missions'
import { parseHeroTitle } from '@/lib/frontend-config'
import { countryFlag } from '@/lib/country-flag'

// Hero de l'accueil (maquette 2026-12-19, FR et EN) — composant serveur.
//
// Ordinateur : titre en trois lignes à gauche, recherche à onglets ; à droite, des cartes
// flottantes. Mobile : mise en page dédiée (badge, titre, recherche, photo, garanties).
//
// Les cartes montrent la plateforme RÉELLE, jamais des profils ni des chiffres inventés (règle du
// 2026-09-09, voir platform-stats.ts) : les prestataires mis en avant sont ceux de la vitrine
// (identité vérifiée, src/lib/featured-providers.ts), la mission est la dernière publiée, le
// compteur est celui des prestataires vérifiés. Ce qui manque n'est pas affiché.
//
// Les textes viennent des traductions (home.hero) et non plus de l'éditeur de contenu, saisi
// en français seulement : le titre doit suivre la langue du visiteur.

const displayName = (p: FeaturedProvider) => [p.firstname, p.lastname ? `${p.lastname.charAt(0)}.` : null].filter(Boolean).join(' ') || '—'
const initials = (p: FeaturedProvider) => `${p.firstname?.charAt(0) ?? ''}${p.lastname?.charAt(0) ?? ''}`.toUpperCase() || '?'
const avatarSrc = (p: FeaturedProvider) => (p.avatarPath ? `/api/users/${p.id}/avatar` : null)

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

function ProviderAvatar({ p, size, className = '' }: { p: FeaturedProvider; size: number; className?: string }) {
  const src = avatarSrc(p)
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element -- avatar servi redimensionné par l'API (256 px)
    <img src={src} alt="" width={size} height={size} loading="lazy" decoding="async" className={`object-cover ${className}`} style={{ width: size, height: size }} />
  ) : (
    <span className={`grid place-items-center bg-gradient-to-br from-[#8B5CF6] to-[#4C1D95] text-white font-bold ${className}`} style={{ width: size, height: size, fontSize: size / 2.8 }}>
      {initials(p)}
    </span>
  )
}

export default async function Hero() {
  const [t, locale, stats, providers, missions] = await Promise.all([
    getTranslations('home.hero'),
    getLocale(),
    getPlatformStats(),
    getFeaturedProviders(12),
    getLatestMissions(1),
  ])
  const intl = locale === 'en' ? 'en-GB' : 'fr-FR'
  // Avec photo d'abord : une carte de profil sans visage rend mal dans la vitrine.
  // Un nom n'apparaît qu'une fois (deux comptes homonymes donneraient deux cartes identiques).
  const seen = new Set<string>()
  const showcase = [...providers]
    .sort((a, b) => Number(!!b.avatarPath) - Number(!!a.avatarPath))
    .filter((p) => {
      const key = `${displayName(p)}|${p.mainDomain ?? ''}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
  const cards = showcase.slice(0, 2)
  const stack = showcase.filter((p) => p.avatarPath).slice(0, 4)
  const mission: LatestMission | undefined = missions[0]
  const verified = stats.verifiedProviders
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
          <div className="relative h-[560px]" aria-label={t('onJobkito')}>
            {cards.map((p, i) => (
              <Link
                key={p.id}
                href={`/profil/${p.id}`}
                className={`absolute w-[340px] rounded-2xl bg-white/95 backdrop-blur border border-[#EDE8F7] p-4 shadow-[0_18px_40px_-18px_rgba(76,29,149,0.35)] hover:-translate-y-0.5 transition ${
                  i === 0 ? 'top-0 right-6' : 'top-[150px] right-0'
                }`}
                style={{ textDecoration: 'none' }}
              >
                <div className="flex gap-4">
                  <div className="relative shrink-0">
                    <ProviderAvatar p={p} size={68} className="rounded-xl" />
                    <span className="absolute -bottom-1 -right-1 h-4 w-4 rounded-full bg-[#22C55E] ring-2 ring-white" aria-hidden />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[16px] font-bold text-[#191224] truncate">{displayName(p)}</div>
                        {p.mainDomain && <div className="text-[13px] text-[#6B6478] truncate">{p.mainDomain}</div>}
                      </div>
                      <div className="text-right shrink-0">
                        {p.averageRating != null && (
                          <div className="flex items-center gap-1 text-[15px] font-bold text-[#191224]">
                            <Star className="h-4 w-4 fill-[#6D28D9] text-[#6D28D9]" aria-hidden />
                            {p.averageRating.toLocaleString(intl, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                          </div>
                        )}
                        <div className="text-[12px] text-[#9A93A8]">{t('reviews', { count: p.reviewCount })}</div>
                      </div>
                    </div>
                    <div className="mt-1.5 flex items-center gap-1.5 text-[13px] font-medium text-[#191224]">
                      <BadgeCheck className="h-4 w-4 text-[#2563EB]" aria-hidden />
                      {t('identityVerified')}
                    </div>
                    {(p.zoneVille || p.country) && (
                      <span className="mt-2 inline-flex items-center gap-1 rounded-full bg-[#F3EFFC] px-2.5 py-1 text-[12px] font-medium text-[#4A4258]">
                        <MapPin className="h-3.5 w-3.5 text-[#6D28D9]" aria-hidden />
                        {[p.zoneVille, p.country ? countryFlag(p.country) : null].filter(Boolean).join(' ')}
                      </span>
                    )}
                  </div>
                </div>
              </Link>
            ))}

            {mission && (
              <Link
                href={`/missions/${mission.id}`}
                className="absolute top-[312px] right-0 w-[380px] rounded-2xl bg-white border border-[#EDE8F7] p-4 shadow-[0_18px_40px_-18px_rgba(76,29,149,0.35)] hover:-translate-y-0.5 transition"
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

            {verified > 0 && (
              <div className="absolute bottom-3 right-0 flex items-center gap-3 rounded-2xl bg-white/90 backdrop-blur border border-[#EDE8F7] px-3.5 py-2.5 shadow-sm">
                {stack.length > 0 && (
                  <div className="flex -space-x-2">
                    {stack.slice(0, 3).map((p) => (
                      <ProviderAvatar key={p.id} p={p} size={28} className="rounded-full ring-2 ring-white" />
                    ))}
                  </div>
                )}
                <div className="leading-tight">
                  <div className="text-[13px] font-bold text-[#191224]">{t('verifiedCount', { count: verified })}</div>
                  <div className="text-[11px] text-[#6B6478]">{t('onJobkito')}</div>
                </div>
              </div>
            )}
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
        {verified > 0 && (
          <div className="mt-4 flex items-center gap-3">
            {stack.length > 0 && (
              <div className="flex -space-x-2">
                {stack.map((p) => (
                  <ProviderAvatar key={p.id} p={p} size={34} className="rounded-full ring-2 ring-white" />
                ))}
              </div>
            )}
            <span className="text-[13px] leading-tight text-[#4A4258]">{t('verifiedWorldwide', { count: verified })}</span>
          </div>
        )}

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
