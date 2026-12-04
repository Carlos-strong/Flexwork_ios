import { prisma } from "@/lib/db";

// Prestataire de test PAYABLE (2026-11-02, identité ajoutée le 2026-11-29). Depuis la politique
// KYC (src/lib/kyc-policy.ts), aucun versement ne part vers un compte non contrôlé, ni vers une
// identité non vérifiée (src/lib/escrow.ts payoutReadyFor) : un test qui attend une libération
// doit donner au prestataire un compte de versement ET une identité vérifiés, comme en production.
// Supprimé avec l'utilisateur (onDelete: Cascade).
export async function givePayoutAccount(userId: string) {
  await prisma.user.update({ where: { id: userId }, data: { kycStatus: "verifie" } });
  await prisma.payoutAccount.upsert({
    where: { userId },
    update: { status: "verifie" },
    create: { userId, operator: "mtn", number: "+22990000000", holder: "Titulaire Test", status: "verifie" },
  });
}
