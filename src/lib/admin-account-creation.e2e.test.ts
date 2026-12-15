/**
 * POST /api/admin/users — création de comptes par le superviseur (2026-12-15).
 * Garde par rôle, types créés, refus du superviseur, doublons, audit et invitation.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const mockAuth = vi.fn();
vi.mock("@/auth", () => ({ auth: () => mockAuth() }));
const queueMail = vi.fn();
vi.mock("@/lib/mail-queue", () => ({ queueMail: (...args: unknown[]) => queueMail(...args) }));

import { POST } from "@/app/api/admin/users/route";
import { prisma } from "@/lib/db";

const RUN = Date.now();
let n = 0;
let superviseurId = "";
let moderationId = "";
const created: string[] = [];

const authAs = (id: string) => mockAuth.mockResolvedValue({ user: { id } });
const post = (body: unknown) =>
  POST(new Request("http://localhost/api/admin/users", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }));

const payload = (kind: string, extra: Record<string, unknown> = {}) => {
  n += 1;
  return {
    kind,
    email: `ac-${kind}-${RUN}-${n}@flexwork.test`,
    tel: `+229${RUN}${n}`,
    firstname: "Test",
    lastname: "Creation",
    country: "BJ",
    justification: "Compte créé par le test e2e",
    ...extra,
  };
};

beforeAll(async () => {
  const admin = (key: string, adminRole: "superviseur" | "moderation") =>
    prisma.user.create({
      data: { email: `ac-${key}-${RUN}@flexwork.test`, tel: `+228${RUN}${key.length}`, isAdmin: true, adminRole, kycStatus: "verifie" },
    });
  superviseurId = (await admin("sup", "superviseur")).id;
  moderationId = (await admin("modera", "moderation")).id;
});

afterAll(async () => {
  const ids = [...created, superviseurId, moderationId].filter(Boolean);
  await prisma.adminAuditLog.deleteMany({ where: { OR: [{ adminId: { in: ids } }, { targetId: { in: ids } }] } });
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
});

describe("POST /api/admin/users", () => {
  it("refuse tout autre rôle que le superviseur", async () => {
    authAs(moderationId);
    const res = await post(payload("client"));
    expect(res.status).toBe(403);
  });

  it("crée un prestataire pré-validé, journalisé, et l'invite par e-mail", async () => {
    authAs(superviseurId);
    queueMail.mockClear();
    const body = payload("artisan");
    const res = await post(body);
    expect(res.status).toBe(201);
    const { id } = await res.json();
    created.push(id);

    const user = await prisma.user.findUniqueOrThrow({ where: { id } });
    expect(user).toMatchObject({ role: "artisan", isProvider: true, kycStatus: "verifie", isAdmin: false, cgvAcceptedAt: null });

    const log = await prisma.adminAuditLog.findFirst({ where: { targetId: id, action: "user_created" } });
    expect(log?.adminId).toBe(superviseurId);
    expect(queueMail).toHaveBeenCalledWith(expect.objectContaining({ to: body.email, kind: "account_created" }));
  });

  it("crée un administrateur KYC, e-mail confirmé", async () => {
    authAs(superviseurId);
    const body = payload("admin_kyc");
    const refused = await post({ ...body, emailConfirmation: body.email.replace("ac-", "ca-") });
    expect(refused.status).toBe(400);
    expect((await refused.json()).error).toBe("email_mismatch");

    const res = await post({ ...body, emailConfirmation: body.email });
    expect(res.status).toBe(201);
    const { id } = await res.json();
    created.push(id);
    expect(await prisma.user.findUniqueOrThrow({ where: { id } })).toMatchObject({ isAdmin: true, adminRole: "kyc", role: "client" });
  });

  it("refuse de créer un superviseur", async () => {
    authAs(superviseurId);
    const res = await post(payload("admin_superviseur"));
    expect(res.status).toBe(400);
  });

  it("refuse un e-mail ou un téléphone déjà pris", async () => {
    authAs(superviseurId);
    const first = payload("client");
    const res = await post(first);
    expect(res.status).toBe(201);
    created.push((await res.json()).id);

    const sameEmail = await post({ ...payload("client"), email: first.email });
    expect(sameEmail.status).toBe(409);
    expect((await sameEmail.json()).error).toBe("email_taken");

    const sameTel = await post({ ...payload("client"), tel: first.tel });
    expect(sameTel.status).toBe(409);
    expect((await sameTel.json()).error).toBe("tel_taken");
  });
});
