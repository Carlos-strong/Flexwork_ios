import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { isArchived } from "@/lib/mission-archive";

// Archivage MANUEL, par le client, du prestataire retenu sur une mission clôturée (2026-11-30).
// La ligne quitte « Propositions reçues » ; la mission, elle, vit déjà dans les Archives
// (src/lib/mission-archive.ts). Seule une proposition retenue d'une mission clôturée s'archive :
// un prestataire encore au travail ne doit pas disparaître de la liste par mégarde.
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  }
  const userId = (session.user as typeof session.user & { id: string }).id;
  const { id } = await params;

  const proposal = await prisma.missionProposal.findUnique({
    where: { id },
    select: { id: true, status: true, clientArchivedAt: true, mission: { select: { clientId: true, status: true } } },
  });
  // Proposition d'un autre client : même réponse qu'une proposition inexistante.
  if (!proposal || proposal.mission.clientId !== userId) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  const retained = proposal.status === "acceptee" || proposal.status === "devis_valide";
  if (!retained || !isArchived(proposal.mission.status)) {
    return NextResponse.json({ error: "mission_not_closed", message: "Seul le prestataire d'une mission clôturée peut être archivé." }, { status: 409 });
  }
  if (!proposal.clientArchivedAt) {
    await prisma.missionProposal.update({ where: { id }, data: { clientArchivedAt: new Date() } });
  }
  return NextResponse.json({ ok: true });
}
