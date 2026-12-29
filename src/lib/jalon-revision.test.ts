import { describe, expect, it } from "vitest";
import { computeDevisData } from "@/lib/devis";
import { hasJalonChanges, revisedJalonsOf, revisionRowState, revisionRowsOf } from "@/lib/jalon-revision";

const devis = {
  ...computeDevisData(
    [
      { description: "Montage", quantity: 1, unit: "jalon", unitPrice: 70_000 },
      { description: "Démontage", quantity: 1, unit: "jalon", unitPrice: 50_000 },
    ],
    "", "", 0, 0, "J1"
  ),
  jalonsProposes: true,
};

describe("grille de révision", () => {
  it("reprend les jalons du round précédent, sans changement", () => {
    const rows = revisionRowsOf(devis, 120_000);
    expect(revisedJalonsOf(rows)).toEqual([{ titre: "Montage", montant: 70_000 }, { titre: "Démontage", montant: 50_000 }]);
    expect(hasJalonChanges(rows)).toBe(false);
  });

  it("distingue jalon modifié, retiré et ajouté", () => {
    const [a, b] = revisionRowsOf(devis, 120_000);
    const rows = [{ ...a, montant: "60000" }, { ...b, removed: true }, { key: "n", base: null, titre: "Transport", montant: "10000", removed: false }];
    expect(rows.map(revisionRowState)).toEqual(["modifie", "retire", "ajoute"]);
    expect(revisedJalonsOf(rows)).toEqual([{ titre: "Montage", montant: 60_000 }, { titre: "Transport", montant: 10_000 }]);
    expect(hasJalonChanges(rows)).toBe(true);
  });

  it("ignore un ajout laissé vide mais garde un jalon d'origine vidé, pour le signaler", () => {
    const [a, b] = revisionRowsOf(devis, 120_000);
    const vide = { key: "n", base: null, titre: "", montant: "", removed: false };
    expect(hasJalonChanges([a, b, vide])).toBe(false);
    expect(revisedJalonsOf([a, { ...b, titre: "", montant: "" }, vide])).toHaveLength(2);
  });

  it("offre antérieure aux jalons : un jalon unique à son prix", () => {
    const ancien = computeDevisData([{ description: "Prix proposé", quantity: 1, unit: "forfait", unitPrice: 120_000 }], "", "", 0, 0, "F2");
    expect(revisedJalonsOf(revisionRowsOf(ancien, 120_000))).toEqual([{ titre: "Prix proposé", montant: 120_000 }]);
  });
});
