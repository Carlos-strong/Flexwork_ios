import { describe, expect, it } from "vitest";
import { DEVIS_UNITS, devisUnitOptions, normalizeDevisUnit, parseQuantity } from "./devis-units";

describe("unités du devis", () => {
  it("propose la liste métier, heure comprise", () => {
    expect([...DEVIS_UNITS]).toEqual(["forfait", "ML", "m²", "m", "m³", "L", "lot", "Jours", "h", "Kg", "paquet", "unité", "rlx"]);
  });

  it("ramène les anciennes unités à leur équivalent, garde une unité inconnue", () => {
    expect(["m2", "ml", "u", "jour", "h", "forfait"].map(normalizeDevisUnit)).toEqual(["m²", "ML", "unité", "Jours", "h", "forfait"]);
    expect(normalizeDevisUnit("sac")).toBe("sac");
    expect(normalizeDevisUnit("")).toBe("forfait");
    expect(devisUnitOptions("sac")).toContain("sac");
  });
});

describe("quantité saisie", () => {
  it("accepte les décimales, avec virgule ou point", () => {
    expect(parseQuantity("2,5")).toBe(2.5);
    expect(parseQuantity("12.75")).toBe(12.75);
    expect(parseQuantity(" 1 200 ")).toBe(1200);
  });

  it("refuse le vide, zéro, le négatif et le texte — sans rien écraser", () => {
    for (const raw of ["", "0", "-3", "abc", "2,"]) expect(parseQuantity(raw), raw).toBe(raw === "2," ? 2 : null);
  });
});
