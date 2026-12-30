/**
 * Contrat financé jalon par jalon : le client peut payer d'un coup tous les jalons restants
 * (2026-12-30) — requestContractHold({ allJalons }), src/lib/escrow.ts. Jamais deux débits pour le
 * même jalon, et chaque jalon reste versé à sa propre validation.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const mockAuth = vi.fn();
vi.mock("@/auth", () => ({ auth: () => mockAuth() }));

import { POST as jalonHoldPost } from "@/app/api/missions/[id]/jalons/[jalonId]/hold/route";
import { POST as contractHoldPost } from "@/app/api/missions/[id]/escrow/hold/route";
import { prisma } from "@/lib/db";
import { emitScopedRelease, escrowBalance, HOLD_ALL_PREFIX, requestContractHold } from "@/lib/escrow";
import { operateVirtualPsp } from "@/lib/psp-virtual";
import { givePayoutAccount } from "@/test/payout-fixture";

const RUN = Date.now();
let clientId = "";
let providerId = "";
let missionId = "";
let contractId = "";
let jalonIds: string[] = [];

const holds = () => prisma.pspEscrowOperation.findMany({ where: { contractId, instructionType: "hold" } });
const statuses = async () => (await prisma.jalon.findMany({ where: { contractId }, orderBy: { ordre: "asc" } })).map((j) => j.status);
const payJalon = (i: number) =>
  jalonHoldPost(new Request("http://localhost/api", { method: "POST" }), { params: Promise.resolve({ id: missionId, jalonId: jalonIds[i] }) });

beforeAll(async () => {
  process.env.NEXT_PUBLIC_APP_ENV = "development";
  delete process.env.ESCROW_STUB_AUTOCONFIRM;
  const mk = (key: string, n: number, role: "client" | "artisan") =>
    prisma.user.create({
      data: { email: `holdall-${key}-${RUN}@flexwork.test`, tel: `+229${RUN}8${n}`, role, status: "active", country: "BJ", kycStatus: "verifie", telVerified: true },
    });
  clientId = (await mk("client", 1, "client")).id;
  providerId = (await mk("pro", 2, "artisan")).id;
  await givePayoutAccount(providerId);
  await prisma.featureFlag.upsert({
    where: { key_zone: { key: "psp_montage_valide", zone: "BJ" } },
    update: { enabled: true },
    create: { key: "psp_montage_valide", zone: "BJ", enabled: true },
  });
  mockAuth.mockResolvedValue({ user: { id: clientId } });
});

const purge = async () => {
  if (!clientId) return;
  const where = { contract: { clientId } };
  await prisma.payable.deleteMany({ where });
  await prisma.pspEscrowOperation.deleteMany({ where });
  await prisma.jalon.deleteMany({ where });
  await prisma.prestationContract.deleteMany({ where: { clientId } });
  await prisma.mission.deleteMany({ where: { clientId } });
};

beforeEach(async () => {
  await purge();
  const mission = await prisma.mission.create({
    data: { clientId, titre: `Trois jalons ${RUN}`, description: "Paiement groupé.", domaine: "batiment", budget: 60_000, currency: "XOF", delaiJours: 5, riskLevel: "low", status: "contrat_signe" },
  });
  missionId = mission.id;
  const contract = await prisma.prestationContract.create({
    data: {
      missionId, clientId, providerId, termsSnapshot: { prix: 60_000, devise: "XOF" }, currentHash: `holdall-${RUN}`,
      clientSignedAt: new Date(), providerSignedAt: new Date(), fundingGranularity: "per_jalon",
      jalons: { create: [10_000, 20_000, 30_000].map((montant, i) => ({ ordre: i + 1, titre: `J${i + 1}`, montant })) },
    },
    include: { jalons: { orderBy: { ordre: "asc" } } },
  });
  contractId = contract.id;
  jalonIds = contract.jalons.map((j) => j.id);
});

afterAll(async () => {
  await purge();
  await prisma.user.deleteMany({ where: { id: { in: [clientId, providerId].filter(Boolean) } } });
});

describe("payer tous les jalons en une fois", () => {
  it("un seul paiement ouvre tous les jalons, chacun versé à sa validation", async () => {
    const res = await contractHoldPost(
      new Request("http://localhost/api", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ scope: "all_jalons" }) }),
      { params: Promise.resolve({ id: missionId }) }
    );
    expect(res.status, JSON.stringify(await res.clone().json())).toBe(200);
    const [op, ...others] = await holds();
    expect(others).toHaveLength(0);
    expect(op).toMatchObject({ amount: 60_000, jalonId: null, status: "pending" });
    expect(await statuses()).toEqual(["en_attente", "en_attente", "en_attente"]);

    expect((await operateVirtualPsp("authorize", op.pspReference!)).ok).toBe(true);
    expect(await statuses()).toEqual(Array(3).fill("fonds_sous_sequestre"));

    const release = await emitScopedRelease({ contractId, jalonId: jalonIds[1], currency: "XOF", plafond: 20_000, targetCumulative: 20_000 });
    expect(release).toMatchObject({ ok: true, operation: { amount: 20_000 } });
    expect((await escrowBalance(contractId)).held).toBe(40_000);
    expect(await requestContractHold(contractId, { allJalons: true })).toMatchObject({ ok: false, error: "nothing_to_fund" });
  });

  it("après un premier jalon payé seul, seul le reste est débité", async () => {
    expect((await payJalon(0)).status).toBe(200);
    // Paiement du jalon encore en vol : on attend son dénouement.
    expect(await requestContractHold(contractId, { allJalons: true })).toMatchObject({ ok: false, error: "hold_already_requested" });
    await operateVirtualPsp("authorize", (await holds())[0].pspReference!);
    expect(await requestContractHold(contractId, { allJalons: true })).toMatchObject({ ok: true, operation: { amount: 50_000 } });
  });

  it("paiement groupé en vol : un jalon seul est refusé ; refusé par l'opérateur, tout redevient payable", async () => {
    const all = await requestContractHold(contractId, { allJalons: true });
    if (!all.ok) throw new Error(all.error);
    expect((await payJalon(0)).status).toBe(409);
    await prisma.pspEscrowOperation.update({ where: { id: all.operation.id }, data: { status: "failed" } });
    expect((await payJalon(0)).status).toBe(200);
  });

  it("demandes simultanées : un seul débit", async () => {
    const results = await Promise.all([
      requestContractHold(contractId, { allJalons: true }),
      requestContractHold(contractId, { allJalons: true }),
      payJalon(2).then((r) => ({ ok: r.status === 200 })),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(await holds()).toHaveLength(1);
  });

  it("jalons à financer dans l'ordre, ou demande sans le choix explicite : refus", async () => {
    expect(await requestContractHold(contractId)).toMatchObject({ ok: false, error: "use_jalon_hold" });
    await prisma.prestationContract.update({ where: { id: contractId }, data: { jalonsSequential: true } });
    expect(await requestContractHold(contractId, { allJalons: true })).toMatchObject({ ok: false, error: "use_jalon_hold" });
  });

  it("un jalon ajouté après le paiement n'est pas ouvert ; une recharge n'ouvre rien", async () => {
    const all = await requestContractHold(contractId, { allJalons: true });
    if (!all.ok) throw new Error(all.error);
    expect(all.operation.pspReference).toMatch(new RegExp(`^${HOLD_ALL_PREFIX}`));
    await prisma.jalon.create({ data: { contractId, ordre: 4, titre: "Avenant", montant: 5_000, createdAt: new Date(Date.now() + 1000) } });
    await operateVirtualPsp("authorize", all.operation.pspReference!);
    expect(await statuses()).toEqual([...Array(3).fill("fonds_sous_sequestre"), "en_attente"]);

    const recharge = await prisma.pspEscrowOperation.create({
      data: { contractId, pspName: all.operation.pspName, pspReference: `hold_recharge_${RUN}`, amount: 1_000, currency: "XOF", instructionType: "hold" },
    });
    await operateVirtualPsp("authorize", recharge.pspReference!);
    expect((await statuses())[3]).toBe("en_attente");
  });
});
