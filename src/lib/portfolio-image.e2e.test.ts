// Route publique des photos de portfolio de la carte prestataire (2026-12-28) : images publiées
// d'un prestataire listé seulement — jamais un PDF, un fichier retiré ou un profil non listé.
import { describe, expect, it, beforeAll, afterAll, vi } from "vitest";

const mockAuth = vi.fn();
vi.mock("@/auth", () => ({ auth: () => mockAuth() }));

import { prisma } from "@/lib/db";
import { deleteStoredFile, savePortfolioFile } from "@/lib/storage";
import { GET } from "@/app/api/profile/portfolio-image/route";

const RUN = Date.now().toString().slice(-8);
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
let listedId = "";
let hiddenId = "";
const files: Record<string, string> = {};

const get = (p: string) => GET(new Request(`http://localhost/api/profile/portfolio-image?p=${encodeURIComponent(p)}`));

beforeAll(async () => {
  mockAuth.mockResolvedValue(null);
  const mk = (n: string, kycStatus: "verifie" | "en_attente") =>
    prisma.user.create({
      data: {
        email: `e2e-pf-img-${n}-${RUN}@flexwork.test`,
        tel: `+2297${n === "a" ? 1 : 2}${RUN}`.slice(0, 16),
        firstname: "Awa",
        lastname: "Test",
        country: "BJ",
        role: "artisan",
        kycStatus,
      },
    });
  listedId = (await mk("a", "verifie")).id;
  hiddenId = (await mk("b", "en_attente")).id;
  files.photo = await savePortfolioFile({ userId: listedId, fileName: "chantier.png", buffer: PNG });
  files.pdf = await savePortfolioFile({ userId: listedId, fileName: "cv.pdf", buffer: Buffer.from("%PDF-1.4") });
  files.retired = await savePortfolioFile({ userId: listedId, fileName: "ancien.png", buffer: PNG });
  files.hidden = await savePortfolioFile({ userId: hiddenId, fileName: "photo.png", buffer: PNG });
  await prisma.profile.create({ data: { userId: listedId, mainDomain: "Plomberie", isDefault: true, portfolioUrls: [files.photo, files.pdf] } });
  await prisma.profile.create({ data: { userId: hiddenId, mainDomain: "Plomberie", isDefault: true, portfolioUrls: [files.hidden] } });
});

afterAll(async () => {
  for (const f of Object.values(files)) await deleteStoredFile(f).catch(() => {});
  await prisma.profile.deleteMany({ where: { userId: { in: [listedId, hiddenId] } } });
  await prisma.user.deleteMany({ where: { id: { in: [listedId, hiddenId] } } });
});

describe("photos du portfolio sur la carte", () => {
  it("sert à un visiteur la photo publiée d'un prestataire listé", async () => {
    const res = await get(files.photo);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
  });

  it("refuse un PDF, même publié", async () => {
    expect((await get(files.pdf)).status).toBe(404);
  });

  it("refuse une photo retirée du portfolio", async () => {
    expect((await get(files.retired)).status).toBe(404);
  });

  it("refuse la photo d'un profil non listé à un visiteur, la sert à son titulaire", async () => {
    expect((await get(files.hidden)).status).toBe(404);
    mockAuth.mockResolvedValueOnce({ user: { id: hiddenId } });
    expect((await get(files.hidden)).status).toBe(200);
  });

  it("refuse un chemin hors portfolio", async () => {
    expect((await get("kyc/x/piece.png")).status).toBe(404);
    expect((await get("portfolio/../kyc/x.png")).status).toBe(404);
  });
});
