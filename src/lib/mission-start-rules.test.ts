import { describe, expect, it } from "vitest";
import { isStartSecured, startDueFrom, startGraceHours } from "@/lib/mission-start-rules";
import { allRetainedFunded, isFavorite, reservePositions } from "@/lib/reserve-rules";

const cfg = { urgentHours: 3, standardHours: 24, longHours: 48, tacitHours: 48 };
const now = new Date("2026-12-29T15:00:00.000Z");
const ago = (h: number) => new Date(now.getTime() - h * 3_600_000);

describe("échéance de démarrage", () => {
  it("tolérance selon l'urgence et la durée", () => {
    expect(startGraceHours({ urgent: true, delaiJours: 60 }, cfg)).toBe(3);
    expect(startGraceHours({ urgent: false, delaiJours: 29 }, cfg)).toBe(24);
    expect(startGraceHours({ urgent: false, delaiJours: 30 }, cfg)).toBe(48);
  });
  it("court depuis la date convenue, jamais avant les fonds", () => {
    expect(startDueFrom(new Date("2027-01-15T00:00:00.000Z"), now, 3).toISOString()).toBe("2027-01-15T11:00:00.000Z");
    expect(startDueFrom(new Date("2026-12-01T00:00:00.000Z"), now, 3).toISOString()).toBe("2026-12-29T18:00:00.000Z");
    expect(startDueFrom(null, now, 24).toISOString()).toBe("2026-12-30T15:00:00.000Z");
  });
});

describe("démarrage acquis", () => {
  const base = { status: "en_cours", observedProgress: 0, startDueAt: ago(10), startedAt: null, startConfirmedAt: null, contract: { jalons: [] } };
  const secured = (o: object) => isStartSecured({ ...base, ...o }, cfg, now);
  it("signé et financé ne suffit pas", () => expect(secured({ status: "fonds_sous_sequestre" })).toBe(false));
  it("démarrage déclaré : acquis après 48 h sans réaction, ou dès la confirmation", () => {
    expect(secured({ startedAt: ago(47) })).toBe(false);
    expect(secured({ startedAt: ago(48) })).toBe(true);
    expect(secured({ startedAt: ago(1), startConfirmedAt: now })).toBe(true);
  });
  it("un travail constaté par le client vaut confirmation", () => {
    expect(secured({ contract: { jalons: [{ status: "livrable_soumis", observedProgress: 20 }] } })).toBe(true);
    expect(secured({ observedProgress: 10 })).toBe(true);
  });
  it("un litige suspend la confirmation tacite", () => expect(secured({ status: "mediation_ouverte", startedAt: ago(100) })).toBe(false));
  it("une mission antérieure à la règle n'est pas remise en doute", () => expect(secured({ startDueAt: null })).toBe(true));
});

describe("réserve classée", () => {
  const p = (id: string, status: string, reserveRank: number | null, h: number) => ({ id, status, reserveRank, createdAt: ago(h) });
  it("suit l'ordre du client, puis l'ancienneté ; ignore les non-favoris", () => {
    const pos = reservePositions([p("a", "preselectionnee", 2, 5), p("b", "en_negociation", 1, 4), p("c", "en_negociation", null, 9), p("d", "preselectionnee", null, 1), p("e", "refusee", 0, 8)]);
    expect([...pos]).toEqual([["b", 1], ["a", 2], ["d", 3]]);
    expect(isFavorite({ status: "envoyee", reserveRank: 1 })).toBe(false);
  });
  it("les non-retenus quittent la liste quand TOUS les retenus sont financés, et reviennent si une place se libère", () => {
    const funded = (status: string, places: number | null, ...eng: string[]) => allRetainedFunded({ status, maxCandidatures: places }, eng.map((s) => ({ status: s })));
    expect(funded("annonce_close", 1, "contrat_signe")).toBe(false);
    expect(funded("annonce_close", 1, "fonds_sous_sequestre")).toBe(true);
    expect(funded("annonce_close", null, "en_cours")).toBe(true);
    expect(funded("annonce_close", 2, "cloturee", "contrat_signe")).toBe(false);
    expect(funded("annonce_close", 2, "cloturee", "livrable_soumis")).toBe(true);
    expect(funded("annonce_close", 1, "annulee")).toBe(false);
    expect(funded("annonce_close", 1, "remboursee")).toBe(false);
    expect(funded("publiee", 1, "en_cours")).toBe(false);
  });
});
