import { NextResponse } from "next/server";
import { Prisma, type KycStatus, type UserStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireAdminRole, requireAnyAdminRole } from "@/lib/adminGuard";
import { accountKindLabel, createAccountSchema, createdUserData } from "@/lib/admin-account-creation";
import { queueMail } from "@/lib/mail-queue";

export const dynamic = "force-dynamic";

const KYC: KycStatus[] = ["en_attente", "verifie", "rejete"];
const STATUS: UserStatus[] = ["active", "suspended", "banned"];

/**
 * Liste des comptes — rubrique « Utilisateurs » de flexwork_job.
 *
 * Là-bas, `GET /api/users` n'a aucune garde et renvoie `prisma.user.findMany()` brut, hachage
 * du mot de passe compris. Ici : trois rôles seulement (la Modération qui suspend, le KYC qui
 * retrouve un compte, le superviseur qui lit), et un `select` explicite — un champ ajouté au
 * modèle User demain ne sortira pas par cette route sans qu'on l'y ait écrit.
 */
export async function GET(req: Request) {
  const guard = await requireAnyAdminRole(["moderation", "kyc", "superviseur"]);
  if ("error" in guard) return NextResponse.json({ error: guard.error }, { status: guard.status });

  const url = new URL(req.url);
  const q = url.searchParams.get("q")?.trim() ?? "";
  const kyc = url.searchParams.get("kyc");
  const status = url.searchParams.get("status");

  const where: Prisma.UserWhereInput = {
    ...(q
      ? {
          OR: [
            { email: { contains: q, mode: "insensitive" } },
            { tel: { contains: q } },
            { firstname: { contains: q, mode: "insensitive" } },
            { lastname: { contains: q, mode: "insensitive" } },
          ],
        }
      : {}),
    ...(KYC.includes(kyc as KycStatus) ? { kycStatus: kyc as KycStatus } : {}),
    ...(STATUS.includes(status as UserStatus) ? { status: status as UserStatus } : {}),
  };

  const [items, total, byStatus, byKyc] = await Promise.all([
    prisma.user.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: 200,
      select: {
        id: true,
        email: true,
        tel: true,
        firstname: true,
        lastname: true,
        role: true,
        status: true,
        kycStatus: true,
        isAdmin: true,
        adminRole: true,
        country: true,
        city: true,
        createdAt: true,
      },
    }),
    prisma.user.count({ where }),
    prisma.user.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.user.groupBy({ by: ["kycStatus"], _count: { _all: true } }),
  ]);

  return NextResponse.json({
    items,
    total,
    counts: {
      status: Object.fromEntries(byStatus.map((r) => [r.status, r._count._all])),
      kyc: Object.fromEntries(byKyc.map((r) => [r.kycStatus, r._count._all])),
    },
  });
}

/**
 * Création d'un compte par le superviseur (2026-12-15) — règles dans src/lib/admin-account-creation.ts.
 *
 * Tout type utilisateur, et les administrateurs KYC / Modération / Médiation / Éditeur du site.
 * Jamais un superviseur : le schéma ne connaît pas ce type. Le compte et sa ligne d'audit sont
 * écrits dans la même transaction — une création sans trace n'existe pas.
 */
export async function POST(req: Request) {
  const guard = await requireAdminRole("superviseur");
  if ("error" in guard) return NextResponse.json({ error: guard.error }, { status: guard.status });

  const parsed = createAccountSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    const details = parsed.error.flatten().fieldErrors;
    // Confirmation d'e-mail absente ou différente (comptes admin) : erreur à part, l'écran la nomme.
    const error = details.emailConfirmation ? "email_mismatch" : "invalid_payload";
    return NextResponse.json({ error, details }, { status: 400 });
  }
  const input = parsed.data;

  const existing = await prisma.user.findFirst({
    where: { OR: [{ email: input.email }, { tel: input.tel }] },
    select: { email: true },
  });
  if (existing) {
    return NextResponse.json({ error: existing.email === input.email ? "email_taken" : "tel_taken" }, { status: 409 });
  }

  let user: { id: string; email: string };
  try {
    user = await prisma.$transaction(async (tx) => {
      const created = await tx.user.create({ data: createdUserData(input, new Date()), select: { id: true, email: true } });
      await tx.adminAuditLog.create({
        data: {
          adminId: guard.user.id,
          action: "user_created",
          targetType: "User",
          targetId: created.id,
          justification: `[${accountKindLabel(input.kind)}] ${input.justification}`,
        },
      });
      return created;
    });
  } catch (err) {
    // Course entre la vérification ci-dessus et la création : même réponse que le doublon.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      return NextResponse.json({ error: "account_already_exists" }, { status: 409 });
    }
    throw err;
  }

  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";
  await queueMail({
    kind: "account_created",
    to: user.email,
    subject: "Votre compte Flexwork a été créé",
    text:
      `Bonjour ${input.firstname},\n\n` +
      `Un compte Flexwork (${accountKindLabel(input.kind)}) a été créé pour vous.\n` +
      `Connectez-vous sur ${appUrl}/signin avec cette adresse e-mail : un code de connexion vous sera envoyé.\n\n` +
      `L'équipe Flexwork`,
  });

  return NextResponse.json({ id: user.id, email: user.email, kind: input.kind }, { status: 201 });
}
