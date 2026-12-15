import Link from 'next/link'
import { getPublishedFrontendConfig, resolveSection } from '@/lib/frontend-config'
import { getLatestMissions } from '@/lib/latest-missions'
import MissionCard from './MissionCard'

// « Dernières missions publiées » — composant serveur alimenté par la BASE, comme les talents
// (TalentsAfrique.tsx). Seuls les libellés sont éditables (/backoffice/content, section
// `latest_missions`) ; les missions affichées sont les dernières publiées, sans épinglage
// possible — une mise en avant à la main serait un critère non publié.
//
// Une carte ouvre la fiche mission — PUBLIQUE pour un visiteur non connecté depuis le 2026-11-09
// (src/components/mission/PublicMissionView.tsx) ; candidater exige toujours la connexion.
//
// Bouton « Candidater » (2026-11-03) : /missions/{id}?candidater=1. La fiche envoie le visiteur
// se connecter — ou s'inscrire, la destination suit tout le parcours d'inscription — puis
// l'y ramène avec le formulaire de candidature ouvert. La carte entière reste cliquable (le
// lien du titre la couvre) : un <a> ne peut pas en contenir un autre, d'où ce montage plutôt
// qu'une carte-lien englobante.

export default async function LatestMissions() {
  const [missions, config] = await Promise.all([getLatestMissions(6), getPublishedFrontendConfig()])
  const section = resolveSection(config, 'latest_missions')
  // Vide : la section est masquée plutôt que d'afficher une vitrine sans contenu (audit 2026-12-15).
  if (!section || missions.length === 0) return null

  return (
    <section className="py-12 lg:py-16 bg-white">
      <div className="page-shell">
        {section.subtitle && (
          <p className="text-sm font-medium uppercase tracking-[0.12em] text-[#5B21B6] mb-3">{section.subtitle}</p>
        )}
        <div className="flex flex-wrap items-end justify-between gap-4 mb-8 lg:mb-10">
          <h2 className="text-[30px] md:text-[40px] leading-[1.1] font-semibold text-[#191224]">
            {section.title ?? 'Dernières missions publiées'}
          </h2>
          {section.ctaText && (
            <Link href={section.ctaLink ?? '/missions'} className="text-base font-semibold text-[#5B21B6] hover:underline">
              {section.ctaText}
            </Link>
          )}
        </div>

        <ul className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 lg:gap-5">
            {missions.map((m) => (
              <li key={m.id}>
                <MissionCard m={m} />
              </li>
            ))}
          </ul>
      </div>
    </section>
  )
}
