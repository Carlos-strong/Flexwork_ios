import { describe, expect, it } from "vitest";
import { impersonationAllowed, isMixedDemoPair } from "@/lib/demo-accounts";
import { DEMO_EMAIL_DOMAIN, isDemoEmail } from "@/lib/demo-email";

const superviseur = { isAdmin: true, adminRole: "superviseur", status: "active" };
const demo = { isDemo: true, isAdmin: false, status: "active" };

describe("comptes démo — pilotage", () => {
  it("un superviseur actif pilote un compte démo actif", () => {
    expect(impersonationAllowed(superviseur, demo)).toBe(true);
  });

  it("jamais un compte réel", () => {
    expect(impersonationAllowed(superviseur, { ...demo, isDemo: false })).toBe(false);
  });

  it("jamais un compte démo suspendu ni un administrateur", () => {
    expect(impersonationAllowed(superviseur, { ...demo, status: "suspended" })).toBe(false);
    expect(impersonationAllowed(superviseur, { ...demo, isAdmin: true })).toBe(false);
  });

  it("seul le superviseur pilote — pas les autres rôles d'administration", () => {
    for (const adminRole of ["kyc", "moderation", "mediation", "frontend", null]) {
      expect(impersonationAllowed({ ...superviseur, adminRole }, demo)).toBe(false);
    }
    expect(impersonationAllowed({ ...superviseur, isAdmin: false }, demo)).toBe(false);
    expect(impersonationAllowed({ ...superviseur, status: "suspended" }, demo)).toBe(false);
    expect(impersonationAllowed(null, demo)).toBe(false);
  });
});

describe("comptes démo — garde-fou financier", () => {
  it("refuse seulement les paires mixtes démo / réel", () => {
    expect(isMixedDemoPair(true, false)).toBe(true);
    expect(isMixedDemoPair(false, true)).toBe(true);
    expect(isMixedDemoPair(true, true)).toBe(false);
    expect(isMixedDemoPair(false, false)).toBe(false);
  });
});

describe("comptes démo — e-mail", () => {
  it("reconnaît le domaine réservé, sans casse", () => {
    expect(isDemoEmail(`awa.kone@${DEMO_EMAIL_DOMAIN}`)).toBe(true);
    expect(isDemoEmail(`Awa.Kone@${DEMO_EMAIL_DOMAIN.toUpperCase()}`)).toBe(true);
    expect(isDemoEmail("awa.kone@gmail.com")).toBe(false);
    expect(isDemoEmail(`awa@x${DEMO_EMAIL_DOMAIN}.com`)).toBe(false);
  });
});
