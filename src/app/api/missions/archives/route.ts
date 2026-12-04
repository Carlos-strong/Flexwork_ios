import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { ARCHIVED_STATUS } from "@/lib/mission-archive";
import { PROVIDER_PAYOUT_TYPES } from "@/lib/escrow-instructions";
import { escrowBalancesFor } from "@/lib/escrow";
import { clientPublicName, personFullName } from "@/lib/person-name";

// GET /api/missions/archives (2026-11-29) — historique des missions DÉFINITIVEMENT clôturées
// (paiement confirmé, src/lib/mission-archive.ts) du compte connecté, côté client (missions
// qu'il a publiées, et engagements de ses annonces) comme côté prestataire (missions dont il
// porte le contrat). Lecture seule : aucune action ne rouvre une mission archivée.
//
// Une annonce elle-même n'est pas une exécution : seules les missions qui ont un contrat
// (engagement, ou mission antérieure aux annonces) figurent ici, chacune avec le titre de son
// annonce et la contrepartie (prestataire pour le client, client pour le prestataire).
export async function GET() {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  const userId = (session.user as typeof session.user & { id: string }).id;

  const person = { select: { id: true, firstname: true, lastname: true, avatarPath: true } } as const;
  const missions = await prisma.mission.findMany({
    where: {
      status: ARCHIVED_STATUS,
      contract: { isNot: null },
      OR: [{ clientId: userId }, { contract: { providerId: userId } }],
    },
    orderBy: { updatedAt: "desc" },
    select: {
      id: true,
      titre: true,
      domaine: true,
      budget: true,
      currency: true,
      clientId: true,
      parentMissionId: true,
      createdAt: true,
      updatedAt: true,
      client: person,
      parentMission: { select: { id: true, titre: true } },
      contract: { select: { id: true, providerId: true, provider: person } },
    },
  });

  // Montants RÉELS (2026-11-29) : ce qui est effectivement parti du séquestre — versements au
  // prestataire (retenue comprise) et remboursements au client — et non le budget publié, nul
  // en mode devis. La date de clôture est celle de la dernière confirmation de versement :
  // `updatedAt` bouge à la moindre écriture sur la mission.
  const contractIds = missions.flatMap((m) => (m.contract ? [m.contract.id] : []));
  const [ops, balances, reviews] = await Promise.all([
    prisma.pspEscrowOperation.findMany({
      where: { contractId: { in: contractIds }, status: "confirmed", instructionType: { in: [...PROVIDER_PAYOUT_TYPES, "refund"] } },
      select: { contractId: true, instructionType: true, amount: true, pspConfirmedAt: true },
    }),
    escrowBalancesFor(contractIds),
    prisma.review.findMany({ where: { authorId: userId, missionId: { in: missions.map((m) => m.id) } }, select: { missionId: true } }),
  ]);
  const reviewed = new Set(reviews.map((r) => r.missionId));

  const items = missions.map((m) => {
    const mine = ops.filter((o) => o.contractId === m.contract?.id);
    const payouts = mine.filter((o) => o.instructionType !== "refund");
    const lastPayout = payouts.map((o) => o.pspConfirmedAt).filter((d): d is Date => !!d).sort((a, b) => b.getTime() - a.getTime())[0];
    const balance = m.contract ? balances.get(m.contract.id) : undefined;
    const asClient = m.clientId === userId;
    const other = asClient ? m.contract?.provider ?? null : m.client;
    return {
      id: m.id,
      // Le titre de l'annonce prime : l'engagement en hérite, mais l'annonce est ce que le
      // client a publié et ce que le prestataire a vu.
      titre: m.parentMission?.titre ?? m.titre,
      annonceId: m.parentMission?.id ?? null,
      domaine: m.domaine,
      budget: m.budget,
      currency: m.currency,
      role: asClient ? ("client" as const) : ("prestataire" as const),
      counterpart: other
        ? {
            id: other.id,
            name: asClient ? personFullName(other) || "Prestataire" : clientPublicName(other),
            avatarPath: other.avatarPath,
          }
        : null,
      paid: payouts.reduce((s, o) => s + o.amount, 0),
      refunded: mine.filter((o) => o.instructionType === "refund").reduce((s, o) => s + o.amount, 0),
      // Reliquat encore au séquestre : remboursé au client par le balayage des reliquats.
      refundPending: balance && balance.held > 0.5 ? balance.held : 0,
      reviewed: reviewed.has(m.id),
      startedAt: m.createdAt.toISOString(),
      closedAt: (lastPayout ?? m.updatedAt).toISOString(),
    };
  });
  return NextResponse.json({ items });
}
