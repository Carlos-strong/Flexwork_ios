/**
 * Paiements simulés sur le site en ligne (2026-12-31) — src/lib/payment-simulation.ts.
 * NODE_ENV=production est posé après le chargement des modules : c'est la garde qu'on éprouve.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const mockAuth = vi.fn();
vi.mock("@/auth", () => ({ auth: () => mockAuth() }));

import { POST as operate } from "@/app/api/psp-virtual/operate/route";
import { GET as operations } from "@/app/api/psp-virtual/operations/route";
import { prisma } from "@/lib/db";
import { emitScopedRelease, escrowBalance, requestContractHold } from "@/lib/escrow";
import { PSP_VIRTUAL_NAME } from "@/lib/payment-simulation";
import { dispatchDueOperations, dispatchOperation } from "@/lib/psp/dispatch";
import { reconcileStaleOperations } from "@/lib/psp/reconcile";
import { operateVirtualPsp } from "@/lib/psp-virtual";
import { givePayoutAccount } from "@/test/payout-fixture";

const RUN = Date.now();
const users: Record<string, string> = {};
let missionId = "";
let contractId = "";

const online = (simulation: boolean) => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("NEXT_PUBLIC_PAYMENT_SIMULATION", simulation ? "true" : "false");
  vi.stubEnv("ESCROW_STUB_AUTOCONFIRM", "false");
};
const as = (key: string | null) => mockAuth.mockResolvedValue(key ? { user: { id: users[key] } } : null);
const act = async (action: string, pspReference: string) =>
  (await operate(new Request("http://localhost/api", { method: "POST", body: JSON.stringify({ action, pspReference }) }))).status;
const hold = async () => {
  const res = await requestContractHold(contractId);
  if (!res.ok) throw new Error(res.error);
  return res.operation;
};
const status = async (id: string) => (await prisma.pspEscrowOperation.findUniqueOrThrow({ where: { id } })).status;
const release = () => emitScopedRelease({ contractId, jalonId: null, currency: "XOF", plafond: 50_000, targetCumulative: 50_000 });

const purge = async () => {
  const ids = Object.values(users);
  if (!ids.length) return;
  const where = { contract: { clientId: { in: ids } } };
  await prisma.payable.deleteMany({ where });
  await prisma.pspEscrowOperation.deleteMany({ where });
  await prisma.prestationContract.deleteMany({ where: { clientId: { in: ids } } });
  await prisma.mission.deleteMany({ where: { clientId: { in: ids } } });
};

async function contractBetween(client: string, provider: string) {
  const mission = await prisma.mission.create({
    data: { clientId: users[client], titre: `Simulation ${RUN}`, description: "Paiement simulé.", domaine: "batiment", budget: 50_000, currency: "XOF", delaiJours: 5, riskLevel: "low", status: "contrat_signe" },
  });
  missionId = mission.id;
  const contract = await prisma.prestationContract.create({
    data: { missionId, clientId: users[client], providerId: users[provider], termsSnapshot: { prix: 50_000, devise: "XOF" }, currentHash: `sim-${RUN}-${client}-${provider}`, clientSignedAt: new Date(), providerSignedAt: new Date() },
  });
  contractId = contract.id;
}

beforeAll(async () => {
  const mk = async (key: string, n: number, data: object) => {
    users[key] = (await prisma.user.create({
      data: { email: `sim-${key}-${RUN}@flexwork.test`, tel: `+229${RUN}7${n}`, role: "client", status: "active", country: "BJ", kycStatus: "verifie", telVerified: true, ...data },
    })).id;
  };
  await mk("client", 1, { isDemo: true });
  await mk("pro", 2, { isDemo: true, role: "artisan" });
  await mk("autre", 3, { isDemo: true });
  await mk("reelClient", 4, {});
  await mk("reelPro", 5, { role: "artisan" });
  await mk("admin", 6, { isAdmin: true, adminRole: "superviseur" });
  await givePayoutAccount(users.pro);
});
beforeEach(async () => {
  await purge();
  await contractBetween("client", "pro");
  online(true);
});
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => {
  await purge();
  await prisma.user.deleteMany({ where: { id: { in: Object.values(users) } } });
});

describe("paiements simulés en ligne", () => {
  it("sans le réglage, rien ne change : console fermée, financement refusé", async () => {
    await prisma.featureFlag.updateMany({ where: { key: "psp_montage_valide", zone: "BJ" }, data: { enabled: false } });
    try {
      online(false);
      as("admin");
      expect((await operations(new Request("http://localhost/api"))).status).toBe(404);
      expect(await act("authorize", "hold_x")).toBe(404);
      expect(await requestContractHold(contractId)).toMatchObject({ ok: false, error: "psp_not_enabled" });
    } finally {
      await prisma.featureFlag.updateMany({ where: { key: "psp_montage_valide", zone: "BJ" }, data: { enabled: true } });
    }
  });

  it("réservés aux comptes démo : un contrat réel ou mixte ne se finance pas", async () => {
    await contractBetween("reelClient", "reelPro");
    expect(await requestContractHold(contractId)).toMatchObject({ ok: false, error: "psp_not_enabled" });
    await contractBetween("client", "reelPro");
    expect(await requestContractHold(contractId)).toMatchObject({ ok: false, error: "demo_funding_blocked" });
    expect(await prisma.pspEscrowOperation.count({ where: { contract: { clientId: { in: Object.values(users) } } } })).toBe(0);
  });

  it("seuls le client du contrat et l'administration tranchent un dépôt", async () => {
    const op = await hold();
    expect(op).toMatchObject({ status: "pending", pspName: PSP_VIRTUAL_NAME });
    for (const [who, code] of [[null, 401], ["autre", 404], ["pro", 404]] as const) {
      as(who);
      expect(await act("authorize", op.pspReference!)).toBe(code);
      expect((await operations(new Request(`http://localhost/api?ref=${op.pspReference}`))).status).toBe(code);
    }
    as("client");
    expect((await operations(new Request("http://localhost/api"))).status).toBe(403);
    expect(await act("refund", op.pspReference!)).toBe(403);
    expect(await status(op.id)).toBe("pending");

    expect(await act("fail", op.pspReference!)).toBe(200);
    const retry = await hold(); // refusé : le client peut réessayer
    expect(await act("authorize", retry.pspReference!)).toBe(200);
    expect((await escrowBalance(contractId)).held).toBe(50_000);
    as("admin");
    expect((await operations(new Request("http://localhost/api"))).status).toBe(200);
  });

  it("un versement se confirme seul ; le client ne peut pas y toucher", async () => {
    await operateVirtualPsp("authorize", (await hold()).pspReference!);
    vi.stubEnv("QUEUE_MODE", "worker");
    const res = await release();
    if (!res.ok) throw new Error(res.reason);
    as("client");
    expect(await act("fail", res.operation.pspReference!)).toBe(403);
    await dispatchDueOperations();
    expect(await status(res.operation.id)).toBe("confirmed");
    expect((await prisma.mission.findUniqueOrThrow({ where: { id: missionId } })).status).toBe("cloturee");
  });

  it("compte de versement en 9999 : le versement échoue", async () => {
    await operateVirtualPsp("authorize", (await hold()).pspReference!);
    const { number } = await prisma.payoutAccount.findUniqueOrThrow({ where: { userId: users.pro } });
    await prisma.payoutAccount.update({ where: { userId: users.pro }, data: { number: "+22901979999" } });
    try {
      const res = await release();
      if (!res.ok) throw new Error(res.reason);
      await dispatchOperation(res.operation.id);
      expect(await status(res.operation.id)).toBe("failed");
      expect((await prisma.mission.findUniqueOrThrow({ where: { id: missionId } })).status).not.toBe("cloturee");
    } finally {
      await prisma.payoutAccount.update({ where: { userId: users.pro }, data: { number } });
    }
  });

  it("dépôt sans réponse : il expire, et le client peut payer à nouveau", async () => {
    const op = await hold();
    expect(await requestContractHold(contractId)).toMatchObject({ ok: false, error: "hold_already_requested" });
    await prisma.pspEscrowOperation.update({ where: { id: op.id }, data: { dispatchedAt: new Date(Date.now() - 16 * 60_000) } });
    await reconcileStaleOperations();
    expect(await status(op.id)).toBe("failed");
    expect((await requestContractHold(contractId)).ok).toBe(true);
  });

  it("une opération réelle ne se confirme pas en simulation", async () => {
    const op = await hold();
    await prisma.pspEscrowOperation.update({ where: { id: op.id }, data: { pspName: "psp" } });
    expect(await operateVirtualPsp("authorize", op.pspReference!)).toMatchObject({ ok: false, error: "operation_not_found" });
  });

  it("simulation coupée : un contrat payé en simulation ne transmet aucun vrai versement", async () => {
    await operateVirtualPsp("authorize", (await hold()).pspReference!);
    online(false);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await release();
    if (!res.ok) throw new Error(res.reason);
    const op = await prisma.pspEscrowOperation.findUniqueOrThrow({ where: { id: res.operation.id } });
    expect(op).toMatchObject({ status: "pending", dispatchStatus: "a_envoyer" });
    expect(op.lastDispatchError).toMatch(/autre mode/);
  });
});
