import { describe, expect, it } from "vitest";
import { missionFunds, overallProgress } from "@/lib/mission-funds";

const op = (instructionType: string, amount: number, status = "confirmed") => ({ instructionType, amount, status });

describe("argent affiché en tête de mission", () => {
  it("ne compte que ce que le PSP a confirmé", () => {
    expect(missionFunds([])).toEqual({ held: 0, paid: 0 });
    expect(missionFunds([op("hold", 200_000, "pending")])).toEqual({ held: 0, paid: 0 });
    expect(missionFunds([op("hold", 200_000), op("release", 80_000, "pending")])).toEqual({ held: 200_000, paid: 0 });
    expect(missionFunds([op("hold", 200_000), op("release", 80_000), op("freeze", 50_000)])).toEqual({ held: 120_000, paid: 80_000 });
  });
  it("retenue de garantie versée, reliquat remboursé", () => {
    expect(missionFunds([op("hold", 100_000), op("release", 95_000), op("retention_release", 5_000)])).toEqual({ held: 0, paid: 100_000 });
    expect(missionFunds([op("hold", 100_000), op("refund", 100_000)])).toEqual({ held: 0, paid: 0 });
  });
  it("avancement pondéré par le montant des jalons", () => {
    expect(overallProgress([{ montant: 120_000, percent: 50 }, { montant: 80_000, percent: 0 }])).toBe(30);
    expect(overallProgress([])).toBe(0);
  });
});
