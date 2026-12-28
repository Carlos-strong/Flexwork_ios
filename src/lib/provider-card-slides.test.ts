import { describe, expect, it } from "vitest";
import { buildCardSlides, cardTheme, portfolioImageUrls, servicePhoto } from "@/lib/provider-card-slides";

describe("photos du portfolio sur la carte", () => {
  it("ne retient que les images téléversées — ni PDF, ni lien externe", () => {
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

  it("plafonne à 9 photos", () => {
    expect(portfolioImageUrls(Array.from({ length: 12 }, (_, i) => `portfolio/u/${i}.png`))).toHaveLength(9);
  });
});

describe("visuels par défaut", () => {
  it("associe la catégorie à ses couleurs et la prestation à sa photo", () => {
    expect(cardTheme("Digital et Informatique").icon).toBe("code");
    expect(cardTheme("Manœuvre et Main-d'œuvre").icon).toBe("package");
    expect(cardTheme("Assistance sociale et Services à la personne").icon).toBe("hand-heart");
    expect(cardTheme(null).icon).toBe("briefcase");
    expect(servicePhoto("Design et UX/UI")).toBe("/images/services/design-identite.webp");
    expect(servicePhoto("Plomberie")).toBe("/images/services/plomberie.webp");
    expect(servicePhoto("Coiffure", "Beauté et Soins esthétiques")).toBeNull();
  });

  it("sans portfolio : photo du service puis une diapo par compétence (3 au plus)", () => {
    const slides = buildCardSlides({
      portfolioImages: [],
      name: "Awa",
      domain: "Plomberie",
      category: "BTP et Construction",
      skills: ["Fuites", "Sanitaires", "Chauffe-eau", "Débouchage"],
    });
    expect(slides).toHaveLength(4);
    expect(slides[0]).toMatchObject({ kind: "image", src: "/images/services/plomberie.webp", own: false });
    expect(slides[1]).toMatchObject({ kind: "art", label: "Fuites", icon: "hardhat" });
  });

  it("toujours au moins une diapo, même sans compétence", () => {
    const slides = buildCardSlides({ portfolioImages: [], name: "Awa", domain: "Coiffure", category: null, skills: [] });
    expect(slides).toEqual([expect.objectContaining({ kind: "art", label: "Coiffure" })]);
  });

  it("avec portfolio : une diapo par photo, sans visuel par défaut", () => {
    const slides = buildCardSlides({
      portfolioImages: ["/a", "/b", "/c", "/d"],
      name: "Awa",
      domain: "Plomberie",
      category: "BTP et Construction",
      skills: ["Fuites"],
    });
    expect(slides).toHaveLength(4);
    expect(slides.every((t) => t.kind === "image" && t.own)).toBe(true);
  });
});
