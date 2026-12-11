import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { verifyOtp } from "@/lib/otp";

// Confirmation du code SMS envoyé par POST /api/profile/phone-verification : marque le numéro
// du compte comme vérifié (User.telVerified). Mêmes règles que tout OTP (src/lib/otp.ts) :
// seul le dernier code émis compte, 5 tentatives, 5 minutes.
const schema = z.object({ code: z.string().regex(/^\d{6}$/) });

export async function POST(req: Request) {
  const session = await auth();
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (!userId) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_code" }, { status: 400 });

  const result = await verifyOtp({ userId, purpose: "tel_verification", code: parsed.data.code });
  if (!result.ok) return NextResponse.json({ error: result.reason }, { status: 400 });

  await prisma.user.update({ where: { id: userId }, data: { telVerified: true } });
  return NextResponse.json({ ok: true });
}
