/**
 * POST /api/missions/[id]/contract/checkin/events — pas de pointage avant les fonds (2026-11-27).
 *
 * Consigne « garantie de signature et de financement », étape 1 : la route ne contrôlait que
 * l'activation de l'outil par les deux parties ; un pointage était donc possible à
 * `contrat_genere` ou `contrat_signe`, avant tout séquestre. Il est désormais refusé tant que la
 * mission n'est pas à `fonds_sous_sequestre` (ou postérieure).
 */
import { describe, expect, it, beforeAll, afterAll, vi } from "vitest";
import type { MissionStatus } from "@prisma/client";

const mockAuth = vi.fn();
vi.mock("@/auth", () => ({ auth: () => mockAuth() }));

import { POST as checkinPost } from "@/app/api/missions/[id]/contract/checkin/events/route";
import { canCheckInAtStatus } from "@/lib/checkin-tool";
import { prisma } from "@/lib/db";

const RUN = Date.now();
const LONG = 120_000;
const ids = { client: "", provider: "" };
const missionIds: string[] = [];

const authAs = (userId: string) =>
  mockAuth.mockResolvedValue({ user: { id: userId, email: `${userId}@flexwork.test`, name: "Testeur" } });
const postReq = (body: unknown) =>
  new Request("http://localhost/api", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const at = (id: string) => ({ params: Promise.resolve({ id }) });

/** Mission + contrat avec l'outil de pointage activé par les deux parties, au statut donné. */
async function missionAuStatut(status: MissionStatus) {
  const mission = await prisma.mission.create({
    data: {
      titre: `Pointage ${status} ${RUN}`,
      description: "Mission de test — pointage avant les fonds.",
      domaine: "batiment",
      mode: "presentiel",
      currency: "XOF",
      budget: 50_000,
      budgetType: "FIXED",
      delaiJours: 10,
      status,
      clientId: ids.client,
    },
  });
  missionIds.push(mission.id);
  await prisma.prestationContract.create({
    data: {
      missionId: mission.id,
      clientId: ids.client,
      providerId: ids.provider,
      termsSnapshot: {},
      currentHash: `checkin-${status}-${RUN}`,
      clientOptedInCheckIn: true,
      providerOptedInCheckIn: true,
    },
  });
  return mission.id;
}

beforeAll(async () => {
  let n = 0;
  const mk = (key: string, role: string) =>
    prisma.user.create({
      data: { email: `ck-${key}-${RUN}@flexwork.test`, tel: `+229${RUN}${++n}7`, status: "active", country: "BJ", kycStatus: "verifie", telVerified: true, role: role as "client" },
    });
  ids.client = (await mk("client", "client")).id;
  ids.provider = (await mk("presta", "expert_digital")).id;
}, LONG);

afterAll(async () => {
  await prisma.mission.deleteMany({ where: { id: { in: missionIds } } });
  await prisma.user.deleteMany({ where: { id: { in: [ids.client, ids.provider] } } });
}, LONG);

describe("pointage — fonds sous séquestre exigés", () => {
  for (const status of ["contrat_genere", "contrat_signe"] as const) {
    it(`refusé à ${status} : 409 funds_not_secured, aucun pointage enregistré`, async () => {
      const missionId = await missionAuStatut(status);
      authAs(ids.provider);
      const res = await checkinPost(postReq({ type: "arrivee" }), at(missionId));
      expect(res.status).toBe(409);
      const body = await res.json();
      expect(body.error).toBe("funds_not_secured");
      expect(body.message).toMatch(/séquestre/);
      const contract = await prisma.prestationContract.findUniqueOrThrow({ where: { missionId } });
      expect(await prisma.checkInEvent.count({ where: { contractId: contract.id } })).toBe(0);
      expect((await prisma.mission.findUniqueOrThrow({ where: { id: missionId } })).status).toBe(status);
    }, LONG);
  }

  it("accepté à fonds_sous_sequestre : pointage enregistré, la mission passe à en_cours", async () => {
    const missionId = await missionAuStatut("fonds_sous_sequestre");
    authAs(ids.provider);
    const res = await checkinPost(postReq({ type: "arrivee" }), at(missionId));
    expect(res.status).toBe(200);
    const contract = await prisma.prestationContract.findUniqueOrThrow({ where: { missionId } });
    expect(await prisma.checkInEvent.count({ where: { contractId: contract.id } })).toBe(1);
    expect((await prisma.mission.findUniqueOrThrow({ where: { id: missionId } })).status).toBe("en_cours");
  }, LONG);

  it("règle : autorisé après les fonds, refusé avant et après remboursement", () => {
    for (const s of ["fonds_sous_sequestre", "en_cours", "livrable_soumis", "mediation_ouverte", "validee", "cloturee"]) {
      expect(canCheckInAtStatus(s)).toBe(true);
    }
    for (const s of ["brouillon", "publiee", "annonce_close", "proposition_acceptee", "contrat_genere", "contrat_signe", "annulee", "remboursee"]) {
      expect(canCheckInAtStatus(s)).toBe(false);
    }
  });
});
