/**
 * Gestion des comptes par le superviseur (2026-12-15) : PATCH / DELETE /api/admin/users/[id]/account
 * et suspension partagée (POST /api/admin/users/[id]/status).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const mockAuth = vi.fn();
vi.mock("@/auth", () => ({ auth: () => mockAuth() }));

import { DELETE, PATCH } from "@/app/api/admin/users/[id]/account/route";
import { POST as statusPost } from "@/app/api/admin/users/[id]/status/route";
import { prisma } from "@/lib/db";

const RUN = Date.now();
let n = 0;
const ids: string[] = [];
let superviseur = "";
let autreSuperviseur = "";
let moderation = "";

const authAs = (id: string) => mockAuth.mockResolvedValue({ user: { id } });
const req = (method: string, body: unknown) =>
  new Request("http://localhost/api", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const at = (id: string) => ({ params: Promise.resolve({ id }) });

async function mk(data: Record<string, unknown> = {}) {
  n += 1;
  const u = await prisma.user.create({
    data: { email: `am-${RUN}-${n}@flexwork.test`, tel: `+229${RUN}${n}`, firstname: "T", lastname: "U", country: "BJ", ...data },
  });
  ids.push(u.id);
  return u;
}
const edit = (u: { email: string; tel: string }, extra: Record<string, unknown>) => ({
  kind: "client",
  email: u.email,
  tel: u.tel,
  firstname: "Nouveau",
  lastname: "Nom",
  country: "BJ",
  justification: "Correction de test e2e",
  ...extra,
});

beforeAll(async () => {
  superviseur = (await mk({ isAdmin: true, adminRole: "superviseur" })).id;
  autreSuperviseur = (await mk({ isAdmin: true, adminRole: "superviseur" })).id;
  moderation = (await mk({ isAdmin: true, adminRole: "moderation" })).id;
});

afterAll(async () => {
  await prisma.adminAuditLog.deleteMany({ where: { OR: [{ adminId: { in: ids } }, { targetId: { in: ids } }] } });
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
});

describe("PATCH /api/admin/users/[id]/account", () => {
  it("réservé au superviseur", async () => {
    const u = await mk();
    authAs(moderation);
    expect((await PATCH(req("PATCH", edit(u, {})), at(u.id))).status).toBe(403);
  });

  it("change l'identité et le type, et journalise", async () => {
    const u = await mk();
    authAs(superviseur);
    const res = await PATCH(req("PATCH", edit(u, { kind: "artisan" })), at(u.id));
    expect(res.status).toBe(200);
    expect(await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).toMatchObject({
      firstname: "Nouveau",
      role: "artisan",
      isProvider: true,
    });
    const log = await prisma.adminAuditLog.findFirst({ where: { targetId: u.id, action: "user_updated" } });
    expect(log?.justification).toContain("Artisan");
  });

  it("exige la confirmation quand l'e-mail d'un admin change", async () => {
    const admin = await mk({ isAdmin: true, adminRole: "kyc" });
    authAs(superviseur);
    const email = `am-${RUN}-new@flexwork.test`;
    const refused = await PATCH(req("PATCH", edit(admin, { kind: "admin_kyc", email })), at(admin.id));
    expect((await refused.json()).error).toBe("email_mismatch");
    const ok = await PATCH(req("PATCH", edit(admin, { kind: "admin_kyc", email, emailConfirmation: email })), at(admin.id));
    expect(ok.status).toBe(200);
  });

  it("ne vise ni un superviseur ni soi-même, et ne crée aucun superviseur", async () => {
    authAs(superviseur);
    const other = await prisma.user.findUniqueOrThrow({ where: { id: autreSuperviseur } });
    expect((await (await PATCH(req("PATCH", edit(other, {})), at(other.id))).json()).error).toBe("cannot_target_superviseur");
    const self = await prisma.user.findUniqueOrThrow({ where: { id: superviseur } });
    expect((await (await PATCH(req("PATCH", edit(self, {})), at(self.id))).json()).error).toBe("cannot_target_self");
    const u = await mk();
    expect((await PATCH(req("PATCH", edit(u, { kind: "admin_superviseur" })), at(u.id))).status).toBe(400);
  });
});

describe("DELETE /api/admin/users/[id]/account", () => {
  it("supprime un compte sans historique, adresse retapée", async () => {
    const u = await mk();
    authAs(superviseur);
    const wrong = await DELETE(req("DELETE", { emailConfirmation: "x@y.z", justification: "Doublon créé par erreur" }), at(u.id));
    expect((await wrong.json()).error).toBe("email_mismatch");
    const res = await DELETE(req("DELETE", { emailConfirmation: u.email, justification: "Doublon créé par erreur" }), at(u.id));
    expect(res.status).toBe(200);
    expect(await prisma.user.findUnique({ where: { id: u.id } })).toBeNull();
    expect(await prisma.adminAuditLog.findFirst({ where: { targetId: u.id, action: "user_deleted" } })).not.toBeNull();
  });

  it("refuse un compte qui a un historique et dit lequel", async () => {
    const admin = await mk({ isAdmin: true, adminRole: "kyc" });
    await prisma.adminAuditLog.create({
      data: { adminId: admin.id, action: "test", targetType: "User", targetId: admin.id, justification: "historique de test" },
    });
    authAs(superviseur);
    const res = await DELETE(req("DELETE", { emailConfirmation: admin.email, justification: "Essai de suppression" }), at(admin.id));
    expect(res.status).toBe(409);
    expect((await res.json()).history).toEqual(["1 actions d'administration"]);
  });
});

describe("POST /api/admin/users/[id]/status — suspension partagée", () => {
  const body = { status: "suspended", justification: "Suspension de test e2e" };

  it("le superviseur suspend un admin non superviseur, pas un superviseur", async () => {
    const admin = await mk({ isAdmin: true, adminRole: "mediation" });
    authAs(superviseur);
    expect((await statusPost(req("POST", body), at(admin.id))).status).toBe(200);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: admin.id } })).status).toBe("suspended");
    expect((await (await statusPost(req("POST", body), at(autreSuperviseur))).json()).error).toBe("cannot_target_superviseur");
  });

  it("la Modération suspend un utilisateur mais aucun admin", async () => {
    const u = await mk();
    const admin = await mk({ isAdmin: true, adminRole: "kyc" });
    authAs(moderation);
    expect((await statusPost(req("POST", body), at(u.id))).status).toBe(200);
    expect((await (await statusPost(req("POST", body), at(admin.id))).json()).error).toBe("cannot_target_admin");
  });
});
