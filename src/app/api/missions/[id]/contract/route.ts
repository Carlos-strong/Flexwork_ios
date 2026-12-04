import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { enforceDeadlineNow } from "@/lib/engagement-deadlines";
import { kycBlockFor } from "@/lib/kyc-policy";
import { generateContract } from "@/lib/generate-contract";

// US-402 (Phase 4) : génération du contrat — logique dans src/lib/generate-contract.ts, partagée
// avec la génération automatique à la sélection du prestataire (2026-11-25).
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  }
  const userId = (session.user as typeof session.user & { id: string }).id;
  // Générer le contrat : identité du client vérifiée exigée (src/lib/kyc-policy.ts).
  const kycBlock = await kycBlockFor(userId, "contractualiser");
  if (kycBlock) {
    return NextResponse.json(kycBlock, { status: 403 });
  }
  const { id: missionId } = await params;

  const body = await req.json().catch(() => ({}));
  const result = await generateContract(missionId, userId, body);
  if (!result.ok) {
    return NextResponse.json(result.body, { status: result.status });
  }
  return NextResponse.json({ id: result.contract.id, termsSnapshot: result.contract.termsSnapshot });
}

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  }
  const userId = (session.user as { id: string }).id;
  const { id: missionId } = await params;

  // F-01 étendu : le contrat (termsSnapshot : prix, téléphones, identités) n'est lisible
  // que par ses deux parties. La condition de propriété est DANS le where (R01) — un tiers
  // reçoit 404, indistinguable d'un contrat inexistant.
  const contract = await prisma.prestationContract.findFirst({
    where: { missionId, OR: [{ clientId: userId }, { providerId: userId }, { siteManagerId: userId, validationMode: "opr" }] },
    include: {
      client: { select: { id: true, firstname: true, lastname: true, avatarPath: true } },
      provider: { select: { id: true, firstname: true, lastname: true, avatarPath: true } },
    },
  });
  if (!contract) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  // Échéance dépassée (signature, contre-signature ou financement, 2026-11-27) : l'annulation
  // pour défaut est appliquée avant de renvoyer le contrat, sans attendre le passage planifié
  // (src/lib/engagement-deadlines.ts). Le contrat renvoyé porte alors cancelledAt.
  if (await enforceDeadlineNow(contract.missionId)) {
    const fresh = await prisma.prestationContract.findUnique({ where: { id: contract.id }, select: { cancelledAt: true, cancellationReason: true } });
    if (fresh) Object.assign(contract, fresh);
  }

  return NextResponse.json(contract);
}
