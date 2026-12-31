/**
 * Garantie de signature et de financement après la sélection (2026-11-27) — étape 2 de la consigne.
 *
 * Avant : à l'échéance de 48 h, seule la signature du prestataire était effacée ; la sélection et
 * l'exclusivité restaient, et un client qui ne signait ou ne finançait pas bloquait le prestataire
 * retenu indéfiniment. Désormais les échéances sont stockées et l'engagement est annulé pour
 * défaut (src/lib/engagement-deadlines.ts).
 */
import { describe, expect, it, beforeAll, afterAll, afterEach } from "vitest";
import type { MissionStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import {
  acceptRelaunch,
  enforceDeadlineNow,
  fundingDueFrom,
  dueReminder,
  processEngagementDeadlines,
  proposeRelaunch,
  reminderKey,
  sendDeadlineReminders,
} from "@/lib/engagement-deadlines";
import { isOpenForApplications, isReserveOpen, PLACE_TAKING_ENGAGEMENT } from "@/lib/mission-expiry";
import { retainProposal } from "@/lib/accept-proposal";
import { applyPspWebhookEvent } from "@/lib/psp-webhook";
import { signWebhookPayload } from "@/lib/webhook-signing";
import { SignatureService } from "@/lib/signature";
import { providerReliability, reliabilityLevel } from "@/lib/engagement-reliability";

const RUN = Date.now();
const LONG = 120_000;
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const ids = { client: "", provider: "", reserveProvider: "", freeProvider: "" };
const missionIds: string[] = [];
let seq = 0;

const ago = (ms: number) => new Date(Date.now() - ms);
const later = (ms: number) => new Date(Date.now() + ms);

type Fixture = {
  /** Annonce échue (close) plutôt qu'ouverte. */
  annonceExpired?: boolean;
  /** Candidat présélectionné en réserve sur l'annonce. */
  withReserve?: boolean;
  status: MissionStatus;
  /** Prestataire retenu (par défaut ids.provider). */
  providerId?: string;
  providerSigned?: boolean;
  clientSigned?: boolean;
  deadlines?: { firstSignatureDueAt?: Date | null; counterSignatureDueAt?: Date | null; fundingDueAt?: Date | null };
};

/** Annonce + engagement (mission enfant) + candidature retenue + contrat, au stade demandé. */
async function engagement(f: Fixture) {
  const n = ++seq;
  const annonce = await prisma.mission.create({
    data: {
      titre: `Échéances annonce ${n} ${RUN}`,
      description: "Annonce de test — échéances d'engagement.",
      domaine: "batiment",
      mode: "distance",
      currency: "XOF",
      budget: 50_000,
      budgetType: "FIXED",
      delaiJours: 10,
      clientId: ids.client,
      status: f.annonceExpired ? "annonce_close" : "publiee",
      // Échue depuis 60 jours : la réserve de 30 jours calculée depuis la date limite est passée.
      dateExpiration: f.annonceExpired ? ago(60 * DAY) : later(10 * DAY),
      maxCandidatures: 1,
    },
  });
  missionIds.push(annonce.id);
  let reserveProposalId: string | null = null;
  if (f.withReserve) {
    reserveProposalId = (
      await prisma.missionProposal.create({
        data: { missionId: annonce.id, providerId: ids.reserveProvider, montant: 48_000, status: "preselectionnee" },
      })
    ).id;
  }
  const mission = await prisma.mission.create({
    data: {
      titre: `Échéances engagement ${n} ${RUN}`,
      description: "Engagement de test — échéances.",
      domaine: "batiment",
      mode: "distance",
      currency: "XOF",
      budget: 50_000,
      budgetType: "FIXED",
      delaiJours: 10,
      clientId: ids.client,
      status: f.status,
      parentMissionId: annonce.id,
      ...f.deadlines,
    },
  });
  missionIds.push(mission.id);
  const proposal = await prisma.missionProposal.create({
    data: { missionId: mission.id, providerId: f.providerId ?? ids.provider, montant: 50_000, status: "acceptee" },
  });
  const contract = await prisma.prestationContract.create({
    data: {
      missionId: mission.id,
      clientId: ids.client,
      providerId: f.providerId ?? ids.provider,
      termsSnapshot: {},
      currentHash: `deadline-${n}-${RUN}`,
      providerSignedAt: f.providerSigned ? ago(DAY) : null,
      clientSignedAt: f.clientSigned ? ago(DAY) : null,
    },
  });
  return { annonceId: annonce.id, missionId: mission.id, proposalId: proposal.id, contractId: contract.id, reserveProposalId };
}

const missionOf = (id: string) => prisma.mission.findUniqueOrThrow({ where: { id } });

async function pendingHold(contractId: string) {
  return prisma.pspEscrowOperation.create({
    data: {
      contractId,
      pspName: "psp-virtuelle",
      pspReference: `hold_test_${++seq}_${RUN}`,
      amount: 50_000,
      currency: "XOF",
      instructionType: "hold",
    },
  });
}

async function confirm(pspReference: string, event: "hold_confirmed" | "refund_confirmed") {
  const payload = { pspReference, event };
  return applyPspWebhookEvent(payload, signWebhookPayload(payload as unknown as Record<string, unknown>));
}

beforeAll(async () => {
  let n = 0;
  const mk = (key: string, role: string) =>
    prisma.user.create({
      data: { email: `dl-${key}-${RUN}@flexwork.test`, tel: `+229${RUN}${++n}6`, status: "active", country: "BJ", kycStatus: "verifie", telVerified: true, role: role as "client" },
    });
  ids.client = (await mk("client", "client")).id;
  ids.provider = (await mk("presta", "expert_digital")).id;
  ids.reserveProvider = (await mk("reserve", "expert_digital")).id;
  ids.freeProvider = (await mk("libre", "expert_digital")).id;
}, LONG);

afterEach(() => {
  delete process.env.ENGAGEMENT_FUNDING_HOURS;
});

afterAll(async () => {
  const users = [ids.client, ids.provider, ids.reserveProvider, ids.freeProvider];
  const contracts = await prisma.prestationContract.findMany({ where: { missionId: { in: missionIds } }, select: { id: true } });
  await prisma.pspEscrowOperation.deleteMany({ where: { contractId: { in: contracts.map((c) => c.id) } } });
  await prisma.missionNotification.deleteMany({ where: { missionId: { in: missionIds } } });
  await prisma.notification.deleteMany({ where: { userId: { in: users } } });
  // Enfants d'abord (engagements), puis annonces.
  await prisma.mission.deleteMany({ where: { id: { in: missionIds }, parentMissionId: { not: null } } });
  await prisma.mission.deleteMany({ where: { id: { in: missionIds } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
}, LONG);

describe("échéances d'engagement — annulation pour défaut", () => {
  it("aucune première signature à l'échéance : sélection annulée, exclusivité levée, place libérée, pas de pénalité pour le client", async () => {
    const e = await engagement({ status: "contrat_genere", deadlines: { firstSignatureDueAt: ago(HOUR) } });
    await processEngagementDeadlines();
    const m = await missionOf(e.missionId);
    expect(m.status).toBe("annulee");
    expect(m.defaultParty, "le défaut est celui du prestataire, pas du client").toBe("prestataire");
    expect(m.defaultKind).toBe("premiere_signature");
    expect((await prisma.missionProposal.findUniqueOrThrow({ where: { id: e.proposalId } })).status).toBe("annulee_definitive");
    expect(await prisma.mission.count({ where: { parentMissionId: e.annonceId, ...PLACE_TAKING_ENGAGEMENT } }), "place libérée").toBe(0);
    const c = await prisma.prestationContract.findUniqueOrThrow({ where: { id: e.contractId } });
    expect(c.cancellationReason).toBe("defaut_signature");
  }, LONG);

  it("contre-signature manquante à l'échéance : annulation, abandon enregistré pour le client, prestataire libéré sans pénalité", async () => {
    const e = await engagement({ status: "contrat_genere", providerSigned: true, deadlines: { counterSignatureDueAt: ago(HOUR) } });
    await processEngagementDeadlines();
    const m = await missionOf(e.missionId);
    expect(m.status).toBe("annulee");
    expect(m.defaultParty).toBe("client");
    expect(m.defaultKind).toBe("contre_signature");
    expect((await prisma.missionProposal.findUniqueOrThrow({ where: { id: e.proposalId } })).status).toBe("annulee_definitive");
    const notifProvider = await prisma.missionNotification.findFirst({ where: { userId: ids.provider, missionId: e.missionId, type: "engagement_annule_defaut" } });
    expect(notifProvider?.message).toMatch(/sans pénalité/);
  }, LONG);

  it("financement manquant à l'échéance : annulation, contrat marqué annulé, piste d'audit conservée", async () => {
    const e = await engagement({ status: "contrat_signe", providerSigned: true, clientSigned: true, deadlines: { fundingDueAt: ago(HOUR) } });
    await SignatureService.addAuditEntry(e.contractId, "CLIENT_SIGNED", "Signature du client (fixture)");
    await processEngagementDeadlines();
    const m = await missionOf(e.missionId);
    expect(m.status).toBe("annulee");
    expect(m.defaultParty).toBe("client");
    expect(m.defaultKind).toBe("financement");
    const c = await prisma.prestationContract.findUniqueOrThrow({ where: { id: e.contractId } });
    expect(c.cancellationReason).toBe("defaut_financement");
    expect(c.cancelledAt).not.toBeNull();
    expect(c.clientSignedAt, "les signatures restent sur le contrat annulé").not.toBeNull();
    const audit = (await prisma.contractAuditEntry.findMany({ where: { contractId: e.contractId }, orderBy: { createdAt: "asc" } })).map((a) => a.event);
    expect(audit).toEqual(["CLIENT_SIGNED", "CONTRACT_CANCELLED_FUNDING_DEFAULT"]);
  }, LONG);

  it("échéance non atteinte : rien ne bouge", async () => {
    const e = await engagement({ status: "contrat_signe", providerSigned: true, clientSigned: true, deadlines: { fundingDueAt: later(HOUR) } });
    await processEngagementDeadlines();
    expect((await missionOf(e.missionId)).status).toBe("contrat_signe");
  }, LONG);
});

describe("sort de l'offre", () => {
  it("offre non expirée : elle reste ouverte aux candidatures, la place est de nouveau disponible", async () => {
    const e = await engagement({ status: "contrat_genere", deadlines: { firstSignatureDueAt: ago(HOUR) } });
    await processEngagementDeadlines();
    const annonce = await missionOf(e.annonceId);
    expect(annonce.status).toBe("publiee");
    expect(isOpenForApplications(annonce)).toBe(true);
  }, LONG);

  it("offre expirée : « expirée sans attribution », réserve accessible 7 jours, un candidat de la réserve peut être retenu", async () => {
    const e = await engagement({ annonceExpired: true, withReserve: true, status: "contrat_signe", providerSigned: true, clientSigned: true, deadlines: { fundingDueAt: ago(HOUR) } });
    expect(isReserveOpen(await missionOf(e.annonceId)), "avant : la réserve de 30 jours est échue").toBe(false);
    await processEngagementDeadlines();
    const annonce = await missionOf(e.annonceId);
    expect(annonce.status).toBe("expiree_sans_attribution");
    const window = annonce.reserveOpenUntil!.getTime() - Date.now();
    expect(window).toBeGreaterThan(7 * DAY - HOUR);
    expect(window).toBeLessThanOrEqual(7 * DAY);
    expect(isReserveOpen(annonce)).toBe(true);
    const notif = await prisma.missionNotification.findFirst({ where: { userId: ids.client, missionId: e.annonceId, type: "engagement_annule_defaut" } });
    expect(notif?.message).toMatch(/repêcher un candidat dans vos favoris/);

    const retained = await retainProposal({ annonceId: e.annonceId, proposalId: e.reserveProposalId! });
    expect(retained.ok, "le candidat de la réserve est retenu").toBe(true);
    if (retained.ok) missionIds.push(retained.engagementId);
    expect((await missionOf(e.annonceId)).status, "l'annonce redevient une annonce close ordinaire").toBe("annonce_close");
  }, LONG);
});

describe("dépôt en cours et confirmation tardive", () => {
  it("dépôt initié juste avant l'échéance : annulation suspendue jusqu'au résultat du PSP", async () => {
    // Échéance passée depuis 10 minutes, dépôt initié avant (« à 71 h 50 ») et toujours sans résultat.
    const e = await engagement({ status: "contrat_signe", providerSigned: true, clientSigned: true, deadlines: { fundingDueAt: ago(10 * 60 * 1000) } });
    const hold = await pendingHold(e.contractId);
    const r = await processEngagementDeadlines();
    expect(r.suspended).toBeGreaterThanOrEqual(1);
    expect((await missionOf(e.missionId)).status, "suspendu, pas annulé").toBe("contrat_signe");

    // Le PSP confirme pendant la suspension : la mission passe au séquestre et n'est plus annulable.
    expect((await confirm(hold.pspReference!, "hold_confirmed")).ok).toBe(true);
    expect((await missionOf(e.missionId)).status).toBe("fonds_sous_sequestre");
    await processEngagementDeadlines();
    expect((await missionOf(e.missionId)).status).toBe("fonds_sous_sequestre");
  }, LONG);

  it("au-delà des 30 minutes sans résultat : l'annulation s'applique", async () => {
    const e = await engagement({ status: "contrat_signe", providerSigned: true, clientSigned: true, deadlines: { fundingDueAt: ago(31 * 60 * 1000) } });
    await pendingHold(e.contractId);
    await processEngagementDeadlines();
    expect((await missionOf(e.missionId)).status).toBe("annulee");
  }, LONG);

  it("confirmation tardive après l'annulation : remboursement intégral automatique, aucun passage à fonds_sous_sequestre", async () => {
    const e = await engagement({ status: "contrat_signe", providerSigned: true, clientSigned: true, deadlines: { fundingDueAt: ago(HOUR) } });
    const hold = await pendingHold(e.contractId);
    await processEngagementDeadlines();
    expect((await missionOf(e.missionId)).status).toBe("annulee");

    expect((await confirm(hold.pspReference!, "hold_confirmed")).ok).toBe(true);
    expect((await missionOf(e.missionId)).status, "pas de réactivation d'office").toBe("annulee");
    const refund = await prisma.pspEscrowOperation.findFirstOrThrow({ where: { contractId: e.contractId, instructionType: "refund" } });
    expect(refund.amount, "remboursement intégral").toBe(50_000);
    if (refund.status === "pending") expect((await confirm(refund.pspReference!, "refund_confirmed")).ok).toBe(true);
    expect((await missionOf(e.missionId)).status, "le remboursement ne requalifie pas l'engagement").toBe("annulee");
    expect(await prisma.missionNotification.count({ where: { userId: ids.client, missionId: e.missionId, type: "depot_tardif_rembourse" } })).toBe(1);
  }, LONG);

  it("relance : proposée par le client, acceptée par le prestataire dans le délai → contrat_signe avec une nouvelle échéance", async () => {
    // Prestataire sans autre engagement : l'exclusivité ne s'oppose pas à la relance.
    const e = await engagement({ providerId: ids.freeProvider, status: "contrat_signe", providerSigned: true, clientSigned: true, deadlines: { fundingDueAt: ago(HOUR) } });
    await processEngagementDeadlines();
    expect((await acceptRelaunch(e.missionId, ids.freeProvider)).ok, "rien n'a été proposé").toBe(false);
    expect((await proposeRelaunch(e.missionId, ids.client)).ok).toBe(true);
    expect(await acceptRelaunch(e.missionId, ids.freeProvider)).toEqual({ ok: true });
    const m = await missionOf(e.missionId);
    expect(m.status).toBe("contrat_signe");
    expect(m.fundingDueAt!.getTime()).toBeGreaterThan(Date.now());
    expect(m.defaultParty).toBeNull();
    expect((await prisma.missionProposal.findUniqueOrThrow({ where: { id: e.proposalId } })).status).toBe("acceptee");
    expect((await prisma.prestationContract.findUniqueOrThrow({ where: { id: e.contractId } })).cancelledAt).toBeNull();
    const audit = (await prisma.contractAuditEntry.findMany({ where: { contractId: e.contractId } })).map((a) => a.event);
    expect(audit).toEqual(expect.arrayContaining(["CONTRACT_CANCELLED_FUNDING_DEFAULT", "CONTRACT_RELAUNCHED"]));
  }, LONG);

  it("relance refusée si le prestataire s'est engagé ailleurs entre-temps (exclusivité)", async () => {
    const e = await engagement({ status: "contrat_signe", providerSigned: true, clientSigned: true, deadlines: { fundingDueAt: ago(HOUR) } });
    await processEngagementDeadlines();
    await proposeRelaunch(e.missionId, ids.client);
    // Pendant ce temps, le prestataire a été retenu sur une autre mission, en cours.
    await engagement({ status: "fonds_sous_sequestre", providerSigned: true, clientSigned: true });
    expect(await acceptRelaunch(e.missionId, ids.provider)).toEqual({ ok: false, error: "active_negotiation_exists" });
    expect((await missionOf(e.missionId)).status).toBe("annulee");
  }, LONG);

  it("relance acceptée après le délai de 24 h : refusée", async () => {
    const e = await engagement({ status: "contrat_signe", providerSigned: true, clientSigned: true, deadlines: { fundingDueAt: ago(HOUR) } });
    await processEngagementDeadlines();
    await proposeRelaunch(e.missionId, ids.client);
    await prisma.mission.update({ where: { id: e.missionId }, data: { relaunchExpiresAt: ago(1000) } });
    const r = await acceptRelaunch(e.missionId, ids.provider);
    expect(r).toEqual({ ok: false, error: "relaunch_expired" });
    expect((await missionOf(e.missionId)).status).toBe("annulee");
  }, LONG);
});

describe("échéances stockées", () => {
  it("modifier la durée de configuration ne change pas l'échéance des missions en cours", async () => {
    // Échéance posée avec la durée d'origine (72 h).
    const e = await engagement({ status: "contrat_signe", providerSigned: true, clientSigned: true, deadlines: { fundingDueAt: fundingDueFrom() } });
    process.env.ENGAGEMENT_FUNDING_HOURS = "1";
    // Deux heures plus tard, la nouvelle durée (1 h) serait dépassée — l'échéance stockée, non.
    await processEngagementDeadlines(later(2 * HOUR));
    expect((await missionOf(e.missionId)).status).toBe("contrat_signe");
    // Une NOUVELLE échéance prend, elle, la nouvelle durée.
    expect(Math.round((fundingDueFrom().getTime() - Date.now()) / HOUR)).toBe(1);
  }, LONG);

  it("mission antérieure à la règle (aucune échéance) : l'échéance est posée à partir de maintenant, sans annulation", async () => {
    const e = await engagement({ status: "contrat_genere", providerSigned: true });
    await processEngagementDeadlines();
    const m = await missionOf(e.missionId);
    expect(m.status).toBe("contrat_genere");
    expect(m.counterSignatureDueAt!.getTime()).toBeGreaterThan(Date.now() + 47 * HOUR);
  }, LONG);

  it("échéance dépassée au moment d'une action : annulation immédiate, sans attendre le passage planifié", async () => {
    const e = await engagement({ status: "contrat_signe", providerSigned: true, clientSigned: true, deadlines: { fundingDueAt: ago(HOUR) } });
    expect(await enforceDeadlineNow(e.missionId)).toBe("financement");
    expect((await missionOf(e.missionId)).status).toBe("annulee");
  }, LONG);
});

describe("étape 3 — rappels avant échéance", () => {
  const remindersOf = (missionId: string) =>
    prisma.missionNotification.findMany({ where: { missionId, type: { startsWith: "rappel_" } }, orderBy: { createdAt: "asc" } });

  it("règle : le seuil le plus urgent franchi, une seule fois", () => {
    const now = new Date("2026-12-01T00:00:00Z");
    const due = new Date(now.getTime() + 30 * HOUR);
    expect(dueReminder("financement", due, [], now)).toEqual({ send: null, mark: [] });
    const at23 = new Date(due.getTime() - 23 * HOUR);
    expect(dueReminder("financement", due, [], at23)).toEqual({ send: 24, mark: [reminderKey("financement", 24, due)] });
    expect(dueReminder("financement", due, [reminderKey("financement", 24, due)], at23)).toEqual({ send: null, mark: [] });
    // Premier passage tardif (5 h restantes, rien d'envoyé) : un seul rappel, les deux seuils marqués.
    const at5 = new Date(due.getTime() - 5 * HOUR);
    expect(dueReminder("financement", due, [], at5)).toEqual({
      send: 6,
      mark: [reminderKey("financement", 24, due), reminderKey("financement", 6, due)],
    });
    expect(dueReminder("financement", due, [], new Date(due.getTime() + 1))).toEqual({ send: null, mark: [] });
  });

  it("signature du prestataire : rappels à 24 h puis 6 h, au prestataire, sans doublon", async () => {
    const due = later(48 * HOUR);
    const e = await engagement({ status: "contrat_genere", deadlines: { firstSignatureDueAt: due } });
    await sendDeadlineReminders(new Date(due.getTime() - 30 * HOUR));
    expect(await remindersOf(e.missionId)).toHaveLength(0);
    await sendDeadlineReminders(new Date(due.getTime() - 23 * HOUR));
    await sendDeadlineReminders(new Date(due.getTime() - 22 * HOUR));
    let sent = await remindersOf(e.missionId);
    expect(sent).toHaveLength(1);
    expect(sent[0].userId).toBe(ids.provider);
    expect(sent[0].type).toBe("rappel_premiere_signature");
    await sendDeadlineReminders(new Date(due.getTime() - 5 * HOUR));
    sent = await remindersOf(e.missionId);
    expect(sent).toHaveLength(2);
    // Le texte annonce le temps réellement restant (5 h ici), pas le seuil franchi.
    expect(sent[1].message).toMatch(/il vous reste 5 heures/);
  }, LONG);

  it("contre-signature et financement : rappels au client", async () => {
    const dueSign = later(10 * HOUR);
    const sign = await engagement({ status: "contrat_genere", providerSigned: true, deadlines: { counterSignatureDueAt: dueSign } });
    const dueFund = later(10 * HOUR);
    const fund = await engagement({ status: "contrat_signe", providerSigned: true, clientSigned: true, deadlines: { fundingDueAt: dueFund } });
    await sendDeadlineReminders(new Date(dueSign.getTime() - 20 * HOUR + 10 * HOUR));
    const [a] = await remindersOf(sign.missionId);
    const [b] = await remindersOf(fund.missionId);
    expect(a.userId).toBe(ids.client);
    expect(a.type).toBe("rappel_contre_signature");
    expect(b.userId).toBe(ids.client);
    expect(b.type).toBe("rappel_financement");
  }, LONG);

  it("aucun rappel une fois signé ou financé", async () => {
    // Le prestataire a signé : plus de rappel de première signature, même si l'ancienne échéance approche.
    const signed = await engagement({
      status: "contrat_genere",
      providerSigned: true,
      deadlines: { firstSignatureDueAt: later(5 * HOUR), counterSignatureDueAt: later(47 * HOUR) },
    });
    // Financé : la mission a quitté l'attente.
    const funded = await engagement({ status: "fonds_sous_sequestre", providerSigned: true, clientSigned: true, deadlines: { fundingDueAt: later(5 * HOUR) } });
    await sendDeadlineReminders();
    expect(await remindersOf(signed.missionId)).toHaveLength(0);
    expect(await remindersOf(funded.missionId)).toHaveLength(0);
  }, LONG);
});

describe("fiabilité d'engagement du prestataire — le défaut de signature compte comme un désistement", () => {
  it("règle : paliers neutres", () => {
    expect(reliabilityLevel(0, 0)).toBeNull();
    expect(reliabilityLevel(0, 3)).toBe("tenus");
    expect(reliabilityLevel(1, 4)).toBe("occasionnel");
    expect(reliabilityLevel(1, 2)).toBe("repetes");
    expect(reliabilityLevel(2, 10)).toBe("repetes");
  });

  it("un défaut de première signature dégrade la fiabilité du prestataire ; un défaut du client, non", async () => {
    const before = (await providerReliability([ids.freeProvider])).get(ids.freeProvider);
    // Défaut du CLIENT (financement) sur un engagement du prestataire libre : ne lui est pas imputé.
    const clientFault = await engagement({ providerId: ids.freeProvider, status: "contrat_signe", providerSigned: true, clientSigned: true, deadlines: { fundingDueAt: ago(HOUR) } });
    await processEngagementDeadlines();
    expect((await missionOf(clientFault.missionId)).defaultParty).toBe("client");
    const afterClientFault = (await providerReliability([ids.freeProvider])).get(ids.freeProvider);
    expect(afterClientFault, "aucun désistement imputé au prestataire").toBe("tenus");
    expect(before === null || before === "tenus").toBe(true);

    // Défaut du PRESTATAIRE (première signature) : compté comme un désistement.
    const providerFault = await engagement({ providerId: ids.freeProvider, status: "contrat_genere", deadlines: { firstSignatureDueAt: ago(HOUR) } });
    await processEngagementDeadlines();
    expect((await missionOf(providerFault.missionId)).defaultParty).toBe("prestataire");
    expect(["occasionnel", "repetes"]).toContain((await providerReliability([ids.freeProvider])).get(ids.freeProvider));
  }, LONG);
});
