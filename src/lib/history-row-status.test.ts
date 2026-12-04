import { describe, expect, it } from "vitest";
import { getRowTypeStatus } from "@/lib/history-row-status";
import type { HistoryRow } from "@/lib/history-rows";

// Lot déposé mais pas soumis (2026-11-29) : un brouillon du prestataire, pas une livraison.
// Le client ne doit pas lire « En attente » + « À apprécier » sur des preuves que le serveur
// refuserait d'apprécier (409 no_deliverable_submitted).
const row = (outcome: HistoryRow["outcome"]): HistoryRow => ({
  id: "v1",
  version: "01-V1",
  kind: "preuve",
  createdAt: "2026-11-27T23:48:30.000Z",
  by: "Vous",
  proofsLabel: "3 preuves",
  percentPartial: 0,
  montantPartial: 0,
  firmBase: 0,
  batchAttachments: [],
  outcome,
  reason: null,
});

describe("statut d'une version de preuves", () => {
  it("non soumise (portée en brouillon) : « Brouillon » côté prestataire, « En préparation » côté client", () => {
    expect(getRowTypeStatus(row("envoyee"), true, "prestataire", "draft", null).statutLabel).toBe("Brouillon");
    expect(getRowTypeStatus(row("envoyee"), true, "client", "draft", null).statutLabel).toBe("En préparation");
  });
  it("soumise : « Envoyé » côté prestataire, « En attente » puis « En cours » côté client", () => {
    expect(getRowTypeStatus(row("envoyee"), true, "prestataire", "submitted", null).statutLabel).toBe("Envoyé");
    expect(getRowTypeStatus(row("envoyee"), true, "client", "submitted", null).statutLabel).toBe("En attente");
    expect(getRowTypeStatus(row("envoyee"), true, "client", "submitted", "2026-11-28T10:00:00.000Z").statutLabel).toBe("En cours");
  });
  it("décidée : le statut est figé par l'issue", () => {
    expect(getRowTypeStatus(row("rejetee"), true, "client", "draft", null).statutLabel).toBe("Rejeté");
    expect(getRowTypeStatus(row("validee"), true, "prestataire", "released", null).statutLabel).toBe("Terminé");
  });
});
