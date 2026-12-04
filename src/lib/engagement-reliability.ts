// Fiabilité d'engagement du PRESTATAIRE (2026-11-27, consigne « garantie de signature et de
// financement », 2.3) : un défaut de première signature compte comme un désistement.
//
// Jusqu'ici aucun désistement n'entrait dans la réputation d'un prestataire. L'indicateur compte,
// sur 12 mois glissants, ses engagements (candidatures retenues) et ceux qu'il a lui-même fait
// tomber — désistement manuel (`annuleePar = "prestataire"`) ou absence de signature à
// l'échéance (`defaultParty = "prestataire"`). Il est formulé de façon NEUTRE, par paliers,
// jamais en nombre brut. Un retrait par le client ou un défaut du client ne lui est pas imputé.
//
// Seuils de départ, à confirmer : aucun désistement → « Engagements honorés » ; un seul, et au
// plus un engagement sur quatre → « Désistement occasionnel » ; au-delà → « Désistements répétés ».
import { prisma } from "@/lib/db";
import { reliabilityLevel, RELIABILITY_WINDOW_DAYS, type ReliabilityLevel } from "@/lib/engagement-reliability-rules";
export { reliabilityLevel, RELIABILITY_LABEL, RELIABILITY_WINDOW_DAYS, type ReliabilityLevel } from "@/lib/engagement-reliability-rules";

/** Palier de chaque prestataire (null sans engagement sur la période). */
export async function providerReliability(
  providerIds: string[],
  now: Date = new Date(),
): Promise<Map<string, ReliabilityLevel | null>> {
  const out = new Map<string, ReliabilityLevel | null>();
  if (providerIds.length === 0) return out;
  const since = new Date(now.getTime() - RELIABILITY_WINDOW_DAYS * 24 * 60 * 60 * 1000);
  const [engaged, withdrawn] = await Promise.all([
    prisma.missionProposal.groupBy({
      by: ["providerId"],
      where: {
        providerId: { in: providerIds },
        status: { in: ["acceptee", "devis_valide", "annulee_definitive"] },
        mission: { parentMissionId: { not: null }, createdAt: { gte: since } },
      },
      _count: { _all: true },
    }),
    prisma.missionProposal.groupBy({
      by: ["providerId"],
      where: {
        providerId: { in: providerIds },
        status: "annulee_definitive",
        mission: {
          status: "annulee",
          annuleeAt: { gte: since },
          OR: [{ annuleePar: "prestataire" }, { defaultParty: "prestataire" }],
        },
      },
      _count: { _all: true },
    }),
  ]);
  const engagedBy = new Map(engaged.map((e) => [e.providerId, e._count._all]));
  const withdrawnBy = new Map(withdrawn.map((w) => [w.providerId, w._count._all]));
  for (const id of providerIds) out.set(id, reliabilityLevel(withdrawnBy.get(id) ?? 0, engagedBy.get(id) ?? 0));
  return out;
}
