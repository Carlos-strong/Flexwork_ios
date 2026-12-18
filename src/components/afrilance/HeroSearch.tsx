'use client'
import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Search } from 'lucide-react'

// Recherche du Hero (maquette 2026-12-19) — composant client, pour que Hero reste un composant
// serveur et lise les vrais compteurs en base. Deux onglets, un par public :
//   - « Je cherche un prestataire » → /recherche?domaine=… (recherche des prestataires) ;
//   - « Je cherche des missions »  → /missions?q=… (page publique des missions ouvertes).
// Deux présentations : `desktop` (champ et bouton sur une ligne) et `mobile` (bouton pleine
// largeur sous le champ), traduites FR/EN.

type Tab = 'client' | 'talent'

export function HeroSearch({ variant }: { variant: 'desktop' | 'mobile' }) {
  const t = useTranslations('home.search')
  const router = useRouter()
  const [tab, setTab] = useState<Tab>('client')
  const [query, setQuery] = useState('')
  const suggestions = t('suggestions').split('|')
  const href = (q: string) =>
    tab === 'client' ? (q ? `/recherche?domaine=${encodeURIComponent(q)}` : '/recherche') : q ? `/missions?q=${encodeURIComponent(q)}` : '/missions'

  function submit(e: React.FormEvent) {
    e.preventDefault()
    router.push(href(query.trim()))
  }

  const tabClass = (v: Tab) =>
    `flex-1 px-2 sm:px-3 py-2.5 text-[13px] sm:text-[14px] leading-tight font-semibold rounded-lg transition whitespace-nowrap ${
      tab === v ? 'bg-white text-[#191224] shadow-sm' : 'text-[#6B6478] hover:text-[#191224]'
    }`
  const mobile = variant === 'mobile'

  return (
    <div className={mobile ? 'mt-6' : 'mt-7 max-w-[540px]'}>
      <div role="tablist" aria-label={t('tabsLabel')} className="flex gap-1 p-1 rounded-xl bg-[#EFEBF8]">
        <button type="button" role="tab" aria-selected={tab === 'client'} onClick={() => setTab('client')} className={tabClass('client')}>
          {t('needProvider')}
        </button>
        <button type="button" role="tab" aria-selected={tab === 'talent'} onClick={() => setTab('talent')} className={tabClass('talent')}>
          {t('needMissions')}
        </button>
      </div>

      <form onSubmit={submit} role="search" className={mobile ? 'mt-3 space-y-3' : 'mt-3 flex items-center gap-2 rounded-xl bg-white border border-[#E7E2F0] p-1.5 shadow-sm'}>
        <div className={mobile ? 'flex items-center gap-2 rounded-xl bg-white border border-[#E7E2F0] px-3 h-12 shadow-sm' : 'flex flex-1 min-w-0 items-center gap-2 pl-2'}>
          <Search className="w-5 h-5 shrink-0 text-[#9A93A8]" aria-hidden />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={tab === 'client' ? t('placeholderProvider') : t('placeholderMissions')}
            aria-label={tab === 'client' ? t('ariaProvider') : t('ariaMissions')}
            className="w-full min-w-0 !border-0 !p-0 !shadow-none !bg-transparent outline-none text-[15px] text-[#191224] placeholder:text-[#9A93A8]"
          />
        </div>
        <button
          type="submit"
          className={`shrink-0 bg-[#6D28D9] hover:bg-[#5B21B6] text-white font-semibold transition ${
            mobile ? 'w-full h-12 rounded-xl text-[16px] shadow-[0_8px_20px_-8px_rgba(109,40,217,0.6)]' : 'px-5 h-11 rounded-lg text-[15px]'
          }`}
        >
          {t('submit')}
        </button>
      </form>

      <div className="mt-4 flex flex-wrap gap-2">
        {suggestions.map((s) => (
          <Link
            key={s}
            href={href(s)}
            className="px-3.5 py-1.5 rounded-full border border-[#E7E2F0] bg-white text-[13px] font-medium text-[#191224] hover:border-[#6D28D9] hover:text-[#5B21B6] transition"
            style={{ textDecoration: 'none' }}
          >
            {s}
          </Link>
        ))}
      </div>
    </div>
  )
}
