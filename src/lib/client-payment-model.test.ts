import { describe, expect, it } from "vitest";
import { checkAgainstClientModel, parseClientPaymentModel, withClientJalons } from "./client-payment-model";

describe("modèle de paiement imposé à la publication", () => {
  it("sans modèle : le prestataire propose (règle inchangée)", () => {
    expect(parseClientPaymentModel({ budgetType: "QUOTE" })).toEqual({ ok: true, value: { imposedFinancingModeKey: null, clientJalons: null } });
  });

  it("accepte un mode fixe ou par jalons, pour un prix fixe ou un devis seulement", () => {
    expect(parseClientPaymentModel({ budgetType: "FIXED", imposedFinancingModeKey: "F2" }).ok).toBe(true);
    expect(parseClientPaymentModel({ budgetType: "QUOTE", imposedFinancingModeKey: "J1" }).ok).toBe(true);
    expect(parseClientPaymentModel({ budgetType: "RATE", imposedFinancingModeKey: "J1" })).toEqual({ ok: false, error: "payment_model_not_applicable" });
    expect(parseClientPaymentModel({ budgetType: "QUOTE", imposedFinancingModeKey: "S2J" })).toEqual({ ok: false, error: "payment_mode_invalid" });
    expect(parseClientPaymentModel({ budgetType: "QUOTE", imposedFinancingModeKey: "F1" })).toEqual({ ok: false, error: "payment_mode_invalid" });
  });

  it("jalons du client : au devis, avec un modèle par jalons, nettoyés", () => {
    const r = parseClientPaymentModel({
      budgetType: "QUOTE",
      imposedFinancingModeKey: "J1",
      clientJalons: [{ description: " Fondations ", echeance: "S2" }, { description: "Élévation" }],
    });
    expect(r).toEqual({ ok: true, value: { imposedFinancingModeKey: "J1", clientJalons: [{ description: "Fondations", echeance: "S2" }, { description: "Élévation" }] } });
    expect(parseClientPaymentModel({ budgetType: "QUOTE", imposedFinancingModeKey: "F2", clientJalons: [{ description: "A" }] }).ok).toBe(false);
    expect(parseClientPaymentModel({ budgetType: "FIXED", imposedFinancingModeKey: "J1", clientJalons: [{ description: "A" }] }).ok).toBe(false);
    expect(parseClientPaymentModel({ budgetType: "QUOTE", imposedFinancingModeKey: "J1", clientJalons: [{ description: "  " }] })).toEqual({ ok: false, error: "client_jalons_invalid" });
    expect(parseClientPaymentModel({ budgetType: "QUOTE", clientJalons: [{ description: "A" }] }).ok).toBe(false);
  });
});

describe("le devis du prestataire contre ce que le client a imposé", () => {
  const mission = { imposedFinancingModeKey: "J1", clientJalons: [{ description: "Fondations" }, { description: "Élévation" }] };

  it("refuse un autre modèle", () => {
    expect(checkAgainstClientModel(mission, { financingModeKey: "F2", lineItems: [{ description: "Fondations" }, { description: "Élévation" }] })).toEqual({ ok: false, error: "payment_mode_imposed" });
  });

  it("exige les jalons du client en tête, dans l'ordre ; accepte des lignes en plus", () => {
    expect(checkAgainstClientModel(mission, { financingModeKey: "J1", lineItems: [{ description: "Fondations" }, { description: "Élévation" }, { description: "Toiture" }] })).toEqual({ ok: true });
    expect(checkAgainstClientModel(mission, { financingModeKey: "J1", lineItems: [{ description: "Élévation" }, { description: "Fondations" }] }).ok).toBe(false);
    expect(checkAgainstClientModel(mission, { financingModeKey: "J1", lineItems: [{ description: "Fondations" }] }).ok).toBe(false);
  });

  it("mission sans contrainte : tout passe", () => {
    expect(checkAgainstClientModel({}, { financingModeKey: "F2", lineItems: [{ description: "X" }] })).toEqual({ ok: true });
  });
});

describe("lignes affichées au prestataire", () => {
  type Line = { description: string; echeance?: string; quantity: number; unitPrice: number };
  const blank = (j: { description: string; echeance?: string }): Line => ({ description: j.description, echeance: j.echeance, quantity: 1, unitPrice: 0 });
  const jalons = [{ description: "Fondations", echeance: "S2" }, { description: "Élévation" }];

  it("nouveau devis : la ligne vide de départ est remplacée par les jalons du client", () => {
    const r = withClientJalons<Line>([{ description: "", quantity: 1, unitPrice: 0 }], jalons, blank);
    expect(r.lockedCount).toBe(2);
    expect(r.items.map((i) => i.description)).toEqual(["Fondations", "Élévation"]);
  });

  it("révision : les jalons gardent leur chiffrage, les lignes du prestataire suivent", () => {
    const r = withClientJalons<Line>(
      [{ description: "Toiture", quantity: 1, unitPrice: 50 }, { description: "Élévation", quantity: 3, unitPrice: 10 }],
      jalons,
      blank,
    );
    expect(r.items.map((i) => [i.description, i.quantity, i.unitPrice])).toEqual([["Fondations", 1, 0], ["Élévation", 3, 10], ["Toiture", 1, 50]]);
  });
});
