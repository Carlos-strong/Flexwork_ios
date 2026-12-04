import { NextResponse } from "next/server";
import { runRetentionReleaseSweep } from "@/lib/retention-release";

// Versement différé de la retenue de garantie (2026-11-29) — applique l'Article 4 du contrat :
// la retenue est versée en une seule fois N jours (7) après la validation du dernier jalon.
// Même patron que /api/cron/tacit-acceptance (Bearer CRON_SECRET), idempotent : repasser deux
// fois ne verse rien deux fois. Une passe quotidienne suffit — un retard de quelques heures ne
// fait que reporter d'autant le versement, jamais l'avancer.
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization");
  if (!secret || auth !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.json(await runRetentionReleaseSweep());
}
