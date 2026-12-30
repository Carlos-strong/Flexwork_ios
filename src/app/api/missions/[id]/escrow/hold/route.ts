import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { requestContractHold } from "@/lib/escrow";
import { isVirtualPspEnabled, shouldAutoConfirmStub } from "@/lib/psp-virtual";
import { fundingBlockFor } from "@/lib/kyc-policy";

// US-501 (Phase 5) : transmet une instruction HOLD au PSP — la plateforme ne détient jamais
// les fonds, elle enregistre l'instruction et attend la confirmation par webhook (US-503).
// Prérequis bloquant : contrat PSP signé + validation juridique (etat-consolide-Flexwork.md
// §5) — développée derrière un flag, jamais activée en production sans confirmation.
// Depuis 2026-08-30, la logique (garde-fous + montant = prix du contrat, pas le budget
// publié) vit dans src/lib/escrow.ts::requestContractHold. Seule l'autorisation (client
// propriétaire) est ici. Depuis 2026-11-25, c'est le SEUL déclencheur : la contre-signature ne
// finance plus rien, le client dépose les fonds depuis la page séquestre.
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  }
  const userId = (session.user as typeof session.user & { id: string }).id;
  // Mouvement de fonds : identité ET numéro de téléphone vérifiés exigés (src/lib/kyc-policy.ts).
  const kycBlock = await fundingBlockFor(userId);
  if (kycBlock) {
    return NextResponse.json(kycBlock, { status: 403 });
  }
  const { id: missionId } = await params;

  const contract = await prisma.prestationContract.findUnique({
    where: { missionId },
    select: { id: true, clientId: true },
  });
  if (!contract || contract.clientId !== userId) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  // `scope: "all_jalons"` : tous les jalons restants d'un contrat financé jalon par jalon.
  const body = (await req.json().catch(() => null)) as { scope?: unknown } | null;
  const result = await requestContractHold(contract.id, { allJalons: body?.scope === "all_jalons" });
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  // PSP virtuelle en mode console : l'instruction est créée `pending` — on redirige le client
  // vers la page de paiement Mobile Money simulée pour l'autoriser (webhook signé ensuite).
  const pspRedirect =
    isVirtualPspEnabled() && !shouldAutoConfirmStub() && result.operation.status === "pending"
      ? {
          reference: result.operation.pspReference,
          amount: result.operation.amount,
          currency: result.operation.currency,
        }
      : null;

  return NextResponse.json({
    id: result.operation.id,
    status: result.operation.status,
    pspRedirect,
  });
}
