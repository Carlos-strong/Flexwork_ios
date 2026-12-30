// File d'alerte rouge du démarrage (2026-12-29), pour l'écran Litiges et le tableau de bord admin.
//
// Le dossier ne contient que ce que les parties ont écrit et l'état des fonds. Aucune heure de
// démarrage déclarée n'y figure : elle peut venir de l'outil de pointage, dont les données ne
// doivent servir à aucune décision (règle A12).
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { escrowBalancesFor } from "@/lib/escrow";
import { pieceTokenId, readMediationElements } from "@/lib/mediation-opening";
import { reportBlocker } from "@/lib/non-start";
import { awaitsSupport, ESTABLISH_BLOCKER_MESSAGE } from "@/lib/non-start-rules";
import { signPrivateFileToken } from "@/lib/storage";

const LATE_LIMIT = 100;
const lateWhere = (now: Date): Prisma.MissionWhereInput => ({
  status: "fonds_sous_sequestre", startedAt: null, startDueAt: { lte: now }, contract: { isNot: null },
});
const name = (u: { firstname: string | null; lastname: string | null }) => [u.firstname, u.lastname].filter(Boolean).join(" ") || "—";
const PERSON = { select: { firstname: true, lastname: true, tel: true } } as const;

/** Dossier d'une partie, pièces servies par URL signée. `offset` : rang de la première pièce. */
export function partyFile(raw: unknown, mediationId: string, offset: number) {
  const el = readMediationElements(raw);
  if (!el) return null;
  return {
    text: el.description,
    pieces: el.pieces.map((p, i) => ({ name: p.name, url: `/api/files/${signPrivateFileToken("mediation_piece", pieceTokenId(mediationId, offset + i))}` })),
  };
}

export async function loadStartAlerts(now: Date = new Date()) {
  const [reports, late, lateTotal] = await Promise.all([
    prisma.mediation.findMany({
      where: { kind: "non_demarrage", outcome: "en_cours" },
      orderBy: { responseDueAt: "asc" },
      include: {
        contract: {
          select: {
            id: true, termsSnapshot: true, client: PERSON, provider: PERSON,
            jalons: { select: { status: true, observedProgress: true } },
            mission: { select: { id: true, titre: true, urgent: true, currency: true, observedProgress: true, startDueAt: true, parentMissionId: true } },
          },
        },
      },
    }),
    prisma.mission.findMany({
      where: lateWhere(now), orderBy: { startDueAt: "asc" }, take: LATE_LIMIT,
      select: { id: true, titre: true, urgent: true, startDueAt: true, parentMissionId: true, contract: { select: { client: PERSON, provider: PERSON } } },
    }),
    prisma.mission.count({ where: lateWhere(now) }),
  ]);
  const annonces = [...reports.map((r) => r.contract.mission.parentMissionId), ...late.map((m) => m.parentMissionId)].filter((x): x is string => !!x);
  const [reserve, balances] = await Promise.all([
    prisma.missionProposal.groupBy({ by: ["missionId"], where: { missionId: { in: annonces }, status: "preselectionnee" }, _count: { _all: true } }),
    escrowBalancesFor(reports.map((r) => r.contractId)),
  ]);
  const reserveOf = new Map(reserve.map((r) => [r.missionId, r._count._all]));
  const inReserve = (id: string | null) => (id ? reserveOf.get(id) ?? 0 : 0);
  const people = (c: { client: Parameters<typeof name>[0] & { tel: string | null }; provider: Parameters<typeof name>[0] & { tel: string | null } }) => ({
    client: { name: name(c.client), tel: c.client.tel },
    provider: { name: name(c.provider), tel: c.provider.tel },
  });

  const items = await Promise.all(
    reports.map(async (r) => {
      const blocker = await reportBlocker(r.contract, r, now);
      const client = partyFile(r.clientElements, r.id, 0);
      return {
        id: r.id,
        mission: { id: r.contract.mission.id, titre: r.contract.mission.titre, urgent: r.contract.mission.urgent },
        ...people(r.contract),
        reportedAt: r.createdAt,
        startDueAt: r.contract.mission.startDueAt,
        responseDueAt: r.responseDueAt,
        response: r.providerResponse,
        proposedStartAt: r.proposedStartAt,
        dateDeclined: !!r.dateDeclinedAt,
        clientFile: client ?? { text: r.reason, pieces: [] },
        providerFile: partyFile(r.providerElements, r.id, client?.pieces.length ?? 0),
        held: balances.get(r.contractId)?.held ?? 0,
        currency: r.contract.mission.currency,
        reserve: inReserve(r.contract.mission.parentMissionId),
        toDecide: awaitsSupport(r, now),
        blocker: blocker ? ESTABLISH_BLOCKER_MESSAGE[blocker] : null,
      };
    }),
  );
  // À décider d'abord, puis l'échéance la plus proche.
  items.sort((a, b) => Number(b.toDecide) - Number(a.toDecide));
  return {
    reports: items,
    late: late.map((m) => ({ id: m.id, titre: m.titre, urgent: m.urgent, startDueAt: m.startDueAt, ...people(m.contract!), reserve: inReserve(m.parentMissionId) })),
    lateTotal,
  };
}

/** Compteurs du tableau de bord. */
export async function countStartAlerts(now: Date = new Date()): Promise<{ toDecide: number; waiting: number; late: number }> {
  const [open, late] = await Promise.all([
    prisma.mediation.findMany({ where: { kind: "non_demarrage", outcome: "en_cours" }, select: { providerResponse: true, responseDueAt: true, dateDeclinedAt: true } }),
    prisma.mission.count({ where: lateWhere(now) }),
  ]);
  const toDecide = open.filter((r) => awaitsSupport(r, now)).length;
  return { toDecide, waiting: open.length - toDecide, late };
}
