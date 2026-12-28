import { describe, expect, it } from "vitest";
import { cardPhotos, portfolioImageUrls } from "@/lib/provider-card-slides";

describe("photos de la carte prestataire", () => {
  it("ne retient du portfolio que les images téléversées — ni PDF, ni lien externe", () => {
    const urls = portfolioImageUrls([
      "portfolio/u1/a-chantier.jpg",
      "portfolio/u1/b-cv.pdf",
      "https://behance.net/x.png",
      "portfolio/u1/c-salon.WEBP",
      "../etc/passwd.png",
    ]);
    expect(urls).toEqual([
      "/api/profile/portfolio-image?p=portfolio%2Fu1%2Fa-chantier.jpg",
      "/api/profile/portfolio-image?p=portfolio%2Fu1%2Fc-salon.WEBP",
    ]);
  });

  it("portfolio d'abord, puis services publiés, 9 au plus", () => {
    const pf = Array.from({ length: 7 }, (_, i) => `/pf/${i}`);
    const gigs = ["/g/0", "/g/1", "/g/2", "/g/3"];
    const photos = cardPhotos(pf, gigs);
    expect(photos).toHaveLength(9);
    expect(photos.slice(0, 7)).toEqual(pf);
    expect(photos.slice(7)).toEqual(["/g/0", "/g/1"]);
  });

  it("aucune photo chargée : aucune diapo", () => {
    expect(cardPhotos(portfolioImageUrls(["portfolio/u/cv.pdf"]), [])).toEqual([]);
  });
});
