import Link from 'next/link'
import { JobkitoLogo } from '@/components/brand/JobkitoLogo'
import { getPublishedFrontendConfig, resolveMenu, resolveSetting } from '@/lib/frontend-config'
import { DEFAULT_MENUS, FOOTER_MENU_KEYS } from '@/lib/frontend-defaults'

// Colonnes du pied de page, éditables depuis /backoffice/content.
//
// Toutes les entrées étaient de simples <li> non cliquables jusqu'au 2026-08. Elles sont
// devenues des liens vers des pages qui existent dans src/app, et les rubriques sans page
// réelle (« Carrières », « Presse », « Blog AfroTech », « Événements Dakar ») ont été
// retirées plutôt que transformées en liens morts. Ce garde-fou est maintenant appliqué à
// l'écriture par isLinkableHref : une destination inexistante est refusée par l'API avant
// d'atteindre la base, ce qui vaut mieux que de la découvrir en production.
//
// L'intitulé de colonne est celui du menu, amputé de son préfixe technique.
function columnTitle(key: string): string {
  return (DEFAULT_MENUS[key]?.label ?? key).replace(/^Pied de page — /, '')
}

export default async function Footer() {
  const config = await getPublishedFrontendConfig()
  const columns = FOOTER_MENU_KEYS.map((key) => ({
    key,
    title: columnTitle(key),
    links: resolveMenu(config, key),
  })).filter((column) => column.links.length > 0)

  const siteName = resolveSetting(config, 'site.name')
  const baseline = resolveSetting(config, 'site.baseline')
  const footerNote = resolveSetting(config, 'site.footerNote')

  return (
    <footer className="bg-white pb-6">
      {/* Boîte sombre alignée sur la colonne du contenu (voir « Largeur unique », globals.css). */}
      <div className="footer-shell">
        <div className="footer-box bg-[#191224] text-white">
          <div className="page-inner">
            <div className="py-12 lg:py-16 grid grid-cols-2 md:grid-cols-5 gap-8 lg:gap-10 text-sm lg:text-base">
              <div>
                <Link href="/" className="mb-4 inline-block" style={{ textDecoration: 'none' }}>
                  <JobkitoLogo onDark className="h-10" />
                </Link>
                <p className="text-white/60 text-sm leading-relaxed">{baseline}</p>
              </div>
              {columns.map((col) => (
                <div key={col.key}>
                  <p className="font-bold mb-4">{col.title}</p>
                  <ul className="space-y-2.5 text-white/60 text-sm">
                    {col.links.map((l) => (
                      <li key={l.href}>
                        <Link href={l.href} className="hover:text-[#6D28D9] transition" style={{ textDecoration: 'none' }}>
                          {l.label}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
            <div className="border-t border-white/10 py-5 lg:py-6">
              <div className="flex flex-wrap items-center justify-between gap-3 text-xs lg:text-sm text-white/50">
                <p>© {new Date().getFullYear()} {siteName} — {footerNote}</p>
                <div className="flex gap-4"><span>FR</span><span>FCFA</span><span>● Mobile Money</span></div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </footer>
  )
}
