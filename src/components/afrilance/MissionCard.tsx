import Link from 'next/link'
import { applicationDeadlineLabel } from '@/lib/mission-expiry'
import { countryFlag } from '@/lib/country-flag'
import { countryName } from '@/lib/world-countries'
import { publishedAgo, type LatestMission } from '@/lib/latest-missions'

// Carte d'une mission ouverte (2026-12-10) — extraite de LatestMissions.tsx pour être partagée
// avec la page /missions : une mission se présente de la même façon partout. Composant serveur.
//
// La carte entière est cliquable (le lien du titre la couvre) ; « Candidater » mène à
// /missions/{id}?candidater=1, qui fait se connecter le visiteur puis ouvre le formulaire. Un
// <a> ne peut pas en contenir un autre, d'où ce montage plutôt qu'une carte-lien englobante.
const MODE_LABEL = { presentiel: 'Sur site', distance: 'À distance', hybride: 'Hybride' } as const

export default function MissionCard({ m }: { m: LatestMission }) {
  return (
    <div className="group relative h-full flex flex-col rounded-xl bg-[#F6F5FA] border border-transparent p-5 hover:border-[#6D28D9]/40 hover:bg-white hover:shadow-sm transition">
      <div className="flex items-center gap-2 min-w-0">
        <span className="min-w-0 rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-[#191224] truncate">
          {m.icon && <span aria-hidden className="mr-1">{m.icon}</span>}
          {m.metier}
        </span>
        {m.urgent && (
          <span className="ml-auto shrink-0 rounded-full bg-[#FFF1EB] px-2 py-0.5 text-[11px] font-semibold text-[#5B21B6]">Urgent</span>
        )}
      </div>
      <h3 className="mt-3 text-[17px] font-semibold leading-snug text-[#191224] group-hover:text-[#5B21B6] transition line-clamp-2">
        <Link
          href={`/missions/${m.id}`}
          className="after:absolute after:inset-0 after:rounded-xl focus-visible:outline-none"
          style={{ textDecoration: 'none', color: 'inherit' }}
        >
          {m.titre}
        </Link>
      </h3>

      {/* Ligne « auteur » au modèle des cartes « Nouveaux services publiés » (LatestGigs) :
          avatar · nom · drapeau · badge. Le client n'est jamais nommé sur une vitrine
          publique (E-04) : avatar neutre et « Client » à la place de son nom et de sa
          photo — son pays et son statut de vérification suffisent à situer la demande. */}
      <div className="mt-3 flex items-center gap-2.5 min-w-0">
        <span className="w-8 h-8 rounded-full bg-[#191224] text-white grid place-items-center shrink-0" aria-hidden>
          <svg viewBox="0 0 20 20" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
            <circle cx="10" cy="7" r="3.2" />
            <path d="M3.8 16.5c1.1-3 3.4-4.5 6.2-4.5s5.1 1.5 6.2 4.5" />
          </svg>
        </span>
        <span className="text-[13px] font-medium text-[#191224] truncate">Client</span>
        {m.clientCountry && (
          <span
            role="img"
            aria-label={`Client : ${countryName(m.clientCountry) ?? m.clientCountry}`}
            title={countryName(m.clientCountry) ?? m.clientCountry}
            className="text-[16px] leading-none shrink-0"
          >
            {countryFlag(m.clientCountry)}
          </span>
        )}
        {m.clientVerified ? (
          <span className="shrink-0 rounded-full bg-[#E7F7EF] px-2 py-0.5 text-[11px] font-semibold text-[#047857]">✓ Vérifié</span>
        ) : (
          <span className="shrink-0 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">Identité non vérifiée</span>
        )}
      </div>

      <p className="mt-2 text-[13px] text-gray-500">
        {m.mode === 'distance' ? MODE_LABEL.distance : [MODE_LABEL[m.mode], m.ville].filter(Boolean).join(' · ')}
        {' · '}
        <time dateTime={m.createdAt.toISOString()}>{publishedAgo(m.createdAt)}</time>
        {' · '}
        {m.candidatures} candidature{m.candidatures > 1 ? 's' : ''}
      </p>
      {/* Période de candidature et places (2026-11-10) : jusqu'à quand candidater, et
          combien de prestataires le client recherche. */}
      <p className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[12.5px] text-[#4A4258]">
        {applicationDeadlineLabel(m.dateExpiration) && <span>🗓 {applicationDeadlineLabel(m.dateExpiration)}</span>}
        <span>
          👥 {m.placesRecherchees} prestataire{m.placesRecherchees > 1 ? 's' : ''} recherché{m.placesRecherchees > 1 ? 's' : ''}
          {m.prestatairesRetenus > 0 ? ` · ${m.prestatairesRetenus} retenu${m.prestatairesRetenus > 1 ? 's' : ''}` : ''}
        </span>
      </p>
      {/* « Candidater » à la MÊME place que « Commander » sur les cartes de services
          (LatestGigs) : en bas à droite, face au montant (2026-11-08). */}
      <div className="mt-auto pt-4 flex items-center justify-between gap-3">
        <span className="text-[15px] font-semibold text-[#191224]">{m.budgetLabel}</span>
        <Link
          href={`/missions/${m.id}?candidater=1`}
          aria-label={`Candidater — ${m.titre}`}
          className="relative z-10 shrink-0 rounded-full bg-[#6D28D9] hover:bg-[#5B21B6] px-4 py-2 text-[13px] font-semibold text-white transition"
          style={{ textDecoration: 'none' }}
        >
          Candidater
        </Link>
      </div>
    </div>
  )
}
