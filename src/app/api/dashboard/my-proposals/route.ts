import { ARCHIVED_STATUS } from "@/lib/mission-archive";
import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { fullyValidatedMissionIds } from "@/lib/mission-completion-query";
import { payoutBlockersFor } from "@/lib/payout-blockers-query";

// Candidatures soumises par le prestataire connecté (MissionProposal dont il est l'auteur),
// avec un résumé de la mission visée — alimente la section "Mes candidatures" du dashboard
// prestataire (/dashboard/<role>/candidatures). Auparavant, cette vue n'existait pas :
// seul le nombre (pendingProposals) était exposé via /api/dashboard/provider-summary.
export async function GET() {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  }
  const userId = (session.user as typeof session.user & { id: string }).id;

  const proposals = await prisma.missionProposal.findMany({
    // Mission définitivement clôturée : elle ne vit plus que dans les Archives (2026-11-29).
    where: { providerId: userId, mission: { status: { not: ARCHIVED_STATUS } } },
    include: {
      mission: {
        select: {
          id: true,
          titre: true,
          domaine: true,
          budget: true,
          currency: true,
          budgetType: true,
          status: true,
          // Signatures du contrat : qui doit signer ensuite (src/lib/proposal-tracking.ts).
          contract: { select: { clientSignedAt: true, providerSignedAt: true } },
          client: { select: { id: true, firstname: true, lastname: true, country: true, avatarPath: true } },
        },
      },
    },
    orderBy: { createdAt: "desc" },
    take: 50,
  });

  // « Terminé » dès le travail validé à 100 % (src/lib/mission-completion.ts), comme le bandeau
  // de la page livrable — seulement pour les candidatures retenues, les autres n'ont pas de travail.
  const retained = proposals.filter((p) => p.status === "acceptee" || p.status === "devis_valide");
  const [done, blockersBy] = await Promise.all([
    fullyValidatedMissionIds(retained.map((p) => p.missionId)),
    // Raisons du versement non effectif (2026-11-29, src/lib/payout-blockers.ts) — carte de suivi.
    payoutBlockersFor(retained.map((p) => p.missionId), "prestataire"),
  ]);
  return NextResponse.json({
    items: proposals.map((p) => ({
      ...p,
      mission: { ...p.mission, workValidated: done.has(p.missionId), payoutBlockers: blockersBy.get(p.missionId) ?? [] },
    })),
  });
}
