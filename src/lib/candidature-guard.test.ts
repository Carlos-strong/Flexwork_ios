import { describe, expect, it, vi, beforeEach } from "vitest";
import type { Mission } from "@prisma/client";

const { userFindUnique, garantFindMany, declarationCount, requirementFindFirst, categorieFindUnique, profileFindMany } = vi.hoisted(() => ({
  userFindUnique: vi.fn(),
  garantFindMany: vi.fn(),
  declarationCount: vi.fn(),
  requirementFindFirst: vi.fn(),
  categorieFindUnique: vi.fn(),
  profileFindMany: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  prisma: {
    user: { findUnique: userFindUnique },
    garant: { findMany: garantFindMany },
    professionalDeclaration: { count: declarationCount },
    // « Déjà retenu sur cette annonce » (2026-11-10) : aucun engagement dans ces cas.
    missionProposal: { count: vi.fn().mockResolvedValue(0) },
    // Lus indirectement par isCategorieAgeOk (src/lib/age-categorie.ts) : le marqueur de la
    // catégorie de la mission, puis le seuil du pays pour la filière du candidat.
    categorie: { findUnique: categorieFindUnique },
    countryAgeRequirement: { findFirst: requirementFindFirst },
    // Métiers déclarés (artisan, src/lib/metier-eligibility.ts).
    profile: { findMany: profileFindMany },
    metier: { findUnique: vi.fn().mockResolvedValue({ libelle: "Peintre" }) },
  },
}));

import { checkCandidatureEligibility } from "./candidature-guard";

// Prestataire majeur de filière chantier — seuls role/garantRequired varient d'un cas à l'autre.
function provider(overrides: { role?: string; garantRequired?: boolean } = {}) {
  return {
    role: overrides.role ?? "expert_btp_autres",
    dateNaissance: new Date("1990-01-01"),
    country: "BJ",
    garantRequired: overrides.garantRequired ?? false,
  };
}

function mission(overrides: Partial<Mission> = {}): Mission {
  return { status: "publiee", mode: "presentiel", riskLevel: "low", ...overrides } as Mission;
}

beforeEach(() => {
  userFindUnique.mockReset();
  garantFindMany.mockReset();
  declarationCount.mockReset();
  requirementFindFirst.mockReset();
  categorieFindUnique.mockReset();
  requirementFindFirst.mockResolvedValue(null); // aucun seuil pays -> plancher légal 18 ans
  categorieFindUnique.mockResolvedValue({ requiresAgeCheck: true }); // catégorie marquée par défaut dans ces tests
  declarationCount.mockResolvedValue(1); // assurance déclarée par défaut
  garantFindMany.mockResolvedValue([]);
});

describe("checkCandidatureEligibility — exigence de garant activable par l'Admin KYC (2026-09-09)", () => {
  it("par défaut (garantRequired=false), aucun garant n'est exigé en présentiel — même en filière chantier", async () => {
    userFindUnique.mockResolvedValue(provider({ role: "artisan", garantRequired: false }));

    const result = await checkCandidatureEligibility(mission(), "u1");

    expect(result).toEqual({ ok: true });
    // La règle est court-circuitée AVANT toute lecture des garants.
    expect(garantFindMany).not.toHaveBeenCalled();
  });

  it("l'expert BTP n'est plus bloqué par défaut sur une mission en présentiel", async () => {
    userFindUnique.mockResolvedValue(provider({ role: "expert_btp_autres", garantRequired: false }));

    expect(await checkCandidatureEligibility(mission(), "u1")).toEqual({ ok: true });
  });

  it("une fois l'exigence activée, un compte sans garant obligatoire est bloqué", async () => {
    userFindUnique.mockResolvedValue(provider({ role: "manoeuvre", garantRequired: true }));
    garantFindMany.mockResolvedValue([{ obligatoire: false }]); // 2 optionnelles ne suffisent pas

    const result = await checkCandidatureEligibility(mission(), "u1");

    expect(result).toMatchObject({ ok: false, status: 403, error: "garant_required" });
  });

  it("exigence activée + garant obligatoire déclaré : la candidature passe", async () => {
    userFindUnique.mockResolvedValue(provider({ role: "artisan", garantRequired: true }));
    garantFindMany.mockResolvedValue([{ obligatoire: true }]);

    expect(await checkCandidatureEligibility(mission(), "u1")).toEqual({ ok: true });
  });

  // Entreprise (expert_btp_autres) : filière chantier soumise au garant, mais qui peut exercer
  // hors présentiel — artisan et manœuvre, eux, sont refusés avant (voir plus bas).
  it("mode hybride : l'exigence activée s'applique aussi", async () => {
    userFindUnique.mockResolvedValue(provider({ role: "expert_btp_autres", garantRequired: true }));

    const result = await checkCandidatureEligibility(mission({ mode: "hybride" }), "u1");

    expect(result).toMatchObject({ ok: false, error: "garant_required" });
  });

  it("mission à distance : jamais de garant, même exigence activée", async () => {
    userFindUnique.mockResolvedValue(provider({ role: "expert_btp_autres", garantRequired: true }));

    expect(await checkCandidatureEligibility(mission({ mode: "distance" }), "u1")).toEqual({ ok: true });
    expect(garantFindMany).not.toHaveBeenCalled();
  });

  it("hors filière chantier, le drapeau resté à true n'exige rien (garde de rôle)", async () => {
    userFindUnique.mockResolvedValue(provider({ role: "expert_digital", garantRequired: true }));

    expect(await checkCandidatureEligibility(mission(), "u1")).toEqual({ ok: true });
    expect(garantFindMany).not.toHaveBeenCalled();
  });

  it("l'assurance RC Pro reste bloquante sur risque élevé, indépendamment du garant", async () => {
    userFindUnique.mockResolvedValue(provider({ role: "artisan", garantRequired: false }));
    declarationCount.mockResolvedValue(0);

    const result = await checkCandidatureEligibility(mission({ riskLevel: "high" }), "u1");

    expect(result).toMatchObject({ ok: false, status: 403, error: "insurance_required" });
  });

  it("une mission non publiée est refusée avant tout contrôle de garant", async () => {
    userFindUnique.mockResolvedValue(provider({ role: "artisan", garantRequired: true }));

    const result = await checkCandidatureEligibility(mission({ status: "en_cours" }), "u1");

    expect(result).toMatchObject({ ok: false, status: 409, error: "mission_not_open" });
    expect(garantFindMany).not.toHaveBeenCalled();
  });

  it("un mineur est bloqué sur l'âge dès que la CATÉGORIE de la mission est marquée, quelle que soit sa filière", async () => {
    userFindUnique.mockResolvedValue({ role: "manoeuvre", dateNaissance: new Date("2015-01-01"), country: "BJ", garantRequired: false });

    const result = await checkCandidatureEligibility(mission({ categorieId: "cat-btp" }), "u1");

    expect(result).toMatchObject({ ok: false, status: 403, error: "age_under_minimum" });
  });

  it("la même personne candidate librement à une mission d'une catégorie non marquée", async () => {
    categorieFindUnique.mockResolvedValue({ requiresAgeCheck: false });
    userFindUnique.mockResolvedValue({ role: "manoeuvre", dateNaissance: new Date("2015-01-01"), country: "BJ", garantRequired: false });

    const result = await checkCandidatureEligibility(mission({ categorieId: "cat-design" }), "u1");

    expect(result).toEqual({ ok: true });
  });

  it("artisan / manœuvre : missions en présentiel uniquement (2026-12-20)", async () => {
    for (const role of ["artisan", "manoeuvre"]) {
      for (const mode of ["distance", "hybride"]) {
        userFindUnique.mockResolvedValue(provider({ role, garantRequired: false }));
        expect(await checkCandidatureEligibility(mission({ mode } as Partial<Mission>), "u1")).toMatchObject({
          ok: false,
          status: 403,
          error: "mode_not_allowed_for_role",
        });
      }
      userFindUnique.mockResolvedValue(provider({ role, garantRequired: false }));
      expect(await checkCandidatureEligibility(mission({ mode: "presentiel" } as Partial<Mission>), "u1")).toMatchObject({ ok: true });
    }
  });
});

describe("artisan : candidature réservée aux missions de ses métiers (2026-12-20)", () => {
  const peintre = { metierId: "m-peintre", domaine: "Peintre" } as Partial<Mission>;

  it("un électricien ne candidate pas à une mission de peintre", async () => {
    userFindUnique.mockResolvedValue(provider({ role: "artisan" }));
    profileFindMany.mockResolvedValue([{ metierId: "m-elec", secondaryMetierIds: [] }]);
    const result = await checkCandidatureEligibility(mission(peintre), "u1");
    expect(result).toMatchObject({ ok: false, status: 403, error: "metier_mismatch" });
    expect((result as { message?: string }).message).toContain("Peintre");
  });

  it("le métier secondaire ouvre la mission", async () => {
    userFindUnique.mockResolvedValue(provider({ role: "artisan" }));
    profileFindMany.mockResolvedValue([{ metierId: "m-elec", secondaryMetierIds: ["m-peintre"] }]);
    expect(await checkCandidatureEligibility(mission(peintre), "u1")).toMatchObject({ ok: true });
  });

  it("artisan sans métier déclaré : orienté vers son profil", async () => {
    userFindUnique.mockResolvedValue(provider({ role: "artisan" }));
    profileFindMany.mockResolvedValue([{ metierId: null, secondaryMetierIds: [] }]);
    expect(await checkCandidatureEligibility(mission(peintre), "u1")).toMatchObject({ ok: false, error: "metier_required" });
  });

  it("manœuvre et entreprise ne sont pas concernés ; mission sans métier : aucune restriction", async () => {
    profileFindMany.mockResolvedValue([{ metierId: "m-elec", secondaryMetierIds: [] }]);
    for (const role of ["manoeuvre", "expert_btp_autres"]) {
      userFindUnique.mockResolvedValue(provider({ role }));
      expect(await checkCandidatureEligibility(mission(peintre), "u1")).toMatchObject({ ok: true });
    }
    userFindUnique.mockResolvedValue(provider({ role: "artisan" }));
    expect(await checkCandidatureEligibility(mission({ metierId: null }), "u1")).toMatchObject({ ok: true });
  });
});
