import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { LOCALE_COOKIE, isLocale } from "@/i18n/config";

// Changement de langue (sélecteur FR/EN, 2026-12-18). Pose le cookie lu par src/i18n/request.ts
// et, pour un compte connecté, enregistre le choix sur l'utilisateur : les e-mails et
// notifications partent hors requête, sans cookie à lire.
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { locale?: unknown } | null;
  if (!isLocale(body?.locale)) {
    return NextResponse.json({ error: "invalid_locale" }, { status: 400 });
  }
  const locale = body.locale;

  const session = await auth();
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (userId) {
    await prisma.user.update({ where: { id: userId }, data: { locale } }).catch(() => {});
  }

  const res = NextResponse.json({ locale });
  res.cookies.set(LOCALE_COOKIE, locale, {
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
  });
  return res;
}
