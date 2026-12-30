/** Démarrage de la mission et sort d'une mission remboursée (2026-12-29), sur la vraie base. */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "crypto";

const mockAuth = vi.fn();
vi.mock("@/auth", () => ({ auth: () => mockAuth() }));

import { POST as declareProgress } from "@/app/api/missions/[id]/declare-progress/route";
import { POST as uploadProof } from "@/app/api/missions/[id]/deliverable/route";
import { prisma } from "@/lib/db";
import { EXCLUSIVITY_RELEASING_MISSION_STATUSES } from "@/lib/devis";
import { generateContract } from "@/lib/generate-contract";
import { markMissionStarted } from "@/lib/mission-start";
import { PLACE_TAKING_ENGAGEMENT } from "@/lib/mission-expiry";

const RUN = Date.now();
let clientId: string;
let providerId: string;
const ids: string[] = [];

const mk = async (data: object = {}) => {
  const m = await prisma.mission.create({
    data: { clientId, titre: `E2E démarrage ${randomUUID().slice(0, 8)}`, description: "Mission de test.", domaine: "developpement", budget: 60000, currency: "XOF", delaiJours: 10, status: "fonds_sous_sequestre", ...data },
  });
  ids.push(m.id);
  return m.id;
};
const contractFor = (missionId: string) =>
  prisma.prestationContract.create({
    data: { missionId, clientId, providerId, termsSnapshot: { prix: 60000 }, currentHash: `hash_${randomUUID()}`, clientSignedAt: new Date(), providerSignedAt: new Date() },
  });
const statusOf = async (id: string) => (await prisma.mission.findUniqueOrThrow({ where: { id } })).status;
const progress = (id: string, value: number) =>
  declareProgress(new Request("http://localhost/api", { method: "POST", body: JSON.stringify({ progress: value }) }), { params: Promise.resolve({ id }) });

beforeAll(async () => {
  const user = (n: number, role: "client" | "expert_digital") =>
    prisma.user.create({ data: { email: `e2e-start-${n}-${RUN}@flexwork.test`, tel: `+229${RUN}${n}`, role, status: "active", country: "BJ", firstname: "E2E", lastname: `U${n}`, kycStatus: "verifie", telVerified: true } });
  clientId = (await user(1, "client")).id;
  providerId = (await user(2, "expert_digital")).id;
  mockAuth.mockResolvedValue({ user: { id: providerId } });
});

afterAll(async () => {
  await prisma.prestationContract.deleteMany({ where: { missionId: { in: ids } } });
  await prisma.mission.deleteMany({ where: { id: { in: ids } } });
  await prisma.user.deleteMany({ where: { id: { in: [clientId, providerId] } } });
});

describe("démarrage de la mission sans pointage", () => {
  it("0 % déclaré ne démarre rien ; un avancement réel démarre la mission", async () => {
    const id = await mk();
    await contractFor(id);
    expect((await progress(id, 0)).status).toBe(200);
    expect(await statusOf(id)).toBe("fonds_sous_sequestre");
    expect((await progress(id, 10)).status).toBe(200);
    expect(await statusOf(id)).toBe("en_cours");
  });

  it("une preuve déposée démarre la mission", async () => {
    const id = await mk();
    await contractFor(id);
    const form = new FormData();
    form.set("category", "other");
    form.set("note", "Arrivé sur le chantier.");
    const res = await uploadProof(new Request("http://localhost/api", { method: "POST", body: form }), { params: Promise.resolve({ id }) });
    expect(res.status).toBe(200);
    expect(await statusOf(id)).toBe("en_cours");
  });

  it("ne démarre pas une mission non financée et ne recule aucun statut", async () => {
    for (const status of ["contrat_signe", "livrable_soumis", "mediation_ouverte", "cloturee"] as const) {
      const id = await mk({ status });
      await markMissionStarted(id);
      expect(await statusOf(id)).toBe(status);
    }
  });
});

describe("mission remboursée", () => {
  it("libère le prestataire de son exclusivité", () => {
    expect(EXCLUSIVITY_RELEASING_MISSION_STATUSES).toContain("remboursee");
  });

  it("libère sa place sur l'annonce", async () => {
    const annonceId = await mk({ status: "annonce_close" });
    await mk({ parentMissionId: annonceId, status: "remboursee" });
    const where = { parentMissionId: annonceId, ...PLACE_TAKING_ENGAGEMENT };
    expect(await prisma.mission.count({ where })).toBe(0);
    await mk({ parentMissionId: annonceId, status: "en_cours" });
    expect(await prisma.mission.count({ where })).toBe(1);
  });
});

describe("date de début du contrat généré", () => {
  it("reprend la date publiée par le client et en déduit l'échéance", async () => {
    const start = new Date(new Date(Date.now() + 21 * 86400000).toISOString().slice(0, 10));
    const id = await mk({ status: "proposition_acceptee", dateDebut: start });
    await prisma.missionProposal.create({ data: { missionId: id, providerId, montant: 60000, status: "acceptee" } });
    const res = await generateContract(id, clientId, null);
    expect(res.ok).toBe(true);
    const terms = (await prisma.prestationContract.findUniqueOrThrow({ where: { missionId: id } })).termsSnapshot as { dateDebut: string; clauseDuree: string };
    expect(terms.dateDebut).toBe(start.toISOString());
    expect(terms.clauseDuree).toContain(start.toLocaleDateString("fr-FR"));
    expect(terms.clauseDuree).toContain(new Date(start.getTime() + 10 * 86400000).toLocaleDateString("fr-FR"));
  });
});
