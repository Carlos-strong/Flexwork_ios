import { describe, expect, it } from "vitest";
import { republishPrefill, type RepublishSource } from "@/lib/mission-republish";

// Republication pré-remplie d'une annonce échue sans attribution (2026-11-27).
const source: RepublishSource = {
  titre: "Climatisation de ma maison",
  description: "Pose de deux splits.",
  cahierDesCharges: "Voir plan.",
  categorieId: "cat1",
  categorie: { libelle: "Climatisation", secteur: "BTP", allowsOprVerification: true },
  metierId: "met1",
  metier: { libelle: "Frigoriste" },
  tags: ["Split", "Froid"],
  professionalType: "ARTISAN",
  requiredLevel: "Senior",
  maxCandidatures: 2,
  urgent: true,
  pays: "BJ",
  ville: "Cotonou",
  quartier: "Akpakpa",
  mode: "presentiel",
  delaiJours: 6,
  materiel: "prestataire",
  budgetType: "FIXED",
  financingModeKey: null,
  budget: 45000,
  budgetMin: null,
  budgetMax: null,
  timeRate: null,
  timeMaxQuantity: null,
  attendanceValidation: null,
  validationMode: "opr",
  maxRevisionRounds: 3,
  dureePublicationJours: 14,
  currency: "XOF",
};

describe("republication pré-remplie", () => {
  it("reprend les conditions de l'annonce", () => {
    const d = republishPrefill(source);
    expect(d).toMatchObject({
      titre: "Climatisation de ma maison",
      categorieId: "cat1",
      categorieLabel: "Climatisation",
      metierLabel: "Frigoriste",
      competences: ["Split", "Froid"],
      level: "Senior",
      maxCandidatures: "2",
      ville: "Cotonou",
      delaiJours: "6",
      budgetType: "FIXED",
      amount: "45000",
      validationMode: "opr",
      dureePublicationJours: "14",
      currency: "XOF",
      sourceTitre: "Climatisation de ma maison",
    });
  });

  it("ne reprend ni les dates passées ni le responsable de chantier", () => {
    const d = republishPrefill(source);
    expect(d.dateDebut).toBe("");
    expect(d.dateExpiration).toBe("");
    expect(d.siteManagerIdentifier).toBe("");
  });

  it("montant fixe seulement en prix fixe", () => {
    expect(republishPrefill({ ...source, budgetType: "QUOTE", budgetMin: 30000, budgetMax: 60000 })).toMatchObject({
      amount: "",
      budgetMin: "30000",
      budgetMax: "60000",
    });
  });
});
