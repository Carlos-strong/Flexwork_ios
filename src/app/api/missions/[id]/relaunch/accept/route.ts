import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { acceptRelaunch } from "@/lib/engagement-deadlines";

// Le prestataire accepte la relance proposée par le client (2026-11-27, consigne 2.5) :
// l'engagement revient à `contrat_signe` avec une nouvelle échéance de financement.
const MESSAGES: Record<string, string> = {
  not_relaunchable: "Cette mission ne peut pas être relancée.",
  relaunch_not_proposed: "Le client n'a pas proposé de relance.",
  relaunch_expired: "Le délai pour accepter la relance est dépassé.",
  places_full: "La place a été attribuée à un autre prestataire entre-temps.",
  active_negotiation_exists: "Vous êtes déjà engagé sur une autre mission.",
};

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  const userId = (session.user as typeof session.user & { id: string }).id;
  const { id } = await params;
  const result = await acceptRelaunch(id, userId);
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error, message: MESSAGES[result.error] },
      { status: result.error === "not_found" ? 404 : 409 }
    );
  }
  return NextResponse.json({ ok: true });
}
