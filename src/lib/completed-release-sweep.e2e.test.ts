/**
 * Versement à la FIN de la mission (2026-11-25) : une mission constatée à 100 % mais pas encore
 * versée (ex. passée à 100 % avant la clôture automatique) est libérée par le balayage planifié —
 * jamais tant qu'un litige est pendant.
 * Mise en place (mission publiée → contrat signé → fonds séquestrés) reprise de
 * deliverable-no-jalon.e2e.test.ts.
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
import { POST as appreciatePost } from "@/app/api/missions/[id]/deliverable/[attachmentId]/appreciate/route";
import { POST as observeProgressPost } from "@/app/api/missions/[id]/observe-progress/route";
import { runTacitAcceptanceForContract, findDueTacitContractIds } from "@/lib/tacit-acceptance";
import { operateVirtualPsp } from "@/lib/psp-virtual";
import { prisma } from "@/lib/db";
import { givePayoutAccount } from "@/test/payout-fixture";

const RUN = Date.now();
const CLIENT_EMAIL = `e2e-sweep100-client-${RUN}@flexwork.test`;
const PROVIDER_EMAIL = `e2e-sweep100-provider-${RUN}@flexwork.test`;
const PASSPHRASE = "passphrase-e2e-sweep100-2026";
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

describe("Versement automatique d'une mission terminée", () => {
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

  it("100 % sans versement → libéré par le balayage, sauf litige pendant", async () => {
    const at = { params: Promise.resolve({ id: missionId }) };
    authAs(providerId);
    expect((await deliverablePost(proofForm("photo", { file: true }), at)).status).toBe(200);
    expect((await deliverableSubmitPost(postReq({}), at)).status).toBe(200);
    authAs(clientId);
    const [proof] = await prisma.missionAttachment.findMany({ where: { missionId } });
    expect((await appreciatePost(postReq({ action: "validee" }), { params: Promise.resolve({ id: missionId, attachmentId: proof.id }) })).status).toBe(200);
    // 100 % constatés SANS point d'étape : aucune validation finale n'est partie.
    expect((await observeProgressPost(postReq({ progress: 100 }), at)).status).toBe(200);
    expect(await prisma.pspEscrowOperation.count({ where: { contractId, instructionType: "release" } })).toBe(0);

    // Litige pendant : rien n'est versé, et le contrat n'est même pas sélectionné.
    await prisma.mission.update({ where: { id: missionId }, data: { status: "mediation_ouverte" } });
    expect(await findDueTacitContractIds()).not.toContain(contractId);
    const blocked = await runTacitAcceptanceForContract(contractId);
    expect(blocked.applied).toBe(0);
    expect(await prisma.pspEscrowOperation.count({ where: { contractId, instructionType: "release" } })).toBe(0);

    // Litige levé (statut seulement, sans médiation enregistrée) : un CONSTAT à 100 % ne vaut pas
    // validation — rien n'est versé tant que le client n'a pas enregistré son point d'étape.
    await prisma.mission.update({ where: { id: missionId }, data: { status: "livrable_soumis" } });
    expect((await runTacitAcceptanceForContract(contractId)).applied).toBe(0);
    expect(await prisma.pspEscrowOperation.count({ where: { contractId, instructionType: "release" } })).toBe(0);

    // Validation EXPLICITE du client (point d'étape à 100 % dont la clôture immédiate aurait
    // échoué) : la mission terminée est alors versée sans attendre le délai contractuel.
    await prisma.progressCheckpoint.create({ data: { missionId, jalonId: null, progress: 100, validatedById: clientId } });
    expect(await findDueTacitContractIds()).toContain(contractId);
    const report = await runTacitAcceptanceForContract(contractId);
    expect(report.applied).toBe(1);
    const op = await prisma.pspEscrowOperation.findFirstOrThrow({ where: { contractId, instructionType: "release" } });
    expect((await operateVirtualPsp("release", op.pspReference!)).ok).toBe(true);
    expect((await prisma.mission.findUniqueOrThrow({ where: { id: missionId } })).status).toBe("cloturee");
    expect(await prisma.missionNotification.count({ where: { missionId, type: "deliverable_completed_released" } })).toBeGreaterThan(0);
  });
});
