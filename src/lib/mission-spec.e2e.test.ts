/**
 * Cahier des charges d'une mission (2026-12-16) — vraies routes, vraie base. Les FICHIERS du
 * cahier des charges ne s'ouvrent qu'au client, aux candidats et aux comptes à l'identité
 * vérifiée tant que l'annonce est publiée ; un livrable (isSpec = false) reste réservé aux
 * parties, même pour un compte vérifié.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const mockAuth = vi.fn();
vi.mock("@/auth", () => ({ auth: () => mockAuth() }));

import { GET as specGet } from "@/app/api/missions/[id]/spec-files/route";
import { GET as filesGet } from "@/app/api/files/[token]/route";
import { prisma } from "@/lib/db";
import { deleteStoredFile, saveMissionAttachment, signPrivateFileToken } from "@/lib/storage";

const RUN = Date.now();
const as = (userId: string | null) => mockAuth.mockResolvedValue(userId ? { user: { id: userId } } : null);
const users: Record<"client" | "verified" | "unverified" | "candidate", string> = { client: "", verified: "", unverified: "", candidate: "" };
const missions: Record<"publiee" | "engagee", string> = { publiee: "", engagee: "" };
let specId = "";
let livrableId = "";
let engageeSpecId = "";
const paths: string[] = [];

const spec = (id: string) => specGet(new Request("http://localhost"), { params: Promise.resolve({ id }) });
const file = (attachmentId: string) =>
  filesGet(new Request("http://localhost"), { params: Promise.resolve({ token: signPrivateFileToken("mission_attachment", attachmentId) }) });

beforeAll(async () => {
  let seq = 0;
  const mk = (label: string, kycStatus: string, role = "artisan") =>
    prisma.user
      .create({
        data: {
          email: `spec-${label}-${RUN}@flexwork.test`,
          tel: `+2296${String(RUN).slice(-6)}${++seq}`,
          firstname: "Spec",
          lastname: label,
          role,
          kycStatus,
          status: "active",
          country: "BJ",
        } as never,
      })
      .then((u) => u.id);
  users.client = await mk("client", "verifie", "client");
  users.verified = await mk("verified", "verifie");
  users.unverified = await mk("unverified", "en_attente");
  users.candidate = await mk("candidate", "en_attente");

  const base = { clientId: users.client, domaine: "batiment", budget: 100_000, currency: "XOF", delaiJours: 10, description: "Mission test", tags: [] };
  missions.publiee = (await prisma.mission.create({ data: { ...base, titre: `Spec publiee ${RUN}`, status: "publiee" } as never })).id;
  missions.engagee = (await prisma.mission.create({ data: { ...base, titre: `Spec engagee ${RUN}`, status: "en_cours" } as never })).id;
  await prisma.missionProposal.create({
    data: { missionId: missions.publiee, providerId: users.candidate, message: "Candidature", status: "envoyee" } as never,
  });

  const attach = async (missionId: string, isSpec: boolean, name: string) => {
    const filePath = await saveMissionAttachment({ missionId, fileName: name, buffer: Buffer.from("%PDF-1.4 test") });
    paths.push(filePath);
    return (
      await prisma.missionAttachment.create({
        data: { missionId, uploaderId: users.client, filePath, mimeType: "application/pdf", isSpec, fileName: isSpec ? name : null, size: 13 },
      })
    ).id;
  };
  specId = await attach(missions.publiee, true, "plans-villa.pdf");
  livrableId = await attach(missions.publiee, false, "livrable.pdf");
  engageeSpecId = await attach(missions.engagee, true, "plans-engagee.pdf");
});

afterAll(async () => {
  await prisma.mission.deleteMany({ where: { id: { in: Object.values(missions) } } });
  await prisma.user.deleteMany({ where: { id: { in: Object.values(users) } } });
  await Promise.all(paths.map((p) => deleteStoredFile(p).catch(() => {})));
});

describe("GET /api/missions/[id]/spec-files", () => {
  it("visiteur : le nombre seul, sans nom de fichier", async () => {
    as(null);
    const body = await (await spec(missions.publiee)).json();
    expect(body).toMatchObject({ count: 1, access: "signin", files: [] });
    expect(JSON.stringify(body)).not.toContain("plans-villa");
  });

  it("compte non vérifié : le nombre seul, invité à vérifier son identité", async () => {
    as(users.unverified);
    expect(await (await spec(missions.publiee)).json()).toMatchObject({ count: 1, access: "verify", files: [] });
  });

  it("compte vérifié : la liste, sans le livrable", async () => {
    as(users.verified);
    const body = await (await spec(missions.publiee)).json();
    expect(body.access).toBe("granted");
    expect(body.files.map((f: { fileName: string }) => f.fileName)).toEqual(["plans-villa.pdf"]);
  });

  it("candidat non vérifié et client : la liste", async () => {
    as(users.candidate);
    expect((await (await spec(missions.publiee)).json()).access).toBe("granted");
    as(users.client);
    expect((await (await spec(missions.publiee)).json()).access).toBe("granted");
  });

  it("mission plus publiée : 404 pour un tiers, même vérifié", async () => {
    as(users.verified);
    expect((await spec(missions.engagee)).status).toBe(404);
  });
});

describe("GET /api/files/[token] — pièces de mission", () => {
  it("compte vérifié : ouvre la pièce du cahier des charges, sous son nom d'origine", async () => {
    as(users.verified);
    const res = await file(specId);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Disposition")).toContain("plans-villa.pdf");
  });

  it("compte vérifié : jamais un livrable", async () => {
    as(users.verified);
    expect((await file(livrableId)).status).toBe(404);
  });

  it("compte non vérifié : refusé", async () => {
    as(users.unverified);
    expect((await file(specId)).status).toBe(404);
  });

  it("annonce plus publiée : le compte vérifié tiers perd l'accès", async () => {
    as(users.verified);
    expect((await file(engageeSpecId)).status).toBe(404);
  });

  it("candidat : accès historique conservé", async () => {
    as(users.candidate);
    expect((await file(specId)).status).toBe(200);
  });
});
