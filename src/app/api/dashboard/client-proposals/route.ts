import { archivedMissionIds, ARCHIVED_STATUS, isArchived } from "@/lib/mission-archive";
import { PROVIDER_COUNTRY_SELECT, withProviderCountry } from "@/lib/provider-country";
import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { fullyValidatedMissionIds } from "@/lib/mission-completion-query";

// Propositions (MissionProposal) REÇUES sur les missions du client connecté — alimente la
// section « Propositions » du dashboard client (/client/propositions), miroir client de
// /api/dashboard/my-proposals (côté prestataire, qui liste les candidatures envoyées).
// Chaque proposition est enrichie du PRESTATAIRE (identité réelle) et d'un résumé de la
// mission ciblée — même sélecteurs que la vue candidature par mission (GET
// /api/missions/[id]/proposals).
export async function GET() {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  }
  const userId = (session.user as typeof session.user & { id: string }).id;

  // Archivage (2026-11-29, src/lib/mission-archive.ts) : les candidatures d'une mission
  // définitivement clôturée — ou d'une annonce dont tous les retenus le sont — quittent la liste.
  // Exception (2026-11-30) : le prestataire RETENU sur une mission clôturée reste affiché tant que
  // le client ne l'a pas archivé lui-même (bouton « Archiver », clientArchivedAt).
  const ownMissions = await prisma.mission.findMany({ where: { clientId: userId }, select: { id: true, status: true, parentMissionId: true } });
  const archived = [...archivedMissionIds(ownMissions)];
  const proposals = await prisma.missionProposal.findMany({
    where: {
      mission: { clientId: userId },
      OR: [
        { missionId: { notIn: archived } },
        { mission: { status: ARCHIVED_STATUS }, status: { in: ["acceptee", "devis_valide"] }, clientArchivedAt: null },
      ],
    },
    include: {
      provider: { select: { id: true, firstname: true, lastname: true, avatarPath: true, ...PROVIDER_COUNTRY_SELECT } },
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
        },
      },
    },
    orderBy: { createdAt: "desc" },
    take: 50,
  });

  // « Terminé » dès le travail validé à 100 % (src/lib/mission-completion.ts) — même règle que
  // le suivi des candidatures côté prestataire.
  const retained = proposals.filter((p) => p.status === "acceptee" || p.status === "devis_valide");
  const done = await fullyValidatedMissionIds(retained.map((p) => p.missionId));
  // Nombre de candidatures retenues, TOUTES missions confondues (2026-11-30) : archiver un
  // prestataire ou clôturer sa mission le retire de la liste, pas de ce compteur — le tableau
  // de bord client (« Retenues ») garde l'historique.
  const retainedCount = await prisma.missionProposal.count({
    where: { mission: { clientId: userId }, status: { in: ["acceptee", "devis_valide"] } },
  });
  return NextResponse.json({
    retainedCount,
    items: proposals.map((p) => ({
      ...p,
      // Drapeau = pays d'intervention du prestataire (src/lib/provider-country.ts).
      provider: withProviderCountry(p.provider),
      // Prestataire d'une mission clôturée : le client peut l'archiver (Actions › Archiver).
      archivable: isArchived(p.mission.status) && (p.status === "acceptee" || p.status === "devis_valide"),
      mission: { ...p.mission, workValidated: done.has(p.missionId) },
    })),
  });
}
