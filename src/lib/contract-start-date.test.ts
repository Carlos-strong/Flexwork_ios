import { describe, expect, it } from "vitest";
import { contractStartDate, devisStartDate } from "@/lib/contract-start-date";

const now = new Date("2026-12-29T15:00:00.000Z");
const day = (d: Date | null) => d?.toISOString().slice(0, 10) ?? null;
const devis = (date: string) => ({ notes: `Date de début souhaitée : ${date}\n\nBonjour` });

describe("date de début du contrat", () => {
  it("lit la date en tête des notes du devis, et refuse une date impossible", () => {
    expect(day(devisStartDate(devis("15/01/2027")))).toBe("2027-01-15");
    // Notes sans message : la fin de texte est rognée à l'envoi.
    expect(day(devisStartDate({ notes: "Date de début souhaitée : 15/01/2027" }))).toBe("2027-01-15");
    expect(devisStartDate(devis("31/02/2027"))).toBeNull();
    expect(devisStartDate({ notes: "Sans date" })).toBeNull();
    expect(devisStartDate(null)).toBeNull();
  });

  it("le devis accepté prime sur la date publiée par le client", () => {
    const missionStart = new Date("2027-01-10T00:00:00.000Z");
    expect(day(contractStartDate({ devisData: devis("15/01/2027"), missionStart }, now))).toBe("2027-01-15");
    expect(day(contractStartDate({ devisData: null, missionStart }, now))).toBe("2027-01-10");
  });

  it("garde aujourd'hui, ignore une date passée, retombe sur la génération", () => {
    const today = new Date("2026-12-29T00:00:00.000Z");
    expect(contractStartDate({ missionStart: today }, now)).toBe(today);
    expect(contractStartDate({ missionStart: new Date("2026-12-28T00:00:00.000Z") }, now)).toBe(now);
    expect(contractStartDate({}, now)).toBe(now);
  });
});
