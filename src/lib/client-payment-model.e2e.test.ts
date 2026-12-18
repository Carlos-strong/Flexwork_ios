/**
 * Modèle de paiement choisi par le client à la publication (2026-12-18), par les vraies routes :
 * modèle imposé au prestataire (candidature et devis), jalons définis par le client en tête du
 * devis, et refus des combinaisons incohérentes à la publication.
 */
import { describe, expect, it, beforeAll, afterAll, vi } from "vitest";

const mockAuth = vi.fn();
vi.mock("@/auth", () => ({ auth: () => mockAuth() }));

import { POST as missionPost } from "@/app/api/missions/route";
import { POST as devisPost } from "@/app/api/missions/[id]/devis/route";
import { POST as proposalPost } from "@/app/api/missions/[id]/proposals/route";
import { prisma } from "@/lib/db";

const RUN = Date.now();
const LONG = 120_000;

let clientId = "";
const presta: Record<string, string> = {};
const missionIds: string[] = [];

function authAs(userId: string) {
  mockAuth.mockResolvedValue({ user: { id: userId, email: `${userId}@flexwork.test`, name: "Testeur" } });
}
const postReq = (body: unknown = {}) =>
  new Request("http://localhost/api", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const at = (id: string) => ({ params: Promise.resolve({ id }) });

function publierRes(titre: string, body: Record<string, unknown>) {
  authAs(clientId);
  return missionPost(
    postReq({
      titre: `${titre} ${RUN}`,
      description: "Mission de test : modèle de paiement choisi par le client.",
      domaine: "batiment",
      mode: "distance",
      currency: "XOF",
      delaiJours: 20,
      status: "publiee",
      ...body,
    }),
  );
}
async function publier(titre: string, body: Record<string, unknown>) {
  const res = await publierRes(titre, body);
  if (![200, 201].includes(res.status)) throw new Error(`publication → ${res.status} ${await res.text()}`);
  const { id } = await res.json();
  missionIds.push(id);
  return id as string;
}
const ligne = (description: string, unitPrice = 50_000) => ({ description, quantity: 1, unit: "forfait", unitPrice });
const devis = (providerId: string, missionId: string, body: Record<string, unknown>) => {
  authAs(providerId);
  return devisPost(postReq({ delay: "20 jours", tvaRate: 0, laborCost: 0, ...body }), at(missionId));
};

beforeAll(async () => {
  let n = 0;
  const mk = (key: string, role: string) =>
    prisma.user.create({
      data: { email: `cpm-${key}-${RUN}@flexwork.test`, tel: `+229${RUN}${++n}8`, status: "active", country: "BJ", kycStatus: "verifie", telVerified: true, role: role as "client" },
    });
  clientId = (await mk("client", "client")).id;
  for (const key of ["fixe", "autre", "jalons", "conforme", "libre"]) presta[key] = (await mk(key, "expert_digital")).id;
}, LONG);

afterAll(async () => {
  const users = [clientId, ...Object.values(presta)];
  await prisma.missionNotification.deleteMany({ where: { missionId: { in: missionIds } } });
  await prisma.notification.deleteMany({ where: { userId: { in: users } } });
  await prisma.mission.deleteMany({ where: { id: { in: missionIds } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
}, LONG);

describe("modèle de paiement imposé par le client", () => {
  it("publication : modèle et jalons enregistrés ; combinaisons incohérentes refusées", async () => {
    const id = await publier("CPM Jalons", {
      budgetType: "QUOTE",
      imposedFinancingModeKey: "J1",
      clientJalons: [{ description: "  Fondations " }, { description: "Toiture", echeance: "S4" }],
    });
    expect(await prisma.mission.findUniqueOrThrow({ where: { id }, select: { imposedFinancingModeKey: true, clientJalons: true } })).toEqual({
      imposedFinancingModeKey: "J1",
      clientJalons: [{ description: "Fondations" }, { description: "Toiture", echeance: "S4" }],
    });

    // Jalons du client sans modèle par jalons, ou hors devis.
    expect((await publierRes("CPM KO1", { budgetType: "QUOTE", imposedFinancingModeKey: "F2", clientJalons: [{ description: "A" }] })).status).toBe(400);
    expect((await publierRes("CPM KO2", { budgetType: "FIXED", budget: 100_000, imposedFinancingModeKey: "J1", clientJalons: [{ description: "A" }] })).status).toBe(400);
    // Mode au temps : pas de modèle imposé à côté de celui dérivé du taux.
    expect((await publierRes("CPM KO3", { budgetType: "QUOTE", imposedFinancingModeKey: "S2J" })).status).toBe(400);
  }, LONG);

  it("prix fixe : le modèle imposé s'applique, un autre est refusé", async () => {
    const missionId = await publier("CPM Fixe", { budgetType: "FIXED", budget: 100_000, imposedFinancingModeKey: "J3" });
    authAs(presta.autre);
    const ko = await proposalPost(postReq({ montant: 90_000, financingModeKey: "F2" }), at(missionId));
    expect(ko.status).toBe(400);
    expect(await ko.json()).toMatchObject({ error: "payment_mode_imposed", imposed: "J3" });

    authAs(presta.fixe);
    expect((await proposalPost(postReq({ montant: 90_000 }), at(missionId))).status).toBe(200);
    const p = await prisma.missionProposal.findFirstOrThrow({ where: { missionId, providerId: presta.fixe } });
    expect((p.devisData as { financingModeKey?: string } | null)?.financingModeKey).toBe("J3");
  }, LONG);

  it("devis : jalons du client en tête obligatoires, lignes du prestataire possibles après", async () => {
    const missionId = await publier("CPM Devis", {
      budgetType: "QUOTE",
      imposedFinancingModeKey: "J1",
      clientJalons: [{ description: "Fondations" }, { description: "Toiture" }],
    });

    const mauvaisMode = await devis(presta.jalons, missionId, { lineItems: [ligne("Fondations"), ligne("Toiture")], financingModeKey: "F2" });
    expect(mauvaisMode.status).toBe(400);
    expect((await mauvaisMode.json()).error).toBe("payment_mode_imposed");

    const sansJalons = await devis(presta.jalons, missionId, { lineItems: [ligne("Toiture"), ligne("Fondations")], financingModeKey: "J1" });
    expect(sansJalons.status).toBe(400);
    expect((await sansJalons.json()).error).toBe("client_jalons_missing");

    const ok = await devis(presta.conforme, missionId, {
      lineItems: [ligne("Fondations"), ligne("Toiture"), ligne("Finitions", 20_000)],
      financingModeKey: "J1",
    });
    expect(ok.status).toBe(200);
  }, LONG);

  it("sans modèle imposé : le prestataire propose librement", async () => {
    const missionId = await publier("CPM Libre", { budgetType: "QUOTE", imposedFinancingModeKey: null, clientJalons: null });
    expect((await devis(presta.libre, missionId, { lineItems: [ligne("Pose")], financingModeKey: "F2" })).status).toBe(200);
  }, LONG);
});
