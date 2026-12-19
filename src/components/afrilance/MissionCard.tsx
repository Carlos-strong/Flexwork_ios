import Link from 'next/link'
import { getLocale, getTranslations } from 'next-intl/server'
import { CalendarDays, MapPin, ShieldAlert, ShieldCheck, Star, Users } from 'lucide-react'
import { cache } from 'react'
import { auth } from '@/auth'
import { Avatar } from '@/components/avatar'
import { countryFlag } from '@/lib/country-flag'
import { countryName } from '@/lib/world-countries'
import { publishedAgo, type LatestMission } from '@/lib/latest-missions'

// Carte d'une mission ouverte (2026-12-10) — partagée par l'accueil et la page /missions : une
// mission se présente de la même façon partout. Composant serveur, traduit FR/EN (2026-12-19).
//
// Mise en page (2026-12-19, maquette « mission publiée ») : titre suivi de la pastille du métier,
// bloc client (photo, nom + drapeau, « Client » + vérification d'identité, note et nombre d'avis
// à droite), trois lignes d'informations à icône, pied séparé avec le budget et « Candidater ».
//
// La carte entière est cliquable (le lien du titre la couvre) ; « Candidater » mène à
// /missions/{id}?candidater=1, qui fait se connecter le visiteur puis ouvre le formulaire. Un
// <a> ne peut pas en contenir un autre, d'où ce montage plutôt qu'une carte-lien englobante.
const DAY_MS = 24 * 60 * 60 * 1000

// La photo d'un client n'est servie qu'aux visiteurs connectés (/api/users/[id]/avatar) : pour un
// visiteur anonyme on affiche directement les initiales, sans requête vouée au 401. Une seule
// lecture de session par rendu, quel que soit le nombre de cartes.
const isSignedIn = cache(async () => !!(await auth().catch(() => null))?.user)

export default async function MissionCard({ m }: { m: LatestMission }) {
  const [t, locale, signedIn] = await Promise.all([getTranslations('home.missionCard'), getLocale(), isSignedIn()])
  const intl = locale === 'en' ? 'en-GB' : 'fr-FR'
  const metier = (locale === 'en' && m.metierEn) || m.metier
  const mode = m.mode === 'distance' ? t('remote') : m.mode === 'hybride' ? t('hybrid') : t('onSite')
  const place = m.mode === 'distance' ? mode : [mode, m.ville].filter(Boolean).join(' · ')
  const budget = m.isQuote ? t('onQuote') : `${m.budget.toLocaleString(intl)} ${m.currency === 'XOF' ? 'FCFA' : m.currency}`
  const country = m.clientCountry ? countryName(m.clientCountry) ?? m.clientCountry : null
  const initials =
    (m.clientName ?? '')
      .split(' ')
      .map((w) => w[0])
      .join('')
      .toUpperCase()
      .slice(0, 2) || 'C'
  const ratingLabel = m.clientRating != null ? m.clientRating.toLocaleString(intl, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : ''

  let deadline: string | null = null
  if (m.dateExpiration) {
    const days = Math.ceil((new Date(m.dateExpiration).getTime() - Date.now()) / DAY_MS)
    deadline =
      days <= 0
        ? t('closed')
        : t('deadline', {
            date: new Date(m.dateExpiration).toLocaleDateString(intl, { day: 'numeric', month: 'short' }),
            left: days === 1 ? t('lastDay') : `${locale === 'en' ? 'D' : 'J'}-${days}`,
          })
  }

  return (
    <div className="group relative h-full flex flex-col rounded-2xl bg-white border border-[#E7E2F0] shadow-[0_1px_2px_rgba(25,18,36,0.04)] hover:border-[#6D28D9]/40 hover:shadow-md transition">
      <div className="p-5 flex-1 flex flex-col">
        {m.urgent && (
          <span className="self-start mb-2 rounded-full bg-[#FFF1EB] px-2 py-0.5 text-[12px] font-semibold text-[#C2410C]">{t('urgent')}</span>
        )}
        {/* Titre puis pastille du métier, sur la même ligne tant que la place le permet. */}
        <h3 className="text-[18px] font-bold leading-snug text-[#5B21B6] group-hover:text-[#4C1D95] transition">
          <Link
            href={`/missions/${m.id}`}
            className="after:absolute after:inset-0 after:rounded-2xl focus-visible:outline-none"
            style={{ textDecoration: 'none', color: 'inherit' }}
          >
            {m.titre}
          </Link>{' '}
          <span className="inline-flex align-middle items-center gap-1 rounded-full bg-[#F0EAFF] px-2.5 py-0.5 text-[12px] font-semibold text-[#4C1D95] max-w-full">
            {m.icon && <span aria-hidden>{m.icon}</span>}
            <span className="truncate">{metier}</span>
          </span>
        </h3>

        {/* Client : photo, nom + drapeau, « Client » + vérification ; note et avis à droite. */}
        <div className="mt-3 flex items-start gap-3 min-w-0">
          <Avatar
            src={signedIn && m.clientHasAvatar ? `/api/users/${m.clientId}/avatar` : null}
            initials={initials}
            size={56}
            gradient="from-[#191224] to-[#3F3850]"
            className="!rounded-xl"
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="font-bold text-[16px] text-[#191224] truncate">{m.clientName ?? t('client')}</span>
              {m.clientCountry && (
                <span role="img" aria-label={t('clientCountry', { country: country ?? '' })} title={country ?? undefined} className="text-[15px] leading-none shrink-0">
                  {countryFlag(m.clientCountry)}
                </span>
              )}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              <span className="text-[14px] text-[#4A4258]">{t('client')}</span>
              {m.clientVerified ? (
                <span className="inline-flex items-center gap-1 shrink-0 rounded-full bg-[#E7F7EF] px-2 py-0.5 text-[12px] font-semibold text-[#047857]">
                  <ShieldCheck className="w-3.5 h-3.5" aria-hidden />
                  {t('verified')}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 shrink-0 rounded-full bg-amber-50 px-2 py-0.5 text-[12px] font-semibold text-amber-800">
                  <ShieldAlert className="w-3.5 h-3.5" aria-hidden />
                  {t('notVerified')}
                </span>
              )}
            </div>
          </div>
          <div className="shrink-0 text-right">
            {m.clientRating != null ? (
              <>
                <div className="inline-flex items-center gap-1 text-[16px] font-bold text-[#191224]" aria-label={t('ratingAria', { rating: ratingLabel })}>
                  <Star className="w-4 h-4 fill-[#6D28D9] text-[#6D28D9]" aria-hidden />
                  {ratingLabel}
                </div>
                <div className="text-[12px] text-[#9A93A8]">{t('reviews', { count: m.clientReviewCount })}</div>
              </>
            ) : (
              <div className="max-w-[64px] text-[12px] leading-tight text-[#9A93A8]">{t('noReviews')}</div>
            )}
          </div>
        </div>

        <ul className="mt-3 space-y-1.5 text-[14px] text-[#4A4258]">
          <li className="flex items-center gap-2 min-w-0">
            <MapPin className="w-4 h-4 shrink-0 text-[#9A93A8]" aria-hidden />
            <span className="truncate">
              {place} · <time dateTime={m.createdAt.toISOString()}>{publishedAgo(m.createdAt, new Date(), locale)}</time>
            </span>
          </li>
          {deadline && (
            <li className="flex items-center gap-2">
              <CalendarDays className="w-4 h-4 shrink-0 text-[#9A93A8]" aria-hidden />
              <span>{deadline}</span>
            </li>
          )}
          <li className="flex items-center gap-2">
            <Users className="w-4 h-4 shrink-0 text-[#9A93A8]" aria-hidden />
            <span>
              {t('places', { count: m.placesRecherchees })}
              {m.prestatairesRetenus > 0 ? ` · ${t('retained', { count: m.prestatairesRetenus })}` : ''}
            </span>
          </li>
        </ul>
      </div>

      <div className="px-5 py-3.5 border-t border-[#F0EDF5] flex items-center justify-between gap-3">
        <span className="text-[15px] font-semibold text-[#191224]">{budget}</span>
        <Link
          href={`/missions/${m.id}?candidater=1`}
          aria-label={t('applyAria', { title: m.titre })}
          className="relative z-10 shrink-0 rounded-full bg-[#6D28D9] hover:bg-[#5B21B6] px-4 py-2 text-[14px] font-semibold text-white transition"
          style={{ textDecoration: 'none' }}
        >
          {t('apply')}
        </Link>
      </div>
    </div>
  )
}
