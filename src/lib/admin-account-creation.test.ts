import { describe, expect, it } from "vitest";
import {
  ACCOUNT_KINDS,
  CREATABLE_ADMIN_ROLES,
  accountKindLabel,
  createAccountSchema,
  createdUserData,
} from "./admin-account-creation";

const now = new Date("2026-12-15T10:00:00Z");
const valid = {
  kind: "client",
  email: "  Awa.Doe@Example.com ",
  tel: "+229 01 97 00 00 00",
  firstname: "Awa",
  lastname: "Doe",
  country: "BJ",
  city: "",
  justification: "Compte de test pour la recette",
};

describe("createAccountSchema", () => {
  it("normalise l'e-mail et le téléphone comme l'inscription", () => {
    const parsed = createAccountSchema.parse(valid);
    expect(parsed.email).toBe("awa.doe@example.com");
    expect(parsed.tel).toBe("+2290197000000");
    expect(parsed.city).toBeUndefined();
  });

  it("refuse la création d'un superviseur", () => {
    expect(createAccountSchema.safeParse({ ...valid, kind: "admin_superviseur" }).success).toBe(false);
    expect(CREATABLE_ADMIN_ROLES).not.toContain("superviseur");
    expect(ACCOUNT_KINDS.some((k) => k.includes("superviseur"))).toBe(false);
  });

  it("exige la confirmation de l'e-mail pour un compte admin, pas pour un utilisateur", () => {
    expect(createAccountSchema.safeParse({ ...valid, kind: "admin_kyc" }).success).toBe(false);
    expect(createAccountSchema.safeParse({ ...valid, kind: "admin_kyc", emailConfirmation: "awa.do@example.com" }).success).toBe(false);
    // Comparée après normalisation : la casse et les espaces ne comptent pas.
    expect(createAccountSchema.safeParse({ ...valid, kind: "admin_kyc", emailConfirmation: "AWA.DOE@example.com " }).success).toBe(true);
    expect(createAccountSchema.safeParse({ ...valid, kind: "artisan" }).success).toBe(true);
  });

  it("exige une justification d'au moins 10 caractères", () => {
    expect(createAccountSchema.safeParse({ ...valid, justification: "test" }).success).toBe(false);
  });
});

describe("createdUserData", () => {
  const data = (kind: string) =>
    createdUserData(createAccountSchema.parse({ ...valid, kind, emailConfirmation: valid.email }), now);

  it("pré-valide le KYC de tout compte créé", () => {
    for (const kind of ACCOUNT_KINDS) expect(data(kind).kycStatus).toBe("verifie");
  });

  it("ouvre l'espace prestataire pour les quatre filières", () => {
    for (const kind of ["expert_digital", "expert_btp_autres", "artisan", "manoeuvre"]) {
      expect(data(kind)).toMatchObject({ role: kind, isProvider: true, providerActivatedAt: now });
    }
  });

  it("le client et le responsable chantier ne sont pas prestataires", () => {
    for (const kind of ["client", "responsable_chantier"]) {
      const d = data(kind);
      expect(d.role).toBe(kind);
      expect(d.isProvider).toBeUndefined();
      expect(d.isAdmin).toBeUndefined();
    }
  });

  it("un administrateur est un compte client portant isAdmin et son rôle", () => {
    expect(data("admin_kyc")).toMatchObject({ role: "client", isAdmin: true, adminRole: "kyc" });
    expect(data("admin_frontend")).toMatchObject({ isAdmin: true, adminRole: "frontend" });
  });

  it("n'enregistre aucun consentement CGU au nom de la personne", () => {
    expect(data("client").cgvAcceptedAt).toBeUndefined();
  });
});

describe("accountKindLabel", () => {
  it("donne un libellé lisible à chaque type", () => {
    expect(accountKindLabel("expert_digital")).toBe("Prestataire indépendant");
    expect(accountKindLabel("admin_mediation")).toBe("Admin · Médiation");
    for (const kind of ACCOUNT_KINDS) expect(accountKindLabel(kind)).not.toBe(kind);
  });
});
