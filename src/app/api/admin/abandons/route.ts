import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireAnyAdminRole } from "@/lib/adminGuard";
import { ABANDON_WINDOW_DAYS, clientAbandonStanding } from "@/lib/client-abandons";

export const dynamic = "force-dynamic";

// Abandons des clients sur 12 mois (2026-11-27, étape 4) — contestation par le support. Lecture :
// Modération (qui décide) et Superviseur (qui consulte). Comptés, annulés par le support, ou
// écartés pour incident du prestataire de paiement.
export async function GET() {
  const guard = await requireAnyAdminRole(["moderation", "superviseur"]);
  if ("error" in guard) return NextResponse.json({ error: guard.error }, { status: guard.status });

  const since = new Date(Date.now() - ABANDON_WINDOW_DAYS * 24 * 60 * 60 * 1000);
  const rows = await prisma.mission.findMany({
    where: {
      status: "annulee",
      defaultParty: "client",
      defaultKind: { in: ["contre_signature", "financement"] },
      annuleeAt: { gte: since },
    },
    orderBy: { annuleeAt: "desc" },
    take: 300,
    select: {
      id: true,
      titre: true,
      clientId: true,
      defaultKind: true,
      defaultPspIncident: true,
      annuleeAt: true,
      abandonVoidedAt: true,
      abandonVoidReason: true,
      client: { select: { email: true, firstname: true, lastname: true } },
    },
  });
  const clientIds = [...new Set(rows.map((r) => r.clientId))];
  const standings = new Map(await Promise.all(clientIds.map(async (id) => [id, await clientAbandonStanding(id)] as const)));
  return NextResponse.json({
    items: rows.map((r) => {
      const s = standings.get(r.clientId)!;
      return {
        ...r,
        counted: !r.defaultPspIncident && !r.abandonVoidedAt,
        clientStanding: { count: s.count, prefundingRequired: s.prefundingRequired, suspendedUntil: s.suspendedUntil?.toISOString() ?? null },
      };
    }),
  });
}
