import { describe, expect, it } from "vitest";
import type { ContractSnapshot } from "@/lib/contract-clauses";
import { buildContractArticles, buildContractDocument, buildContractEssentials, buildContractStatus } from "@/lib/contract-model";
import { renderContractHtml } from "@/lib/contract-html";

const base: ContractSnapshot = {
  objet: "Climatisation de ma maison",
  description: "",
  prix: 54000,
  devise: "XOF",
  delaiJours: 6,
  regimeRemuneration: "Prix fixe",
  declarationAssurance: undefined,
  declarationQualification: null,
  clauseDuree: "La mission débute le 25/11/2026 pour une durée prévisionnelle de 6 jours.",
  clauseStatutIndependant: "Le Prestataire exerce sa mission en toute indépendance.",
  clauseProprieteIntellectuelle: "Cession des droits.",
  clauseConfidentialite: "Confidentialité.",
  clauseResiliation: "Résiliation.",
  clauseResponsabilite: "Responsabilité.",
  clauseDroitApplicable: "Le présent contrat est soumis au droit béninois.",
  clausePlateformeNonPartie: "Flexwork n'est pas partie au présent contrat.",
  clauseMediationFacultative: true,
  client: { name: "Rubens Flores", email: "r@x.bj", tel: "+22901", city: "Cotonou", country: "BJ" },
  provider: { name: "Gires Ronald", email: "g@x.bj", tel: "+22902", city: "Cotonou", country: "BJ", role: "expert_digital" },
};
const withDebut = { ...base, dateDebut: "2026-11-25T10:00:00.000Z" } as ContractSnapshot;

describe("modèle de document du contrat", () => {
  const articles = buildContractArticles(base);
  const art = (n: number) => articles.find((a) => a.number === n)!;

  it("12 articles numérotés, titres sans le préfixe « Article N — »", () => {
    expect(articles.map((a) => a.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(art(1).title).toBe("Objet du contrat");
    expect(art(12).title).toBe("Médiation et statut de la plateforme");
  });

  it("Article 1 : description vide sans espace ni ponctuation parasite", () => {
    const p = art(1).blocks[0];
    expect(p.kind === "p" && p.text.endsWith("« Climatisation de ma maison ».")).toBe(true);
  });

  it("Article 2 : tableau après l'introduction, prix en dernière colonne, délai renvoyant à l'Article 3", () => {
    const blocks = art(2).blocks;
    expect(blocks[0].kind).toBe("p");
    const t = blocks[1];
    if (t.kind !== "table") throw new Error("tableau attendu");
    expect(t.columns).toEqual(["N°", "Livrable", "Unité", "Délai", "Prix"]);
    expect(t.rows[0]).toEqual(["01", "Climatisation de ma maison", "Forfait", "Voir Article 3", "54 000 XOF"]);
    expect(t.totalLabel).toBe("Montant total du contrat");
    expect(t.totalValue).toBe("54 000 XOF");
    expect(t.numeric).toEqual([4]);
  });

  it("Article 2 avec jalons : en-tête « Jalon / livrable », une ligne par jalon", () => {
    const a2 = buildContractArticles({ ...base, jalons: [{ titre: "Pose", montant: 30000 }, { titre: "Mise en service", montant: 24000 }] }).find((a) => a.number === 2)!;
    const t = a2.blocks.find((b) => b.kind === "table");
    if (t?.kind !== "table") throw new Error("tableau attendu");
    expect(t.columns[1]).toBe("Jalon / livrable");
    expect(t.rows.map((r) => r[4])).toEqual(["30 000 XOF", "24 000 XOF"]);
  });

  it("Article 4 : les 4 modalités deviennent des étapes numérotées, encadrées de paragraphes", () => {
    const kinds = art(4).blocks.map((b) => b.kind);
    expect(kinds).toEqual(["p", "p", "steps", "p"]);
    const steps = art(4).blocks[2];
    expect(steps.kind === "steps" && steps.items.length).toBe(4);
    expect(steps.kind === "steps" && steps.items[0].startsWith("Le Prestataire transmet")).toBe(true);
  });

  it("Article 11 : assurance et qualification en déclarations, sans point final", () => {
    const decl = art(11).blocks[0];
    if (decl.kind !== "decl") throw new Error("déclarations attendues");
    expect(decl.items).toEqual([
      { label: "Assurance", value: "Aucune assurance déclarée par ce prestataire" },
      { label: "Qualification", value: "Aucune qualification déclarée — non vérifiée par Flexwork" },
    ]);
    expect(art(11).blocks[1].kind).toBe("p");
  });

  it("l'essentiel : montant, durée datée, paiement, validation", () => {
    const [montant, duree, paiement, validation] = buildContractEssentials(withDebut);
    expect(montant).toEqual({ label: "Montant", value: "54 000 XOF", hint: "Prix fixe" });
    expect(duree.value).toBe("6 jours");
    expect(duree.hint).toBe("25/11 au 01/12/2026");
    expect(paiement).toEqual({ label: "Paiement", value: "Sous séquestre", hint: "Versé à la validation du livrable" });
    expect(validation).toEqual({ label: "Validation", value: "7 jours", hint: "Sans réponse : accepté" });
  });

  it("l'essentiel suit le régime : jalons avec retenue, OPR, contrat au temps", () => {
    const jalons = buildContractEssentials({ ...base, jalons: [{ titre: "A", montant: 50000 }, { titre: "B", montant: 50000 }], retentionRate: 0.1 });
    expect(jalons[2].hint).toMatch(/^Par jalon validé, retenue 10 %/);
    expect(buildContractEssentials({ ...base, validationMode: "opr" })[3].hint).toBe("Vérifié par le responsable chantier");
    const temps = buildContractEssentials({ ...base, prix: 150000, conditionsTemps: { rateUnit: "day", rate: 10000, maxQuantity: 15, maxAmount: 150000, attendanceValidation: "totale" } });
    expect(temps[0]).toEqual({ label: "Plafond", value: "150 000 XOF", hint: "10 000 XOF / jour" });
    expect(temps[2].hint).toBe("Versé selon le temps constaté");
    expect(temps[3]).toMatchObject({ value: "Au relevé", hint: "Relevé validé en totalité" });
  });

  it("pastille d'état : deux signatures, prestataire seul, aucune, annulé", () => {
    const p = new Date("2026-11-27T23:35:00Z");
    const c = new Date("2026-11-27T23:38:00Z");
    expect(buildContractStatus({ clientSignedAt: c, providerSignedAt: p })).toMatchObject({ tone: "signed" });
    expect(buildContractStatus({ clientSignedAt: c, providerSignedAt: p }).text).toMatch(/^Signé électroniquement par les deux parties le /);
    expect(buildContractStatus({ clientSignedAt: null, providerSignedAt: p }).text).toMatch(/en attente de la contre-signature du client$/);
    expect(buildContractStatus({ clientSignedAt: null, providerSignedAt: null })).toEqual({ tone: "pending", text: "En attente des signatures électroniques" });
    expect(buildContractStatus({ clientSignedAt: c, providerSignedAt: p, cancelled: true }).tone).toBe("cancelled");
  });

  it("signatures : empreinte courte et référence de certificat par partie", () => {
    const m = buildContractDocument({
      contractId: "cmwwaz72000000000000000000",
      snapshot: base,
      clientName: "X",
      providerName: "Y",
      signatures: { client: { signedAt: new Date("2026-11-27T23:38:00Z"), fingerprint: "a2:db:28:ad:d3:6a:ff", certId: "cert0000dy5054" }, provider: null },
    });
    expect(m.reference).toBe("CMWWAZ72");
    expect(m.signatures[0]).toMatchObject({ heading: "Pour le Client", name: "Rubens Flores", fingerprint: "A2DB28ADD36A", certRef: "CERT-cmwwaz72-CLI-DY5054" });
    expect(m.signatures[0].signedAtLabel).toMatch(/novembre 2026 à \d\d:\d\d$/);
    expect(m.signatures[1]).toMatchObject({ heading: "Pour le Prestataire", signedAt: null, signedAtLabel: null });
    expect(m.parties.client.heading).toBe("Le Client");
  });
});

describe("export HTML du contrat", () => {
  const model = buildContractDocument({
    contractId: "cmwwaz72000000000000000000",
    snapshot: { ...withDebut, objet: "Pose <script>alert(1)</script>" },
    clientName: "X",
    providerName: "Y",
    signatures: { client: null, provider: { signedAt: new Date("2026-11-27T23:35:00Z") } },
  });
  const html = renderContractHtml(model, { client: null, provider: "data:image/png;base64,AAA" });

  it("reprend la structure du modèle", () => {
    expect(html).toContain("<title>Contrat de prestation de services — CMWWAZ72</title>");
    expect(html).toContain(`<span class="ref">Référence <b>CMWWAZ72</b></span>`);
    expect(html).toContain("L'essentiel en un coup d'œil");
    expect(html).toContain(`<ol class="steps">`);
    expect(html).toContain(`<dl class="decl">`);
    expect(html).toContain(`<tr class="total"><td colspan="4">Montant total du contrat</td>`);
    expect(html.match(/<section class="art">/g)).toHaveLength(12);
  });

  it("signature en attente : pastille d'attente, pas de QR ni de « Signature vérifiable » pour le client", () => {
    expect(html).toContain(`<span class="chip pending">`);
    expect(html).toContain("QR code à la signature");
    expect(html.match(/Signature vérifiable/g)).toHaveLength(1);
    expect(html).toContain(`alt="QR code de la signature du Prestataire"`);
  });

  it("échappe le contenu saisi par les utilisateurs", () => {
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("Pose &lt;script&gt;alert(1)&lt;/script&gt;");
  });
});
