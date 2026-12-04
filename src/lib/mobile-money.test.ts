import { describe, expect, it } from "vitest";
import { isSamePayoutAccount, validatePayoutForm } from "@/lib/mobile-money";

const valid = { operator: "mtn", number: "+229 01 96 12 34 56", holder: "Awa Test", addressProofDocId: "doc1" };

describe("validatePayoutForm", () => {
  it("accepte un formulaire complet", () => {
    expect(validatePayoutForm(valid)).toEqual({});
  });

  it("signale chaque champ manquant", () => {
    const errors = validatePayoutForm({ operator: "", number: " ", holder: "  ", addressProofDocId: null });
    expect(Object.keys(errors).sort()).toEqual(["addressProof", "holder", "number", "operator"]);
  });

  it("refuse un opérateur hors liste", () => {
    expect(validatePayoutForm({ ...valid, operator: "orange" }).operator).toBeDefined();
  });

  it("refuse un numéro manifestement invalide", () => {
    expect(validatePayoutForm({ ...valid, number: "12ab" }).number).toBeDefined();
    expect(validatePayoutForm({ ...valid, number: "+22996123456" }).number).toBeUndefined();
  });

  it("évalue le titulaire après suppression des espaces", () => {
    expect(validatePayoutForm({ ...valid, holder: " a " }).holder).toBeDefined();
  });
});

describe("isSamePayoutAccount", () => {
  it("ignore les espaces de bord", () => {
    expect(isSamePayoutAccount(valid, { ...valid, holder: " Awa Test " })).toBe(true);
  });
  it("détecte un changement de numéro ou de justificatif", () => {
    expect(isSamePayoutAccount(valid, { ...valid, number: "+22996000000" })).toBe(false);
    expect(isSamePayoutAccount(valid, { ...valid, addressProofDocId: "doc2" })).toBe(false);
  });
});
