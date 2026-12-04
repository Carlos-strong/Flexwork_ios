import { describe, expect, it } from "vitest";
import { buildHistoryRows, readOnlyProofs, type HistoryAttachment } from "@/lib/history-rows";

// Révision (2026-11-25) : un lot composé uniquement de corrections (replacesId) est la
// révision de la version rejetée — « 01-V1-R1 » — et non une nouvelle soumission « 01-V2 ».
const proof = (id: string, at: string, extra: Partial<HistoryAttachment> = {}): HistoryAttachment => ({
  id, category: "photo", note: null, fileName: `${id}.jpg`, createdAt: at, url: null, ...extra,
});
const rejection = (at: string) => ({ id: `r-${at}`, jalonId: null, reason: "Qualité insuffisante", rejectedByName: "Client", createdAt: at });

describe("buildHistoryRows — révisions", () => {
  it("numérote une révision sous la version rejetée", () => {
    const rows = buildHistoryRows(
      [
        proof("a", "2026-11-01T10:00:00Z", { appreciation: "validee" }),
        proof("b", "2026-11-01T10:01:00Z", { appreciation: "rejetee" }),
        proof("b2", "2026-11-02T10:00:00Z", { replacesId: "b" }),
      ],
      [],
      [rejection("2026-11-01T12:00:00Z")],
      100_000,
      1
    ).filter((r) => r.kind === "preuve");
    expect(rows.map((r) => [r.version, r.outcome])).toEqual([
      ["01-V1", "rejetee"],
      ["01-V1-R1", "envoyee"],
    ]);
  });

  it("une révision rejetée à son tour devient R2 ; une soumission ordinaire repart en V2", () => {
    const rows = buildHistoryRows(
      [
        proof("b", "2026-11-01T10:00:00Z", { appreciation: "rejetee" }),
        proof("b2", "2026-11-02T10:00:00Z", { replacesId: "b", appreciation: "rejetee" }),
        proof("b3", "2026-11-03T10:00:00Z", { replacesId: "b2" }),
      ],
      [],
      [rejection("2026-11-01T12:00:00Z"), rejection("2026-11-02T12:00:00Z")],
      100_000,
      1
    ).filter((r) => r.kind === "preuve");
    expect(rows.map((r) => r.version)).toEqual(["01-V1", "01-V1-R1", "01-V1-R2"]);

    const mixed = buildHistoryRows(
      [
        proof("b", "2026-11-01T10:00:00Z", { appreciation: "rejetee" }),
        proof("b2", "2026-11-02T10:00:00Z", { replacesId: "b" }),
        proof("new", "2026-11-02T10:01:00Z"),
      ],
      [],
      [rejection("2026-11-01T12:00:00Z")],
      100_000,
      1
    ).filter((r) => r.kind === "preuve");
    expect(mixed.map((r) => r.version)).toEqual(["01-V1", "01-V2"]);
  });
});

describe("readOnlyProofs — aperçu en lecture seule", () => {
  const cumul = [
    proof("ok", "2026-11-01T10:00:00Z", { appreciation: "validee" }),
    proof("ko", "2026-11-01T10:01:00Z", { appreciation: "rejetee", rejectionReason: "Qualité insuffisante" }),
    proof("wait", "2026-11-01T10:02:00Z"),
  ];
  it("version validée : seulement les preuves validées", () => {
    expect(readOnlyProofs(cumul, "validee").map((a) => a.id)).toEqual(["ok"]);
  });
  it("version rejetée : preuves validées ET rejetées, jamais celles en attente", () => {
    expect(readOnlyProofs(cumul, "rejetee").map((a) => a.id)).toEqual(["ok", "ko"]);
  });
});
