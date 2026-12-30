import { describe, expect, it } from "vitest";
import { computeDevisData } from "@/lib/devis";
import { baseFields, hasRowChanges, jalonsOf, newOfferRow, offerRowState, offerTotals, previousRates, revisionRowsOf, rowsFromJalons, splitLine, splitOfferRow } from "@/lib/offer-lines";
import { proposalSchema } from "@/lib/validation";

const devis = {
  ...computeDevisData(
    [
      { description: "Peinture", quantity: 2.5, unit: "m²", unitPrice: 4_000, echeance: "S1" },
      { description: "Démontage", quantity: 1, unit: "jalon", unitPrice: 50_000 },
    ],
    "", "", 18, 6_000, "J1"
  ),
  jalonsProposes: true,
};

describe("grille de révision", () => {
  it("reprend lignes, unités, échéances et taux du round précédent, sans changement", () => {
    const rows = revisionRowsOf(devis, devis.totalTTC);
    expect(jalonsOf(rows)).toEqual([
      { titre: "Peinture", montant: 10_000, quantity: 2.5, unit: "m²", unitPrice: 4_000, echeance: "S1" },
      { titre: "Démontage", montant: 50_000, quantity: 1, unit: "forfait", unitPrice: 50_000 },
    ]);
    expect(hasRowChanges(rows)).toBe(false);
    const { laborRate, tvaRate } = previousRates(devis);
    expect({ laborRate, tvaRate }).toEqual({ laborRate: 10, tvaRate: 18 });
    expect(offerTotals(jalonsOf(rows), laborRate, tvaRate).totalTTC).toBe(devis.totalTTC);
  });

  it("distingue ligne modifiée, retirée et ajoutée, et sait rétablir", () => {
    const [a, b] = revisionRowsOf(devis, 0);
    const rows = [{ ...a, quantity: 3 }, { ...b, removed: true }, { ...newOfferRow("Transport"), unitPrice: "10000" }];
    expect(rows.map(offerRowState)).toEqual(["modifie", "retire", "ajoute"]);
    expect(jalonsOf(rows).map((j) => j.montant)).toEqual([12_000, 10_000]);
    expect(offerRowState({ ...rows[0], ...baseFields(a.base!) })).toBe("inchange");
  });

  it("un changement d'ordre compte, un ajout vide non ; une ligne d'origine vidée est gardée", () => {
    const [a, b] = revisionRowsOf(devis, 0);
    expect(hasRowChanges([b, a])).toBe(true);
    expect(hasRowChanges([a, b, newOfferRow()])).toBe(false);
    expect(jalonsOf([a, { ...b, description: "", unitPrice: "" }, newOfferRow()])).toHaveLength(2);
  });

  it("offre antérieure aux jalons : une ligne unique à son prix", () => {
    const ancien = computeDevisData([{ description: "Prix proposé", quantity: 1, unit: "forfait", unitPrice: 120_000 }], "", "", 0, 0, "F2");
    expect(jalonsOf(revisionRowsOf(ancien, 120_000))).toMatchObject([{ titre: "Prix proposé", montant: 120_000 }]);
  });
});

describe("scinder un jalon dans l'offre", () => {
  const total = (l: { quantity: number; unitPrice: number }[]) => l.reduce((t, x) => t + Math.round(x.quantity * x.unitPrice), 0);

  it("garde le total : par la quantité si possible, sinon par le prix", () => {
    expect(splitLine({ quantity: 5, unitPrice: 4_000 })).toEqual([{ quantity: 3, unitPrice: 4_000 }, { quantity: 2, unitPrice: 4_000 }]);
    for (const line of [{ quantity: 1, unitPrice: 50_001 }, { quantity: 2.5, unitPrice: 4_000 }, { quantity: 3, unitPrice: 0.5 }]) {
      expect(total(splitLine(line))).toBe(total([line]));
    }
  });

  it("insère la seconde partie à la suite, sans toucher les autres lignes ni le total", () => {
    const rows = revisionRowsOf(devis, 0);
    const out = splitOfferRow(rows, rows[1].key);
    expect(jalonsOf(out).map((j) => [j.titre, j.montant])).toEqual([["Peinture", 10_000], ["Démontage", 25_000], ["Démontage", 25_000]]);
    expect(out.map(offerRowState)).toEqual(["inchange", "modifie", "ajoute"]);
    expect(splitOfferRow([{ ...rows[0], removed: true }], rows[0].key)).toHaveLength(1);
  });
});

describe("format envoyé", () => {
  it("ancien brouillon (titre + montant) : 1 forfait au montant", () => {
    expect(jalonsOf(rowsFromJalons([{ titre: "Pose", montant: 9_000 }]))).toEqual([
      { titre: "Pose", montant: 9_000, quantity: 1, unit: "forfait", unitPrice: 9_000 },
    ]);
  });

  it("refuse une ligne dont quantité × prix unitaire est nul, ou incomplète", () => {
    const send = (j: object) => proposalSchema.safeParse({ montant: 1, jalons: [{ titre: "Pose", montant: 1, ...j }] }).success;
    expect(send({})).toBe(true);
    expect(send({ quantity: 2, unit: "m²", unitPrice: 500 })).toBe(true);
    expect(send({ quantity: 1, unit: "m²", unitPrice: 0.1 })).toBe(false);
    expect(send({ unitPrice: 500 })).toBe(false);
  });
});
