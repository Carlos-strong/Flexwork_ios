/**
 * Litige par jalon et avenant (2026-12-14).
 *
 *   - un jalon validé n'est plus contestable : le litige est refusé sur lui, accepté sur un jalon
 *     encore livré ;
 *   - le prestataire réclame un avenant sur un jalon validé ; accepté par le client, il ajoute un
 *     jalon `en_attente` à la suite du contrat ;
 *   - un avenant n'est pas proposable sur un contrat financé en une fois.
 */

import { describe, expect, it, beforeAll, afterAll, vi } from "vitest";

const mockAuth = vi.fn();
vi.mock("@/auth", () => ({ auth: () => mockAuth() }));

import { POST as mediationOpenPost } from "@/app/api/missions/[id]/mediation/route";
import { POST as avenantPost } from "@/app/api/missions/[id]/avenants/route";
import { POST as avenantRespondPost } from "@/app/api/missions/[id]/avenants/[avenantId]/respond/route";
import { prisma } from "@/lib/db";
import { randomUUID } from "crypto";

const RUN = Date.now();
let clientId: string;
let providerId: string;
const missionIds: string[] = [];

function authAs(userId: string) {
  mockAuth.mockResolvedValue({ user: { id: userId, email: `${userId}@flexwork.test`, name: "Testeur" } });
}

function postReq(body: unknown): Request {
  return new Request("http://localhost/api", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

const at = (id: string) => ({ params: Promise.resolve({ id }) });

/** Mission en cours, contrat signé, deux jalons : le premier validé et payé, le second livré. */
async function missionWithJalons(fundingGranularity: "per_jalon" | "upfront" = "per_jalon") {
  const mission = await prisma.mission.create({
    data: {
      clientId,
      titre: `E2E avenant ${randomUUID().slice(0, 8)}`,
      description: "Mission de test du litige par jalon et des avenants.",
      domaine: "developpement",
      budget: 300000,
      currency: "XOF",
      delaiJours: 30,
      status: "livrable_soumis",
    },
  });
  missionIds.push(mission.id);
  await prisma.missionProposal.create({ data: { missionId: mission.id, providerId, montant: 300000, status: "acceptee" } });
  const contract = await prisma.prestationContract.create({
    data: {
      missionId: mission.id,
      clientId,
      providerId,
      termsSnapshot: { prix: 300000 },
      currentHash: `hash_${randomUUID()}`,
      clientSignedAt: new Date(),
      providerSignedAt: new Date(),
      financingMode: "progressive",
      fundingGranularity,
    },
  });
  const validated = await prisma.jalon.create({
    data: { contractId: contract.id, ordre: 1, titre: "Gros œuvre", montant: 100000, status: "libere", clientValidatedAt: new Date() },
  });
  const delivered = await prisma.jalon.create({
    data: { contractId: contract.id, ordre: 2, titre: "Finitions", montant: 200000, status: "livrable_soumis" },
  });
  return { missionId: mission.id, contractId: contract.id, validatedId: validated.id, deliveredId: delivered.id };
}

beforeAll(async () => {
  process.env.NEXT_PUBLIC_APP_ENV = "development";
  const client = await prisma.user.create({
    data: { email: `e2e-avenant-client-${RUN}@flexwork.test`, tel: `+229${RUN}7`, role: "client", status: "active", country: "BJ", firstname: "E2E", lastname: "Client", kycStatus: "verifie", telVerified: true },
  });
  const provider = await prisma.user.create({
    data: { email: `e2e-avenant-provider-${RUN}@flexwork.test`, tel: `+229${RUN}8`, role: "expert_digital", status: "active", country: "BJ", firstname: "E2E", lastname: "Prestataire", kycStatus: "verifie", telVerified: true },
  });
  clientId = client.id;
  providerId = provider.id;
});

afterAll(async () => {
  await prisma.pspEscrowOperation.deleteMany({ where: { contract: { missionId: { in: missionIds } } } });
  await prisma.mediation.deleteMany({ where: { contract: { missionId: { in: missionIds } } } });
  await prisma.avenant.deleteMany({ where: { contract: { missionId: { in: missionIds } } } });
  await prisma.contractAuditEntry.deleteMany({ where: { contract: { missionId: { in: missionIds } } } });
  await prisma.jalon.deleteMany({ where: { contract: { missionId: { in: missionIds } } } });
  await prisma.prestationContract.deleteMany({ where: { missionId: { in: missionIds } } });
  await prisma.missionProposal.deleteMany({ where: { missionId: { in: missionIds } } });
  await prisma.mission.deleteMany({ where: { id: { in: missionIds } } });
  await prisma.user.deleteMany({ where: { id: { in: [clientId, providerId] } } });
});

describe("litige par jalon — un jalon validé n'est plus contestable", () => {
  it("exige le jalon visé, refuse un jalon validé, accepte un jalon livré", async () => {
    const { missionId, deliveredId, validatedId } = await missionWithJalons();
    authAs(clientId);

    const sansJalon = await mediationOpenPost(postReq({ reason: "Finitions non conformes" }), at(missionId));
    expect(sansJalon.status).toBe(400);
    expect((await sansJalon.json()).error).toBe("jalon_required");

    const surValide = await mediationOpenPost(postReq({ reason: "Je conteste le gros œuvre", jalonId: validatedId }), at(missionId));
    expect(surValide.status).toBe(409);
    expect((await surValide.json()).error).toBe("jalon_validated");

    const surLivre = await mediationOpenPost(postReq({ reason: "Finitions non conformes", jalonId: deliveredId }), at(missionId));
    expect(surLivre.status).toBe(200);
    const mediation = await surLivre.json();
    expect(mediation.jalonId).toBe(deliveredId);
    expect(mediation.reason).toContain("Jalon 2");
  });
});

describe("avenant — réclamé par le prestataire sur un jalon validé", () => {
  it("accepté par le client, il ajoute un jalon en attente de financement", async () => {
    const { missionId, contractId, validatedId, deliveredId } = await missionWithJalons();
    const body = {
      sourceJalonId: validatedId,
      titre: "Reprise de l'enduit",
      description: "Le client demande une seconde reprise de l'enduit, hors périmètre du jalon validé.",
      montant: 40000,
      delaiJours: 5,
    };

    // Le client ne propose pas d'avenant : il demande des corrections à l'amiable.
    authAs(clientId);
    expect((await avenantPost(postReq(body), at(missionId))).status).toBe(403);

    // Un avenant ne se rattache pas à un jalon encore en revue.
    authAs(providerId);
    const surLivre = await avenantPost(postReq({ ...body, sourceJalonId: deliveredId }), at(missionId));
    expect(surLivre.status).toBe(409);
    expect((await surLivre.json()).error).toBe("jalon_not_validated");

    const proposed = await avenantPost(postReq(body), at(missionId));
    expect(proposed.status).toBe(200);
    const avenant = await proposed.json();
    expect(avenant).toMatchObject({ numero: 1, status: "propose", montant: 40000 });

    // Une seule proposition en attente à la fois.
    expect((await avenantPost(postReq(body), at(missionId))).status).toBe(409);

    // Seul le client répond.
    const respondAt = { params: Promise.resolve({ id: missionId, avenantId: avenant.id }) };
    expect((await avenantRespondPost(postReq({ accept: true }), respondAt)).status).toBe(403);

    authAs(clientId);
    const accepted = await avenantRespondPost(postReq({ accept: true }), respondAt);
    expect(accepted.status).toBe(200);
    const { jalonId } = await accepted.json();
    const added = await prisma.jalon.findUniqueOrThrow({ where: { id: jalonId } });
    expect(added).toMatchObject({ contractId, ordre: 3, montant: 40000, status: "en_attente", titre: "Avenant n°1 — Reprise de l'enduit" });
    expect((await prisma.avenant.findUniqueOrThrow({ where: { id: avenant.id } })).createdJalonId).toBe(jalonId);
    expect(await prisma.contractAuditEntry.count({ where: { contractId, event: "avenant_accepte" } })).toBe(1);

    // Réponse rejouée : sans effet.
    expect((await avenantRespondPost(postReq({ accept: true }), respondAt)).status).toBe(409);
    expect(await prisma.jalon.count({ where: { contractId } })).toBe(3);
  });

  it("refusé par le client, le contrat ne bouge pas", async () => {
    const { missionId, contractId, validatedId } = await missionWithJalons();
    authAs(providerId);
    const avenant = await (
      await avenantPost(
        postReq({ sourceJalonId: validatedId, titre: "Peinture du portail", description: "Travail supplémentaire demandé après la validation du jalon.", montant: 15000 }),
        at(missionId)
      )
    ).json();
    authAs(clientId);
    const res = await avenantRespondPost(postReq({ accept: false, note: "Inclus au devis initial." }), { params: Promise.resolve({ id: missionId, avenantId: avenant.id }) });
    expect(res.status).toBe(200);
    expect(await prisma.avenant.findUniqueOrThrow({ where: { id: avenant.id } })).toMatchObject({ status: "refuse", responseNote: "Inclus au devis initial.", createdJalonId: null });
    expect(await prisma.jalon.count({ where: { contractId } })).toBe(2);
  });

  it("n'est pas proposable sur un contrat financé en une fois", async () => {
    const { missionId, validatedId } = await missionWithJalons("upfront");
    authAs(providerId);
    const res = await avenantPost(
      postReq({ sourceJalonId: validatedId, titre: "Reprise", description: "Travail supplémentaire demandé après la validation du jalon.", montant: 10000 }),
      at(missionId)
    );
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("contract_upfront");
  });
});
