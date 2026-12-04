import { describe, expect, it } from "vitest";
import { isTacitlyAccepted, tacitReleaseDate } from "@/lib/tacit-acceptance-rules";

// Date de libération automatique annoncée au client (2026-11-27) : même calcul que le balayage.
describe("date de libération automatique", () => {
  it("soumission + délai du contrat", () => {
    expect(tacitReleaseDate("2026-11-26T10:00:00.000Z", 7)?.toISOString()).toBe("2026-12-03T10:00:00.000Z");
  });
  it("rien à annoncer sans soumission ou délai désactivé", () => {
    expect(tacitReleaseDate(null, 7)).toBeNull();
    expect(tacitReleaseDate("2026-11-26T10:00:00.000Z", 0)).toBeNull();
    expect(tacitReleaseDate("2026-11-26T10:00:00.000Z", null)).toBeNull();
  });
  it("cohérente avec la règle appliquée par le serveur", () => {
    const submitted = new Date("2026-11-26T10:00:00.000Z");
    const at = tacitReleaseDate(submitted, 7)!;
    expect(isTacitlyAccepted(submitted, 7, new Date(at.getTime() - 1))).toBe(false);
    expect(isTacitlyAccepted(submitted, 7, new Date(at.getTime() + 1))).toBe(true);
  });
});
