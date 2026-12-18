import { describe, expect, it } from "vitest";
import { delayDays, formatDelay, laborAmount, laborRateFrom, parseLaborRate } from "@/lib/devis-labor";

describe("main d'œuvre en pourcentage", () => {
  it("calcule le montant sur le sous-total des lignes", () => {
    expect(laborAmount(96_400, 30)).toBe(28_920);
    expect(laborAmount(0, 30)).toBe(0);
    expect(laborAmount(1000, 0)).toBe(0);
  });
  it("retrouve le taux d'un montant enregistré", () => {
    expect(laborRateFrom(96_400, 28_920)).toBe(30);
    expect(laborRateFrom(1000, 0)).toBe(0);
    expect(laborRateFrom(0, 500)).toBe(30);
  });
  it("borne la saisie", () => {
    expect(parseLaborRate("25,5")).toBe(25.5);
    expect(parseLaborRate("150")).toBe(100);
    expect(parseLaborRate("-3")).toBe(0);
    expect(parseLaborRate("abc")).toBeNull();
  });
});

describe("délai en jours", () => {
  it("lit les formes saisies et les anciens libellés", () => {
    expect(delayDays("21")).toBe(21);
    expect(delayDays("21 jours")).toBe(21);
    expect(delayDays("14 jours (2 semaines)")).toBe(14);
    expect(delayDays("1 jour")).toBe(1);
    expect(delayDays("deux semaines")).toBeNull();
    expect(delayDays("0")).toBeNull();
  });
  it("formate", () => {
    expect(formatDelay(1)).toBe("1 jour");
    expect(formatDelay(30)).toBe("30 jours");
  });
});
