import { describe, expect, it } from "vitest";
import { awaitsSupport, canReportNonStart, establishBlocker, isValidNewStart, NON_START_CLAUSE } from "@/lib/non-start-rules";

const now = new Date("2026-12-29T12:00:00Z");
const past = new Date(now.getTime() - 1000);
const future = new Date(now.getTime() + 3_600_000);

describe("signalement de non-démarrage", () => {
  it("recevable une fois l'échéance passée, ou contre un démarrage déclaré non confirmé", () => {
    const m = { status: "fonds_sous_sequestre", startDueAt: past, startedAt: null };
    expect(canReportNonStart(m, false, now)).toBe(true);
    expect(canReportNonStart({ ...m, startDueAt: future }, false, now)).toBe(false);
    expect(canReportNonStart({ ...m, startDueAt: null }, false, now)).toBe(false);
    expect(canReportNonStart({ status: "en_cours", startDueAt: future, startedAt: past }, false, now)).toBe(true);
    expect(canReportNonStart({ status: "en_cours", startDueAt: past, startedAt: past }, true, now), "démarrage acquis").toBe(false);
    expect(canReportNonStart({ status: "livrable_soumis", startDueAt: past, startedAt: past }, false, now)).toBe(false);
  });

  it("attend le support après une contestation, un refus de date ou l'échéance", () => {
    const r = { providerResponse: null, responseDueAt: future, dateDeclinedAt: null };
    expect(awaitsSupport(r, now)).toBe(false);
    expect(awaitsSupport({ ...r, responseDueAt: past }, now)).toBe(true);
    expect(awaitsSupport({ ...r, providerResponse: "contestation" }, now)).toBe(true);
    expect(awaitsSupport({ ...r, providerResponse: "nouvelle_date" }, now)).toBe(false);
    expect(awaitsSupport({ ...r, providerResponse: "nouvelle_date", dateDeclinedAt: past }, now)).toBe(true);
  });

  it("le constat exige la clause, le délai, aucun travail reconnu et aucun versement", () => {
    const x = { providerResponse: null, responseDueAt: past, dateDeclinedAt: null, termsSnapshot: { clauseNonDemarrage: NON_START_CLAUSE }, workRecognised: false, released: 0, owed: 0 };
    expect(establishBlocker(x, now)).toBeNull();
    expect(establishBlocker({ ...x, termsSnapshot: { prix: 1 } }, now)).toBe("no_clause");
    expect(establishBlocker({ ...x, responseDueAt: future }, now)).toBe("response_pending");
    expect(establishBlocker({ ...x, workRecognised: true }, now)).toBe("work_recognised");
    expect(establishBlocker({ ...x, released: 1 }, now)).toBe("funds_moved");
    expect(establishBlocker({ ...x, owed: 1 }, now)).toBe("funds_moved");
  });

  it("borne la nouvelle date à 14 jours", () => {
    expect(isValidNewStart(future, now)).toBe(true);
    expect(isValidNewStart(past, now)).toBe(false);
    expect(isValidNewStart(new Date(now.getTime() + 15 * 86_400_000), now)).toBe(false);
    expect(isValidNewStart(new Date("x"), now)).toBe(false);
  });
});
