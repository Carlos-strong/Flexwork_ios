import { describe, expect, it } from "vitest";
import { exceedsFixedBudget, fixedBudgetCap, overBudgetMessage } from "@/lib/fixed-budget";

// Cas d'origine (2026-11-27) : « Climatisation de ma maison », budget fixe 45 000 XOF, candidature
// retenue à 54 000 XOF puis contractualisée et séquestrée à ce prix.
describe("plafond du prix fixe", () => {
  const fixed = { budgetType: "FIXED", budget: 45000 };

  it("refuse un montant au-dessus du budget d'une mission à prix fixe", () => {
    expect(exceedsFixedBudget(fixed, 54000)).toBe(true);
  });

  it("accepte un montant égal ou inférieur au budget", () => {
    expect(exceedsFixedBudget(fixed, 45000)).toBe(false);
    expect(exceedsFixedBudget(fixed, 30000)).toBe(false);
  });

  it("ne s'applique ni au devis ni au temps", () => {
    expect(exceedsFixedBudget({ budgetType: "QUOTE", budget: 45000 }, 54000)).toBe(false);
    expect(exceedsFixedBudget({ budgetType: "RATE", budget: 45000 }, 54000)).toBe(false);
    expect(fixedBudgetCap({ budgetType: "RATE", budget: 45000 })).toBeNull();
  });

  it("ne bloque rien sans budget publié", () => {
    expect(fixedBudgetCap({ budgetType: "FIXED", budget: 0 })).toBeNull();
    expect(exceedsFixedBudget({ budgetType: "FIXED", budget: null }, 54000)).toBe(false);
  });

  it("donne le plafond dans le message", () => {
    expect(overBudgetMessage(45000, "XOF")).toContain("45");
    expect(overBudgetMessage(45000, "XOF")).toContain("XOF");
  });
});
