import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { getClientIp, isUnderIpRequestLimit, isUnderOtpRequestLimit, recordOtpRequestAttempt, requestOtp } from "@/lib/otp";

// Vérification du numéro du compte (2026-12-11) — exigée avant tout financement du séquestre
// (src/lib/kyc-policy.ts::fundingBlockFor). Le numéro vérifié est celui du compte (`User.tel`),
// jamais un numéro saisi ici : c'est lui que le formulaire de paiement affiche, verrouillé.
//
//   GET  → état : numéro, vérifié ou non, état KYC (pour que l'écran dise quoi faire).
//   POST → envoie un code par SMS au numéro du compte. Confirmation : POST ./confirm.
//
// SMS : pas de fournisseur réel branché (src/lib/otp.ts::deliverOtp) — en développement, le code
// est journalisé côté serveur. En production, brancher un fournisseur SMS avant d'exiger cette
// vérification, sinon aucun client ne pourra financer.

async function currentUser() {
  const session = await auth();
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (!userId) return null;
  return prisma.user.findUnique({ where: { id: userId }, select: { id: true, tel: true, telVerified: true, kycStatus: true, isDemo: true } });
}

export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  return NextResponse.json({ tel: user.tel, telVerified: user.telVerified, kycStatus: user.kycStatus, isDemo: user.isDemo });
}

export async function POST(req: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  if (user.telVerified) return NextResponse.json({ ok: true, alreadyVerified: true });

  // Mêmes limites que la demande de code de connexion : ce bouton envoie un SMS, il ne doit pas
  // devenir un moyen d'en envoyer à volonté.
  const ip = getClientIp(req);
  if (!(await isUnderOtpRequestLimit(user.tel)) || !(await isUnderIpRequestLimit(ip))) {
    return NextResponse.json({ error: "too_many_requests" }, { status: 429 });
  }
  await recordOtpRequestAttempt(user.tel, ip);

  try {
    await requestOtp({ userId: user.id, identifier: user.tel, channel: "sms", purpose: "tel_verification" });
  } catch (err) {
    console.error("[phone-verification] échec de l'envoi du code :", err);
    return NextResponse.json({ error: "otp_send_failed" }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
