import { NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireAdminRole } from "@/lib/adminGuard";
import { accountFieldsSchema, accountKindLabel } from "@/lib/admin-account-creation";
import {
  accountKindOf,
  blockingHistory,
  editedUserData,
  historyCountSelect,
  needsEmailConfirmation,
  superviseurTargetRefusal,
} from "@/lib/admin-account-management";

export const dynamic = "force-dynamic";

/**
 * Modifier (PATCH) ou supprimer (DELETE) un compte — gestes du superviseur (2026-12-15).
 * Règles : src/lib/admin-account-management.ts. La suppression offerte au rôle KYC (DELETE
 * /api/admin/users/[id], depuis l'instruction d'un dossier) est une autre route, inchangée.
 */

type Params = { params: Promise<{ id: string }> };

const targetSelect = {
  id: true,
  email: true,
  tel: true,
  role: true,
  isAdmin: true,
  adminRole: true,
  providerActivatedAt: true,
} as const;

export async function PATCH(req: Request, { params }: Params) {
  const guard = await requireAdminRole("superviseur");
  if ("error" in guard) return NextResponse.json({ error: guard.error }, { status: guard.status });

  const { id } = await params;
  const target = await prisma.user.findUnique({ where: { id }, select: targetSelect });
  if (!target) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const refusal = superviseurTargetRefusal(guard.user.id, target);
  if (refusal) return NextResponse.json({ error: refusal }, { status: 403 });

  const parsed = accountFieldsSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_payload", details: parsed.error.flatten().fieldErrors }, { status: 400 });
  }
  const input = parsed.data;
  if (needsEmailConfirmation(target, input) && input.emailConfirmation !== input.email) {
    return NextResponse.json({ error: "email_mismatch" }, { status: 400 });
  }

  const clash = await prisma.user.findFirst({
    where: { id: { not: id }, OR: [{ email: input.email }, { tel: input.tel }] },
    select: { email: true },
  });
  if (clash) return NextResponse.json({ error: clash.email === input.email ? "email_taken" : "tel_taken" }, { status: 409 });

  const before = accountKindOf(target);
  const changes = [
    before !== input.kind ? `type ${before ? accountKindLabel(before) : "?"} → ${accountKindLabel(input.kind)}` : null,
    target.email !== input.email ? `e-mail ${target.email} → ${input.email}` : null,
    target.tel !== input.tel ? `téléphone ${target.tel} → ${input.tel}` : null,
  ].filter(Boolean);

  try {
    await prisma.$transaction([
      prisma.user.update({ where: { id }, data: editedUserData(input, target, new Date()) }),
      prisma.adminAuditLog.create({
        data: {
          adminId: guard.user.id,
          action: "user_updated",
          targetType: "User",
          targetId: id,
          justification: `${changes.length ? `[${changes.join(" ; ")}] ` : ""}${input.justification}`,
        },
      }),
    ]);
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      return NextResponse.json({ error: "account_already_exists" }, { status: 409 });
    }
    throw err;
  }

  return NextResponse.json({ id, kind: input.kind });
}

const deleteSchema = z.object({
  justification: z.string().trim().min(10).max(500),
  // L'adresse du compte, retapée : on ne supprime pas définitivement le mauvais compte par un clic.
  emailConfirmation: z.string().trim().toLowerCase(),
});

export async function DELETE(req: Request, { params }: Params) {
  const guard = await requireAdminRole("superviseur");
  if ("error" in guard) return NextResponse.json({ error: guard.error }, { status: guard.status });

  const { id } = await params;
  const target = await prisma.user.findUnique({
    where: { id },
    select: { ...targetSelect, _count: { select: historyCountSelect } },
  });
  if (!target) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const refusal = superviseurTargetRefusal(guard.user.id, target);
  if (refusal) return NextResponse.json({ error: refusal }, { status: 403 });

  const parsed = deleteSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_payload" }, { status: 400 });
  if (parsed.data.emailConfirmation !== target.email) return NextResponse.json({ error: "email_mismatch" }, { status: 400 });

  const history = blockingHistory(target._count);
  if (history.length) return NextResponse.json({ error: "has_history", history }, { status: 409 });

  await prisma.$transaction([
    prisma.adminAuditLog.create({
      data: {
        adminId: guard.user.id,
        action: "user_deleted",
        targetType: "User",
        targetId: id,
        justification: `[${target.email}] ${parsed.data.justification}`,
      },
    }),
    prisma.user.delete({ where: { id } }),
  ]);

  return NextResponse.json({ deleted: true });
}
