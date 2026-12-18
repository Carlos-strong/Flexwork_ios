import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { AVATAR_SIZE, GIG_IMAGE_MAX_WIDTH, normalizeAvatar, normalizeImage, servableImage } from "./image-resize";

// Photo « de téléphone » : grande, bruitée (donc lourde une fois encodée), en JPEG.
async function bigPhoto(width = 2400, height = 1600): Promise<Buffer> {
  const noise = Buffer.alloc(width * height * 3);
  for (let i = 0; i < noise.length; i++) noise[i] = (i * 2654435761) >>> 24;
  return sharp(noise, { raw: { width, height, channels: 3 } }).jpeg({ quality: 95 }).toBuffer();
}

describe("photos de profil allégées", () => {
  it("ramène une grande photo à un carré de 256 px en WebP, bien plus léger", async () => {
    const original = await bigPhoto();
    const small = await normalizeAvatar(original);
    const meta = await sharp(small).metadata();
    expect(meta.format).toBe("webp");
    expect([meta.width, meta.height]).toEqual([AVATAR_SIZE, AVATAR_SIZE]);
    expect(small.byteLength).toBeLessThan(original.byteLength / 10);
  });

  it("refuse un fichier qui n'est pas une image", async () => {
    await expect(normalizeAvatar(Buffer.from("pas une image"))).rejects.toThrow();
  });

  it("à la diffusion : réduit une ancienne photo lourde, laisse passer une photo déjà légère", async () => {
    const heavy = await servableImage("avatar", "avatars/u1/a-photo.jpg", await bigPhoto(), "image/jpeg");
    expect(heavy.contentType).toBe("image/webp");
    expect((await sharp(heavy.body).metadata()).width).toBe(AVATAR_SIZE);

    const light = await sharp({ create: { width: 64, height: 64, channels: 3, background: "#6D28D9" } }).png().toBuffer();
    const kept = await servableImage("avatar", "avatars/u2/b-photo.png", light, "image/png");
    expect(kept).toEqual({ body: light, contentType: "image/png" });
  });

  it("à la diffusion : un fichier illisible reste servi tel quel plutôt que perdu", async () => {
    const junk = Buffer.alloc(50 * 1024, 7);
    expect(await servableImage("avatar", "avatars/u3/c.jpg", junk, "image/jpeg")).toEqual({ body: junk, contentType: "image/jpeg" });
  });

  it("photo de service : 1280 px de large au plus, proportions gardées, jamais agrandie", async () => {
    const big = await normalizeImage(await bigPhoto(3000, 2000), "gig");
    const meta = await sharp(big).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(["webp", GIG_IMAGE_MAX_WIDTH, 853]);

    const small = await sharp({ create: { width: 400, height: 300, channels: 3, background: "#fff" } }).png().toBuffer();
    expect((await sharp(await normalizeImage(small, "gig")).metadata()).width).toBe(400);
  });
});
