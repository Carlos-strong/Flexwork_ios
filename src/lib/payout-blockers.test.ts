import { describe, expect, it } from "vitest";
import { PSP_PAYOUT_DELAY_HOURS, payoutBlockers, type PayoutFacts } from "@/lib/payout-blockers";

const now = new Date("2026-11-29T10:00:00Z");
const facts = (o: Partial<PayoutFacts> = {}): PayoutFacts => ({
  missionId: "m1",
  missionStatus: "livrable_soumis",
  currency: "XOF",
  owed: 0,
  failed: { amount: 0, nextRetryAt: null },
  pending: { amount: 0, since: null },
  available: 0,
  identity: { status: "verifie", docsComplete: true, rejectionReason: null },
  payoutAccount: { status: "verifie", refusalReason: null },
  awaiting: null,
  autoReleaseAt: null,
  retention: null,
  ...o,
});
const codes = (f: PayoutFacts, v: "client" | "prestataire" | "responsable" = "prestataire") => payoutBlockers(f, v, now).map((b) => b.code);

describe("payoutBlockers — raisons de non-versement", () => {
  it("rien à expliquer quand aucun paiement n'est en jeu", () => {
    expect(codes(facts({ missionStatus: "en_cours", payoutAccount: null }))).toEqual([]);
  });

  it("un litige gèle tout et masque les autres raisons", () => {
    expect(codes(facts({ missionStatus: "mediation_ouverte", owed: 1000, payoutAccount: null }))).toEqual(["litige"]);
  });

  it("compte de versement absent, en vérification ou refusé (avec motif)", () => {
    expect(codes(facts({ owed: 1000, payoutAccount: null }))).toEqual(["compte_absent"]);
    expect(codes(facts({ owed: 1000, payoutAccount: { status: "en_attente", refusalReason: null } }))).toEqual(["compte_en_attente"]);
    const [refus] = payoutBlockers(facts({ owed: 1000, payoutAccount: { status: "rejete", refusalReason: "numéro illisible" } }), "prestataire", now);
    expect(refus).toMatchObject({ code: "compte_refuse", yours: true });
    expect(refus.detail).toContain("numéro illisible");
    expect(refus.action?.href).toBe("/kyc/financier");
  });

  it("séquestre insuffisant : au client de recharger ; sinon simple file d'envoi", () => {
    const [b] = payoutBlockers(facts({ owed: 50_000, available: 20_000 }), "client", now);
    expect(b).toMatchObject({ code: "sequestre_insuffisant", who: "client", yours: true });
    expect(b.action?.href).toBe("/missions/m1/escrow");
    expect(codes(facts({ owed: 50_000, available: 80_000 }))).toEqual(["en_file"]);
  });

  it("refus de l'opérateur (repris automatiquement) et confirmation attendue", () => {
    const retry = new Date("2026-11-29T13:00:00Z");
    const [refus] = payoutBlockers(facts({ failed: { amount: 30_000, nextRetryAt: retry } }), "prestataire", now);
    expect(refus).toMatchObject({ code: "psp_refus", until: retry.toISOString() });
    expect(codes(facts({ pending: { amount: 30_000, since: now } }))).toEqual(["psp_attente"]);
  });

  it("OPR formulé selon qui regarde ; la validation du client n'est pas une raison affichée", () => {
    expect(payoutBlockers(facts({ awaiting: "site_manager" }), "client", now)[0]).toMatchObject({ code: "verification_opr", yours: false });
    expect(payoutBlockers(facts({ awaiting: "site_manager" }), "responsable", now)[0]).toMatchObject({ yours: true });
    // Validation du client : étape normale de la gestion de la mission, pas une raison affichée.
    expect(payoutBlockers(facts({ awaiting: "client" }), "client", now)).toEqual([]);
    expect(payoutBlockers(facts({ awaiting: "client" }), "prestataire", now)).toEqual([]);
  });

  it("retenue de garantie : échéance future annoncée, passée = plus rien à attendre ici", () => {
    const due = new Date("2026-12-06T10:00:00Z");
    expect(payoutBlockers(facts({ missionStatus: "validee", retention: { amount: 10_000, dueAt: due } }), "prestataire", now)[0]).toMatchObject({ code: "retenue_echeance", until: due.toISOString() });
    expect(codes(facts({ missionStatus: "validee", retention: { amount: 10_000, dueAt: new Date("2026-11-20") } }))).toEqual([]);
  });

  it("identité (KYC) : à fournir, en vérification ou refusée (avec motif) — avant le compte de versement", () => {
    const sans = (identity: PayoutFacts["identity"]) => facts({ owed: 1000, identity, payoutAccount: null });
    expect(codes(sans({ status: "en_attente", docsComplete: false, rejectionReason: null }))).toEqual(["identite_a_fournir", "compte_absent"]);
    expect(codes(sans({ status: "en_attente", docsComplete: true, rejectionReason: null }))).toEqual(["identite_en_attente", "compte_absent"]);
    const [refus] = payoutBlockers(sans({ status: "rejete", docsComplete: true, rejectionReason: "photo floue" }), "prestataire", now);
    expect(refus).toMatchObject({ code: "identite_refusee", yours: true, action: { href: "/kyc" } });
    expect(refus.detail).toContain("photo floue");
    // Sans identité vérifiée, le séquestre n'est pas mis en cause : la vraie raison est l'identité.
    expect(codes(facts({ owed: 50_000, available: 0, identity: { status: "en_attente", docsComplete: true, rejectionReason: null } }))).toEqual(["identite_en_attente"]);
  });

  it("délai de versement de 72 h : court dès que rien ne bloque, suspendu par un blocage (2026-12-02)", () => {
    expect(PSP_PAYOUT_DELAY_HOURS).toBe(72);
    const validatedAt = new Date("2026-11-29T08:00:00Z");
    const deadline = new Date(validatedAt.getTime() + 72 * 3_600_000).toISOString();
    // Mission terminée, rien ne bloque : versement en préparation, au plus tard à +72 h.
    const [file] = payoutBlockers(facts({ owed: 50_000, owedSince: validatedAt, available: 80_000 }), "prestataire", now);
    expect(file).toMatchObject({ code: "en_file", until: deadline });
    expect(file.detail).toContain("72 h maximum");
    // Transmis au PSP : 72 h à compter de la transmission.
    const [attente] = payoutBlockers(facts({ pending: { amount: 50_000, since: validatedAt } }), "prestataire", now);
    expect(attente).toMatchObject({ code: "psp_attente", until: deadline });
    // Identité non vérifiée : warning à l'intention du prestataire, délai pas encore démarré.
    const [kyc] = payoutBlockers(
      facts({ owed: 50_000, owedSince: validatedAt, available: 80_000, identity: { status: "en_attente", docsComplete: false, rejectionReason: null } }),
      "prestataire",
      now
    );
    expect(kyc).toMatchObject({ code: "identite_a_fournir", yours: true, action: { href: "/kyc" } });
    expect(kyc.detail).toContain("ne démarre qu'une fois ce point réglé");
  });
});
