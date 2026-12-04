import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { clientAbandonStanding } from "@/lib/client-abandons";
import { deadlineConfig } from "@/lib/engagement-deadlines";

export const dynamic = "force-dynamic";

// Situation du client connecté au regard du compteur d'abandons (2026-11-27, étape 4) : sert au
// bandeau de publication. Uniquement la sienne — jamais celle d'un autre compte.
export async function GET() {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  const userId = (session.user as typeof session.user & { id: string }).id;
  const s = await clientAbandonStanding(userId);
  return NextResponse.json({
    count: s.count,
    banner: s.banner,
    prefundingRequired: s.prefundingRequired,
    // Délai de financement après signature qui s'appliquera (palier 3 : réduit).
    fundingHours: s.prefundingRequired ? Math.min(deadlineConfig().prefundingHours, deadlineConfig().fundingHours) : deadlineConfig().fundingHours,
    suspendedUntil: s.suspendedUntil?.toISOString() ?? null,
  });
}
