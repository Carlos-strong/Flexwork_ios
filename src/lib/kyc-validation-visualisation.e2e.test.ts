/**
 * Validation KYC uniquement après visualisation des pièces (2026-12-18), par les vraies routes :
 * plus de date de naissance à saisir ; le compte devient vérifié quand chaque pièce a été
 * validée une à une ; la validation globale d'un dossier non instruit est refusée.
 */
import { describe, expect, it, beforeAll, afterAll, vi } from "vitest";

const mockAuth = vi.fn();
vi.mock("@/auth", () => ({ auth: () => mockAuth() }));

import { POST as decisionPost } from "@/app/api/admin/kyc/[userId]/decision/route";
import { POST as docDecisionPost } from "@/app/api/admin/kyc/[userId]/documents/[docId]/decision/route";
import { prisma } from "@/lib/db";

const RUN = Date.now();
const LONG = 60_000;
let adminId = "";
let userId = "";

const postReq = (body: unknown) =>
  new Request("http://localhost/api", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

beforeAll(async () => {
  const admin = await prisma.user.create({
    data: { email: `kv-admin-${RUN}@flexwork.test`, tel: `+229${RUN}91`, status: "active", isAdmin: true, adminRole: "kyc" },
  });
  adminId = admin.id;
  const user = await prisma.user.create({
    data: { email: `kv-user-${RUN}@flexwork.test`, tel: `+229${RUN}92`, status: "active", country: "BJ", kycStatus: "en_attente" },
  });
  userId = user.id;
  for (const type of ["piece_identite_recto", "piece_identite_verso", "selfie", "selfie_avec_piece"] as const) {
    await prisma.kycDocument.create({ data: { userId, type, filePath: `test/${RUN}-${type}.png` } });
  }
  mockAuth.mockResolvedValue({ user: { id: adminId, email: admin.email, name: "Admin KYC" } });
}, LONG);

afterAll(async () => {
  await prisma.notification.deleteMany({ where: { userId: { in: [adminId, userId] } } });
  await prisma.adminAuditLog.deleteMany({ where: { adminId } }).catch(() => {});
  await prisma.kycDocument.deleteMany({ where: { userId } });
  await prisma.user.deleteMany({ where: { id: { in: [userId, adminId] } } });
}, LONG);

describe("KYC : validation après visualisation, sans date de naissance", () => {
  it("valider le dossier entier sans avoir validé chaque pièce est refusé", async () => {
    const res = await decisionPost(postReq({ status: "verifie" }), { params: Promise.resolve({ userId }) });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("documents_not_reviewed");
    expect((await prisma.user.findUniqueOrThrow({ where: { id: userId } })).kycStatus).toBe("en_attente");
  }, LONG);

  it("chaque pièce validée une à une : le compte est vérifié, sans date de naissance", async () => {
    const docs = await prisma.kycDocument.findMany({ where: { userId } });
    for (const d of docs) {
      const res = await docDecisionPost(postReq({ status: "verifie" }), { params: Promise.resolve({ userId, docId: d.id }) });
      expect(res.status).toBe(200);
    }
    const u = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    expect(u.kycStatus).toBe("verifie");
    expect(u.dateNaissance).toBeNull();
  }, LONG);
});
