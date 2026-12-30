import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { isClosedAnnonceStatus } from "@/lib/mission-expiry";
import { notifyMissionUser } from "@/lib/mission-notify";
import { personFullName } from "@/lib/person-name";

// Le prestataire quitte la réserve (2026-12-29). Sans aucune conséquence : seul un engagement
// annulé compte dans la fiabilité (src/lib/engagement-reliability.ts), jamais une candidature.
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  const userId = (session.user as typeof session.user & { id: string }).id;
  const { id: missionId } = await params;

  const proposal = await prisma.missionProposal.findUnique({
    where: { missionId_providerId: { missionId, providerId: userId } },
    select: { id: true, mission: { select: { titre: true, status: true, clientId: true } }, provider: { select: { firstname: true, lastname: true } } },
  });
  if (!proposal) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const done = isClosedAnnonceStatus(proposal.mission.status)
    ? await prisma.missionProposal.updateMany({
        // Conditionné par le statut : si le client vient de retenir ce prestataire, rien ne change.
        where: { id: proposal.id, missionId, status: "preselectionnee" },
        data: { status: "refusee", reserveRank: null, reserveDeclinedAt: new Date() },
      })
    : { count: 0 };
  if (done.count === 0) return NextResponse.json({ error: "not_in_reserve", message: "Vous n'êtes pas en réserve sur cette mission." }, { status: 409 });

  await notifyMissionUser({
    missionId,
    userId: proposal.mission.clientId,
    type: "reserve_refusee",
    message: `${personFullName(proposal.provider) || "Un prestataire"} n'est plus disponible en réserve pour « ${proposal.mission.titre} ».`,
  }).catch((err) => console.error("[reserve] notification :", err));
  return NextResponse.json({ ok: true });
}
