import { describe, expect, it } from "vitest";
import { AVAILABLE_WITHIN_DAYS, isRecentlyAvailable, responseTimeLabel } from "@/lib/provider-card-rules";

const now = new Date("2026-12-28T12:00:00Z");
const daysAgo = (d: number) => new Date(now.getTime() - d * 24 * 3600 * 1000);

describe("carte prestataire — « Disponible »", () => {
  it("affiché après une connexion récente", () => {
    expect(isRecentlyAvailable(daysAgo(1), "temps_plein", now)).toBe(true);
    expect(isRecentlyAvailable(daysAgo(AVAILABLE_WITHIN_DAYS), null, now)).toBe(true);
  });
  it("masqué sans connexion récente, sans connexion connue, ou si le prestataire s'est déclaré indisponible", () => {
    expect(isRecentlyAvailable(daysAgo(AVAILABLE_WITHIN_DAYS + 0.1), "temps_plein", now)).toBe(false);
    expect(isRecentlyAvailable(null, "temps_plein", now)).toBe(false);
    expect(isRecentlyAvailable(daysAgo(0), "indisponible", now)).toBe(false);
  });
});

describe("carte prestataire — temps de réponse", () => {
  it("arrondit la médiane en heures, puis en jours", () => {
    expect(responseTimeLabel(12)).toBe("~1 h");
    expect(responseTimeLabel(89)).toBe("~1 h");
    expect(responseTimeLabel(5 * 60)).toBe("~5 h");
    expect(responseTimeLabel(50 * 60)).toBe("~2 j");
  });
  it("rien tant que ce n'est pas mesurable", () => {
    expect(responseTimeLabel(null)).toBeNull();
    expect(responseTimeLabel(Number.NaN)).toBeNull();
    expect(responseTimeLabel(-5)).toBeNull();
  });
});
