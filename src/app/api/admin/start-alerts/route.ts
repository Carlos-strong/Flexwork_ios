import { NextResponse } from "next/server";
import { requireAnyAdminRole } from "@/lib/adminGuard";
import { loadStartAlerts } from "@/lib/start-alerts";

export const dynamic = "force-dynamic";

// File d'alerte rouge du démarrage (2026-12-29) : signalements ouverts et démarrages en retard.
export async function GET() {
  const guard = await requireAnyAdminRole(["mediation", "superviseur"]);
  if ("error" in guard) return NextResponse.json({ error: guard.error }, { status: guard.status });
  return NextResponse.json(await loadStartAlerts());
}
