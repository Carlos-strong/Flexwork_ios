import { prisma } from "@/lib/db";
import { signPrivateFileToken } from "@/lib/storage";

// Cahier des charges d'une mission (2026-12-16).
//
// Le TEXTE (Mission.cahierDesCharges) se lit avec la description, par tous, sur la fiche
// publique — coordonnées masquées (src/lib/public-mission.ts).
//
// Les FICHIERS (MissionAttachment.isSpec) sont réservés :
//   - au client propriétaire ;
//   - aux prestataires qui ont déjà candidaté (droit historique des parties) ;
//   - à tout compte à l'IDENTITÉ VÉRIFIÉE (kycStatus « verifie »), tant que l'annonce est
//     publiée — un email vérifié ne suffit pas, n'importe qui peut en créer un.
// Les autres n'en voient que le NOMBRE, jamais les noms (un nom de fichier peut lui-même
// renseigner), et une invitation à se connecter ou à vérifier leur identité.
//
// Livrables, preuves et constats (isSpec = false) ne passent jamais par ici.

export type SpecFileAccess = "granted" | "verify" | "signin";

export type SpecFilesView = {
  count: number;
  access: SpecFileAccess;
  files: { id: string; fileName: string; mimeType: string | null; size: number | null; url: string }[];
};

/** Règle d'accès d'un TIERS (ni client, ni candidat) à une pièce du cahier des charges. */
export function verifiedThirdPartyMayRead(missionStatus: string, kycStatus: string | null | undefined): boolean {
  return missionStatus === "publiee" && kycStatus === "verifie";
}

/**
 * Pièces du cahier des charges telles que `viewerId` (null = visiteur) peut les voir.
 * `null` quand la mission n'est pas lisible par lui (inexistante, ou plus publiée et il n'y
 * est pas partie) — à traiter comme une 404.
 */
export async function specFilesFor(missionId: string, viewerId: string | null): Promise<SpecFilesView | null> {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(missionId)) return null;
  const mission = await prisma.mission.findUnique({
    where: { id: missionId },
    select: {
      status: true,
      clientId: true,
      client: { select: { status: true } },
      proposals: viewerId ? { where: { providerId: viewerId }, select: { id: true }, take: 1 } : false,
    },
  });
  if (!mission) return null;
  const isOwner = !!viewerId && mission.clientId === viewerId;
  const isCandidate = !!viewerId && (mission.proposals?.length ?? 0) > 0;
  const isPublic = mission.status === "publiee" && mission.client.status === "active";
  if (!isOwner && !isCandidate && !isPublic) return null;

  const rows = await prisma.missionAttachment.findMany({
    where: { missionId, isSpec: true },
    orderBy: { createdAt: "asc" },
    select: { id: true, fileName: true, filePath: true, mimeType: true, size: true },
  });

  let access: SpecFileAccess;
  if (isOwner || isCandidate) access = "granted";
  else if (!viewerId) access = "signin";
  else {
    const viewer = await prisma.user.findUnique({ where: { id: viewerId }, select: { kycStatus: true } });
    access = verifiedThirdPartyMayRead(mission.status, viewer?.kycStatus) ? "granted" : "verify";
  }

  return {
    count: rows.length,
    access,
    files:
      access === "granted"
        ? rows.map((r) => ({
            id: r.id,
            fileName: r.fileName ?? r.filePath.split("/").pop() ?? "document",
            mimeType: r.mimeType,
            size: r.size,
            url: `/api/files/${signPrivateFileToken("mission_attachment", r.id)}`,
          }))
        : [],
  };
}
