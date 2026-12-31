import { archivedMissionIds } from "@/lib/mission-archive";
import { PROVIDER_COUNTRY_SELECT, withProviderCountry } from "@/lib/provider-country";
import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { allRetainedFunded, FAVORITE_WHERE } from "@/lib/reserve-rules";
import { fullyValidatedMissionIds } from "@/lib/mission-completion-query";

// Propositions (MissionProposal) REÇUES sur les missions du client connecté — alimente la
// section « Propositions » du dashboard client (/client/propositions), miroir client de
// /api/dashboard/my-proposals (côté prestataire, qui liste les candidatures envoyées).
// Chaque proposition est enrichie du PRESTATAIRE (identité réelle) et d'un résumé de la
// mission ciblée — même sélecteurs que la vue candidature par mission (GET
// /api/missions/[id]/proposals).
// `?favoris=1` (2026-12-31) : rubrique « Favoris » — les candidats encore mobilisables, y compris
// ceux qui ont quitté la liste une fois les retenus financés.
export async function GET(req: Request) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  }
  const userId = (session.user as typeof session.user & { id: string }).id;

  const favorites = new URL(req.url).searchParams.get("favoris") === "1";

  // Archivage AUTOMATIQUE (2026-11-29, src/lib/mission-archive.ts) : les candidatures d'une
  // mission définitivement clôturée — ou d'une annonce dont tous les retenus le sont — quittent la
  // liste. Depuis le 2026-12-14, le prestataire RETENU d'une mission clôturée part lui aussi
  // d'office aux Archives : une mission clôturée côté client comme côté prestataire est archivée
  // sans geste manuel (l'ancien bouton « Archiver » n'a plus rien à archiver).
  const ownMissions = await prisma.mission.findMany({ where: { clientId: userId }, select: { id: true, status: true, parentMissionId: true, maxCandidatures: true } });
  const archived = [...archivedMissionIds(ownMissions)];
  // Tous les retenus financés (2026-12-31) : les candidats restés sur l'annonce quittent la liste
  // (ils sont dans ses favoris) ; les retenus, eux, sont sur leur engagement.
  const settled = ownMissions
    .filter((m) => !m.parentMissionId && allRetainedFunded(m, ownMissions.filter((e) => e.parentMissionId === m.id)))
    .map((m) => m.id);
  const proposals = await prisma.missionProposal.findMany({
    where: {
      mission: { clientId: userId },
      ...(favorites ? { missionId: { notIn: archived }, ...FAVORITE_WHERE } : { missionId: { notIn: [...archived, ...settled] } }),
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
      // Archivage automatique (2026-12-14) : plus aucune ligne à archiver à la main.
      archivable: false,
      mission: { ...p.mission, workValidated: done.has(p.missionId) },
    })),
  });
}
