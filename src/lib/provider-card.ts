// Carte prestataire (2026-12-28) — données et règles d'affichage, partagées par la recherche
// (src/lib/provider-search.ts) et la vitrine de l'accueil (src/lib/featured-providers.ts).
//
// La carte se lit en 5 zones : en-tête de confiance, bio courte, 4 compétences, ligne de
// preuves, prix et bouton. Tout ce qu'elle affiche est MESURÉ, jamais déclaré pour l'occasion :
//
//   - « Disponible » : connexion dans les 3 derniers jours (`User.lastSeenAt`) et disponibilité
//     déclarée autre qu'« indisponible ». Sinon le badge est masqué — jamais « indisponible ».
//   - Ligne de preuves, selon l'ancienneté :
//       · profil confirmé (au moins un avis) : « ★ 4,9 (27 avis) · 32 missions réalisées » ;
//       · nouveau profil : « Identité vérifiée · Portfolio : 6 projets · Répond en ~1 h ».
//     Jamais « 0 avis » ni « Nouveau » : un profil récent montre ce qui le rend fiable.
//   - Temps de réponse : médiane des délais entre un message du client et la réponse suivante du
//     prestataire, sur ses fils de mission. Affiché à partir de 3 réponses, faute de quoi un seul
//     échange rapide ferait une promesse.

import { prisma } from "@/lib/db";
import { CARD_MAX_SKILLS, RESPONSE_TIME_MIN_REPLIES, isRecentlyAvailable, responseTimeLabel } from "@/lib/provider-card-rules";

export * from "@/lib/provider-card-rules";

export type CardStats = { responseMinutes: Map<string, number>; missionsDone: Map<string, number> };

/** Temps de réponse médian et missions réalisées, pour une liste de prestataires (2 requêtes). */
export async function providerCardStats(providerIds: string[]): Promise<CardStats> {
  if (providerIds.length === 0) return { responseMinutes: new Map(), missionsDone: new Map() };

  const [replies, done] = await Promise.all([
    prisma.$queryRaw<{ pid: string; minutes: number; n: number }[]>`
      WITH pairs AS (
        SELECT DISTINCT mp."providerId" AS pid, m.id AS mid, m."clientId" AS cid
        FROM "MissionProposal" mp JOIN "Mission" m ON m.id = mp."missionId"
        WHERE mp."providerId" = ANY(${providerIds})
      ), thread AS (
        SELECT p.pid, msg."createdAt" AS at, (msg."senderId" = p.pid) AS from_provider,
               LAG(msg."senderId" = p.pid) OVER w AS prev_from_provider,
               LAG(msg."createdAt") OVER w AS prev_at
        FROM pairs p
        JOIN "Message" msg ON msg."missionId" = p.mid AND msg."senderId" IN (p.pid, p.cid)
        WINDOW w AS (PARTITION BY p.pid, p.mid ORDER BY msg."createdAt")
      )
      SELECT pid,
             percentile_cont(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM (at - prev_at)) / 60)::float AS minutes,
             count(*)::int AS n
      FROM thread
      WHERE from_provider AND prev_from_provider = false
      GROUP BY pid`,
    prisma.prestationContract.groupBy({
      by: ["providerId"],
      where: { providerId: { in: providerIds }, mission: { status: { in: ["validee", "cloturee"] } } },
      _count: { _all: true },
    }),
  ]);

  return {
    responseMinutes: new Map(replies.filter((r) => r.n >= RESPONSE_TIME_MIN_REPLIES).map((r) => [r.pid, r.minutes])),
    missionsDone: new Map(done.map((d) => [d.providerId, d._count._all])),
  };
}

/** Ce que la carte affiche, au-delà de l'identité. */
export type ProviderCardFacts = {
  bio: string | null;
  skills: string[];
  available: boolean;
  portfolioCount: number;
  responseLabel: string | null;
  missionsDone: number;
  currency: string;
};

export function cardFacts(
  profile: { description?: string | null; tags?: string[] | null; portfolioUrls?: string[] | null; availability?: string | null; currency?: string | null } | undefined,
  user: { id: string; lastSeenAt?: Date | null },
  stats: CardStats,
): ProviderCardFacts {
  return {
    bio: profile?.description?.trim() || null,
    skills: (profile?.tags ?? []).filter(Boolean).slice(0, CARD_MAX_SKILLS),
    available: isRecentlyAvailable(user.lastSeenAt, profile?.availability),
    portfolioCount: profile?.portfolioUrls?.length ?? 0,
    responseLabel: responseTimeLabel(stats.responseMinutes.get(user.id)),
    missionsDone: stats.missionsDone.get(user.id) ?? 0,
    currency: profile?.currency ?? "XOF",
  };
}

/**
 * Compétences dans la langue du VISITEUR (2026-12-28) : le profil garde les libellés français
 * du catalogue — c'est sur eux que le formulaire reconnaît ce qui vient du catalogue et que la
 * recherche filtre —, la carte affiche leur traduction anglaise à un visiteur anglophone. Une
 * compétence hors catalogue s'affiche telle quelle.
 */
export async function localizeSkills<T extends { skills: string[] }>(items: T[]): Promise<T[]> {
  let locale = "fr";
  try {
    const { getLocale } = await import("next-intl/server");
    locale = await getLocale();
  } catch {
    // Hors requête (script, test) : français.
  }
  if (locale !== "en") return items;
  const labels = [...new Set(items.flatMap((i) => i.skills))];
  if (labels.length === 0) return items;
  const rows = await prisma.service.findMany({ where: { libelle: { in: labels }, libelleEn: { not: null } }, select: { libelle: true, libelleEn: true } });
  const en = new Map(rows.map((r) => [r.libelle, r.libelleEn!]));
  return items.map((i) => ({ ...i, skills: i.skills.map((s) => en.get(s) ?? s) }));
}
