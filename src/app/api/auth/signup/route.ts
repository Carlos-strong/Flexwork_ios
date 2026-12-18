import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requestOtp, isUnderIpRequestLimit, getClientIp, recordOtpRequestAttempt } from "@/lib/otp";
import { findAccountConflicts } from "@/lib/dedupe";
import { signupSchema } from "@/lib/validation";
import { recordTermsAcceptance } from "@/lib/terms";
import { LOCALE_COOKIE, LOCALE_COOKIE_OPTIONS } from "@/i18n/config";
import { signupLocale } from "@/i18n/account-locale";
import { checkMailDomain } from "@/lib/email-domain";
import { SIGNUP_PENDING_COOKIE, SIGNUP_PENDING_COOKIE_OPTIONS, signPendingSignup } from "@/lib/signup-pending";

// US-101 : création de compte email + téléphone, vérifiés par OTP.
// US-1308 : bloque la création de comptes multiples via empreinte device + téléphone
// (le hash de la pièce d'identité est croisé plus tard, à l'upload KYC — US-102).
export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const parsed = signupSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_payload", details: parsed.error.flatten() }, { status: 400 });
  }

  const { email, tel, firstname, lastname, role, country, city, locality, address, deviceFingerprint } =
    parsed.data;

  // Anti-spam par IP sur la création de comptes : la limite par identifiant n'a pas de sens
  // ici (chaque inscription utilise un email/tél uniques), la limite par IP est la seule qui
  // bloque un bot qui créerait des comptes en masse. Comptabilisée pour CHAQUE tentative.
  //
  // ⚠️ Ne protège réellement que derrière un reverse-proxy de confiance (voir l'avertissement
  // sur getClientIp dans src/lib/otp.ts). Vérifié (2026-08-20) : sans un tel proxy, un bot qui
  // fait varier x-forwarded-for à chaque appel crée des comptes sans jamais être bloqué (20/20
  // comptes créés dans ce test). Ne pas compter sur cette limite seule pour empêcher la
  // création de comptes en masse tant que la topologie réseau n'est pas confirmée.
  const ip = getClientIp(req);
  if (!(await isUnderIpRequestLimit(ip))) {
    return NextResponse.json({ error: "too_many_requests" }, { status: 429 });
  }
  await recordOtpRequestAttempt(email, ip);

  const existing = await prisma.user.findFirst({ where: { OR: [{ email }, { tel }] } });
  if (existing) {
    return NextResponse.json({ error: "account_already_exists" }, { status: 409 });
  }

  // Domaine qui ne reçoit aucun courrier (2026-12-18) : refusé AVANT de créer le compte —
  // sinon le code part dans le vide et le compte reste bloqué sur ce téléphone.
  if ((await checkMailDomain(email)) === "no_mail") {
    return NextResponse.json({ error: "email_domain_invalid" }, { status: 400 });
  }

  const conflict = await findAccountConflicts({ deviceFingerprint, tel });
  if (conflict.conflict) {
    return NextResponse.json(
      { error: "duplicate_account_suspected", reason: conflict.reason },
      { status: 409 }
    );
  }

  // `cgvAccepted` est validé par signupSchema (z.literal(true)) : un compte ne peut pas être
  // créé sans consentement.
  //
  // Le compte ET l'acceptation VERSIONNÉE des CGU sont écrits dans la MÊME TRANSACTION
  // (2026-09-23). Ce n'est pas une coquetterie : la première version faisait l'acceptation
  // APRÈS la création, dans un `try/catch` NON BLOQUANT — et deux inscriptions réelles ont
  // donc produit un compte sans aucune preuve de consentement, sans que rien ne le signale.
  // Un `console.error` que personne ne lit n'est pas un filet de sécurité : sur une preuve
  // légale, une panne doit être BRUYANTE.
  //
  // Conséquence assumée : si l'acceptation ne peut pas être écrite, l'inscription échoue et
  // AUCUN compte n'est créé — l'utilisateur peut réessayer. C'est préférable au compte
  // à demi-complet, impossible à recréer puisque son email serait désormais pris.
  // Langue du compte (2026-12-18) : celle du pays d'inscription, sauf choix FR/EN déjà fait.
  // Lu sur la requête elle-même, pas via `cookies()` de next/headers : la route reste
  // appelable hors du contexte de rendu Next (tests e2e qui l'invoquent directement).
  const chosen = req.headers
    .get("cookie")
    ?.split(";")
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${LOCALE_COOKIE}=`))
    ?.slice(LOCALE_COOKIE.length + 1);
  const locale = signupLocale({ chosen, country, acceptLanguage: req.headers.get("accept-language") });

  const user = await prisma.$transaction(async (tx) => {
    const created = await tx.user.create({
      data: {
        email,
        tel,
        firstname,
        lastname,
        role,
        country,
        city,
        locality,
        address,
        deviceFingerprint,
        locale,
        cgvAcceptedAt: new Date(),
      },
    });
    await recordTermsAcceptance(created.id, tx);
    return created;
  });

  // Échec d'envoi du code (2026-11-09) : le compte EST créé. Répondre 500 ici laissait
  // l'utilisateur sur un message d'erreur, puis « compte déjà existant » au nouvel essai —
  // bloqué. On le laisse continuer vers /verify-otp, qui le lui dit et propose le renvoi.
  let otpSent = true;
  try {
    await requestOtp({
      userId: user.id,
      identifier: email,
      channel: "email",
      purpose: "signup",
    });
  } catch (err) {
    console.error("[signup] échec de l'envoi OTP :", err);
    otpSent = false;
  }

  // Le cookie suit le compte dès maintenant : /verify-otp s'affiche déjà dans sa langue.
  const res = NextResponse.json({ userId: user.id, email, otpSent, locale });
  res.cookies.set(LOCALE_COOKIE, locale, LOCALE_COOKIE_OPTIONS);
  // Droit de corriger l'adresse depuis /verify-otp tant qu'elle n'est pas vérifiée. Sans
  // secret de signature, la correction est indisponible — l'inscription, elle, aboutit.
  try {
    res.cookies.set(SIGNUP_PENDING_COOKIE, signPendingSignup(user.id), SIGNUP_PENDING_COOKIE_OPTIONS);
  } catch (err) {
    console.error("[signup] jeton de correction d'adresse non émis :", err);
  }
  return res;
}
