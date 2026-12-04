import { prisma } from "@/lib/db";
import { isWorkFullyValidated } from "@/lib/mission-completion";

/**
 * Missions dont le travail est validé à 100 % (voir mission-completion.ts), parmi `missionIds`.
 * Trois requêtes quel que soit le nombre de missions.
 */
export async function fullyValidatedMissionIds(missionIds: string[]): Promise<Set<string>> {
  const ids = [...new Set(missionIds)];
  if (ids.length === 0) return new Set();
  const [missions, checkpoints, jalons] = await Promise.all([
    prisma.mission.findMany({ where: { id: { in: ids } }, select: { id: true, status: true, observedProgress: true } }),
    prisma.progressCheckpoint.findMany({ where: { missionId: { in: ids } }, select: { missionId: true, jalonId: true, progress: true } }),
    prisma.jalon.findMany({ where: { contract: { missionId: { in: ids } } }, select: { id: true, observedProgress: true, contract: { select: { missionId: true } } } }),
  ]);
  const done = new Set<string>();
  for (const m of missions) {
    if (
      isWorkFullyValidated({
        status: m.status,
        observedProgress: m.observedProgress,
        checkpoints: checkpoints.filter((c) => c.missionId === m.id),
        jalons: jalons.filter((j) => j.contract.missionId === m.id),
      })
    ) {
      done.add(m.id);
    }
  }
  return done;
}
