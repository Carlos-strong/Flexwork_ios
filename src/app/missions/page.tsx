import type { Metadata } from "next";
import Link from "next/link";
import CategoriesBar from "@/components/afrilance/CategoriesBar";
import Footer from "@/components/afrilance/Footer";
import MissionCard from "@/components/afrilance/MissionCard";
import { openMissionCategories, searchOpenMissions } from "@/lib/latest-missions";

// Toutes les missions ouvertes (2026-12-10) — destination du bouton « Candidater aux missions → »
// de la page d'accueil.
//
// Page PUBLIQUE, composant SERVEUR : recherche texte (?q=) et filtre par catégorie
// (?categorie=<id>) sont lus dans l'URL, appliqués en base, et partent dans le premier HTML.
// Formulaire en GET simple : il fonctionne sans JavaScript, et une recherche se partage par son
// lien. Les cartes sont celles de l'accueil (MissionCard) : candidater exige la connexion, la
// fiche s'en charge.

export const metadata: Metadata = { title: "Missions ouvertes — FlexWork" };

type SearchParams = Record<string, string | string[] | undefined>;
const param = (sp: SearchParams, key: string) => {
  const v = sp[key];
  return ((Array.isArray(v) ? v[0] : v) ?? "").trim();
};

/** Lien de la page avec ces filtres (les vides sont omis). */
function missionsHref(q: string, categorie: string): string {
  const p = new URLSearchParams();
  if (q) p.set("q", q);
  if (categorie) p.set("categorie", categorie);
  const s = p.toString();
  return s ? `/missions?${s}` : "/missions";
}

export default async function MissionsPage({ searchParams }: { searchParams: SearchParams }) {
  const q = param(searchParams, "q").slice(0, 100);
  const categorie = param(searchParams, "categorie");

  const [categories, { items, total }] = await Promise.all([
    openMissionCategories(),
    searchOpenMissions({ q, categorieId: categorie || undefined }),
  ]);
  const active = categories.find((c) => c.id === categorie) ?? null;
  const filtered = !!q || !!categorie;

  const chip = (on: boolean) =>
    `inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 py-1.5 text-[13px] font-medium transition ${
      on ? "border-[#191224] bg-[#191224] text-white" : "border-gray-200 bg-white text-[#191224] hover:border-[#6D28D9]/50"
    }`;

  return (
    <main className="landing min-h-screen bg-white">
      <CategoriesBar />
      <div className="page-shell py-8 lg:py-10">
        <p className="text-sm font-medium uppercase tracking-[0.12em] text-[#5B21B6] mb-2">Missions ouvertes</p>
        <h1 className="text-[30px] md:text-[38px] leading-[1.1] font-semibold text-[#191224]">Trouvez votre prochaine mission</h1>
        <p className="mt-2 max-w-prose text-gray-600">
          Toutes les missions ouvertes aux candidatures. Cherchez par mot-clé ou filtrez par catégorie.
        </p>

        {/* Recherche — GET : la recherche vit dans l'URL, la catégorie choisie est conservée. */}
        <form action="/missions" method="get" role="search" className="mt-6 flex flex-col sm:flex-row gap-2">
          <label htmlFor="missions-q" className="sr-only">
            Rechercher une mission
          </label>
          <input
            id="missions-q"
            name="q"
            type="search"
            defaultValue={q}
            maxLength={100}
            placeholder="Métier, mot-clé, ville… (ex. plomberie, logo, Cotonou)"
            className="h-12 flex-1 rounded-full border border-gray-200 bg-[#F6F5FA] px-5 text-[15px] text-[#191224] outline-none focus:border-[#6D28D9] focus:bg-white"
          />
          {categorie && <input type="hidden" name="categorie" value={categorie} />}
          <button type="submit" className="h-12 rounded-full bg-[#6D28D9] px-6 text-[15px] font-semibold text-white transition hover:bg-[#5B21B6]">
            Rechercher
          </button>
        </form>

        {/* Catégories : seules celles qui ont des missions ouvertes, avec leur nombre. */}
        {categories.length > 0 && (
          <nav aria-label="Filtrer par catégorie" className="mt-5">
            <ul className="flex flex-wrap gap-2">
              <li>
                <Link href={missionsHref(q, "")} className={chip(!categorie)} style={{ textDecoration: "none" }} aria-current={!categorie ? "page" : undefined}>
                  Toutes
                </Link>
              </li>
              {categories.map((c) => {
                const on = c.id === categorie;
                return (
                  <li key={c.id}>
                    <Link href={missionsHref(q, c.id)} className={chip(on)} style={{ textDecoration: "none" }} aria-current={on ? "page" : undefined}>
                      {c.icon && <span aria-hidden>{c.icon}</span>}
                      {c.libelle} <span className={on ? "text-white/70" : "text-gray-400"}>{c.count}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
        )}

        <div className="mt-6 mb-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-[14px] text-gray-600" aria-live="polite">
            <span className="font-semibold text-[#191224]">{total}</span> mission{total > 1 ? "s" : ""} ouverte{total > 1 ? "s" : ""}
            {active && <> en <span className="font-semibold text-[#191224]">{active.libelle}</span></>}
            {q && <> pour « <span className="font-semibold text-[#191224]">{q}</span> »</>}
            {total > items.length && <> · {items.length} plus récentes affichées</>}
          </p>
          {filtered && (
            <Link href="/missions" className="text-[14px] font-semibold text-[#5B21B6] hover:underline">
              Effacer les filtres
            </Link>
          )}
        </div>

        {items.length === 0 ? (
          <div className="rounded-2xl bg-[#F6F5FA] p-8 lg:p-12 text-center">
            <p className="text-xl font-medium text-[#191224]">
              {filtered ? "Aucune mission ne correspond à votre recherche" : "Aucune mission ouverte pour l'instant"}
            </p>
            <p className="mt-2 text-gray-600 max-w-prose mx-auto">
              {filtered
                ? "Essayez un autre mot-clé ou une autre catégorie."
                : "Revenez bientôt : de nouvelles missions sont publiées chaque jour."}
            </p>
            {filtered && (
              <Link
                href="/missions"
                className="inline-block mt-6 rounded-full bg-[#6D28D9] px-6 py-3 font-semibold text-white transition hover:bg-[#5B21B6]"
                style={{ textDecoration: "none" }}
              >
                Voir toutes les missions
              </Link>
            )}
          </div>
        ) : (
          <ul className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 lg:gap-5">
            {items.map((m) => (
              <li key={m.id}>
                <MissionCard m={m} />
              </li>
            ))}
          </ul>
        )}
      </div>
      <Footer />
    </main>
  );
}
