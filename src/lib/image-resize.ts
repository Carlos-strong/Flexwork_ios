import sharp from "sharp";

// Images allégées (2026-12-18). Les photos envoyées telles quelles pesaient jusqu'à 1 Mo :
// la page d'accueil (vitrine des prestataires) téléchargeait ~2,9 Mo, ~15 s en 4G lente.
// Deux formats, encodés en WebP :
//   - avatar : carré de 256 px (~10 Ko) — assez pour le plus grand affichage (96 px) en 2x ;
//   - photo de service : 1280 px de large au plus, sans recadrage — elle s'affiche aussi en
//     grand sur la fiche du service.

export const AVATAR_SIZE = 256;
export const GIG_IMAGE_MAX_WIDTH = 1280;

export type ImageKind = "avatar" | "gig";

// En dessous, l'image est déjà légère : servie telle quelle, sans payer de réencodage.
const ALREADY_SMALL_BYTES: Record<ImageKind, number> = { avatar: 40 * 1024, gig: 250 * 1024 };

/** Oriente selon l'EXIF (puis le retire), réduit selon le format et encode en WebP. */
export async function normalizeImage(input: Buffer, kind: ImageKind): Promise<Buffer> {
  const img = sharp(input, { failOn: "error" }).rotate();
  const resized =
    kind === "avatar"
      ? img.resize(AVATAR_SIZE, AVATAR_SIZE, { fit: "cover", position: "attention" })
      : img.resize({ width: GIG_IMAGE_MAX_WIDTH, height: GIG_IMAGE_MAX_WIDTH, fit: "inside", withoutEnlargement: true });
  return resized.webp({ quality: kind === "avatar" ? 80 : 78 }).toBuffer();
}

export const normalizeAvatar = (input: Buffer) => normalizeImage(input, "avatar");

// Images enregistrées AVANT l'allègement : réduites à la diffusion, une fois par processus.
// La clé est le chemin de stockage, qui change à chaque nouvel envoi (UUID) — une image
// remplacée ne peut donc jamais être servie depuis ce cache.
const MAX_CACHED = 300;
const cache = new Map<string, Buffer>();

export async function servableImage(
  kind: ImageKind,
  storagePath: string,
  original: Buffer,
  originalType: string,
): Promise<{ body: Buffer; contentType: string }> {
  if (original.byteLength <= ALREADY_SMALL_BYTES[kind]) return { body: original, contentType: originalType };
  const key = `${kind}:${storagePath}`;
  const hit = cache.get(key);
  if (hit) {
    // Rafraîchit l'ordre d'insertion : la Map sert de LRU.
    cache.delete(key);
    cache.set(key, hit);
    return { body: hit, contentType: "image/webp" };
  }
  try {
    const small = await normalizeImage(original, kind);
    // Rien gagné (image déjà compressée au mieux) : on garde l'original.
    if (small.byteLength >= original.byteLength) return { body: original, contentType: originalType };
    cache.set(key, small);
    if (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value as string);
    return { body: small, contentType: "image/webp" };
  } catch {
    // Fichier que sharp ne sait pas lire : mieux vaut l'image lourde que pas d'image.
    return { body: original, contentType: originalType };
  }
}
