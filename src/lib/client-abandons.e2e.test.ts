/**
 * Compteur d'abandons du client (2026-11-27, consigne « garantie de signature et de financement »,
 * étape 4) : décompte, paliers, effacement par une mission réussie, non-comptage d'un échec de
 * négociation et d'un incident du PSP, blocage de publication au seuil, contestation par le support.
 */
import { describe, expect, it, beforeAll, afterAll, vi } from "vitest";

const mockAuth = vi.fn();
vi.mock("@/auth", () => ({ auth: () => mockAuth() }));

import { prisma } from "@/lib/db";
import { fundingDueForClient, processEngagementDeadlines, sendDeadlineReminders } from "@/lib/engagement-deadlines";
import { clientAbandonStanding, clientPaymentReliability } from "@/lib/client-abandons";
import { POST as missionPost } from "@/app/api/missions/route";
import { GET as myAbandonsGet } from "@/app/api/users/me/abandons/route";
import { POST as voidPost } from "@/app/api/admin/abandons/[missionId]/void/route";

const RUN = Date.now();
const LONG = 120_000;
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const users: string[] = [];
const missionIds: string[] = [];
let seq = 0;
let providerId = "";
let moderatorId = "";

const ago = (ms: number) => new Date(Date.now() - ms);
const authAs = (id: string) => mockAuth.mockResolvedValue({ user: { id, email: `${id}@flexwork.test`, name: "Testeur" } });
const postReq = (body: unknown) =>
  new Request("http://localhost/api", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

async function mkUser(key: string, extra: Record<string, unknown> = {}) {
  const u = await prisma.user.create({
    data: {
      email: `ab-${key}-${++seq}-${RUN}@flexwork.test`,
      tel: `+229${RUN}${seq}5`,
      status: "active",
      country: "BJ",
      kycStatus: "verifie", telVerified: true,
      role: "client",
      ...extra,
    },
  });
  users.push(u.id);
  return u.id;
}

const baseMission = (clientId: string) => ({
  titre: `Abandons ${++seq} ${RUN}`,
  description: "Mission de test — compteur d'abandons.",
  domaine: "batiment",
  mode: "distance" as const,
  currency: "XOF",
  budget: 50_000,
  budgetType: "FIXED" as const,
  delaiJours: 10,
  clientId,
});

/** Abandon déjà enregistré (annulation pour défaut du client), à la date donnée. */
async function abandonAt(clientId: string, at: Date, extra: Record<string, unknown> = {}) {
  const m = await prisma.mission.create({
    data: { ...baseMission(clientId), status: "annulee", annuleeAt: at, annuleePar: "systeme", defaultParty: "client", defaultKind: "financement", ...extra },
  });
  missionIds.push(m.id);
  return m.id;
}

/** Engagement en attente avec contrat, pour passer par le vrai traitement des échéances. */
async function waitingEngagement(clientId: string, status: "contrat_genere" | "contrat_signe", deadlines: Record<string, Date>, signed: { provider?: boolean; client?: boolean }) {
  const m = await prisma.mission.create({ data: { ...baseMission(clientId), status, ...deadlines } });
  missionIds.push(m.id);
  await prisma.missionProposal.create({ data: { missionId: m.id, providerId, montant: 50_000, status: "acceptee" } });
  const c = await prisma.prestationContract.create({
    data: {
      missionId: m.id,
      clientId,
      providerId,
      termsSnapshot: {},
      currentHash: `abandon-${seq}-${RUN}`,
      providerSignedAt: signed.provider ? ago(DAY) : null,
      clientSignedAt: signed.client ? ago(DAY) : null,
    },
  });
  return { missionId: m.id, contractId: c.id };
}

beforeAll(async () => {
  providerId = await mkUser("presta", { role: "expert_digital" });
  moderatorId = await mkUser("moder", { isAdmin: true, adminRole: "moderation" });
}, LONG);

afterAll(async () => {
  const contracts = await prisma.prestationContract.findMany({ where: { missionId: { in: missionIds } }, select: { id: true } });
  await prisma.pspEscrowOperation.deleteMany({ where: { contractId: { in: contracts.map((c) => c.id) } } });
  await prisma.adminAuditLog.deleteMany({ where: { adminId: moderatorId } });
  await prisma.missionNotification.deleteMany({ where: { userId: { in: users } } });
  await prisma.notification.deleteMany({ where: { userId: { in: users } } });
  await prisma.mission.deleteMany({ where: { clientId: { in: users } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
}, LONG);

describe("ce qui compte comme abandon", () => {
  it("défaut de contre-signature : compté, avertissement envoyé au client", async () => {
    const client = await mkUser("cs");
    const e = await waitingEngagement(client, "contrat_genere", { counterSignatureDueAt: ago(HOUR) }, { provider: true });
    await processEngagementDeadlines();
    expect((await clientAbandonStanding(client)).count).toBe(1);
    const warn = await prisma.missionNotification.findFirst({ where: { userId: client, missionId: e.missionId, type: "abandon_avertissement" } });
    expect(warn?.message).toMatch(/abandon \(1 sur les 12 derniers mois\)/);
  }, LONG);

  it("défaut de première signature (prestataire) : rien n'est compté au client", async () => {
    const client = await mkUser("ps");
    await waitingEngagement(client, "contrat_genere", { firstSignatureDueAt: ago(HOUR) }, {});
    await processEngagementDeadlines();
    expect((await clientAbandonStanding(client)).count).toBe(0);
  }, LONG);

  it("indisponibilité avérée du PSP (transmission du dépôt en échec) : annulé, mais non compté", async () => {
    const client = await mkUser("psp");
    const e = await waitingEngagement(client, "contrat_signe", { fundingDueAt: ago(HOUR) }, { provider: true, client: true });
    await prisma.pspEscrowOperation.create({
      data: {
        contractId: e.contractId,
        pspName: "psp-virtuelle",
        pspReference: `hold_ab_${seq}_${RUN}`,
        amount: 50_000,
        currency: "XOF",
        instructionType: "hold",
        status: "failed",
        dispatchStatus: "echec_envoi",
        lastDispatchError: "PSP injoignable",
      },
    });
    await processEngagementDeadlines();
    const m = await prisma.mission.findUniqueOrThrow({ where: { id: e.missionId } });
    expect(m.status).toBe("annulee");
    expect(m.defaultPspIncident).toBe(true);
    expect((await clientAbandonStanding(client)).count).toBe(0);
    expect(await prisma.missionNotification.count({ where: { userId: client, type: "abandon_avertissement" } })).toBe(0);
  }, LONG);

  it("échec de négociation du devis ou retrait manuel : non compté", async () => {
    const client = await mkUser("neg");
    const m = await prisma.mission.create({ data: { ...baseMission(client), status: "annonce_close" } });
    missionIds.push(m.id);
    await prisma.missionProposal.create({ data: { missionId: m.id, providerId, montant: 50_000, status: "refusee" } });
    await prisma.mission.create({
      data: { ...baseMission(client), status: "annulee", annuleeAt: ago(DAY), annuleePar: "client", annulationMotif: "Retrait manuel" },
    });
    expect((await clientAbandonStanding(client)).count).toBe(0);
  }, LONG);
});

describe("paliers, effacement et publication", () => {
  it("une mission financée et menée à terme efface un abandon", async () => {
    const client = await mkUser("eff");
    await abandonAt(client, ago(20 * DAY));
    await abandonAt(client, ago(15 * DAY));
    expect((await clientAbandonStanding(client)).count).toBe(2);
    const done = await prisma.mission.create({ data: { ...baseMission(client), status: "cloturee", clientValidatedAt: ago(DAY) } });
    missionIds.push(done.id);
    const c = await prisma.prestationContract.create({
      data: { missionId: done.id, clientId: client, providerId, termsSnapshot: {}, currentHash: `eff-${RUN}` },
    });
    await prisma.pspEscrowOperation.create({
      data: { contractId: c.id, pspName: "psp-virtuelle", pspReference: `hold_eff_${RUN}`, amount: 50_000, currency: "XOF", instructionType: "hold", status: "confirmed" },
    });
    expect((await clientAbandonStanding(client)).count).toBe(1);
  }, LONG);

  it("2e abandon : bandeau ; indicateur neutre pour les prestataires", async () => {
    const client = await mkUser("ban");
    await abandonAt(client, ago(3 * DAY));
    await abandonAt(client, ago(2 * DAY));
    authAs(client);
    const res = await myAbandonsGet();
    expect(await res.json()).toMatchObject({ count: 2, banner: true, prefundingRequired: false, suspendedUntil: null });
    expect(await clientPaymentReliability(client)).toBe("quelques_non_finalises");
  }, LONG);

  it("5e abandon : publication suspendue (403), brouillon toujours possible ; le support retire un abandon et la publication rouvre", async () => {
    const client = await mkUser("susp");
    const ids: string[] = [];
    for (let i = 5; i >= 1; i--) ids.push(await abandonAt(client, ago(i * DAY)));
    authAs(client);
    const body = { titre: `Publication ${RUN}`, description: "Annonce après abandons.", domaine: "batiment", mode: "distance", currency: "XOF", delaiJours: 10, budgetType: "FIXED", budget: 40_000 };
    const blocked = await missionPost(postReq({ ...body, status: "publiee" }));
    expect(blocked.status).toBe(403);
    expect((await blocked.json()).error).toBe("publication_suspended");
    const draft = await missionPost(postReq({ ...body, status: "brouillon" }));
    expect([200, 201]).toContain(draft.status);

    // Contestation acceptée par le support : motif obligatoire, journalisé, client prévenu.
    authAs(moderatorId);
    expect((await voidPost(postReq({ justification: "court" }), { params: Promise.resolve({ missionId: ids[0] }) })).status).toBe(400);
    const ok = await voidPost(postReq({ justification: "Incident bancaire avéré, justificatif reçu." }), { params: Promise.resolve({ missionId: ids[0] }) });
    expect(ok.status).toBe(200);
    expect(await prisma.adminAuditLog.count({ where: { adminId: moderatorId, action: "abandon_voided", targetId: ids[0] } })).toBe(1);
    expect(await prisma.missionNotification.count({ where: { userId: client, type: "abandon_annule" } })).toBe(1);
    const after = await clientAbandonStanding(client);
    expect(after.count).toBe(4);
    expect(after.suspendedUntil).toBeNull();

    authAs(client);
    const published = await missionPost(postReq({ ...body, titre: `Publication 2 ${RUN}`, status: "publiee" }));
    expect([200, 201]).toContain(published.status);
  }, LONG);

  it("la contestation est réservée à la Modération", async () => {
    const client = await mkUser("forb");
    const id = await abandonAt(client, ago(DAY));
    authAs(client);
    expect((await voidPost(postReq({ justification: "Je conteste cet abandon." }), { params: Promise.resolve({ missionId: id }) })).status).toBe(403);
  }, LONG);
});

describe("palier 3 — financement immédiat (délai réduit après signature)", () => {
  const hoursFromNow = (d: Date) => Math.round((d.getTime() - Date.now()) / HOUR);

  it("2 abandons : délai normal (72 h) ; 3 abandons : 2 h", async () => {
    const two = await mkUser("p2");
    await abandonAt(two, ago(3 * DAY));
    await abandonAt(two, ago(2 * DAY));
    expect(hoursFromNow(await fundingDueForClient(two))).toBe(72);

    const three = await mkUser("p3");
    for (let i = 3; i >= 1; i--) await abandonAt(three, ago(i * DAY));
    expect(hoursFromNow(await fundingDueForClient(three))).toBe(2);
    authAs(three);
    expect(await (await myAbandonsGet()).json()).toMatchObject({ prefundingRequired: true, fundingHours: 2 });
  }, LONG);

  it("l'échéance posée pour un client au palier 3 est courte, et le rappel annonce le temps réellement restant", async () => {
    const client = await mkUser("p3r");
    for (let i = 3; i >= 1; i--) await abandonAt(client, ago(i * DAY));
    // Contrat signé des deux parties, échéance encore à poser (passage planifié).
    const e = await waitingEngagement(client, "contrat_signe", {}, { provider: true, client: true });
    await processEngagementDeadlines();
    const m = await prisma.mission.findUniqueOrThrow({ where: { id: e.missionId } });
    expect(hoursFromNow(m.fundingDueAt!)).toBe(2);
    await sendDeadlineReminders();
    const rappel = await prisma.missionNotification.findFirst({ where: { missionId: e.missionId, type: "rappel_financement" } });
    expect(rappel?.message).toMatch(/il vous reste 2 heures/);
  }, LONG);
});
