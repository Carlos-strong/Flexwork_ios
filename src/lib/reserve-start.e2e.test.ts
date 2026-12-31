/** Réserve classée et démarrage confirmé (2026-12-29) : vraies routes, vraie base, PSP simulée. */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "crypto";

const mockAuth = vi.fn();
vi.mock("@/auth", () => ({ auth: () => mockAuth() }));

import { GET as clientFavoris } from "@/app/api/dashboard/client-favoris/route";
import { GET as clientProposals } from "@/app/api/dashboard/client-proposals/route";
import { POST as shortlistPost } from "@/app/api/missions/[id]/proposals/[proposalId]/shortlist/route";
import { POST as validateDevis } from "@/app/api/missions/[id]/proposals/[proposalId]/devis/validate/route";
import { POST as declinePost } from "@/app/api/missions/[id]/reserve/decline/route";
import { POST as submitMission } from "@/app/api/missions/[id]/deliverable/submit/route";
import { POST as submitJalon } from "@/app/api/missions/[id]/jalons/[jalonId]/submit/route";
import { GET as startGet, POST as startPost } from "@/app/api/missions/[id]/start/route";
import { POST as proposePost } from "@/app/api/admin/mediations/[id]/propose/route";
import { POST as respondPost } from "@/app/api/admin/mediations/[id]/respond/route";
import { closeAnnonce } from "@/lib/annonce-close";
import { prisma } from "@/lib/db";
import { emitContractRefund } from "@/lib/escrow";
import { confirmStartBySubmission, sendStartAlerts } from "@/lib/mission-start";
import { operateVirtualPsp } from "@/lib/psp-virtual";
import { releaseReserves } from "@/lib/scheduled-tasks";
import type { MissionStatus, ProposalStatus } from "@prisma/client";

const RUN = Date.now();
const HOUR = 3_600_000;
const missions: string[] = [];
let client: string, admin: string;
let p: [string, string, string];

const as = (id: string) => mockAuth.mockResolvedValue({ user: { id, email: `${id}@flexwork.test`, name: "T" } });
const req = (body: unknown = {}) => new Request("http://localhost/api", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const at = (id: string) => ({ params: Promise.resolve({ id }) });
const atP = (id: string, proposalId: string) => ({ params: Promise.resolve({ id, proposalId }) });
const statusOf = async (id: string) => (await prisma.missionProposal.findUniqueOrThrow({ where: { id } })).status;
const notes = (missionId: string, type: string) => prisma.notification.findMany({ where: { missionId, type } });

async function mission(data: object = {}) {
  const m = await prisma.mission.create({
    data: { clientId: client, titre: `Réserve ${randomUUID().slice(0, 6)}`, description: "Mission de test.", domaine: "batiment", budget: 50000, budgetType: "QUOTE", currency: "XOF", delaiJours: 10, maxCandidatures: 1, status: "publiee", dateExpiration: new Date(RUN + 10 * 24 * HOUR), ...data },
  });
  missions.push(m.id);
  return m;
}
const devis = { lineItems: [{ description: "Pose", quantity: 1, unit: "forfait", unitPrice: 50000, total: 50000 }], totalHT: 50000, tva: 0, tvaRate: 0, totalTTC: 50000, delay: "10 jours", financingModeKey: "F2" };
const proposal = (missionId: string, providerId: string, status: ProposalStatus = "en_negociation") =>
  prisma.missionProposal.create({ data: { missionId, providerId, montant: 50000, status, devisData: devis } });

/** Engagement signé, avec un dépôt en attente de confirmation. */
async function engagement(parentMissionId: string, providerId: string, status: MissionStatus = "contrat_signe") {
  const m = await mission({ parentMissionId, status, dateExpiration: null, maxCandidatures: null });
  await prisma.missionProposal.create({ data: { missionId: m.id, providerId, montant: 50000, status: "devis_valide" } });
  const c = await prisma.prestationContract.create({
    data: { missionId: m.id, clientId: client, providerId, termsSnapshot: { prix: 50000 }, currentHash: randomUUID(), clientSignedAt: new Date(), providerSignedAt: new Date() },
  });
  const hold = await prisma.pspEscrowOperation.create({
    data: { contractId: c.id, pspName: "psp-virtuelle", pspReference: `hold_${randomUUID()}`, amount: 50000, currency: "XOF", instructionType: "hold" },
  });
  return { id: m.id, contractId: c.id, fund: () => operateVirtualPsp("authorize", hold.pspReference!) };
}

beforeAll(async () => {
  const mk = (n: number, extra: object = {}) =>
    prisma.user.create({ data: { email: `e2e-res-${n}-${RUN}@flexwork.test`, tel: `+229${RUN}${n}`, role: "expert_digital", status: "active", country: "BJ", firstname: "E2E", lastname: `R${n}`, kycStatus: "verifie", telVerified: true, ...extra } });
  client = (await mk(0, { role: "client" })).id;
  admin = (await mk(9, { role: "client", isAdmin: true, adminRole: "mediation" })).id;

  p = [(await mk(1)).id, (await mk(2)).id, (await mk(3)).id];
});

afterAll(async () => {
  await prisma.pspEscrowOperation.deleteMany({ where: { contract: { missionId: { in: missions } } } });
  await prisma.prestationContract.deleteMany({ where: { missionId: { in: missions } } });
  await prisma.mission.deleteMany({ where: { id: { in: missions } } });
  await prisma.adminAuditLog.deleteMany({ where: { adminId: admin } });
  await prisma.user.deleteMany({ where: { id: { in: [client, admin, ...p] } } });
});

describe("réserve d'une mission au devis", () => {
  it("classe les favoris, les garde à la clôture, et permet de valider un devis de la réserve", async () => {
    const a = await mission();
    const [x, y, z] = [await proposal(a.id, p[0]), await proposal(a.id, p[1]), await proposal(a.id, p[2])];
    as(client);
    expect((await shortlistPost(req({ shortlisted: true }), atP(a.id, x.id))).status).toBe(200);
    expect((await shortlistPost(req({ shortlisted: true }), atP(a.id, y.id))).status).toBe(200);
    expect(await statusOf(x.id), "la négociation continue").toBe("en_negociation");
    expect((await shortlistPost(req({ first: true }), atP(a.id, y.id))).status).toBe(200);
    expect((await shortlistPost(req({ first: true }), atP(a.id, z.id))).status, "non favori").toBe(409);

    await closeAnnonce(a, "expired");
    expect([await statusOf(x.id), await statusOf(y.id), await statusOf(z.id)]).toEqual(["preselectionnee", "preselectionnee", "refusee"]);
    const reserve = await notes(a.id, "candidature_reserve");
    expect(reserve.find((n) => n.userId === p[1])?.message).toContain("n°1");
    expect(reserve.find((n) => n.userId === p[0])?.message).toContain("n°2");

    const res = await validateDevis(req(), atP(a.id, y.id));
    expect(res.status).toBe(200);
    const body = await res.json();
    missions.push(body.engagementId);
    expect(await statusOf(y.id)).toBe("devis_valide");
  });

  it("places pourvues : les non-retenus passent en favoris, puis quittent la liste une fois le financement confirmé", async () => {
    const a = await mission();
    const [auto, chosen] = [await proposal(a.id, p[1], "envoyee"), await proposal(a.id, p[2])];
    as(client);
    expect((await shortlistPost(req({ shortlisted: true }), atP(a.id, chosen.id))).status).toBe(200);
    const e = await engagement(a.id, p[0]);
    expect(await closeAnnonce(a, "filled"), "aucun refus").toBe(0);
    expect([await statusOf(auto.id), await statusOf(chosen.id)]).toEqual(["preselectionnee", "preselectionnee"]);
    expect(await notes(a.id, "candidature_refusee")).toHaveLength(0);
    const reserve = await notes(a.id, "candidature_reserve");
    expect(reserve.find((n) => n.userId === p[2])?.message, "le choix du client passe devant").toContain("n°1");
    expect(reserve.find((n) => n.userId === p[1])?.message).toContain("n°2");

    const listed = async () => {
      const { items } = await (await clientProposals()).json();
      return (items as { missionId: string; providerId: string }[]).filter((i) => [a.id, e.id].includes(i.missionId)).map((i) => i.providerId).sort();
    };
    expect(await listed(), "contrat signé, pas encore payé").toEqual([...p].sort());
    expect((await e.fund()).ok).toBe(true);
    expect(await listed(), "financé : le retenu seul").toEqual([p[0]]);
    const fav = async () => (await (await clientFavoris()).json()).missions.find((m: { id: string }) => m.id === a.id);
    const taken = await fav();
    expect(taken).toMatchObject({ open: false, placesLeft: 0, retained: [{ engagementId: e.id, name: "E2E R1" }] });
    expect(taken.candidates.map((c: { provider: { id: string } }) => c.provider.id), "le choix du client d'abord").toEqual([p[2], p[1]]);
    expect(taken.candidates[0]).toMatchObject({ id: chosen.id, position: 1, montant: 50000 });
    as(p[0]);
    expect((await (await clientFavoris()).json()).missions, "un tiers ne voit rien").toEqual([]);
    as(client);

    // Remboursé (le prestataire n'est pas venu) : la place se libère, les candidats reviennent.
    await prisma.mission.update({ where: { id: e.id }, data: { status: "remboursee" } });
    expect(await listed()).toEqual([...p].sort());
    expect(await fav(), "repêchable").toMatchObject({ placesLeft: 1, retained: [] });
    const res = await validateDevis(req(), atP(a.id, chosen.id));
    expect(res.status).toBe(200);
    missions.push((await res.json()).engagementId);
  });

  it("le prestataire quitte la réserve sans que sa fiabilité soit touchée", async () => {
    const a = await mission({ status: "annonce_close" });
    const x = await proposal(a.id, p[0], "preselectionnee");
    as(p[1]);
    expect((await declinePost(req(), at(a.id))).status).toBe(404);
    as(p[0]);
    expect((await declinePost(req(), at(a.id))).status).toBe(200);
    expect((await declinePost(req(), at(a.id))).status).toBe(409);
    expect(await prisma.missionProposal.findUniqueOrThrow({ where: { id: x.id } })).toMatchObject({ status: "refusee", reserveRank: null });
    expect((await notes(a.id, "reserve_refusee")).map((n) => n.userId)).toEqual([client]);
  });
});

describe("démarrage et maintien de la réserve", () => {
  it("la réserve survit au financement et au démarrage, et n'est libérée qu'une fois le travail validé", async () => {
    const a = await mission({ status: "annonce_close", dateExpiration: new Date(RUN - 29 * 24 * HOUR) });
    const r = await proposal(a.id, p[1], "preselectionnee");
    const e = await engagement(a.id, p[0]);
    await releaseReserves();
    expect(await statusOf(r.id), "signé").toBe("preselectionnee");

    expect((await e.fund()).ok).toBe(true);
    const funded = await prisma.mission.findUniqueOrThrow({ where: { id: e.id } });
    expect(funded.status).toBe("fonds_sous_sequestre");
    expect((funded.startDueAt!.getTime() - Date.now()) / HOUR).toBeCloseTo(24, 0);
    const until = (await prisma.mission.findUniqueOrThrow({ where: { id: a.id } })).reserveOpenUntil!;
    expect(until.getTime(), "réserve prolongée au-delà du démarrage").toBeGreaterThan(funded.startDueAt!.getTime() + 48 * HOUR);
    await releaseReserves(new Date(RUN + 2 * 24 * HOUR));
    expect(await statusOf(r.id), "au-delà des 30 jours, mission non démarrée").toBe("preselectionnee");

    as(client);
    expect((await startPost(req(), at(e.id))).status, "rien à confirmer").toBe(409);
    as(p[2]);
    expect((await startPost(req(), at(e.id))).status, "tiers").toBe(404);
    as(p[0]);
    expect((await startPost(req(), at(e.id))).status).toBe(200);
    expect((await startPost(req(), at(e.id))).status).toBe(409);
    expect((await notes(e.id, "demarrage_a_confirmer")).map((n) => n.userId)).toEqual([client]);
    await releaseReserves();
    expect(await statusOf(r.id), "déclaré, pas confirmé").toBe("preselectionnee");

    as(client);
    expect((await startPost(req(), at(e.id))).status).toBe(200);
    expect(await (await startGet(req(), at(e.id))).json()).toMatchObject({ role: "client", secured: true });
    const later = new Date(RUN + 90 * 24 * HOUR);
    await releaseReserves(later);
    expect(await statusOf(r.id), "démarrée depuis des mois, toujours en cours").toBe("preselectionnee");
    const slid = (await prisma.mission.findUniqueOrThrow({ where: { id: a.id } })).reserveOpenUntil!;
    expect(slid.getTime(), "30 jours pour choisir si la place se libère ensuite").toBe(later.getTime() + 30 * 24 * HOUR);

    await prisma.mission.update({ where: { id: e.id }, data: { status: "validee" } });
    await releaseReserves(later);
    expect(await statusOf(r.id), "travail validé").toBe("refusee");
  });

  it("place libérée après le démarrage : la réserve reste ouverte, puis expire si le client ne choisit personne", async () => {
    const a = await mission({ status: "annonce_close", dateExpiration: new Date(RUN - 60 * 24 * HOUR) });
    const r = await proposal(a.id, p[1], "preselectionnee");
    const e = await engagement(a.id, p[0], "en_cours");
    await releaseReserves();
    await prisma.mission.update({ where: { id: e.id }, data: { status: "remboursee" } });
    await releaseReserves(new Date(RUN + 20 * 24 * HOUR));
    expect(await statusOf(r.id), "20 jours après").toBe("preselectionnee");
    await releaseReserves(new Date(RUN + 31 * 24 * HOUR));
    expect(await statusOf(r.id), "31 jours après").toBe("refusee");
  });

  it("remboursement confirmé : le client apprend que la place est libre, une seule fois", async () => {
    const a = await mission({ status: "annonce_close", dateExpiration: new Date(RUN - 60 * 24 * HOUR) });
    await proposal(a.id, p[1], "preselectionnee");
    const e = await engagement(a.id, p[0]);
    expect((await e.fund()).ok).toBe(true);
    const refund = await emitContractRefund({ contractId: e.contractId, currency: "XOF" });
    if ((await prisma.mission.findUniqueOrThrow({ where: { id: e.id } })).status !== "remboursee") {
      const op = await prisma.pspEscrowOperation.findFirstOrThrow({ where: { contractId: e.contractId, instructionType: "refund" } });
      await operateVirtualPsp("authorize", op.pspReference!);
    }
    expect(refund).not.toBeNull();
    expect((await prisma.mission.findUniqueOrThrow({ where: { id: e.id } })).status).toBe("remboursee");
    const freed = await notes(a.id, "place_liberee");
    expect(freed.map((n) => n.userId)).toEqual([client]);
    expect(freed[0].message).toContain("repêcher un candidat dans vos favoris");
  });

  it("annonce échue avec un prestataire retenu : les autres candidats restent repêchables", async () => {
    const a = await mission({ maxCandidatures: 2 });
    const other = await proposal(a.id, p[1], "envoyee");
    await engagement(a.id, p[0]);
    expect(await closeAnnonce(a, "expired")).toBe(0);
    expect(await statusOf(other.id)).toBe("preselectionnee");
  });

  it.each(["mission sans jalon", "jalon"])("preuve soumise sans confirmation du client : démarrage confirmé d'office (%s)", async (kind) => {
    const a = await mission({ status: "annonce_close" });
    const r = await proposal(a.id, p[1], "preselectionnee");
    const e = await engagement(a.id, p[0]);
    expect((await e.fund()).ok).toBe(true);
    const jalon = kind === "jalon" ? await prisma.jalon.create({ data: { contractId: e.contractId, ordre: 1, titre: "Pose", montant: 50000, status: "fonds_sous_sequestre" } }) : null;
    const submit = () => (jalon ? submitJalon(req(), { params: Promise.resolve({ id: e.id, jalonId: jalon.id }) }) : submitMission(req(), at(e.id)));
    const state = () => prisma.mission.findUniqueOrThrow({ where: { id: e.id } });

    as(p[0]);
    expect((await startPost(req(), at(e.id))).status).toBe(200);
    expect((await submit()).status, "aucune preuve").toBe(409);
    await prisma.missionAttachment.create({ data: { missionId: e.id, jalonId: jalon?.id ?? null, uploaderId: p[0], filePath: "__no_file__/1", category: "other", note: "Pose commencée" } });
    expect((await state()).startConfirmedAt, "preuve déposée, pas soumise").toBeNull();

    expect((await submit()).status).toBe(200);
    const confirmed = await state();
    expect(confirmed.startConfirmedAt).not.toBeNull();
    expect(await (await startGet(req(), at(e.id))).json()).toMatchObject({ secured: true });
    const sent = await notes(e.id, "deliverable_submitted");
    expect(sent.map((n) => n.userId).sort()).toEqual([client, p[0]].sort());
    for (const n of sent) expect(n.message).toContain("Le démarrage de la mission est confirmé automatiquement.");
    as(client);
    expect((await startPost(req(), at(e.id))).status, "plus rien à confirmer").toBe(409);
    await releaseReserves();
    expect(await statusOf(r.id), "toujours repêchable").toBe("preselectionnee");
  });

  it("une preuve soumise pendant un litige, ou après la confirmation, ne change rien", async () => {
    const a = await mission({ status: "annonce_close" });
    const e = await engagement(a.id, p[0], "mediation_ouverte");
    expect(await confirmStartBySubmission(e.id)).toBe(false);
    expect(await prisma.mission.findUniqueOrThrow({ where: { id: e.id } })).toMatchObject({ startedAt: null, startConfirmedAt: null });
    const at0 = new Date(RUN - HOUR);
    await prisma.mission.update({ where: { id: e.id }, data: { status: "en_cours", startedAt: at0, startConfirmedAt: at0 } });
    expect(await confirmStartBySubmission(e.id)).toBe(false);
    expect((await prisma.mission.findUniqueOrThrow({ where: { id: e.id } })).startConfirmedAt).toEqual(at0);
  });

  it("rappelle le prestataire, puis alerte les deux parties, une seule fois", async () => {
    const a = await mission({ status: "annonce_close" });
    const e = await engagement(a.id, p[0], "fonds_sous_sequestre");
    const due = new Date(Date.now() + 5 * HOUR);
    await prisma.mission.update({ where: { id: e.id }, data: { startDueAt: due } });
    await sendStartAlerts();
    await sendStartAlerts();
    expect((await notes(e.id, "rappel_demarrage")).map((n) => n.userId)).toEqual([p[0]]);
    const late = new Date(due.getTime() + HOUR);
    await sendStartAlerts(late);
    await sendStartAlerts(late);
    expect((await notes(e.id, "demarrage_en_retard")).map((n) => n.userId).sort()).toEqual([client, p[0]].sort());
    expect((await prisma.mission.findUniqueOrThrow({ where: { id: e.id } })).status, "aucune annulation").toBe("fonds_sous_sequestre");
  });
});

describe("litige", () => {
  it("un dépôt confirmé pendant le litige ne l'en fait pas sortir ; proposition et refus sont notifiés", async () => {
    const a = await mission({ status: "annonce_close" });
    const e = await engagement(a.id, p[0], "mediation_ouverte");
    const med = await prisma.mediation.create({ data: { contractId: e.contractId, openedById: client, reason: "Test", previousStatus: "en_cours" } });
    expect((await e.fund()).ok).toBe(true);
    expect((await prisma.mission.findUniqueOrThrow({ where: { id: e.id } })).status).toBe("mediation_ouverte");

    as(admin);
    expect((await proposePost(req({ proposedResolution: "Reprise du travail sous 5 jours", justification: "Test" }), at(med.id))).status).toBe(200);
    expect((await notes(e.id, "mediation_proposition")).map((n) => n.userId).sort()).toEqual([client, p[0]].sort());

    as(p[0]);
    expect((await respondPost(req({ accept: false }), at(med.id))).status).toBe(200);
    const closed = await notes(e.id, "mediation_sans_accord");
    expect(closed.find((n) => n.userId === client)?.message).toContain("le prestataire a refusé");
    expect((await prisma.mission.findUniqueOrThrow({ where: { id: e.id } })).status).toBe("en_cours");
  });
});
