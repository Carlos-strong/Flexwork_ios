/** Signalement de non-démarrage (2026-12-29) : vraies routes, vraie base, PSP simulée. */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "crypto";

const mockAuth = vi.fn();
vi.mock("@/auth", () => ({ auth: () => mockAuth() }));

import { POST as nonStartPost } from "@/app/api/missions/[id]/non-start/route";
import { GET as startGet } from "@/app/api/missions/[id]/start/route";
import { POST as decidePost } from "@/app/api/admin/mediations/[id]/non-start/route";
import { GET as alertsGet } from "@/app/api/admin/start-alerts/route";
import { POST as respondPost } from "@/app/api/admin/mediations/[id]/respond/route";
import { GET as fileGet } from "@/app/api/files/[token]/route";
import { prisma } from "@/lib/db";
import { escrowBalance } from "@/lib/escrow";
import { flagExpiredReports } from "@/lib/non-start";
import { NON_START_CLAUSE } from "@/lib/non-start-rules";
import { releaseReserves } from "@/lib/scheduled-tasks";

const RUN = Date.now();
const HOUR = 3_600_000;
const missions: string[] = [];
let client: string, admin: string, supervisor: string, pro: string, spare: string;

const as = (id: string) => mockAuth.mockResolvedValue({ user: { id, email: `${id}@flexwork.test`, name: "T" } });
const req = (body: unknown = {}) => new Request("http://localhost/api", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const at = (id: string) => ({ params: Promise.resolve({ id }) });
const TEXT = "Personne ne s'est présenté sur le chantier ce matin.";
const act = async (userId: string, missionId: string, body: object) => {
  as(userId);
  return (await nonStartPost(req(body), at(missionId))).status;
};
const report = (id: string) => act(client, id, { action: "signaler", message: TEXT });
const answer = (id: string, response: string, extra: object = {}) => act(pro, id, { action: "repondre", response, message: TEXT, ...extra });
const decide = async (mediationId: string, established: boolean, by = admin) => {
  as(by);
  return decidePost(req({ established, reason: "Aucune réponse aux relances du support." }), at(mediationId));
};
const mission = (id: string) => prisma.mission.findUniqueOrThrow({ where: { id } });
const notes = async (userId: string, type: string, missionId?: string) => prisma.notification.count({ where: { userId, type, ...(missionId ? { missionId } : {}) } });

/** Annonce close avec un réserviste, et un engagement financé dont l'échéance est dépassée. */
async function late(opts: { clause?: boolean; data?: object } = {}) {
  const base = { clientId: client, titre: `Non-démarrage ${randomUUID().slice(0, 6)}`, description: "Mission de test.", domaine: "batiment", budget: 50000, currency: "XOF", delaiJours: 10 };
  const annonce = await prisma.mission.create({ data: { ...base, status: "annonce_close", maxCandidatures: 1, dateExpiration: new Date(RUN - 29 * 24 * HOUR) } });
  const reserve = await prisma.missionProposal.create({ data: { missionId: annonce.id, providerId: spare, montant: 50000, status: "preselectionnee", reserveRank: 1 } });
  const m = await prisma.mission.create({ data: { ...base, parentMissionId: annonce.id, status: "fonds_sous_sequestre", startDueAt: new Date(Date.now() - HOUR), ...opts.data } });
  missions.push(annonce.id, m.id);
  const proposal = await prisma.missionProposal.create({ data: { missionId: m.id, providerId: pro, montant: 50000, status: "acceptee" } });
  const c = await prisma.prestationContract.create({
    data: {
      missionId: m.id, clientId: client, providerId: pro, currentHash: randomUUID(), clientSignedAt: new Date(), providerSignedAt: new Date(),
      termsSnapshot: { prix: 50000, ...(opts.clause === false ? {} : { clauseNonDemarrage: NON_START_CLAUSE }) },
      escrowOperations: { create: { pspName: "psp-virtuelle", pspReference: `hold_${randomUUID()}`, amount: 50000, currency: "XOF", instructionType: "hold", status: "confirmed", pspConfirmedAt: new Date() } },
    },
  });
  return { annonceId: annonce.id, id: m.id, contractId: c.id, proposalId: proposal.id, reserveId: reserve.id };
}
const med = (contractId: string) => prisma.mediation.findFirstOrThrow({ where: { contractId }, orderBy: { createdAt: "desc" } });
const expire = async (contractId: string) => prisma.mediation.update({ where: { id: (await med(contractId)).id }, data: { responseDueAt: new Date(Date.now() - 1000) } });

beforeAll(async () => {
  const mk = async (n: number, extra: object = {}) =>
    (await prisma.user.create({ data: { email: `e2e-ns-${n}-${RUN}@flexwork.test`, tel: `+229${RUN}${n}`, role: "expert_digital", status: "active", country: "BJ", firstname: "E2E", lastname: `N${n}`, kycStatus: "verifie", telVerified: true, ...extra } })).id;
  client = await mk(0, { role: "client" });
  admin = await mk(1, { role: "client", isAdmin: true, adminRole: "mediation" });
  supervisor = await mk(2, { role: "client", isAdmin: true, adminRole: "superviseur" });
  pro = await mk(3);
  spare = await mk(4);
});

afterAll(async () => {
  await prisma.pspEscrowOperation.deleteMany({ where: { contract: { missionId: { in: missions } } } });
  await prisma.mediation.deleteMany({ where: { contract: { missionId: { in: missions } } } });
  await prisma.prestationContract.deleteMany({ where: { missionId: { in: missions } } });
  await prisma.mission.deleteMany({ where: { id: { in: missions } } });
  await prisma.adminAuditLog.deleteMany({ where: { adminId: admin } });
  await prisma.user.deleteMany({ where: { id: { in: [client, admin, supervisor, pro, spare] } } });
});

describe("signaler", () => {
  it("gèle les fonds, fixe le délai de réponse, prévient le prestataire et le premier de la réserve", async () => {
    const e = await late();
    expect(await act(pro, e.id, { action: "signaler", message: TEXT }), "réservé au client").toBe(404);
    expect(await act(client, e.id, { action: "signaler", message: "court" })).toBe(400);
    expect(await report(e.id)).toBe(200);
    expect(await report(e.id), "un seul à la fois").toBe(409);

    const m = await med(e.contractId);
    expect(m).toMatchObject({ kind: "non_demarrage", outcome: "en_cours", previousStatus: "fonds_sous_sequestre" });
    expect((m.responseDueAt!.getTime() - Date.now()) / HOUR).toBeCloseTo(24, 0);
    expect((await mission(e.id)).status).toBe("mediation_ouverte");
    expect(await escrowBalance(e.contractId)).toMatchObject({ held: 50000, blocked: 50000, available: 0 });
    expect(await notes(pro, "non_demarrage_signale", e.id)).toBe(1);
    expect(await notes(spare, "reserve_prealerte", e.annonceId)).toBe(1);
    await releaseReserves(new Date(RUN + 12 * HOUR));
    expect((await prisma.missionProposal.findUniqueOrThrow({ where: { id: e.reserveId } })).status).toBe("preselectionnee");
  });

  it("refuse avant l'échéance ; laisse 3 h en urgence et 48 h sur une mission longue", async () => {
    const early = await late({ data: { startDueAt: new Date(Date.now() + HOUR) } });
    expect(await report(early.id)).toBe(409);
    for (const [data, hours] of [[{ urgent: true }, 3], [{ delaiJours: 45 }, 48]] as const) {
      const e = await late({ data });
      expect(await report(e.id)).toBe(200);
      expect(((await med(e.contractId)).responseDueAt!.getTime() - Date.now()) / HOUR).toBeCloseTo(hours, 0);
    }
  });

  it("transmet les pièces aux parties et au support, pas à un tiers", async () => {
    const e = await late();
    const form = new FormData();
    form.set("payload", JSON.stringify({ action: "signaler", message: TEXT }));
    form.append("pieces", new File([new Uint8Array([1, 2, 3])], "porte.png", { type: "image/png" }));
    as(client);
    expect((await nonStartPost(new Request("http://localhost/api", { method: "POST", body: form }), at(e.id))).status).toBe(200);
    as(pro);
    const { report: r } = await (await startGet(req(), at(e.id))).json();
    const token = r.clientFile.pieces[0].url.split("/").pop();
    const read = async (id: string) => { as(id); return (await fileGet(req(), { params: Promise.resolve({ token }) })).status; };
    expect([await read(pro), await read(admin), await read(spare)]).toEqual([200, 200, 404]);
  });
});

describe("réponses du prestataire", () => {
  it("désistement : résiliation et remboursement immédiats, place rendue, réserve ouverte", async () => {
    const e = await late();
    await report(e.id);
    expect(await act(client, e.id, { action: "repondre", response: "desistement" }), "réservé au prestataire").toBe(404);
    expect(await act(pro, e.id, { action: "repondre", response: "desistement" })).toBe(200);
    expect((await med(e.contractId)).outcome).toBe("non_demarrage_constate");
    expect((await mission(e.id)).status).toBe("remboursee");
    expect(await escrowBalance(e.contractId)).toMatchObject({ held: 0, refunded: 50000, released: 0 });
    expect((await prisma.missionProposal.findUniqueOrThrow({ where: { id: e.proposalId } })).status).toBe("annulee_definitive");
    expect(await prisma.prestationContract.findUniqueOrThrow({ where: { id: e.contractId } })).toMatchObject({ cancellationReason: "non_demarrage" });
    expect((await mission(e.annonceId)).reserveOpenUntil!.getTime()).toBeGreaterThan(Date.now() + 6 * 24 * HOUR);
    await releaseReserves();
    expect((await prisma.missionProposal.findUniqueOrThrow({ where: { id: e.reserveId } })).status).toBe("preselectionnee");
    as(client);
    expect(await (await startGet(req(), at(e.id))).json()).toMatchObject({ report: { open: false, annonceId: e.annonceId } });
  });

  it("nouvelle date : acceptée une fois, puis plus reportable", async () => {
    const e = await late();
    await report(e.id);
    expect(await answer(e.id, "nouvelle_date", { newStartAt: new Date(Date.now() + 30 * 24 * HOUR) })).toBe(400);
    const date = new Date(Date.now() + 2 * 24 * HOUR);
    expect(await answer(e.id, "nouvelle_date", { newStartAt: date })).toBe(200);
    expect(await answer(e.id, "contestation"), "une seule réponse").toBe(409);
    expect(await act(client, e.id, { action: "date", accept: true })).toBe(200);
    const m = await mission(e.id);
    expect(m).toMatchObject({ status: "fonds_sous_sequestre", startedAt: null });
    expect(m.startDueAt!.getTime()).toBe(date.getTime());
    expect((await escrowBalance(e.contractId)).available, "dégelés").toBe(50000);

    await prisma.mission.update({ where: { id: e.id }, data: { startDueAt: new Date(Date.now() - 1000) } });
    expect(await report(e.id)).toBe(200);
    expect(await answer(e.id, "nouvelle_date", { newStartAt: date })).toBe(409);
  });

  it("date refusée : le dossier va au support", async () => {
    const e = await late();
    await report(e.id);
    await answer(e.id, "nouvelle_date", { newStartAt: new Date(Date.now() + 24 * HOUR) });
    const before = await notes(admin, "non_demarrage_a_decider", e.id);
    expect(await act(client, e.id, { action: "date", accept: false })).toBe(200);
    expect(await notes(admin, "non_demarrage_a_decider", e.id)).toBe(before + 1);
    expect(await act(client, e.id, { action: "date", accept: true })).toBe(409);
    expect((await decide((await med(e.contractId)).id, true)).status).toBe(200);
  });
});

describe("décision du support", () => {
  it("attend la fin du délai, puis résilie et rembourse, une seule fois", async () => {
    const e = await late();
    await report(e.id);
    const { id } = await med(e.contractId);
    expect((await (await decide(id, true)).json()).error).toBe("response_pending");
    await expire(e.contractId);
    await flagExpiredReports();
    await flagExpiredReports();
    expect(await notes(admin, "non_demarrage_a_decider", e.id), "prévenu une fois").toBe(1);
    expect((await mission(e.id)).status, "aucune décision automatique").toBe("mediation_ouverte");
    expect((await decide(id, true, supervisor)).status, "superviseur en lecture seule").toBe(403);
    const [a, b] = await Promise.all([decide(id, true), decide(id, true)]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect(await escrowBalance(e.contractId)).toMatchObject({ held: 0, refunded: 50000 });
    expect(await notes(pro, "contrat_resilie_non_demarrage", e.id)).toBe(1);
    expect(await prisma.adminAuditLog.count({ where: { targetId: id, action: "non_start_established" } })).toBe(1);
  });

  it("ne tranche pas sans clause au contrat, ni si du travail a été reconnu", async () => {
    const old = await late({ clause: false });
    await report(old.id);
    await expire(old.contractId);
    expect((await (await decide((await med(old.contractId)).id, true)).json()).error).toBe("no_clause");
    const worked = await late();
    await report(worked.id);
    await expire(worked.contractId);
    await prisma.mission.update({ where: { id: worked.id }, data: { observedProgress: 10 } });
    expect((await (await decide((await med(worked.contractId)).id, true)).json()).error).toBe("work_recognised");
    expect((await escrowBalance(worked.contractId)).blocked, "toujours gelés").toBe(50000);
  });

  it("écarte : la mission reprend, dégelée, avec un nouveau délai", async () => {
    const e = await late();
    await report(e.id);
    await answer(e.id, "contestation");
    expect((await decide((await med(e.contractId)).id, false)).status).toBe(200);
    const m = await mission(e.id);
    expect(m.status).toBe("fonds_sous_sequestre");
    expect((m.startDueAt!.getTime() - Date.now()) / HOUR).toBeCloseTo(24, 0);
    expect((await escrowBalance(e.contractId)).available).toBe(50000);
  });

  it("refuser une résolution amiable ne met pas fin au signalement", async () => {
    const e = await late();
    await report(e.id);
    const { id } = await med(e.contractId);
    await prisma.mediation.update({ where: { id }, data: { proposedResolution: "Remboursement", refundAmount: 50000 } });
    as(pro);
    expect((await respondPost(req({ accept: false }), at(id))).status).toBe(200);
    expect(await med(e.contractId)).toMatchObject({ outcome: "en_cours", proposedResolution: null });
    expect((await mission(e.id)).status).toBe("mediation_ouverte");
  });

  it("file d'alerte : retards et signalements, à trancher d'abord ; interdite aux autres", async () => {
    const waiting = await late();
    await report(waiting.id);
    const ready = await late();
    await report(ready.id);
    await answer(ready.id, "contestation");
    const quiet = await late();
    as(client);
    expect((await alertsGet()).status).toBe(403);
    as(supervisor);
    const d = await (await alertsGet()).json();
    const ids = d.reports.map((r: { mission: { id: string } }) => r.mission.id);
    expect(ids.indexOf(ready.id)).toBeLessThan(ids.indexOf(waiting.id));
    expect(ids).toContain(waiting.id);
    expect(d.late.find((m: { id: string }) => m.id === quiet.id)).toMatchObject({ reserve: 1 });
    expect(JSON.stringify(d), "règle A12").not.toContain("startedAt");
  });
});

describe("démarrage contesté ou retrait", () => {
  it("retirer le signalement confirme le démarrage", async () => {
    const e = await late();
    await report(e.id);
    expect(await act(pro, e.id, { action: "retirer" })).toBe(404);
    expect(await act(client, e.id, { action: "retirer" })).toBe(200);
    const m = await mission(e.id);
    expect(m.status).toBe("en_cours");
    expect(m.startConfirmedAt).not.toBeNull();
    expect((await escrowBalance(e.contractId)).available).toBe(50000);
  });

  it("un démarrage déclaré à tort peut être signalé tant qu'il n'est pas acquis", async () => {
    const e = await late({ data: { status: "en_cours", startedAt: new Date() } });
    expect(await report(e.id)).toBe(200);
    const old = await late({ data: { status: "en_cours", startedAt: new Date(Date.now() - 72 * HOUR) } });
    expect(await report(old.id), "confirmé tacitement").toBe(409);
  });
});
