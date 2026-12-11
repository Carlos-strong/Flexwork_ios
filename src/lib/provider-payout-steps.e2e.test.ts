/**
 * Étapes de paiement côté prestataire (2026-11-26) + libération AUTOMATIQUE appelée directement
 * (le worker pg-boss ne tourne pas en local) :
 *   livrable soumis → « en revue client » avec l'échéance de libération automatique ;
 *   litige → étape masquée, rien n'est libéré ;
 *   délai d'acceptation tacite écoulé → ordre de versement émis → « versement en cours » ;
 *   confirmation PSP → « versement effectué ».
 * L'avancement à 100 % ne fait entrer dans AUCUNE étape de paiement à lui seul.
 * Mise en place reprise de deliverable-no-jalon.e2e.test.ts.
 */

import { describe, expect, it, beforeAll, afterAll, vi } from "vitest";

const mockAuth = vi.fn();
vi.mock("@/auth", () => ({ auth: () => mockAuth() }));

import { POST as missionPost } from "@/app/api/missions/route";
import { POST as proposalPost } from "@/app/api/missions/[id]/proposals/route";
import { POST as acceptPost } from "@/app/api/missions/[id]/proposals/[proposalId]/accept/route";
import { POST as certPost } from "@/app/api/signature/certificate/route";
import { POST as signPost } from "@/app/api/signature/sign/route";
import { POST as escrowHoldPost } from "@/app/api/missions/[id]/escrow/hold/route";
import { POST as deliverablePost } from "@/app/api/missions/[id]/deliverable/route";
import { POST as deliverableSubmitPost } from "@/app/api/missions/[id]/deliverable/submit/route";
import { GET as providerSummaryGet } from "@/app/api/dashboard/provider-summary/route";
import { GET as myProposalsGet } from "@/app/api/dashboard/my-proposals/route";
import { GET as archivesGet } from "@/app/api/missions/archives/route";
import { runTacitAcceptanceForContract, findDueTacitContractIds } from "@/lib/tacit-acceptance";
import { operateVirtualPsp } from "@/lib/psp-virtual";
import { prisma } from "@/lib/db";
import { givePayoutAccount } from "@/test/payout-fixture";

const RUN = Date.now();
const CLIENT_EMAIL = `e2e-paysteps-client-${RUN}@flexwork.test`;
const PROVIDER_EMAIL = `e2e-paysteps-provider-${RUN}@flexwork.test`;
const PASSPHRASE = "passphrase-e2e-paysteps-2026";
const BUDGET = 80000;

let clientId: string;
let providerId: string;
let missionId: string;
let proposalId: string;
let contractId: string;

function authAs(userId: string) {
  mockAuth.mockResolvedValue({ user: { id: userId, email: `${userId}@flexwork.test`, name: "Testeur", role: "client" } });
}
function postReq(body: unknown): Request {
  return new Request("http://localhost/api", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}
function proofForm(category: string, opts: { file?: boolean; note?: string } = {}): Request {
  const fd = new FormData();
  fd.append("category", category);
  if (opts.file) fd.append("file", new File([new Blob(["contenu de test"])], "preuve.jpg", { type: "image/jpeg" }));
  if (opts.note) fd.append("note", opts.note);
  return new Request("http://localhost/api", { method: "POST", body: fd });
}

async function cleanup() {
  await prisma.contractAuditEntry.deleteMany({ where: { contract: { missionId } } });
  await prisma.contractSignature.deleteMany({ where: { contract: { missionId } } });
  await prisma.pspEscrowOperation.deleteMany({ where: { contract: { missionId } } });
  await prisma.missionAttachment.deleteMany({ where: { missionId } });
  await prisma.prestationContract.deleteMany({ where: { missionId } });
  await prisma.missionProposal.deleteMany({ where: { missionId } });
  await prisma.mission.deleteMany({ where: { id: missionId } });
  await prisma.digitalCertificate.deleteMany({ where: { userId: { in: [clientId, providerId] } } });
  await prisma.user.deleteMany({ where: { id: { in: [clientId, providerId] } } });
}

beforeAll(async () => {
  process.env.NEXT_PUBLIC_APP_ENV = "development";
  delete process.env.ESCROW_STUB_AUTOCONFIRM;

  const client = await prisma.user.create({
    data: { email: CLIENT_EMAIL, tel: `+229${RUN}4`, role: "client", status: "active", country: "BJ", firstname: "E2E", lastname: "ClientNJ", kycStatus: "verifie", telVerified: true },
  });
  const provider = await prisma.user.create({
    data: { email: PROVIDER_EMAIL, tel: `+229${RUN}5`, role: "expert_digital", status: "active", country: "BJ", firstname: "E2E", lastname: "PrestataireNJ", kycStatus: "verifie", telVerified: true },
  });
  clientId = client.id;
  providerId = provider.id;
  await givePayoutAccount(providerId);

  await prisma.featureFlag.upsert({
    where: { key_zone: { key: "psp_montage_valide", zone: "BJ" } },
    update: { enabled: true },
    create: { key: "psp_montage_valide", zone: "BJ", enabled: true },
  });
});

afterAll(async () => {
  await cleanup();
  delete process.env.ESCROW_STUB_AUTOCONFIRM;
});

describe("Étapes de paiement du prestataire", () => {
  it("N1 — mission publiée, candidature acceptée, contrat SANS jalon signé, fonds sous séquestre", async () => {
    authAs(clientId);
    const m = await missionPost(postReq({
      titre: "Refonte identité visuelle", description: "Logo, charte graphique et déclinaisons print/web.",
      domaine: "design", mode: "distance", budgetType: "FIXED", budget: BUDGET, currency: "XOF", delaiJours: 10,
      professionalType: "EXPERT_DIGITAL", level: "Senior", status: "publiee",
    }));
    expect(m.status).toBe(200);
    missionId = (await m.json()).id;

    authAs(providerId);
    const p = await proposalPost(postReq({ montant: BUDGET, message: "Je peux livrer sous 10 jours." }), { params: Promise.resolve({ id: missionId }) });
    expect(p.status).toBe(200);
    proposalId = (await p.json()).id;

    authAs(clientId);
    const acc = await acceptPost(postReq({}), { params: Promise.resolve({ id: missionId, proposalId }) });
    expect(acc.status).toBe(200);
    // Le parcours se poursuit sur l'ENGAGEMENT créé pour le prestataire retenu (2026-11-10).
    missionId = (await acc.json()).engagementId;

    // Contrat SANS jalon, généré AUTOMATIQUEMENT à l'acceptation (2026-11-25).
    const contract = await prisma.prestationContract.findUniqueOrThrow({ where: { missionId }, include: { jalons: true } });
    contractId = contract.id;
    expect(contract.jalons.length).toBe(0);

    authAs(providerId);
    const certP = await certPost(postReq({ commonName: "E2E Prestataire NJ", email: PROVIDER_EMAIL, passphrase: PASSPHRASE }));
    const providerCertId = (await certP.json()).data.id;
    authAs(clientId);
    const certC = await certPost(postReq({ commonName: "E2E Client NJ", email: CLIENT_EMAIL, passphrase: PASSPHRASE }));
    const clientCertId = (await certC.json()).data.id;

    authAs(providerId);
    expect((await signPost(postReq({ contractId, certificateId: providerCertId, passphrase: PASSPHRASE }))).status).toBe(200);
    authAs(clientId);
    const s2 = await signPost(postReq({ contractId, certificateId: clientCertId, passphrase: PASSPHRASE }));
    expect(s2.status).toBe(200);

    // Contrat sans jalon : la contre-signature ne finance plus rien (2026-11-25) — le client
    // dépose les fonds depuis la page séquestre, confirmés ici via la PSP virtuelle.
    expect(await prisma.pspEscrowOperation.count({ where: { contractId } })).toBe(0);
    expect((await escrowHoldPost(postReq({}), { params: Promise.resolve({ id: missionId }) })).status).toBe(200);
    const holdOp = await prisma.pspEscrowOperation.findFirstOrThrow({ where: { contractId, instructionType: "hold" } });
    expect((await operateVirtualPsp("authorize", holdOp.pspReference!)).ok).toBe(true);

    const mission = await prisma.mission.findUniqueOrThrow({ where: { id: missionId } });
    expect(mission.status).toBe("fonds_sous_sequestre");
  });

  async function payoutSeenByProvider() {
    authAs(providerId);
    const res = await providerSummaryGet();
    expect(res.status).toBe(200);
    const body = await res.json();
    const row = [...body.inProgress, ...body.completed].find((m: { id: string }) => m.id === missionId);
    return row?.payout as { step: string | null; litige: boolean; anomaly: boolean; paid: number; pending: number; autoReleaseAt: string | null; disputedReview?: boolean; blockers: { code: string; who: string | null; yours: boolean; until?: string | null }[] };
  }

  it("revue → litige gelé → libération automatique (délai tacite) → versement en cours → effectué", async () => {
    const at = { params: Promise.resolve({ id: missionId }) };
    // Avant toute soumission : aucune étape de paiement.
    expect((await payoutSeenByProvider()).step).toBeNull();

    authAs(providerId);
    expect((await deliverablePost(proofForm("photo", { file: true }), at)).status).toBe(200);
    // Soumission À 100 % : seule à faire courir le délai d'acceptation tacite (2026-12-02).
    await prisma.mission.update({ where: { id: missionId }, data: { declaredProgress: 100 } });
    expect((await deliverableSubmitPost(postReq({}), at)).status).toBe(200);

    // Livrée — en revue client, avec l'échéance de libération automatique (soumission + délai).
    const contract = await prisma.prestationContract.findUniqueOrThrow({ where: { id: contractId } });
    const mission = await prisma.mission.findUniqueOrThrow({ where: { id: missionId } });
    let payout = await payoutSeenByProvider();
    expect(payout.step).toBe("revue");
    expect(new Date(payout.autoReleaseAt!).getTime()).toBe(mission.submittedAt!.getTime() + contract.acceptanceDeadlineDays * 86400000);
    expect(payout.pending).toBe(0);
    // Raisons du versement non effectif : la validation du client n'en est pas une (2026-12-02),
    // elle fait partie du déroulé de la gestion de la mission.
    expect(payout.blockers).toEqual([]);
    // Compte de versement en vérification : seule raison affichée.
    await prisma.payoutAccount.update({ where: { userId: providerId }, data: { status: "en_attente" } });
    expect((await payoutSeenByProvider()).blockers.map((b) => b.code)).toEqual(["compte_en_attente"]);
    // Même raisons sur la carte « Suivi de mes candidatures » du tableau de bord.
    authAs(providerId);
    const cards = (await (await myProposalsGet()).json()).items as { mission: { id: string; payoutBlockers: { code: string }[] } }[];
    expect(cards.find((c) => c.mission.id === missionId)?.mission.payoutBlockers.map((b) => b.code)).toEqual(["compte_en_attente"]);
    await prisma.payoutAccount.update({ where: { userId: providerId }, data: { status: "verifie" } });

    // Délai écoulé : soumission antidatée au-delà de l'échéance.
    await prisma.mission.update({
      where: { id: missionId },
      data: {
        submittedAt: new Date(Date.now() - (contract.acceptanceDeadlineDays + 1) * 86400000),
        completeSubmittedAt: new Date(Date.now() - (contract.acceptanceDeadlineDays + 1) * 86400000),
      },
    });

    // Litige : l'étape disparaît derrière l'indicateur, et la libération automatique est gelée.
    await prisma.mission.update({ where: { id: missionId }, data: { status: "mediation_ouverte" } });
    payout = await payoutSeenByProvider();
    expect(payout).toMatchObject({ litige: true, step: null, autoReleaseAt: null });
    expect(payout.blockers.map((b) => b.code)).toEqual(["litige"]);
    expect((await runTacitAcceptanceForContract(contractId)).applied).toBe(0);
    expect(await prisma.pspEscrowOperation.count({ where: { contractId, instructionType: "release" } })).toBe(0);

    // Litige CLOS (médiation enregistrée pendant la revue, mission rendue à « livrable soumis »
    // avec l'ANCIENNE date de soumission, délai écoulé) : AUCUNE libération automatique — ni
    // sélection par le worker, ni versement à l'appel direct. L'échéance n'est plus annoncée.
    const mediation = await prisma.mediation.create({
      data: {
        contractId, openedById: clientId, reason: "Désaccord sur la conformité",
        previousStatus: "livrable_soumis", outcome: "no_agreement", closedAt: new Date(),
      },
    });
    await prisma.mission.update({ where: { id: missionId }, data: { status: "livrable_soumis" } });
    expect(await findDueTacitContractIds()).not.toContain(contractId);
    const blockedAfterDispute = await runTacitAcceptanceForContract(contractId);
    expect(blockedAfterDispute.applied).toBe(0);
    expect(blockedAfterDispute.skipped).toEqual([expect.objectContaining({ reason: "disputed_submission" })]);
    expect(await prisma.pspEscrowOperation.count({ where: { contractId, instructionType: "release" } })).toBe(0);
    payout = await payoutSeenByProvider();
    expect(payout).toMatchObject({ step: "revue", autoReleaseAt: null, disputedReview: true });

    // NOUVELLE soumission du prestataire après le litige : le délai repart de zéro.
    authAs(providerId);
    expect((await deliverablePost(proofForm("photo", { file: true }), at)).status).toBe(200);
    await prisma.mission.update({ where: { id: missionId }, data: { declaredProgress: 100 } });
    expect((await deliverableSubmitPost(postReq({}), at)).status).toBe(200);
    const resubmitted = await prisma.mission.findUniqueOrThrow({ where: { id: missionId } });
    expect(resubmitted.submittedAt!.getTime()).toBeGreaterThan(mediation.createdAt.getTime());
    payout = await payoutSeenByProvider();
    expect(new Date(payout.autoReleaseAt!).getTime()).toBe(resubmitted.submittedAt!.getTime() + contract.acceptanceDeadlineDays * 86400000);
    expect(await findDueTacitContractIds()).not.toContain(contractId); // délai neuf, pas encore écoulé

    // Ce nouveau délai écoulé (litige antérieur à cette soumission) : libération automatique.
    await prisma.mediation.update({ where: { id: mediation.id }, data: { createdAt: new Date(Date.now() - (contract.acceptanceDeadlineDays + 3) * 86400000) } });
    await prisma.mission.update({
      where: { id: missionId },
      data: {
        submittedAt: new Date(Date.now() - (contract.acceptanceDeadlineDays + 1) * 86400000),
        completeSubmittedAt: new Date(Date.now() - (contract.acceptanceDeadlineDays + 1) * 86400000),
      },
    });
    expect(await findDueTacitContractIds()).toContain(contractId);
    const report = await runTacitAcceptanceForContract(contractId);
    expect(report.applied).toBe(1);
    payout = await payoutSeenByProvider();
    expect(payout.step).toBe("en_cours");
    expect(payout.pending).toBeGreaterThan(0);
    expect(payout.blockers.map((b) => b.code)).toEqual(["psp_attente"]);

    // Confirmation PSP (webhook) → versement effectué, montant net versé.
    const op = await prisma.pspEscrowOperation.findFirstOrThrow({ where: { contractId, instructionType: "release" } });
    expect((await operateVirtualPsp("release", op.pspReference!)).ok).toBe(true);
    // Crédité : la mission est définitivement clôturée — elle quitte les missions du prestataire
    // et sa carte de suivi, et ne vit plus que dans ses Archives (2026-11-29).
    expect((await prisma.mission.findUniqueOrThrow({ where: { id: missionId } })).status).toBe("cloturee");
    expect(await payoutSeenByProvider()).toBeUndefined();
    authAs(providerId);
    const finalCards = (await (await myProposalsGet()).json()).items as { mission: { id: string } }[];
    expect(finalCards.some((c) => c.mission.id === missionId)).toBe(false);
    const archives = (await (await archivesGet()).json()).items as { id: string; role: string; paid: number; reviewed: boolean }[];
    const confirmed = (await prisma.pspEscrowOperation.findUniqueOrThrow({ where: { id: op.id } })).amount;
    expect(archives.find((a) => a.id === missionId)).toMatchObject({ role: "prestataire", paid: confirmed, reviewed: false });

    // Clôture annoncée aux DEUX parties, une seule fois (src/lib/mission-closure.ts) : le client
    // apprend que le prestataire est crédité, que la mission est archivée, qu'il peut donner son avis.
    const closed = await prisma.notification.findMany({ where: { missionId, type: "mission_cloturee" }, select: { userId: true, message: true } });
    expect(closed.map((n) => n.userId).sort()).toEqual([clientId, providerId].sort());
    expect(closed.find((n) => n.userId === clientId)!.message).toMatch(/a été crédité .* clôturée et archivée/);
    // Rejouer la confirmation ne renotifie personne.
    await operateVirtualPsp("release", op.pspReference!);
    expect(await prisma.notification.count({ where: { missionId, type: "mission_cloturee" } })).toBe(2);

    // Côté client : même mission, dans SES Archives, avec le montant versé.
    authAs(clientId);
    const clientArchives = (await (await archivesGet()).json()).items as { id: string; role: string; paid: number }[];
    expect(clientArchives.find((a) => a.id === missionId)).toMatchObject({ role: "client", paid: confirmed });
  });
});
