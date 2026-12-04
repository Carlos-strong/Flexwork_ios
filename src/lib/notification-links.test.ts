import { describe, expect, it } from "vitest";
import { notificationHref } from "@/lib/notification-links";

// Chaque notification mène à la page du geste attendu (2026-11-27).
describe("destination des notifications", () => {
  it("signer, contre-signer, relance, dépôt remboursé → page contrat", () => {
    for (const t of ["rappel_premiere_signature", "rappel_contre_signature", "provider_signed", "relance_proposee", "depot_tardif_rembourse"]) {
      expect(notificationHref(t, "m1")).toBe("/missions/m1/contract");
    }
  });
  it("déposer les fonds → page séquestre", () => {
    expect(notificationHref("rappel_financement", "m1")).toBe("/missions/m1/escrow");
    expect(notificationHref("relance_acceptee", "m1")).toBe("/missions/m1/escrow");
  });
  it("preuve refusée → gestion des livrables ; le reste → fiche mission", () => {
    expect(notificationHref("proof_rejected", "m1")).toBe("/missions/m1/deliverable");
    expect(notificationHref("engagement_annule_defaut", "m1")).toBe("/missions/m1");
    expect(notificationHref("abandon_avertissement", "m1")).toBe("/missions/m1");
  });
  it("sans mission rattachée : pas de lien", () => {
    expect(notificationHref("kyc_verifie", null)).toBeNull();
  });
});
