import { describe, expect, it } from "vitest";
import {
  composeMediationReason,
  mediationOpeningSchema,
  parsePieceTokenId,
  pieceTokenId,
  proposalsForRole,
  readMediationElements,
} from "@/lib/mediation-opening";

const base = { motif: "incomplet", description: "La moitié des pièces prévues n'a pas été posée.", proposal: "remboursement_total" } as const;

describe("mediationOpeningSchema", () => {
  it("accepte une ouverture complète", () => {
    expect(mediationOpeningSchema.safeParse(base).success).toBe(true);
  });
  it("exige une part pour une répartition, et la refuse sinon", () => {
    expect(mediationOpeningSchema.safeParse({ ...base, proposal: "repartition" }).success).toBe(false);
    expect(mediationOpeningSchema.safeParse({ ...base, proposal: "repartition", providerSharePercent: 70 }).success).toBe(true);
    expect(mediationOpeningSchema.safeParse({ ...base, providerSharePercent: 70 }).success).toBe(false);
  });
  it("refuse une description trop courte et un motif inconnu", () => {
    expect(mediationOpeningSchema.safeParse({ ...base, description: "trop court" }).success).toBe(false);
    expect(mediationOpeningSchema.safeParse({ ...base, motif: "humeur" }).success).toBe(false);
  });
});

describe("proposalsForRole", () => {
  it("ne propose pas au client de tout payer, ni au prestataire de tout rembourser", () => {
    expect(proposalsForRole("client")).not.toContain("liberation_totale");
    expect(proposalsForRole("provider")).not.toContain("remboursement_total");
  });
});

describe("composeMediationReason", () => {
  it("compose un motif lisible pour la file admin", () => {
    const r = composeMediationReason({ ...base, proposal: "repartition", providerSharePercent: 30 }, "client", 2);
    expect(r).toContain("[Travail incomplet]");
    expect(r).toContain("Proposition du client : Répartition : 30 % au prestataire, 70 % au client.");
    expect(r).toContain("2 pièces jointes.");
  });
});

describe("readMediationElements", () => {
  it("lit un dossier valide et ignore les anciennes formes", () => {
    const el = readMediationElements({ ...base, pieces: [{ path: "a/b.jpg", name: "b.jpg", mimeType: "image/jpeg", size: 10 }, { bad: 1 }] });
    expect(el?.pieces).toHaveLength(1);
    expect(readMediationElements(null)).toBeNull();
    expect(readMediationElements({ note: "texte libre" })).toBeNull();
  });
});

describe("pieceTokenId", () => {
  it("fait l'aller-retour, sans point (séparateur du jeton signé)", () => {
    const id = pieceTokenId("cm123abc", 3);
    expect(id).not.toContain(".");
    expect(parsePieceTokenId(id)).toEqual({ mediationId: "cm123abc", index: 3 });
    expect(parsePieceTokenId("cm123abc")).toBeNull();
  });
});
