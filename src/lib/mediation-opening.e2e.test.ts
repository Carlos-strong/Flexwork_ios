/**
 * Ouverture structurée d'un litige (maquette « Ouvrir un litige », 2026-11-27) jouée sur la
 * vraie route : envoi multipart avec pièce, dossier relu par les deux parties, pièce servie
 * par URL signée aux seuls signataires et admins médiation.
 */

import { describe, expect, it, beforeAll, afterAll, vi } from "vitest";

const mockAuth = vi.fn();
vi.mock("@/auth", () => ({ auth: () => mockAuth() }));

import { POST as mediationPost, GET as mediationGet } from "@/app/api/missions/[id]/mediation/route";
import { GET as fileGet } from "@/app/api/files/[token]/route";
import { GET as settingsGet, PUT as settingsPut } from "@/app/api/admin/settings/route";
import { prisma } from "@/lib/db";
import { deleteStoredFile } from "@/lib/storage";
import { readMediationElements } from "@/lib/mediation-opening";
import { randomUUID } from "crypto";

const RUN = Date.now();
let clientId: string;
let providerId: string;
let otherCandidateId: string;
let adminId: string;
let supervisorId: string;
let missionId: string;

function authAs(userId: string) {
  mockAuth.mockResolvedValue({ user: { id: userId, email: `${userId}@flexwork.test`, name: "Testeur" } });
}
const at = () => ({ params: Promise.resolve({ id: missionId }) });

function multipart(payload: unknown, files: File[] = []): Request {
  const form = new FormData();
  form.set("payload", JSON.stringify(payload));
  for (const f of files) form.append("pieces", f);
  return new Request("http://localhost/api", { method: "POST", body: form });
}

const opening = {
  motif: "incomplet",
  description: "La moitié des luminaires prévus au cahier des charges n'a pas été posée.",
  proposal: "repartition",
  providerSharePercent: 40,
};

beforeAll(async () => {
  const mk = (n: number, extra: object = {}) =>
    prisma.user.create({
      data: { email: `e2e-litige-${n}-${RUN}@flexwork.test`, tel: `+229${RUN}${n}`, role: "client", status: "active", country: "BJ", firstname: "E2E", lastname: `U${n}`, kycStatus: "verifie", telVerified: true, ...extra },
    });
  clientId = (await mk(1)).id;
  providerId = (await mk(2, { role: "expert_digital" })).id;
  otherCandidateId = (await mk(3, { role: "expert_digital" })).id;
  adminId = (await mk(4, { isAdmin: true, adminRole: "mediation" })).id;
  supervisorId = (await mk(5, { isAdmin: true, adminRole: "superviseur" })).id;
  // Réglage remis au défaut : un autre test ou un essai manuel a pu le modifier.
  await prisma.platformSetting.deleteMany({ where: { key: "mediation.negotiation_hours" } });

  const mission = await prisma.mission.create({
    data: { clientId, titre: `E2E litige ${randomUUID().slice(0, 8)}`, description: "Mission de test du litige.", domaine: "developpement", budget: 60000, currency: "XOF", delaiJours: 30, status: "livrable_soumis" },
  });
  missionId = mission.id;
  await prisma.missionProposal.createMany({
    data: [
      { missionId, providerId, montant: 60000, status: "acceptee" },
      { missionId, providerId: otherCandidateId, montant: 55000, status: "refusee" },
    ],
  });
  const contract = await prisma.prestationContract.create({
    data: { missionId, clientId, providerId, termsSnapshot: { prix: 60000 }, currentHash: `hash_${randomUUID()}`, clientSignedAt: new Date(), providerSignedAt: new Date() },
  });
  await prisma.pspEscrowOperation.create({
    data: { contractId: contract.id, pspName: "psp-virtuelle", pspReference: `hold_${randomUUID()}`, amount: 60000, currency: "XOF", instructionType: "hold", status: "confirmed", pspConfirmedAt: new Date() },
  });
});

afterAll(async () => {
  const meds = await prisma.mediation.findMany({ where: { contract: { missionId } } });
  for (const m of meds) for (const p of readMediationElements(m.clientElements)?.pieces ?? []) await deleteStoredFile(p.path).catch(() => {});
  await prisma.pspEscrowOperation.deleteMany({ where: { contract: { missionId } } });
  await prisma.prestationContract.deleteMany({ where: { missionId } });
  await prisma.missionProposal.deleteMany({ where: { missionId } });
  await prisma.mission.deleteMany({ where: { id: missionId } });
  await prisma.platformSetting.deleteMany({ where: { key: "mediation.negotiation_hours" } });
  await prisma.adminAuditLog.deleteMany({ where: { adminId: { in: [adminId, supervisorId] } } });
  await prisma.user.deleteMany({ where: { id: { in: [clientId, providerId, otherCandidateId, adminId, supervisorId] } } });
});

describe("Ouvrir un litige — formulaire structuré", () => {
  it("annonce le montant qui sera gelé avant l'ouverture", async () => {
    authAs(clientId);
    const body = await (await mediationGet(new Request("http://localhost/api"), at())).json();
    expect(body).toMatchObject({ role: "client", heldAmount: 60000, currency: "XOF", negotiationHours: 14, canOpen: true, items: [] });
  });

  it("refuse une proposition réservée à l'autre partie et une pièce d'un type interdit", async () => {
    authAs(clientId);
    const r1 = await mediationPost(multipart({ ...opening, proposal: "liberation_totale", providerSharePercent: undefined }), at());
    expect((await r1.json()).error).toBe("proposal_not_allowed");
    const exe = new File(["MZ"], "outil.exe", { type: "application/x-msdownload" });
    const r2 = await mediationPost(multipart(opening, [exe]), at());
    expect((await r2.json()).error).toBe("piece_type_not_allowed");
    expect(await prisma.mediation.count({ where: { contract: { missionId } } })).toBe(0);
  });

  it("ouvre le litige, range le dossier côté client et compose un motif lisible", async () => {
    authAs(clientId);
    const photo = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], "plafond.jpg", { type: "image/jpeg" });
    const res = await mediationPost(multipart(opening, [photo]), at());
    expect(res.status).toBe(200);
    const created = await res.json();
    // Échéance figée à l'ouverture : 14 h par défaut.
    const hours = (new Date(created.negotiationDeadline).getTime() - new Date(created.createdAt).getTime()) / 3_600_000;
    expect(hours).toBeCloseTo(14, 2);
    expect(created.reason).toContain("[Travail incomplet]");
    expect(created.reason).toContain("40 % au prestataire, 60 % au client");
    expect(created.providerElements).toBeNull();
    expect((await prisma.mission.findUniqueOrThrow({ where: { id: missionId } })).status).toBe("mediation_ouverte");
  });

  it("prévient les deux parties, et personne d'autre", async () => {
    const notes = await prisma.notification.findMany({ where: { missionId, type: "litige_ouvert" } });
    expect(notes.map((n) => n.userId).sort()).toEqual([clientId, providerId].sort());
    const other = notes.find((n) => n.userId === providerId)!;
    expect(other.message).toContain("Le client a ouvert un litige");
    expect(other.message).toContain("gelés");
  });

  it("le prestataire relit le dossier et la pièce ; un candidat écarté, non", async () => {
    authAs(providerId);
    const body = await (await mediationGet(new Request("http://localhost/api"), at())).json();
    expect(body.role).toBe("provider");
    expect(body.canOpen).toBe(false);
    const el = body.items[0].clientElements;
    expect(el).toMatchObject({ motif: "incomplet", proposal: "repartition", providerSharePercent: 40 });
    expect(el.pieces).toHaveLength(1);
    expect(el.pieces[0].url).toMatch(/^\/api\/files\//);
    expect(JSON.stringify(body)).not.toContain("mission-attachments/"); // aucun chemin de stockage brut

    const token = el.pieces[0].url.split("/").pop();
    const req = () => new Request("http://localhost/api");
    const ok = await fileGet(req(), { params: Promise.resolve({ token }) });
    expect(ok.status).toBe(200);
    expect(ok.headers.get("Content-Type")).toBe("image/jpeg");

    authAs(adminId);
    expect((await fileGet(req(), { params: Promise.resolve({ token }) })).status).toBe(200);

    authAs(otherCandidateId);
    expect((await fileGet(req(), { params: Promise.resolve({ token }) })).status).toBe(404);
  });
});

describe("Délai de négociation — réglage admin", () => {
  const put = (value: number, justification = "Ajustement de test") =>
    settingsPut(new Request("http://localhost/api", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key: "mediation.negotiation_hours", value, justification }) }));

  it("le superviseur lit le réglage mais ne le modifie pas", async () => {
    authAs(supervisorId);
    const items = (await (await settingsGet()).json()).items;
    expect(items.find((i: { key: string }) => i.key === "mediation.negotiation_hours")).toMatchObject({ value: 14, defaultValue: 14 });
    expect((await put(48)).status).toBe(403);
  });

  it("l'admin médiation le modifie dans les bornes, avec justification journalisée", async () => {
    authAs(adminId);
    expect((await put(0)).status).toBe(400);
    expect((await put(48, " ")).status).toBe(400);
    expect((await put(48)).status).toBe(200);
    const log = await prisma.adminAuditLog.findFirstOrThrow({ where: { adminId, action: "platform_setting_update" } });
    expect(log.justification).toContain("14 → 48");

    authAs(clientId);
    const body = await (await mediationGet(new Request("http://localhost/api"), at())).json();
    expect(body.negotiationHours).toBe(48);
    // Le litige déjà ouvert garde son échéance de 14 h.
    const m = body.items[0];
    expect((new Date(m.negotiationDeadline).getTime() - new Date(m.createdAt).getTime()) / 3_600_000).toBeCloseTo(14, 2);
  });
});
