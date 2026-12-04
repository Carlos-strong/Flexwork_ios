import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { proposeRelaunch } from "@/lib/engagement-deadlines";

// Relance d'un engagement annulé pour défaut de financement (2026-11-27, consigne 2.5) : le
// client la PROPOSE, le prestataire l'accepte dans le délai (POST .../relaunch/accept). Rien ne
// réactive la mission d'office — pas même un dépôt confirmé après l'annulation, qui est remboursé.
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  const userId = (session.user as typeof session.user & { id: string }).id;
  const { id } = await params;
  const result = await proposeRelaunch(id, userId);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.error === "not_found" ? 404 : 409 });
  }
  return NextResponse.json({ ok: true, expiresAt: result.expiresAt.toISOString() });
}
