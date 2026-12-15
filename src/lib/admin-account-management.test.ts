import { describe, expect, it } from "vitest";
import { ACCOUNT_KINDS } from "./admin-account-creation";
import {
  HISTORY_RELATIONS,
  accountKindOf,
  blockingHistory,
  editedUserData,
  needsEmailConfirmation,
  superviseurTargetRefusal,
  type HistoryCounts,
} from "./admin-account-management";

const now = new Date("2026-12-15T10:00:00Z");
const fields = { email: "a@b.co", tel: "+22901000000", firstname: "A", lastname: "B", country: "BJ" };

describe("superviseurTargetRefusal", () => {
  it("refuse son propre compte et tout superviseur, accepte le reste", () => {
    expect(superviseurTargetRefusal("me", { id: "me", isAdmin: true, adminRole: "superviseur" })).toBe("cannot_target_self");
    expect(superviseurTargetRefusal("me", { id: "x", isAdmin: true, adminRole: "superviseur" })).toBe("cannot_target_superviseur");
    expect(superviseurTargetRefusal("me", { id: "x", isAdmin: true, adminRole: "kyc" })).toBeNull();
    expect(superviseurTargetRefusal("me", { id: "x", isAdmin: false, adminRole: null })).toBeNull();
  });
});

describe("accountKindOf", () => {
  it("retrouve le type d'un compte, jamais « superviseur »", () => {
    expect(accountKindOf({ role: "artisan", isAdmin: false, adminRole: null })).toBe("artisan");
    expect(accountKindOf({ role: "client", isAdmin: true, adminRole: "mediation" })).toBe("admin_mediation");
    expect(accountKindOf({ role: "client", isAdmin: true, adminRole: "superviseur" })).toBeNull();
    expect(ACCOUNT_KINDS).not.toContain("admin_superviseur");
  });
});

describe("needsEmailConfirmation", () => {
  it("seulement quand l'e-mail change sur un compte qui est ou devient admin", () => {
    expect(needsEmailConfirmation({ email: "a@b.co", isAdmin: true }, { email: "a@b.co", kind: "admin_kyc" })).toBe(false);
    expect(needsEmailConfirmation({ email: "a@b.co", isAdmin: true }, { email: "c@b.co", kind: "client" })).toBe(true);
    expect(needsEmailConfirmation({ email: "a@b.co", isAdmin: false }, { email: "c@b.co", kind: "admin_kyc" })).toBe(true);
    expect(needsEmailConfirmation({ email: "a@b.co", isAdmin: false }, { email: "c@b.co", kind: "artisan" })).toBe(false);
  });
});

describe("editedUserData", () => {
  it("un prestataire devenu admin perd son espace prestataire, garde sa date d'ouverture", () => {
    const opened = new Date("2026-01-01");
    const d = editedUserData({ ...fields, kind: "admin_kyc" }, { providerActivatedAt: opened }, now);
    expect(d).toMatchObject({ role: "client", isAdmin: true, adminRole: "kyc", isProvider: false, providerActivatedAt: opened });
  });

  it("un admin devenu artisan perd son pouvoir et ouvre son espace prestataire", () => {
    const d = editedUserData({ ...fields, kind: "artisan" }, { providerActivatedAt: null }, now);
    expect(d).toMatchObject({ role: "artisan", isAdmin: false, adminRole: null, isProvider: true, providerActivatedAt: now });
  });

  it("efface la ville laissée vide", () => {
    expect(editedUserData({ ...fields, kind: "client" }, { providerActivatedAt: null }, now).city).toBeNull();
  });
});

describe("blockingHistory", () => {
  const zero = Object.fromEntries(Object.keys(HISTORY_RELATIONS).map((k) => [k, 0])) as HistoryCounts;

  it("vide pour un compte sans historique", () => {
    expect(blockingHistory(zero)).toEqual([]);
  });

  it("nomme ce qui bloque, dont les actions d'un administrateur", () => {
    expect(blockingHistory({ ...zero, contractsAsClient: 2, adminAuditLogs: 1 })).toEqual([
      "2 contrats (client)",
      "1 actions d'administration",
    ]);
  });
});
