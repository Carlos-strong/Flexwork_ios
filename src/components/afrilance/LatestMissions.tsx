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
  if (!section) return null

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
          {missions.length > 0 && section.ctaText && (
            <Link href={section.ctaLink ?? '/missions'} className="text-base font-semibold text-[#5B21B6] hover:underline">
              {section.ctaText}
            </Link>
          )}
        </div>

        {missions.length === 0 ? (
          <div className="bg-[#F6F5FA] rounded-2xl p-8 lg:p-12 text-center">
            <p className="text-xl font-medium text-[#191224]">Aucune mission ouverte pour l&apos;instant</p>
            <p className="mt-2 text-gray-600 max-w-prose mx-auto">
              Décrivez votre besoin : les prestataires du métier sont prévenus dès la publication.
            </p>
            <Link
              href="/missions/new"
              className="inline-block mt-6 bg-[#6D28D9] hover:bg-[#5B21B6] text-white px-6 py-3 rounded-full font-semibold transition"
            >
              Publier une mission
            </Link>
          </div>
        ) : (
          <ul className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 lg:gap-5">
            {missions.map((m) => (
              <li key={m.id}>
                <MissionCard m={m} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}
