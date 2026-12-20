import { describe, expect, it } from "vitest";
import {
  allowedWorkModes,
  isModeAllowedForProfessionalType,
  isModeAllowedForRole,
  missionModeWhereForRole,
  sanitizeWorkModes,
} from "./on-site-only";

describe("artisans et manœuvres : 100 % présentiel", () => {
  it("une mission ciblant un artisan ou un manœuvre n'est qu'en présentiel", () => {
    for (const type of ["ARTISAN", "MANOEUVRE"]) {
      expect(isModeAllowedForProfessionalType(type, "presentiel")).toBe(true);
      expect(isModeAllowedForProfessionalType(type, "distance")).toBe(false);
      expect(isModeAllowedForProfessionalType(type, "hybride")).toBe(false);
      expect(isModeAllowedForProfessionalType(type, undefined)).toBe(true); // défaut serveur : présentiel
    }
    expect(isModeAllowedForProfessionalType("EXPERT_DIGITAL", "distance")).toBe(true);
    expect(isModeAllowedForProfessionalType("", "hybride")).toBe(true);
  });

  it("un compte artisan ou manœuvre ne candidate qu'en présentiel", () => {
    for (const role of ["artisan", "manoeuvre"]) {
      expect(isModeAllowedForRole(role, "presentiel")).toBe(true);
      expect(isModeAllowedForRole(role, "distance")).toBe(false);
      expect(isModeAllowedForRole(role, "hybride")).toBe(false);
      expect(missionModeWhereForRole(role)).toEqual({ mode: "presentiel" });
    }
    expect(isModeAllowedForRole("expert_digital", "distance")).toBe(true);
    expect(isModeAllowedForRole("expert_btp_autres", "hybride")).toBe(true);
    expect(missionModeWhereForRole("expert_digital")).toEqual({});
  });

  it("les modes de travail déclarés se réduisent au présentiel", () => {
    const all = ["presentiel", "distance", "hybride"] as const;
    expect(allowedWorkModes(true, all)).toEqual(["presentiel"]);
    expect(allowedWorkModes(false, all)).toEqual(all);
    expect(sanitizeWorkModes(true, ["distance", "presentiel", "hybride"])).toEqual(["presentiel"]);
    expect(sanitizeWorkModes(true, ["distance"])).toEqual([]);
    expect(sanitizeWorkModes(false, ["distance"])).toEqual(["distance"]);
  });
});
