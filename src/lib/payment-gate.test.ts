import { describe, expect, it } from "vitest";
import { paymentAwaiting } from "@/lib/payment-gate";

const now = new Date("2026-11-29T10:00:00Z");

describe("paymentAwaiting — qui doit agir pour que le prestataire soit payé", () => {
  it("rien à décider sans livrable soumis", () => {
    expect(paymentAwaiting({ validationMode: "opr", mission: { status: "en_cours" }, jalons: [] })).toBeNull();
    expect(paymentAwaiting({ validationMode: "client", mission: { status: "fonds_sous_sequestre" }, jalons: [{ status: "libere" }] })).toBeNull();
  });

  it("mode « Moi-même » : toujours au client", () => {
    expect(paymentAwaiting({ validationMode: "client", mission: { status: "livrable_soumis" }, jalons: [] })).toBe("client");
  });

  it("OPR : au responsable tant qu'il n'a pas transmis, puis au client", () => {
    expect(paymentAwaiting({ validationMode: "opr", mission: { status: "livrable_soumis" }, jalons: [] })).toBe("site_manager");
    expect(paymentAwaiting({ validationMode: "opr", mission: { status: "livrable_soumis", verifiedAt: now }, jalons: [] })).toBe("client");
  });

  it("OPR à jalons : un seul jalon soumis non transmis suffit à attendre le responsable", () => {
    const mission = { status: "fonds_sous_sequestre" };
    expect(paymentAwaiting({ validationMode: "opr", mission, jalons: [{ status: "livrable_soumis", verifiedAt: now }, { status: "livrable_soumis" }] })).toBe("site_manager");
    expect(paymentAwaiting({ validationMode: "opr", mission, jalons: [{ status: "livrable_soumis", verifiedAt: now }, { status: "libere" }] })).toBe("client");
  });
});
