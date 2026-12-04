import { describe, expect, it } from "vitest";
import { isWorkFullyValidated } from "@/lib/mission-completion";
import { proposalBadge, trackProposal } from "@/lib/proposal-tracking";

const base = { status: "livrable_soumis", observedProgress: 0, checkpoints: [], jalons: [] };

describe("isWorkFullyValidated", () => {
  it("contrat sans jalon : point d'étape ou constat à 100 %", () => {
    expect(isWorkFullyValidated({ ...base, checkpoints: [{ jalonId: null, progress: 14 }, { jalonId: null, progress: 91 }] })).toBe(false);
    expect(isWorkFullyValidated({ ...base, checkpoints: [{ jalonId: null, progress: 100 }] })).toBe(true);
    expect(isWorkFullyValidated({ ...base, observedProgress: 100 })).toBe(true);
  });
  it("contrat à jalons : chaque jalon à 100 %", () => {
    const jalons = [{ id: "a", observedProgress: 100 }, { id: "b", observedProgress: 40 }];
    expect(isWorkFullyValidated({ ...base, jalons })).toBe(false);
    expect(isWorkFullyValidated({ ...base, jalons, checkpoints: [{ jalonId: "b", progress: 100 }] })).toBe(true);
  });
  it("clôturée : toujours terminé ; litige, annulation, avant séquestre : jamais", () => {
    expect(isWorkFullyValidated({ ...base, status: "cloturee" })).toBe(true);
    for (const status of ["mediation_ouverte", "annulee", "remboursee", "contrat_signe"]) {
      expect(isWorkFullyValidated({ ...base, status, observedProgress: 100 }), status).toBe(false);
    }
  });
});

describe("suivi de candidature — travail validé à 100 %", () => {
  const p = (status: string, workValidated: boolean) => ({ status: "acceptee", mission: { status, workValidated } });
  it("affiche « Terminé » au lieu de « Livrable soumis »", () => {
    expect(proposalBadge(p("livrable_soumis", false), "provider")).toBe("Livrable soumis");
    expect(proposalBadge(p("livrable_soumis", true), "provider")).toBe("Terminé");
  });
  it("ne masque jamais un litige ouvert", () => {
    expect(proposalBadge(p("mediation_ouverte", true), "provider")).toBe("Médiation en cours");
  });
  it("le client garde son action : libérer les fonds", () => {
    const t = trackProposal(p("livrable_soumis", true), "client");
    expect(t.action).toBe("Libérer les fonds");
    expect(t.actionRequired).toBe(true);
    expect(trackProposal(p("livrable_soumis", true), "provider").action).toBe("Attendre le versement");
  });
});

describe("Terminée ≠ Clôturée — clôturée seulement une fois le prestataire crédité (2026-11-29)", () => {
  it("badge : « Terminé » tant que le versement n'est pas confirmé, « Clôturée » ensuite", async () => {
    const { completionBadge } = await import("./mission-completion");
    for (const s of ["livrable_soumis", "validee", "fonds_sous_sequestre"]) expect(completionBadge(s).label).toBe("Terminé");
    expect(completionBadge("cloturee").label).toBe("Clôturée");
  });

  it("marqueur de ligne : crédité = jalon payé ou mission clôturée ; sinon terminée, versement en cours", async () => {
    const { closureMarker } = await import("./mission-completion");
    expect(closureMarker({ missionStatus: "livrable_soumis", scope: "mission", scopeStatus: "livrable_soumis" })).toMatchObject({ credited: false, label: "Terminée — versement en cours" });
    expect(closureMarker({ missionStatus: "validee", scope: "jalon", scopeStatus: "valide" }).credited).toBe(false);
    expect(closureMarker({ missionStatus: "validee", scope: "jalon", scopeStatus: "libere" })).toMatchObject({ credited: true, label: "Jalon payé" });
    expect(closureMarker({ missionStatus: "cloturee", scope: "mission", scopeStatus: "cloturee" })).toMatchObject({ credited: true, label: "Mission clôturée" });
  });
});
