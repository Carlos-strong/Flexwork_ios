import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// Le plafond par IP ne s'applique qu'en production (src/middleware.ts) : on la simule, et on
// recharge le module à chaque test pour repartir de compteurs vides.
async function freshMiddleware() {
  vi.resetModules();
  return (await import("./middleware")).middleware;
}

function req(path: string, ip: string, prefetch = false) {
  const headers: Record<string, string> = { "x-forwarded-for": ip };
  if (prefetch) headers["next-router-prefetch"] = "1";
  return new NextRequest(`http://localhost${path}`, { headers });
}

describe("plafond de requêtes par IP — préchargements du routeur", () => {
  beforeEach(() => vi.stubEnv("NODE_ENV", "production"));
  afterEach(() => vi.unstubAllEnvs());

  it("parcourir 12 pages en une minute, avec leurs ~25 préchargements chacune, ne bloque pas", async () => {
    const middleware = await freshMiddleware();
    for (let page = 0; page < 12; page++) {
      expect((await middleware(req(`/missions/m${page}`, "10.0.0.1"))).status).not.toBe(429);
      for (let i = 0; i < 25; i++) {
        expect((await middleware(req(`/missions/p${page}-${i}`, "10.0.0.1", true))).status).not.toBe(429);
      }
    }
  });

  it("les préchargements restent plafonnés : l'en-tête n'est pas un passe-droit", async () => {
    const middleware = await freshMiddleware();
    let blocked = false;
    for (let i = 0; i < 700 && !blocked; i++) {
      blocked = (await middleware(req("/missions", "10.0.0.2", true))).status === 429;
    }
    expect(blocked).toBe(true);
    // …sans priver la même IP de ses vraies navigations.
    expect((await middleware(req("/missions", "10.0.0.2"))).status).not.toBe(429);
  });

  it("les navigations réelles gardent leur plafond de 240/min", async () => {
    const middleware = await freshMiddleware();
    for (let i = 0; i < 240; i++) expect((await middleware(req("/missions", "10.0.0.3"))).status).not.toBe(429);
    expect((await middleware(req("/missions", "10.0.0.3"))).status).toBe(429);
  });
});
