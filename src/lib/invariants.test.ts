import { describe, expect, it } from "vitest";
import { assertNoSelfDealing } from "./invariants";

describe("assertNoSelfDealing", () => {
  it("refuse le contrat d'une personne avec elle-même", () => {
    const userId = "u1";
    expect(assertNoSelfDealing(userId, userId)).toBe(false);
  });

  it("accepte deux parties distinctes", () => {
    expect(assertNoSelfDealing("u1", "u2")).toBe(true);
  });

  it("est symétrique (client/prestataire)", () => {
    expect(assertNoSelfDealing("u2", "u1")).toBe(true);
  });
});
