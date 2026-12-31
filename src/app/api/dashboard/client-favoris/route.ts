import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { archivedMissionIds } from "@/lib/mission-archive";
import { isReserveOpen, PLACE_TAKING_ENGAGEMENT, placesRecherchees } from "@/lib/mission-expiry";
import { MISSION_STATUS_STYLE } from "@/lib/mission-status";
import { personFullName } from "@/lib/person-name";
import { PROVIDER_COUNTRY_SELECT, withProviderCountry } from "@/lib/provider-country";
import { FAVORITE_WHERE, reservePositions } from "@/lib/reserve-rules";

// Rubrique « Favoris » du client (2026-12-31) : ses candidats non retenus, MISSION PAR MISSION, avec
// l'état de la place. Un candidat est repêchable dès qu'une place est libre (désistement,
// non-démarrage, annulation, remboursement) ; le choix lui-même passe par l'offre
// (/missions/[id]/proposals), avec les mêmes contrôles que toute sélection.
export async function GET() {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  const userId = (session.user as typeof session.user & { id: string }).id;

  const own = await prisma.mission.findMany({ where: { clientId: userId }, select: { id: true, status: true, parentMissionId: true } });
  const annonces = await prisma.mission.findMany({
    where: { clientId: userId, parentMissionId: null, id: { notIn: [...archivedMissionIds(own)] }, proposals: { some: FAVORITE_WHERE } },
    orderBy: { createdAt: "desc" },
    select: {
      id: true, titre: true, status: true, currency: true, budgetType: true, delaiJours: true, maxCandidatures: true, dateExpiration: true, reserveOpenUntil: true,
      proposals: {
        where: FAVORITE_WHERE,
        select: {
          id: true, status: true, reserveRank: true, createdAt: true, montant: true, delaiPropose: true, devisData: true,
          provider: { select: { id: true, firstname: true, lastname: true, avatarPath: true, ...PROVIDER_COUNTRY_SELECT } },
        },
      },
      engagements: {
        where: PLACE_TAKING_ENGAGEMENT,
        orderBy: { createdAt: "asc" },
        select: {
          id: true, status: true,
          proposals: { where: { status: { in: ["acceptee", "devis_valide"] } }, select: { provider: { select: { firstname: true, lastname: true } } }, take: 1 },
        },
      },
    },
  });
  // Réserve arrivée à son terme : ces candidats ne peuvent plus être choisis.
  const live = annonces.filter((a) => a.status === "publiee" || isReserveOpen(a));

  const ratings = await prisma.review.groupBy({
    by: ["targetId"],
    where: { targetId: { in: live.flatMap((a) => a.proposals.map((p) => p.provider.id)) }, suspendu: false },
    _avg: { note: true },
  });
  const ratingOf = new Map(ratings.map((r) => [r.targetId, r._avg.note]));

  const missions = live.map((a) => {
    const positions = reservePositions(a.proposals);
    return {
      id: a.id,
      titre: a.titre,
      currency: a.currency,
      open: a.status === "publiee",
      placesLeft: Math.max(0, placesRecherchees(a) - a.engagements.length),
      retained: a.engagements.map((e) => ({
        engagementId: e.id,
        name: (e.proposals[0] && personFullName(e.proposals[0].provider)) || "Prestataire",
        status: MISSION_STATUS_STYLE[e.status as keyof typeof MISSION_STATUS_STYLE]?.label ?? e.status,
      })),
      candidates: a.proposals
        .map((p) => {
          const devis = p.devisData as { totalTTC?: number; delay?: string } | null;
          const days = p.delaiPropose ?? (devis?.delay ? null : a.delaiJours);
          const provider = withProviderCountry(p.provider);
          return {
            id: p.id,
            position: positions.get(p.id) ?? 0,
            provider: { id: p.provider.id, name: personFullName(p.provider) || "Prestataire", country: provider.country, hasAvatar: !!p.provider.avatarPath },
            montant: a.budgetType === "QUOTE" ? (devis?.totalTTC ?? null) : p.montant,
            delai: days ? `${days} jour${days > 1 ? "s" : ""}` : (devis?.delay ?? null),
            rating: ratingOf.get(p.provider.id) ?? null,
          };
        })
        .sort((x, y) => x.position - y.position),
    };
  });
  // Ce qui demande une décision d'abord : annonce close avec une place à pourvoir.
  missions.sort((x, y) => Number(!y.open && y.placesLeft > 0) - Number(!x.open && x.placesLeft > 0));
  return NextResponse.json({ missions });
}
