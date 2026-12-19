import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { openAnnonceWhere, placesRecherchees } from "@/lib/mission-expiry";

// Dernières missions publiées, pour la page d'accueil (2026-11-03).
//
// Page PUBLIQUE : on n'en sort que ce qui aide un prestataire à décider d'ouvrir la mission —
// métier, titre, lieu, budget, ancienneté — et l'état de vérification du
// client, comme sur la fiche (F-08). Jamais le nom du client. La description se lit sur la fiche
// publique de la mission (2026-11-09, src/lib/public-mission.ts), coordonnées masquées.
//
// Ordre : date de création. `Mission` ne date pas sa publication ; un brouillon publié des jours
// plus tard se range donc à sa date de rédaction.

export type LatestMission = {
  id: string;
  titre: string;
  metier: string;
  /** Libellé anglais du métier (catalogue traduit), s'il existe. */
  metierEn: string | null;
  icon: string | null;
  mode: "presentiel" | "distance" | "hybride";
  ville: string | null;
  budgetLabel: string;
  /** Mission au devis : le libellé se traduit à l'affichage (« Sur devis » / « On quote »). */
  isQuote: boolean;
  budget: number;
  currency: string;
  createdAt: Date;
  urgent: boolean;
  clientVerified: boolean;
  /** Pays du client (ISO alpha-2) — affiché en drapeau à côté de son nom. */
  clientCountry: string | null;
  /**
   * Identité du client sur la carte (maquette du 2026-12-19) : nom, photo et réputation. Remplace
   * l'ancienne règle E-04 (client jamais nommé sur la carte) ; la fiche publique de la mission,
   * elle, ne le nomme toujours pas. La photo n'est servie qu'aux visiteurs connectés
   * (/api/users/[id]/avatar) : un visiteur anonyme voit les initiales.
   */
  clientId: string;
  clientName: string | null;
  clientHasAvatar: boolean;
  /** Note moyenne des avis reçus par le client (prestataires), nulle s'il n'en a aucun. */
  clientRating: number | null;
  clientReviewCount: number;
  /** Date limite de candidature (2026-11-10) et places de l'annonce. */
  dateExpiration: Date | null;
  placesRecherchees: number;
  prestatairesRetenus: number;
};

// Colonnes et mise en forme d'une carte, partagées par l'accueil et la page /missions
// (2026-12-10) : une seule définition de ce qu'un visiteur voit d'une mission.
const CARD_SELECT = {
  id: true,
  titre: true,
  domaine: true,
  mode: true,
  ville: true,
  budget: true,
  budgetType: true,
  currency: true,
  createdAt: true,
  urgent: true,
  dateExpiration: true,
  maxCandidatures: true,
  metier: { select: { libelle: true, libelleEn: true } },
  categorie: { select: { icon: true } },
  client: { select: { id: true, kycStatus: true, country: true, firstname: true, lastname: true, avatarPath: true } },
  // Le nombre de candidatures n'est PAS lu (2026-12-16) : il reste interne au client
  // propriétaire, jamais affiché ni transmis sur une carte publique.
  _count: { select: { engagements: true } },
} satisfies Prisma.MissionSelect;

type ClientRating = { avg: number | null; count: number };

// Réputation des clients des cartes affichées, en une requête (avis non suspendus).
async function clientRatings(missions: { client: { id: string } }[]): Promise<Map<string, ClientRating>> {
  const ids = [...new Set(missions.map((m) => m.client.id))];
  if (ids.length === 0) return new Map();
  const rows = await prisma.review.groupBy({
    by: ["targetId"],
    where: { targetId: { in: ids }, suspendu: false },
    _avg: { note: true },
    _count: { note: true },
  });
  return new Map(rows.map((r) => [r.targetId, { avg: r._avg.note ?? null, count: r._count.note }]));
}

function toCard(m: Prisma.MissionGetPayload<{ select: typeof CARD_SELECT }>, ratings: Map<string, ClientRating>): LatestMission {
  const rating = ratings.get(m.client.id);
  const clientName = [m.client.firstname, m.client.lastname].filter((x) => x && x.trim()).join(" ").trim() || null;
  return {
    id: m.id,
    titre: m.titre,
    metier: m.metier?.libelle ?? m.domaine,
    metierEn: m.metier?.libelleEn ?? null,
    icon: m.categorie?.icon ?? null,
    mode: m.mode,
    ville: m.ville,
    budgetLabel: m.budgetType === "QUOTE" ? "Sur devis" : `${m.budget.toLocaleString("fr-FR")} ${m.currency}`,
    isQuote: m.budgetType === "QUOTE",
    budget: m.budget,
    currency: m.currency,
    createdAt: m.createdAt,
    urgent: m.urgent,
    clientVerified: m.client.kycStatus === "verifie",
    clientCountry: m.client.country ?? null,
    clientId: m.client.id,
    clientName,
    clientHasAvatar: !!m.client.avatarPath,
    clientRating: rating?.avg ?? null,
    clientReviewCount: rating?.count ?? 0,
    dateExpiration: m.dateExpiration,
    placesRecherchees: placesRecherchees(m),
    prestatairesRetenus: m._count.engagements,
  };
}

/** NE LÈVE JAMAIS : une base indisponible masque la section, pas la page d'accueil. */
export async function getLatestMissions(limit = 6): Promise<LatestMission[]> {
  try {
    const missions = await prisma.mission.findMany({
      where: openAnnonceWhere(),
      orderBy: { createdAt: "desc" },
      take: limit,
      select: CARD_SELECT,
    });
    const ratings = await clientRatings(missions);
    return missions.map((m) => toCard(m, ratings));
  } catch {
    return [];
  }
}

// ── Page /missions : toutes les missions ouvertes, recherche + filtre catégorie (2026-12-10) ──

/** Filtre texte : titre, description, métier (libellé et ancien domaine libre), ville. */
function textWhere(q: string): Prisma.MissionWhereInput {
  const contains = { contains: q, mode: "insensitive" as const };
  return {
    OR: [
      { titre: contains },
      { description: contains },
      { domaine: contains },
      { metier: { libelle: contains } },
      { ville: contains },
    ],
  };
}

/**
 * Catégorie de chaque mission OUVERTE : `categorieId` quand la mission en a une ; sinon, pour les
 * missions publiées avant le catalogue (`domaine` en texte libre, ex. « Plomberie »), la catégorie
 * dont un MÉTIER ou la catégorie elle-même porte exactement ce libellé (casse ignorée). Calculé à
 * la lecture, rien n'est réécrit en base ; un domaine qui ne correspond à rien reste sans catégorie.
 */
async function openMissionCategoryIndex(): Promise<Map<string, string>> {
  const [missions, metiers, categories] = await Promise.all([
    prisma.mission.findMany({ where: openAnnonceWhere(), select: { id: true, categorieId: true, domaine: true } }),
    prisma.metier.findMany({ select: { libelle: true, categorieId: true } }),
    prisma.categorie.findMany({ select: { id: true, libelle: true } }),
  ]);
  const byLabel = new Map<string, string>();
  for (const c of categories) byLabel.set(c.libelle.toLocaleLowerCase("fr"), c.id);
  for (const m of metiers) byLabel.set(m.libelle.toLocaleLowerCase("fr"), m.categorieId);
  const index = new Map<string, string>();
  for (const m of missions) {
    const id = m.categorieId ?? byLabel.get(m.domaine.trim().toLocaleLowerCase("fr"));
    if (id) index.set(m.id, id);
  }
  return index;
}

export type OpenMissionsSearch = { q?: string; categorieId?: string; limit?: number };

/** Missions ouvertes filtrées. NE LÈVE JAMAIS : une base indisponible donne une liste vide. */
export async function searchOpenMissions({ q, categorieId, limit = 60 }: OpenMissionsSearch): Promise<{
  items: LatestMission[];
  total: number;
}> {
  try {
    const and: Prisma.MissionWhereInput[] = [openAnnonceWhere()];
    if (q) and.push(textWhere(q));
    if (categorieId) {
      const index = await openMissionCategoryIndex();
      const ids = [...index].filter(([, c]) => c === categorieId).map(([id]) => id);
      and.push({ id: { in: ids } });
    }
    const where: Prisma.MissionWhereInput = { AND: and };
    const [missions, total] = await Promise.all([
      prisma.mission.findMany({ where, orderBy: { createdAt: "desc" }, take: limit, select: CARD_SELECT }),
      prisma.mission.count({ where }),
    ]);
    const ratings = await clientRatings(missions);
    return { items: missions.map((m) => toCard(m, ratings)), total };
  } catch {
    return { items: [], total: 0 };
  }
}

export type OpenMissionCategory = { id: string; libelle: string; icon: string | null; count: number };

/**
 * Catégories qui ont AU MOINS une mission ouverte, avec leur nombre — les filtres de /missions.
 * Une catégorie vide n'est pas proposée : la choisir ne mènerait qu'à une liste vide.
 */
export async function openMissionCategories(): Promise<OpenMissionCategory[]> {
  try {
    const counts = new Map<string, number>();
    for (const c of (await openMissionCategoryIndex()).values()) counts.set(c, (counts.get(c) ?? 0) + 1);
    if (counts.size === 0) return [];
    const categories = await prisma.categorie.findMany({
      where: { id: { in: [...counts.keys()] } },
      orderBy: { ordre: "asc" },
      select: { id: true, libelle: true, icon: true },
    });
    return categories.map((c) => ({ ...c, count: counts.get(c.id) ?? 0 }));
  } catch {
    return [];
  }
}

const RELATIVE: Record<string, Intl.RelativeTimeFormat> = {
  fr: new Intl.RelativeTimeFormat("fr", { numeric: "auto" }),
  en: new Intl.RelativeTimeFormat("en", { numeric: "auto" }),
};

/** « il y a 3 heures », « hier », « il y a 2 semaines ». */
export function publishedAgo(date: Date, now = new Date(), locale: string = "fr"): string {
  const rtf = RELATIVE[locale] ?? RELATIVE.fr;
  const minutes = Math.round((date.getTime() - now.getTime()) / 60_000);
  if (minutes > -1) return locale === "en" ? "just now" : "à l'instant";
  if (minutes > -60) return rtf.format(minutes, "minute");
  const hours = Math.round(minutes / 60);
  if (hours > -24) return rtf.format(hours, "hour");
  const days = Math.round(hours / 24);
  if (days > -7) return rtf.format(days, "day");
  const weeks = Math.round(days / 7);
  if (weeks > -5) return rtf.format(weeks, "week");
  return rtf.format(Math.round(days / 30), "month");
}
