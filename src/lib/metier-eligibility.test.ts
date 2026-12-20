import { describe, expect, it } from "vitest";
import { checkMetierEligibility, declaredMetierIds, missionMetierWhere } from "./metier-eligibility";

describe("artisan : candidature réservée à ses métiers", () => {
  it("réunit métier principal et secondaires, tous profils confondus", () => {
    expect(
      declaredMetierIds([
        { metierId: "elec", secondaryMetierIds: ["plomb"] },
        { metierId: null, secondaryMetierIds: ["elec", "peint"] },
      ]),
    ).toEqual(["elec", "plomb", "peint"]);
  });

  it("électricien → mission de peintre : refusé ; métier secondaire : admis", () => {
    expect(checkMetierEligibility({ role: "artisan", missionMetierId: "peint", providerMetierIds: ["elec"] })).toEqual({
      ok: false,
      reason: "metier_mismatch",
    });
    expect(checkMetierEligibility({ role: "artisan", missionMetierId: "peint", providerMetierIds: ["elec", "peint"] })).toEqual({ ok: true });
    expect(checkMetierEligibility({ role: "artisan", missionMetierId: "peint", providerMetierIds: [] })).toEqual({
      ok: false,
      reason: "metier_required",
    });
  });

  it("ne vise que l'artisan, et jamais une mission sans métier du catalogue", () => {
    for (const role of ["manoeuvre", "expert_btp_autres", "expert_digital"]) {
      expect(checkMetierEligibility({ role, missionMetierId: "peint", providerMetierIds: ["elec"] })).toEqual({ ok: true });
    }
    expect(checkMetierEligibility({ role: "artisan", missionMetierId: null, providerMetierIds: ["elec"] })).toEqual({ ok: true });
  });

  it("filtre des missions proposées : métiers de l'artisan + anciennes missions du domaine", () => {
    const legacy = { domaine: { contains: "Électricien", mode: "insensitive" } };
    expect(missionMetierWhere("artisan", ["elec"], legacy)).toEqual({
      AND: [{ OR: [{ metierId: { in: ["elec"] } }, { metierId: null, ...legacy }] }],
    });
    expect(missionMetierWhere("artisan", [], legacy)).toBeNull();
    expect(missionMetierWhere("manoeuvre", ["elec"], legacy)).toBeNull();
  });
});
