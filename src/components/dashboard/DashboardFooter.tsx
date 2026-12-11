import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { getPublishedFrontendConfig, resolveSetting } from "@/lib/frontend-config";

// Pied de page des tableaux de bord (2026-11-24) : une seule ligne discrète, à la manière des
// consoles SaaS — mention légale, rappel du paiement sous séquestre et quelques liens utiles.
// Le grand pied de page du site (src/components/afrilance/Footer.tsx) reste réservé aux pages
// publiques. Toutes les destinations existent dans src/app/(public) ou src/app/signalement.
const LINKS = [
  { href: "/faq", label: "Aide" },
  { href: "/contact", label: "Contact" },
  { href: "/cgu", label: "Conditions" },
  { href: "/confidentialite", label: "Confidentialité" },
  { href: "/signalement", label: "Signaler" },
];

export default async function DashboardFooter() {
  const config = await getPublishedFrontendConfig();
  const siteName = resolveSetting(config, "site.name");

  return (
    <footer className="px-4 md:px-6 pb-6">
      <div className="page-width border-t border-[#E7E2F0] pt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-[13px] text-[#9A93A8]">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>© {new Date().getFullYear()} {siteName}</span>
          <span className="inline-flex items-center gap-1 text-[#047857]">
            <ShieldCheck className="w-3.5 h-3.5" aria-hidden />
            Paiements protégés par séquestre
          </span>
        </div>
        <nav aria-label="Liens utiles">
          <ul className="flex flex-wrap items-center gap-x-4 gap-y-1">
            {LINKS.map((l) => (
              <li key={l.href}>
                <Link href={l.href} className="hover:text-[#4C1D95] transition-colors" style={{ textDecoration: "none" }}>
                  {l.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </footer>
  );
}
