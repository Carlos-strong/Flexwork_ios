import Link from 'next/link'
import { PersonCard } from '@/components/person-card'
import { getFeaturedProviders } from '@/lib/featured-providers'
import { getPublishedFrontendConfig, resolveSection } from '@/lib/frontend-config'
import {
  PROVIDER_ROLE_LABEL,
  providerDisplayName,
  providerInitials,
  providerPrice,
} from '@/lib/provider-display'

// Section « Talents » de la page d'accueil — composant serveur alimenté par la BASE, plus
// par les 4 profils d'exemple codés en dur (Aïcha M., Kwame O., Fatou D., Yao K. et leurs
// notes/avis inventés) qui figuraient ici jusqu'au 2026-09-09. C'est exactement l'usage
// prévu par PersonCard, dont le commentaire d'en-tête réserve la carte aux « vraies données
// (jamais les 4 profils d'exemple de la page d'accueil) ».
//
// Sans prestataire éligible, on affiche une invitation à s'inscrire plutôt que de remplir la
// grille avec des profils fictifs : une vitrine vide est honnête, une vitrine inventée non.
export default async function TalentsAfrique() {
  // Seuls les LIBELLÉS de la section sont éditables. Les profils affichés restent ceux que
  // getFeaturedProviders sélectionne en base sur des critères vérifiables ; aucun écran
  // d'administration ne permet d'en épingler un à la main, ce qui serait une mise en avant
  // sur critère non publié — règle de conformité n°5.
  const [talents, config] = await Promise.all([getFeaturedProviders(6), getPublishedFrontendConfig()])
  const section = resolveSection(config, 'featured_talents')
  // Aucun profil éligible : section masquée plutôt qu'une vitrine vide (audit 2026-12-15).
  if (talents.length === 0) return null

  return (
    <section className="py-12 lg:py-16 bg-white">
      <div className="page-shell">
        <p className="text-sm font-medium uppercase tracking-[0.12em] text-[#5B21B6] mb-3">{section?.subtitle ?? 'Made in Africa'}</p>
        <div className="flex flex-wrap items-end justify-between gap-4 mb-8 lg:mb-10">
          <h2 className="text-[30px] md:text-[40px] leading-[1.1] font-semibold text-[#191224]">{section?.title ?? 'Talents d’Afrique 🌍'}</h2>
          {section?.ctaText && (
            <Link href={section.ctaLink ?? '/recherche'} className="text-base font-semibold text-[#5B21B6] hover:underline">
              {section.ctaText}
            </Link>
          )}
        </div>

        <ul className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 lg:gap-5">
            {talents.map((t) => (
              <li key={t.id}>
              <PersonCard
                name={providerDisplayName(t)}
                countryCode={t.country}
                avatarSrc={t.avatarPath ? `/api/users/${t.id}/avatar` : null}
                initials={providerInitials(t)}
                roleLabel={PROVIDER_ROLE_LABEL[t.role] ?? t.role}
                domain={t.mainDomain}
                city={t.zoneVille}
                rating={t.averageRating}
                reviewCount={t.reviewCount}
                price={providerPrice(t.indicativeRate, t.tarifUnite, t.currency)}
                bio={t.bio}
                skills={t.skills}
                available={t.available}
                title={t.title}
                skillCount={t.skillCount}
                verifiedPro={t.verifiedPro}
                portfolioImages={t.portfolioImages}
                category={t.category}
                responseLabel={t.responseLabel}
                href={`/profil/${t.id}?returnTo=%2F`}
              />
              </li>
            ))}
          </ul>
      </div>
    </section>
  )
}
