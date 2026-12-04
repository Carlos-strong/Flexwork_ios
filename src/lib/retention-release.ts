import { prisma } from "@/lib/db";
import { emitRetentionRelease } from "@/lib/psp-webhook";
import { totalRetentionAmount } from "@/lib/jalons";

// Versement DIFFÉRÉ de la retenue de garantie (2026-11-29, règle 18.10, mode J4).
//
// Quand le dernier jalon d'un contrat est libéré, la mission passe `validee` et l'échéance
// `retentionDueAt` est posée (src/lib/psp-webhook.ts closeJalonFullyReleased) : libération du
// dernier jalon + `retentionDelayDays` (7 jours, figé au contrat et énoncé à l'Article 4).
// Cette passe instruit, une fois l'échéance atteinte, le versement de la retenue — par le MÊME
// chemin que le versement immédiat (emitRetentionRelease : verrou, idempotence, compte de
// versement vérifié, borne au solde séquestré). La mission passe `cloturee` à la confirmation
// du PSP, puis rejoint les Archives (src/lib/mission-archive.ts).
//
// Idempotente : une retenue déjà en vol ou confirmée n'est pas réémise. Un compte de versement
// non vérifié laisse la retenue au séquestre ; elle repart à la vérification du compte
// (src/lib/payout-release.ts), qui applique la même échéance.

export type RetentionSweepReport = { due: number; emitted: number; payoutUnverified: number };

/** Filtre Prisma : contrat dont la retenue peut partir maintenant (aucun délai, ou échéance atteinte). */
export function retentionReleasableWhere(now: Date) {
  return { OR: [{ retentionDelayDays: 0 }, { retentionDueAt: { lte: now } }] };
}

const DUE_SELECT = {
  id: true,
  missionId: true,
  retentionRate: true,
  mission: { select: { currency: true } },
  jalons: { select: { montant: true, status: true } },
} as const;

function dueWhere(now: Date) {
  return {
    retentionRate: { gt: 0 },
    retentionDueAt: { lte: now },
    jalons: { some: {}, every: { status: "libere" as const } },
    // `validee` seulement : une mission en médiation ou arrêtée relève de l'arbitrage admin
    // (POST /api/admin/contracts/[contractId]/retention/settle), jamais de cette passe.
    mission: { status: "validee" as const },
  };
}

/** Contrats dont la retenue est échue (sélection de la tâche répartie du worker). */
export async function findDueRetentionContractIds(now = new Date()): Promise<string[]> {
  const rows = await prisma.prestationContract.findMany({ where: dueWhere(now), select: { id: true } });
  return rows.map((r) => r.id);
}

/** Verse la retenue d'UN contrat si elle est échue — no-op sinon (garde relue à l'exécution). */
export async function releaseRetentionForContract(contractId: string, now = new Date()) {
  const c = await prisma.prestationContract.findFirst({ where: { id: contractId, ...dueWhere(now) }, select: DUE_SELECT });
  if (!c) return { emitted: false as const, reason: "not_due" as const };
  return emitRetentionRelease({
    contractId: c.id,
    missionId: c.missionId,
    amount: totalRetentionAmount(c.jalons, c.retentionRate),
    currency: c.mission.currency,
    missionStatus: "validee",
  });
}

/** Passe complète (route /api/cron/retention-releases) : chaque contrat isolé des autres. */
export async function runRetentionReleaseSweep(now = new Date()): Promise<RetentionSweepReport> {
  const ids = await findDueRetentionContractIds(now);
  const report: RetentionSweepReport = { due: ids.length, emitted: 0, payoutUnverified: 0 };
  for (const id of ids) {
    try {
      const res = await releaseRetentionForContract(id, now);
      if (res.emitted) report.emitted++;
      else if (res.reason === "payout_unverified") report.payoutUnverified++;
    } catch (e) {
      // Un contrat en échec n'empêche pas les suivants ; il sera repris à la passe suivante.
      console.error(`[retention-release] contrat ${id} :`, e);
    }
  }
  return report;
}
