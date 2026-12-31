/**
 * Numéro vérifié exigé pour financer le séquestre (2026-12-11).
 *
 * `fundingBlockFor` (src/lib/kyc-policy.ts) refuse tant que l'identité OU le numéro du compte
 * n'est pas vérifié — l'identité d'abord. Le numéro se vérifie par code SMS :
 * POST /api/profile/phone-verification puis POST …/confirm. Le code SMS est stubbé en
 * développement (journalisé) : on le relit dans le journal, comme le ferait un développeur.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const mockAuth = vi.fn();
vi.mock("@/auth", () => ({ auth: () => mockAuth() }));

import { GET as statusGet, POST as requestPost } from "@/app/api/profile/phone-verification/route";
import { POST as confirmPost } from "@/app/api/profile/phone-verification/confirm/route";
import { prisma } from "@/lib/db";
import { fundingBlockFor } from "@/lib/kyc-policy";

const RUN = Date.now();
const LONG = 30_000;
const ids = { verified: "", pendingKyc: "" };
const tel = `+229${RUN}7`;

const req = (body?: unknown) =>
  new Request("http://localhost/api", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-forwarded-for": `10.9.${RUN % 250}.1` },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
const as = (id: string) => mockAuth.mockResolvedValue({ user: { id } });

beforeAll(async () => {
  const mk = (key: string, kycStatus: "verifie" | "en_attente", phone: string) =>
    prisma.user.create({
      data: { email: `telv-${key}-${RUN}@flexwork.test`, tel: phone, status: "active", country: "BJ", role: "client", kycStatus },
    });
  ids.verified = (await mk("ok", "verifie", tel)).id;
  ids.pendingKyc = (await mk("kyc", "en_attente", `+229${RUN}8`)).id;
}, LONG);

afterAll(async () => {
  const userIds = Object.values(ids).filter(Boolean);
  await prisma.otpCode.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.otpRequestAttempt.deleteMany({ where: { identifier: { in: [tel, `+229${RUN}8`] } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
});

describe("financement : identité puis numéro vérifiés", () => {
  it("l'identité non vérifiée passe avant le numéro", async () => {
    expect((await fundingBlockFor(ids.pendingKyc))?.error).toBe("kyc_not_verified");
  });

  it("identité vérifiée, numéro non vérifié → phone_not_verified", async () => {
    expect((await fundingBlockFor(ids.verified))?.error).toBe("phone_not_verified");
  });

  it("GET renvoie le numéro du compte et son état", async () => {
    as(ids.verified);
    const res = await statusGet();
    expect(await res.json()).toEqual({ tel, telVerified: false, kycStatus: "verifie", isDemo: false });
  });

  it("code SMS : un code faux est refusé, le bon vérifie le numéro et lève le blocage", async () => {
    as(ids.verified);
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const sent = await requestPost(req());
    expect(sent.status).toBe(200);
    const line = log.mock.calls.map((c) => String(c[0])).find((l) => l.includes(`identifier=${tel}`));
    log.mockRestore();
    const code = /code=(\d{6})/.exec(line ?? "")?.[1];
    expect(code, "code SMS journalisé").toBeTruthy();

    const otp = await prisma.otpCode.findFirst({ where: { userId: ids.verified }, orderBy: { createdAt: "desc" } });
    expect(otp).toMatchObject({ purpose: "tel_verification", channel: "sms", identifier: tel });

    const wrong = code === "000000" ? "111111" : "000000";
    const bad = await confirmPost(req({ code: wrong }));
    expect(bad.status).toBe(400);
    expect((await bad.json()).error).toBe("invalid_code");

    const ok = await confirmPost(req({ code }));
    expect(ok.status).toBe(200);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: ids.verified } })).telVerified).toBe(true);
    expect(await fundingBlockFor(ids.verified)).toBeNull();
  }, LONG);

  it("un numéro déjà vérifié n'envoie plus de SMS", async () => {
    as(ids.verified);
    const res = await requestPost(req());
    expect(await res.json()).toEqual({ ok: true, alreadyVerified: true });
  });

  it("sans session → 401", async () => {
    mockAuth.mockResolvedValue(null);
    expect((await statusGet()).status).toBe(401);
    expect((await requestPost(req())).status).toBe(401);
    expect((await confirmPost(req({ code: "123456" }))).status).toBe(401);
  });
});
