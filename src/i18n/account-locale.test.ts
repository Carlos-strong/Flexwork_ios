import { describe, expect, it } from "vitest";
import { COUNTRIES, localeForCountry } from "@/lib/countries";
import { signupLocale } from "./account-locale";

describe("langue par défaut selon le pays d'inscription", () => {
  it("Nigeria en anglais, pays francophones en français", () => {
    expect(localeForCountry("NG")).toBe("en");
    for (const code of ["BJ", "TG", "SN", "CI", "BF", "NE"]) expect(localeForCountry(code)).toBe("fr");
    expect(localeForCountry("ng")).toBe("en");
    expect(localeForCountry("US")).toBeNull();
    expect(localeForCountry(null)).toBeNull();
  });

  it("chaque pays ouvert à l'inscription a une langue gérée", () => {
    for (const c of COUNTRIES) expect(["fr", "en"]).toContain(c.locale);
  });

  it("le pays décide quand rien n'a été choisi", () => {
    expect(signupLocale({ country: "NG", acceptLanguage: "fr-FR" })).toBe("en");
    expect(signupLocale({ country: "BJ", acceptLanguage: "en-US" })).toBe("fr");
  });

  it("un choix FR/EN fait avant l'inscription est respecté", () => {
    expect(signupLocale({ chosen: "fr", country: "NG" })).toBe("fr");
    expect(signupLocale({ chosen: "en", country: "BJ" })).toBe("en");
  });

  it("cookie invalide ignoré ; pays inconnu → langue du navigateur, puis français", () => {
    expect(signupLocale({ chosen: "de", country: "NG" })).toBe("en");
    expect(signupLocale({ country: "US", acceptLanguage: "en-US,en;q=0.9" })).toBe("en");
    expect(signupLocale({ country: null, acceptLanguage: null })).toBe("fr");
  });
});
