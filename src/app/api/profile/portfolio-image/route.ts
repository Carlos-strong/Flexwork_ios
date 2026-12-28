import path from "path";
import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { readStoredFile } from "@/lib/storage";
import { prisma } from "@/lib/db";
import { canViewProfile, loadVisibilityTarget } from "@/lib/profile-visibility";
import { PORTFOLIO_IMAGE_EXT } from "@/lib/provider-card-slides";

// Photos du portfolio affichées sur la carte prestataire (2026-12-28) — /recherche et l'accueil
// sont publics, la carte doit donc les montrer aussi à un visiteur non connecté.
//
// Plus étroite que /api/profile/portfolio-file, qui reste réservée aux utilisateurs connectés :
//   - IMAGES seulement (jpg, png, webp, gif) : un CV, un PDF ou tout autre fichier → 404 ;
//   - fichier ENCORE publié dans `portfolioUrls` (le CV, `cvUrl`, n'y est jamais) ;
//   - profil visible du lecteur (src/lib/profile-visibility.ts) : pour un visiteur, cela veut
//     dire un prestataire listé publiquement — exactement ceux dont la carte s'affiche.
// Refus = 404, comme un fichier absent.
const SAFE_REL_PATH = /^portfolio\/([^/]+)\/[^/]+$/;

export async function GET(req: Request) {
  const relPath = new URL(req.url).searchParams.get("p");
  const match = relPath ? SAFE_REL_PATH.exec(relPath) : null;
  if (!relPath || !match || !PORTFOLIO_IMAGE_EXT.test(relPath)) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  const ownerId = match[1];

  const session = await auth();
  const user = session?.user as { id?: string; isAdmin?: boolean } | undefined;
  const viewer = user?.id ? { id: user.id, isAdmin: user.isAdmin === true } : null;

  if (viewer?.id !== ownerId) {
    const published = await prisma.profile.findFirst({
      where: { userId: ownerId, portfolioUrls: { has: relPath } },
      select: { id: true },
    });
    if (!published || !(await canViewProfile(viewer, await loadVisibilityTarget(ownerId)))) {
      return NextResponse.json({ error: "not_found" }, { status: 404 });
    }
  }

  let buffer: Buffer;
  try {
    buffer = await readStoredFile(relPath);
  } catch {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  const ext = path.extname(relPath).toLowerCase().slice(1);
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": `image/${ext === "jpg" ? "jpeg" : ext}`,
      "X-Content-Type-Options": "nosniff",
      // Court et privé : une photo retirée du portfolio, ou un compte suspendu, cesse vite d'être vu.
      "Cache-Control": "private, max-age=300",
    },
  });
}
