import { describe, expect, it } from "vitest";
import { clientPaymentStep, paymentDisplayStatus, type ClientPaymentStepKind } from "@/lib/client-payment-step";

const base = {
  missionId: "m1",
  missionStatus: "fonds_sous_sequestre",
  providerSigned: true,
  funded: 100_000,
  fundingPending: false,
  missing: 0,
  awaiting: null,
  payoutInFlight: 0,
  retentionDueAt: null,
  held: 100_000,
} as const;
const now = new Date("2026-11-29T12:00:00Z");

describe("étape suivante d'un paiement, vue client", () => {
  it("ce que le client doit faire : financer, compléter, autoriser le paiement", () => {
    expect(clientPaymentStep({ ...base, missionStatus: "contrat_signe", funded: 0, held: 0 }, now)).toMatchObject({ kind: "financer", yours: true, href: "/missions/m1/escrow" });
    expect(clientPaymentStep({ ...base, missing: 5000 }, now)).toMatchObject({ kind: "completer", yours: true });
    expect(clientPaymentStep({ ...base, awaiting: "client" }, now)).toMatchObject({ kind: "autoriser_paiement", yours: true, href: "/missions/m1/validation-client" });
  });

  it("ce qu'il attend : signature, opérateur, responsable de chantier, versement, retenue", () => {
    expect(clientPaymentStep({ ...base, providerSigned: false, funded: 0 }, now)).toMatchObject({ kind: "signature_prestataire", yours: false });
    expect(clientPaymentStep({ ...base, funded: 0, fundingPending: true }, now)).toMatchObject({ kind: "financement_en_cours", yours: false });
    expect(clientPaymentStep({ ...base, awaiting: "site_manager" }, now)).toMatchObject({ kind: "verification_opr", yours: false });
    expect(clientPaymentStep({ ...base, payoutInFlight: 1000 }, now)).toMatchObject({ kind: "versement_en_cours" });
    const r = clientPaymentStep({ ...base, missionStatus: "validee", retentionDueAt: new Date("2026-12-06T00:00:00Z") }, now);
    expect(r.kind).toBe("retenue");
    expect(r.label).toMatch(/^Retenue versée le /);
  });

  it("un litige prime sur tout ; remboursé et annulé sont des fins sans geste", () => {
    expect(clientPaymentStep({ ...base, missionStatus: "mediation_ouverte", awaiting: "client", missing: 10 }, now)).toMatchObject({ kind: "mediation", yours: false });
    expect(clientPaymentStep({ ...base, missionStatus: "remboursee", held: 0 }, now)).toMatchObject({ kind: "rembourse", label: "Remboursé" });
    expect(clientPaymentStep({ ...base, missionStatus: "remboursee", held: 2000 }, now).label).toBe("Remboursement en cours");
    expect(clientPaymentStep({ ...base, missionStatus: "annulee", held: 0 }, now)).toMatchObject({ kind: "annule", yours: false });
  });

  it("mission clôturée : prestataire crédité, statut « Payé », même avec un reliquat à rendre", () => {
    expect(clientPaymentStep({ ...base, missionStatus: "cloturee", held: 0, awaiting: "client" }, now)).toMatchObject({ kind: "cloturee", yours: false, href: "/missions/m1" });
    expect(clientPaymentStep({ ...base, missionStatus: "cloturee", held: 3000 }, now).detail).toMatch(/remboursé automatiquement/);
    expect(paymentDisplayStatus({ step: { kind: "cloturee" }, held: 3000, released: 50 })).toBe("paye");
  });

  it("sinon : travaux en cours", () => {
    expect(clientPaymentStep(base, now)).toMatchObject({ kind: "en_cours", yours: false });
  });
});

describe("statut d'affichage d'un paiement", () => {
  const step = (kind: ClientPaymentStepKind) => ({ kind });
  it("dérive un statut unique de l'étape et des soldes", () => {
    expect(paymentDisplayStatus({ step: step("mediation"), held: 10, released: 0 })).toBe("litige");
    expect(paymentDisplayStatus({ step: step("autoriser_paiement"), held: 10, released: 0 })).toBe("en_attente");
    expect(paymentDisplayStatus({ step: step("financer"), held: 0, released: 0 })).toBe("a_financer");
    expect(paymentDisplayStatus({ step: step("completer"), held: 0, released: 5 })).toBe("a_financer");
    expect(paymentDisplayStatus({ step: step("rembourse"), held: 0, released: 0 })).toBe("rembourse");
    expect(paymentDisplayStatus({ step: step("en_cours"), held: 100, released: 0 })).toBe("sequestre");
    expect(paymentDisplayStatus({ step: step("versement_en_cours"), held: 0, released: 100 })).toBe("paye");
  });
});
