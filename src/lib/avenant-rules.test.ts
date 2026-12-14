import { describe, expect, it } from "vitest";
import {
  amicableRevisionMessage,
  avenantContractBlocker,
  avenantJalonBlocker,
  avenantJalonTitle,
  avenantProposalSchema,
} from "./avenant-rules";

const contract = { missionStatus: "en_cours", fundingGranularity: "per_jalon", retentionRate: 0 };

describe("avenant — proposable sur un contrat en exécution financé jalon par jalon", () => {
  it("autorisé pendant l'exécution", () => {
    for (const missionStatus of ["fonds_sous_sequestre", "en_cours", "livrable_soumis"]) {
      expect(avenantContractBlocker({ ...contract, missionStatus })).toBeNull();
    }
  });

  it("refusé hors exécution (litige ouvert, mission clôturée, contrat non financé)", () => {
    for (const missionStatus of ["mediation_ouverte", "cloturee", "contrat_signe", "validee"]) {
      expect(avenantContractBlocker({ ...contract, missionStatus })).toBe("mission_not_active");
    }
  });

  it("refusé sur un financement unique ou avec retenue de garantie", () => {
    expect(avenantContractBlocker({ ...contract, fundingGranularity: "upfront" })).toBe("contract_upfront");
    expect(avenantContractBlocker({ ...contract, retentionRate: 0.05 })).toBe("contract_retention");
  });

  it("ne se rattache qu'à un jalon validé", () => {
    expect(avenantJalonBlocker({ status: "libere" })).toBeNull();
    expect(avenantJalonBlocker({ status: "valide" })).toBeNull();
    expect(avenantJalonBlocker({ status: "livrable_soumis" })).toBe("jalon_not_validated");
  });
});

describe("avenant — saisie et libellés", () => {
  it("exige un intitulé, une description et un montant positif", () => {
    const ok = { sourceJalonId: "j1", titre: "Reprise peinture", description: "Deuxième couche demandée par le client sur la façade.", montant: 25000 };
    expect(avenantProposalSchema.safeParse(ok).success).toBe(true);
    expect(avenantProposalSchema.safeParse({ ...ok, montant: 0 }).success).toBe(false);
    expect(avenantProposalSchema.safeParse({ ...ok, description: "trop court" }).success).toBe(false);
  });

  it("nomme le jalon ajouté et la demande de révision à l'amiable", () => {
    expect(avenantJalonTitle(2, "Reprise peinture")).toBe("Avenant n°2 — Reprise peinture");
    expect(amicableRevisionMessage({ ordre: 3, titre: "Façade" }, "  Retoucher l'angle nord. ")).toBe(
      "[Révision à l'amiable — Jalon 3 « Façade »]\nRetoucher l'angle nord."
    );
  });
});
