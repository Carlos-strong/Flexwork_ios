import { describe, expect, it } from "vitest";
import { canOpenMediation, canOpenMediationAtStatus } from "./mediation-rules";

describe("canOpenMediationAtStatus — une médiation porte sur des fonds engagés, mission non terminée", () => {
  it("autorise les statuts où des fonds sont sous séquestre", () => {
    for (const s of ["fonds_sous_sequestre", "en_cours", "livrable_soumis"]) {
      expect(canOpenMediationAtStatus(s)).toBe(true);
    }
  });

  it("refuse avant le financement, une fois terminée, et pendant une médiation déjà ouverte", () => {
    for (const s of ["brouillon", "publiee", "proposition_acceptee", "contrat_genere", "contrat_signe", "cloturee", "remboursee", "mediation_ouverte", "annonce_close", "validee"]) {
      expect(canOpenMediationAtStatus(s)).toBe(false);
    }
  });
});

describe("canOpenMediation — plus de litige une fois le travail validé à 100 % par le client", () => {
  it("refuse dès la validation à 100 %, même si le versement n'est pas encore confirmé", () => {
    expect(canOpenMediation("livrable_soumis", true)).toBe(false);
    expect(canOpenMediation("fonds_sous_sequestre", true)).toBe(false);
  });

  it("reste ouverte tant que le travail n'est pas validé à 100 %", () => {
    expect(canOpenMediation("livrable_soumis", false)).toBe(true);
    expect(canOpenMediation("en_cours", undefined)).toBe(true);
    expect(canOpenMediation("validee", false)).toBe(false);
  });
});
