import { describe, expect, it } from "vitest";
import {
  canOpenMediation,
  canOpenMediationAtStatus,
  canOpenMediationWithJalons,
  isJalonMediable,
  isJalonValidated,
} from "./mediation-rules";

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

describe("litige par jalon (2026-12-14) — un jalon validé n'est plus contestable", () => {
  it("un jalon validé (versement transmis ou confirmé) n'est pas contestable", () => {
    for (const status of ["valide", "libere"]) {
      expect(isJalonValidated({ status })).toBe(true);
      expect(isJalonMediable({ status })).toBe(false);
    }
  });

  it("la validation du client suffit, même avant la bascule de statut", () => {
    const j = { status: "livrable_soumis", clientValidatedAt: new Date() };
    expect(isJalonValidated(j)).toBe(true);
    expect(isJalonMediable(j)).toBe(false);
  });

  it("seul un jalon engagé et non validé est contestable", () => {
    expect(isJalonMediable({ status: "fonds_sous_sequestre" })).toBe(true);
    expect(isJalonMediable({ status: "livrable_soumis" })).toBe(true);
    expect(isJalonMediable({ status: "rejete" })).toBe(true);
    expect(isJalonMediable({ status: "en_attente" })).toBe(false);
  });

  it("une mission à jalons n'est contestable que s'il reste un jalon contestable", () => {
    expect(canOpenMediationWithJalons("en_cours", false, [{ status: "libere" }, { status: "livrable_soumis" }])).toBe(true);
    expect(canOpenMediationWithJalons("en_cours", false, [{ status: "libere" }, { status: "valide" }])).toBe(false);
    expect(canOpenMediationWithJalons("en_cours", false, [{ status: "libere" }, { status: "en_attente" }])).toBe(false);
  });

  it("sans jalon, la règle de la mission seule s'applique", () => {
    expect(canOpenMediationWithJalons("livrable_soumis", false, [])).toBe(true);
    expect(canOpenMediationWithJalons("livrable_soumis", true, [])).toBe(false);
  });
});
