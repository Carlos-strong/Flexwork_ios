import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { suggestEmail } from "./email-typo";
import { checkMailDomain } from "./email-domain";
import { readPendingSignup, signPendingSignup, SIGNUP_PENDING_TTL_S } from "./signup-pending";
import { providerKindForRole } from "./provider-options";

describe("suggestion de correction d'adresse", () => {
  it("corrige les fautes courantes de domaine", () => {
    expect(suggestEmail("koffi@gmial.com")).toBe("koffi@gmail.com");
    expect(suggestEmail("koffi@gmail.con")).toBe("koffi@gmail.com");
    expect(suggestEmail("koffi@gmail.co")).toBe("koffi@gmail.com");
    expect(suggestEmail("Koffi@Yahoo.fe")).toBe("koffi@yahoo.fr");
    expect(suggestEmail("a@hotmial.fr")).toBe("a@hotmail.fr");
  });
  it("ne propose rien pour une adresse correcte ou un domaine réel", () => {
    expect(suggestEmail("koffi@gmail.com")).toBeNull();
    expect(suggestEmail("koffi@yahoo.be")).toBeNull();
    expect(suggestEmail("koffi@outlook.de")).toBeNull();
    expect(suggestEmail("contact@jobkito.com")).toBeNull();
    expect(suggestEmail("contact@sbee.bj")).toBeNull();
    expect(suggestEmail("pas-une-adresse")).toBeNull();
  });
});

const err = (code: string) => Object.assign(new Error(code), { code });
function resolver(r: { mx?: unknown; a?: unknown; aaaa?: unknown }) {
  const run = (v: unknown) => (v instanceof Error ? Promise.reject(v) : Promise.resolve(v));
  return {
    resolveMx: vi.fn(() => run(r.mx ?? [])),
    resolve4: vi.fn(() => run(r.a ?? err("ENODATA"))),
    resolve6: vi.fn(() => run(r.aaaa ?? err("ENODATA"))),
  } as unknown as Parameters<typeof checkMailDomain>[1];
}

describe("domaine qui reçoit du courrier", () => {
  // vitest.config.ts coupe le contrôle pour les tests à base de données : rétabli ici.
  beforeEach(() => vi.stubEnv("EMAIL_DOMAIN_CHECK", "on"));
  afterEach(() => vi.unstubAllEnvs());
  it("MX présent → ok", async () => {
    expect(await checkMailDomain("a@gmail.com", resolver({ mx: [{ exchange: "mx.google.com", priority: 5 }] }))).toBe("ok");
  });
  it("domaine inexistant ou MX nul → refusé", async () => {
    expect(await checkMailDomain("a@gmail.cm", resolver({ mx: err("ENOTFOUND") }))).toBe("no_mail");
    expect(await checkMailDomain("a@example.com", resolver({ mx: [{ exchange: "", priority: 0 }] }))).toBe("no_mail");
    expect(await checkMailDomain("a@localhost", resolver({}))).toBe("no_mail");
  });
  it("sans MX mais avec une adresse IP → ok ; sans rien → refusé", async () => {
    expect(await checkMailDomain("a@site.bj", resolver({ mx: err("ENODATA"), a: ["1.2.3.4"] }))).toBe("ok");
    expect(await checkMailDomain("a@site.bj", resolver({ mx: err("ENODATA") }))).toBe("no_mail");
  });
  it("DNS en panne → on laisse passer", async () => {
    expect(await checkMailDomain("a@gmail.com", resolver({ mx: err("ETIMEOUT") }))).toBe("unknown");
    expect(await checkMailDomain("a@gmail.com", resolver({ mx: err("ESERVFAIL") }))).toBe("unknown");
  });
  it("désactivable pour les tests de bout en bout", async () => {
    vi.stubEnv("EMAIL_DOMAIN_CHECK", "off");
    expect(await checkMailDomain("a@e2e.flexwork.test", resolver({ mx: err("ENOTFOUND") }))).toBe("unknown");
  });
});

describe("jeton d'inscription en attente", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("valide pendant 30 min, puis expiré", () => {
    vi.stubEnv("AUTH_SECRET", "secret-de-test");
    const now = Date.now();
    const token = signPendingSignup("user_1", now);
    expect(readPendingSignup(token, now)).toBe("user_1");
    expect(readPendingSignup(token, now + (SIGNUP_PENDING_TTL_S + 1) * 1000)).toBeNull();
  });
  it("refuse un jeton altéré ou signé avec un autre secret", () => {
    vi.stubEnv("AUTH_SECRET", "secret-de-test");
    const token = signPendingSignup("user_1");
    expect(readPendingSignup(token.replace("user_1", "user_2"))).toBeNull();
    expect(readPendingSignup("n'importe.quoi.ici")).toBeNull();
    expect(readPendingSignup(undefined)).toBeNull();
    vi.stubEnv("AUTH_SECRET", "autre-secret");
    expect(readPendingSignup(token)).toBeNull();
  });
  it("sans secret : aucun jeton valide, jamais d'exception à la lecture", () => {
    vi.stubEnv("AUTH_SECRET", "");
    expect(readPendingSignup("a.1.b")).toBeNull();
  });
});

describe("type de prestataire déduit du type d'activité", () => {
  it("une réponse par filière, rien pour un client", () => {
    expect(providerKindForRole("expert_digital")).toBe("independant");
    expect(providerKindForRole("expert_btp_autres")).toBe("entreprise");
    expect(providerKindForRole("artisan")).toBe("artisan");
    expect(providerKindForRole("manoeuvre")).toBe("manoeuvre");
    expect(providerKindForRole("client")).toBeNull();
    expect(providerKindForRole(null)).toBeNull();
  });
});
