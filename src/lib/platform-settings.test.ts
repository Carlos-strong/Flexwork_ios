import { describe, expect, it } from "vitest";
import { PLATFORM_SETTINGS, negotiationDeadlineFrom, parseIntSetting } from "@/lib/platform-settings";

describe("mediation.negotiation_hours", () => {
  const key = "mediation.negotiation_hours" as const;
  it("vaut 14 h par défaut", () => {
    expect(PLATFORM_SETTINGS[key].defaultValue).toBe(14);
  });
  it("accepte un entier dans les bornes, refuse le reste", () => {
    expect(parseIntSetting(key, "48")).toBe(48);
    expect(parseIntSetting(key, 1)).toBe(1);
    expect(parseIntSetting(key, 0)).toBeNull();
    expect(parseIntSetting(key, 721)).toBeNull();
    expect(parseIntSetting(key, 2.5)).toBeNull();
    expect(parseIntSetting(key, "abc")).toBeNull();
    expect(parseIntSetting(key, "")).toBeNull();
  });
  it("calcule l'échéance à partir de l'ouverture", () => {
    const opened = new Date("2026-11-27T10:00:00Z");
    expect(negotiationDeadlineFrom(opened, 14).toISOString()).toBe("2026-11-28T00:00:00.000Z");
  });
});
