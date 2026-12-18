import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getClientIp, isUnderIpRequestLimit, isUnderOtpRequestLimit, recordOtpRequestAttempt, requestOtp } from "@/lib/otp";
import { checkMailDomain } from "@/lib/email-domain";
import { SIGNUP_PENDING_COOKIE, SIGNUP_PENDING_COOKIE_OPTIONS, readPendingSignup, signPendingSignup } from "@/lib/signup-pending";

// Correction de l'adresse e-mail d'une inscription pas encore vérifiée (2026-12-18).
//
// Seul le navigateur qui a créé le compte peut le faire (jeton signé, cookie httpOnly posé
// par /api/auth/signup, 30 min), et seulement tant que l'adresse n'a pas été confirmée par
// le code : une fois vérifiée, elle ne change plus par ce chemin.
const bodySchema = z.object({ email: z.string().trim().toLowerCase().email().max(254) });

export async function POST(req: Request) {
  const userId = readPendingSignup(cookies().get(SIGNUP_PENDING_COOKIE)?.value);
  if (!userId) return NextResponse.json({ error: "signup_session_expired" }, { status: 401 });

  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_email" }, { status: 400 });
  const email = parsed.data.email;

  // Mêmes garde-fous anti-abus que l'inscription : chaque correction envoie un e-mail.
  const ip = getClientIp(req);
  if (!(await isUnderIpRequestLimit(ip)) || !(await isUnderOtpRequestLimit(email))) {
    return NextResponse.json({ error: "too_many_requests" }, { status: 429 });
  }
  await recordOtpRequestAttempt(email, ip);

  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, email: true, emailVerified: true } });
  if (!user || user.emailVerified) return NextResponse.json({ error: "already_verified" }, { status: 409 });
  if (user.email === email) return NextResponse.json({ error: "same_email" }, { status: 400 });

  if ((await checkMailDomain(email)) === "no_mail") {
    return NextResponse.json({ error: "email_domain_invalid" }, { status: 400 });
  }

  try {
    await prisma.$transaction([
      prisma.user.update({ where: { id: user.id }, data: { email } }),
      // Les codes envoyés à l'ancienne adresse ne valent plus rien.
      prisma.otpCode.deleteMany({ where: { userId: user.id, purpose: "signup" } }),
    ]);
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      return NextResponse.json({ error: "account_already_exists" }, { status: 409 });
    }
    throw err;
  }

  let otpSent = true;
  try {
    await requestOtp({ userId: user.id, identifier: email, channel: "email", purpose: "signup" });
  } catch (err) {
    console.error("[signup/email] échec de l'envoi OTP :", err);
    otpSent = false;
  }

  const res = NextResponse.json({ email, otpSent });
  res.cookies.set(SIGNUP_PENDING_COOKIE, signPendingSignup(user.id), SIGNUP_PENDING_COOKIE_OPTIONS);
  return res;
}
