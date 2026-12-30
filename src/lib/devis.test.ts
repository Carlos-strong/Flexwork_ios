import { describe, expect, it } from "vitest";
import { canClientRejectDevis, canClientRequestRevision, canProviderReviseDevis, checkReapplication, computeDevisData, isAwaitingRevision, revisionsExhausted, revisionsLeft, shortlistTarget } from "./devis";

const R = { roundActuel: 1, maxRevisionRounds: 3 };
import { devisSchema } from "./validation";

describe("canProviderReviseDevis", () => {
  it("autorise toujours la toute première soumission", () => {
    expect(canProviderReviseDevis({ hasDevis: false, revisionRequested: false })).toBe(true);
  });

  it("refuse une resoumission sans demande du client", () => {
    expect(canProviderReviseDevis({ hasDevis: true, revisionRequested: false })).toBe(false);
  });

  it("autorise la resoumission une fois la révision demandée", () => {
    expect(canProviderReviseDevis({ hasDevis: true, revisionRequested: true })).toBe(true);
  });
});

describe("canClientRequestRevision", () => {
  it("refuse s'il n'y a pas encore de devis à réviser", () => {
    expect(canClientRequestRevision({ hasDevis: false, status: "en_negociation", revisionAlreadyRequested: false, ...R })).toBe(false);
  });

  it("refuse hors négociation active (ex. devis déjà validé)", () => {
    expect(canClientRequestRevision({ hasDevis: true, status: "devis_valide", revisionAlreadyRequested: false, ...R })).toBe(false);
  });

  it("refuse une 2e demande tant que la précédente n'a pas été consommée", () => {
    expect(canClientRequestRevision({ hasDevis: true, status: "en_negociation", revisionAlreadyRequested: true, ...R })).toBe(false);
  });

  it("autorise une demande de révision valide", () => {
    expect(canClientRequestRevision({ hasDevis: true, status: "en_negociation", revisionAlreadyRequested: false, ...R })).toBe(true);
  });

  it("refuse une demande une fois les rounds de révision épuisés (le prestataire ne pourrait plus répondre)", () => {
    expect(canClientRequestRevision({ hasDevis: true, status: "en_negociation", revisionAlreadyRequested: false, roundActuel: 3, maxRevisionRounds: 3 })).toBe(true);
    expect(canClientRequestRevision({ hasDevis: true, status: "en_negociation", revisionAlreadyRequested: false, roundActuel: 4, maxRevisionRounds: 3 })).toBe(false);
  });

  it("autorise une demande de révision dès la première soumission (mode prix fixe/taux, statut 'envoyee')", () => {
    expect(canClientRequestRevision({ hasDevis: true, status: "envoyee", revisionAlreadyRequested: false, ...R })).toBe(true);
  });
});

describe("canClientRejectDevis", () => {
  // Pas de changement de prestataire en cours de négociation (2026-12-19).
  it("refuse le rejet tant que la négociation est engagée et que des rounds restent", () => {
    expect(canClientRejectDevis({ status: "en_negociation", ...R })).toBe(false);
    expect(canClientRejectDevis({ status: "en_negociation", roundActuel: 3, maxRevisionRounds: 3 })).toBe(false);
  });

  it("autorise le rejet une fois les rounds de révision épuisés", () => {
    expect(canClientRejectDevis({ status: "en_negociation", roundActuel: 4, maxRevisionRounds: 3 })).toBe(true);
  });

  // "envoyee" est désormais aussi une négociation ouverte : c'est le statut de la toute
  // première soumission d'une candidature prix fixe/taux (src/app/api/missions/[id]/
  // proposals/route.ts), qui doit pouvoir être rejetée ou faire l'objet d'une demande de
  // révision dès ce premier round — sans quoi la négociation prix fixe ne pourrait jamais
  // démarrer (round 2 exige déjà une demande de révision, qui exige elle-même un statut
  // ouvert). Sans effet sur le mode devis (QUOTE), qui n'atteint jamais "envoyee".
  it("autorise le rejet dès la première soumission (mode prix fixe/taux)", () => {
    expect(canClientRejectDevis({ status: "envoyee", ...R })).toBe(true);
  });

  it("refuse hors négociation (déjà validé, accepté, refusé, ou annulé)", () => {
    expect(canClientRejectDevis({ status: "devis_valide", ...R })).toBe(false);
    expect(canClientRejectDevis({ status: "acceptee", ...R })).toBe(false);
    expect(canClientRejectDevis({ status: "refusee", ...R })).toBe(false);
    expect(canClientRejectDevis({ status: "annulee_definitive", ...R })).toBe(false);
  });
});

describe("computeDevisData", () => {
  it("calcule HT, TVA (20%) et TTC", () => {
    const devis = computeDevisData(
      [{ description: "Pose carrelage", quantity: 2, unit: "m2", unitPrice: 100 }],
      "3 semaines",
      "",
      20
    );
    expect(devis.lineItems[0].total).toBe(200);
    expect(devis.totalHT).toBe(200);
    expect(devis.tva).toBe(40);
    expect(devis.totalTTC).toBe(240);
    expect(devis.tvaRate).toBe(20);
  });

  it("propage l'échéance de chaque jalon sans l'inclure dans le calcul", () => {
    const devis = computeDevisData(
      [
        { description: "Fondation", quantity: 1, unit: "forfait", unitPrice: 500000, echeance: "15/09/2026" },
        { description: "Toiture", quantity: 1, unit: "forfait", unitPrice: 300000 },
      ],
      "6 semaines",
      "",
      18
    );
    expect(devis.lineItems[0].echeance).toBe("15/09/2026");
    expect(devis.lineItems[1].echeance).toBeUndefined();
    expect(devis.totalHT).toBe(800000);
  });

  it("applique une TVA nulle", () => {
    const devis = computeDevisData(
      [{ description: "Forfait", quantity: 1, unit: "forfait", unitPrice: 1000 }],
      "5 jours",
      "",
      0
    );
    expect(devis.tva).toBe(0);
    expect(devis.totalTTC).toBe(1000);
  });

  it("additionne plusieurs jalons", () => {
    const devis = computeDevisData(
      [
        { description: "A", quantity: 2, unit: "u", unitPrice: 50 },
        { description: "B", quantity: 3, unit: "h", unitPrice: 10 },
      ],
      "1 semaine",
      "",
      20
    );
    expect(devis.totalHT).toBe(130);
    expect(devis.tva).toBe(26);
    expect(devis.totalTTC).toBe(156);
  });

  // ── Arrondi à l'UNITÉ (2026-09-14) ──────────────────────────────────────────────────────
  // Le XOF n'a pas de sous-unité en circulation et le PSP Mobile Money refuse une instruction
  // décimale. Le devis est la SOURCE du prix du contrat : s'il produit des centimes, aucun
  // découpage en jalons ni aucune libération ne peut être entier en aval.
  it("arrondit chaque ligne à l'unité — jamais de centimes dans un devis", () => {
    const devis = computeDevisData(
      [{ description: "A", quantity: 3, unit: "u", unitPrice: 0.1 }],
      "1 semaine",
      "",
      20
    );
    expect(devis.lineItems[0].total).toBe(0);
    expect(devis.totalTTC).toBe(0);
  });

  it("arrondit au PLUS PROCHE, sans rogner systématiquement le prestataire", () => {
    // Tronquer à la baisse ferait perdre jusqu'à un franc par ligne, toujours dans le même sens.
    const devis = computeDevisData(
      [
        { description: "Arrondi bas", quantity: 1, unit: "u", unitPrice: 100.4 },
        { description: "Arrondi haut", quantity: 1, unit: "u", unitPrice: 100.6 },
      ],
      "1 semaine",
      "",
      0
    );
    expect(devis.lineItems[0].total).toBe(100);
    expect(devis.lineItems[1].total).toBe(101);
  });

  it("une TVA fractionnaire est ramenée à l'unité, TTC compris", () => {
    // 487 000 × 18 % = 87 660 pile ; on prend un HT qui ne tombe pas juste.
    const devis = computeDevisData(
      [{ description: "Poste", quantity: 1, unit: "forfait", unitPrice: 1001 }],
      "1 semaine",
      "",
      18
    );
    expect(devis.totalHT).toBe(1001);
    expect(devis.tva).toBe(180); // 180.18 arrondi
    expect(devis.totalTTC).toBe(1181);
    // L'invariant qui compte en aval : le TTC est un ENTIER, donc le prix du contrat aussi.
    expect(Number.isInteger(devis.totalTTC)).toBe(true);
  });

  it("une quantité fractionnaire reste permise — c'est le MONTANT qui doit être entier", () => {
    // 2,5 m² × 1 333 XOF : la quantité est une mesure, pas de l'argent.
    const devis = computeDevisData(
      [{ description: "Carrelage", quantity: 2.5, unit: "m2", unitPrice: 1333 }],
      "1 semaine",
      "",
      0
    );
    expect(devis.lineItems[0].quantity).toBe(2.5);
    expect(devis.lineItems[0].total).toBe(3333); // 3332.5 arrondi au plus proche
    expect(Number.isInteger(devis.totalTTC)).toBe(true);
  });

  it("la main d'œuvre est arrondie elle aussi", () => {
    const devis = computeDevisData(
      [{ description: "A", quantity: 1, unit: "u", unitPrice: 1000 }],
      "1 semaine",
      "",
      0,
      250.7
    );
    expect(devis.laborCost).toBe(251);
    expect(devis.totalHT).toBe(1251);
  });

  it("laborCost par défaut à 0 quand omis (comportement inchangé)", () => {
    const devis = computeDevisData(
      [{ description: "Pose carrelage", quantity: 2, unit: "m2", unitPrice: 100 }],
      "3 semaines",
      "",
      20
    );
    expect(devis.laborCost).toBe(0);
    expect(devis.totalHT).toBe(200);
  });

  it("ajoute la main d'œuvre au Total HT avant application de la TVA", () => {
    const devis = computeDevisData(
      [{ description: "Pose carrelage", quantity: 2, unit: "m2", unitPrice: 100 }],
      "3 semaines",
      "",
      20,
      50
    );
    expect(devis.laborCost).toBe(50);
    // 200 (jalons) + 50 (main d'œuvre) = 250 HT, TVA 20% dessus, pas seulement sur les jalons.
    expect(devis.totalHT).toBe(250);
    expect(devis.tva).toBe(50);
    expect(devis.totalTTC).toBe(300);
  });

  it("accepte une main d'œuvre seule, sans jalon chiffré", () => {
    const devis = computeDevisData(
      [{ description: "Forfait", quantity: 1, unit: "forfait", unitPrice: 0 }],
      "1 semaine",
      "",
      0,
      150
    );
    expect(devis.totalHT).toBe(150);
    expect(devis.totalTTC).toBe(150);
  });
});

describe("devisSchema", () => {
  const valid = {
    lineItems: [{ description: "A", quantity: 1, unit: "forfait", unitPrice: 100 }],
    delay: "3 semaines",
  };

  it("accepte un devis valide", () => {
    expect(devisSchema.safeParse(valid).success).toBe(true);
  });

  it("refuse une liste de jalons vide", () => {
    expect(devisSchema.safeParse({ lineItems: [], delay: "3 semaines" }).success).toBe(false);
  });

  it("refuse une quantité non positive", () => {
    expect(
      devisSchema.safeParse({
        lineItems: [{ description: "A", quantity: 0, unit: "u", unitPrice: 10 }],
        delay: "3 semaines",
      }).success
    ).toBe(false);
  });

  it("refuse un délai manquant", () => {
    expect(devisSchema.safeParse({ lineItems: valid.lineItems }).success).toBe(false);
  });

  it("laborCost par défaut à 0 quand omis", () => {
    const parsed = devisSchema.safeParse(valid);
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.laborCost).toBe(0);
  });

  it("accepte une main d'œuvre positive", () => {
    expect(devisSchema.safeParse({ ...valid, laborCost: 50 }).success).toBe(true);
  });

  it("refuse une main d'œuvre négative", () => {
    expect(devisSchema.safeParse({ ...valid, laborCost: -1 }).success).toBe(false);
  });
});

describe("checkReapplication — une seule candidature par mission", () => {
  const base = { status: "envoyee" as const, roundActuel: 1, revisionRequestedAt: null };
  it("première candidature : permise, round 1", () => {
    expect(checkReapplication(null, 3)).toEqual({ ok: true, kind: "first", round: 1 });
  });
  it("candidature existante sans demande de révision : refusée (already_applied)", () => {
    expect(checkReapplication(base, 3)).toEqual({ ok: false, error: "already_applied" });
    expect(checkReapplication({ ...base, status: "en_negociation", roundActuel: 2 }, 3)).toEqual({ ok: false, error: "already_applied" });
  });
  it("candidature close (refusée, acceptée, annulée, devis validé) : refusée", () => {
    for (const status of ["refusee", "acceptee", "annulee_definitive", "devis_valide"] as const) {
      expect(checkReapplication({ ...base, status, revisionRequestedAt: new Date() }, 3)).toEqual({ ok: false, error: "already_applied" });
      expect(checkReapplication({ ...base, status }, 3, "proposal_closed")).toEqual({ ok: false, error: "proposal_closed" });
    }
  });
  it("révision demandée par le client : permise, round suivant", () => {
    expect(checkReapplication({ ...base, revisionRequestedAt: new Date() }, 3)).toEqual({ ok: true, kind: "revision", round: 2 });
  });
  it("3 rounds de révision = 3 révisions après le devis initial", () => {
    expect(checkReapplication({ ...base, roundActuel: 3, revisionRequestedAt: new Date() }, 3)).toEqual({ ok: true, kind: "revision", round: 4 });
  });
  it("rounds épuisés : refusée même avec une demande", () => {
    expect(checkReapplication({ ...base, roundActuel: 4, revisionRequestedAt: new Date() }, 3)).toEqual({ ok: false, error: "max_revisions_reached" });
  });
});

describe("rounds de révision", () => {
  it("le devis initial ne consomme pas de round de révision", () => {
    expect(revisionsLeft(1, 3)).toBe(3);
    expect(revisionsLeft(2, 3)).toBe(2);
    expect(revisionsLeft(4, 3)).toBe(0);
    expect(revisionsExhausted(3, 3)).toBe(false);
    expect(revisionsExhausted(4, 3)).toBe(true);
  });
  it("le client attend la révision tant qu'elle est demandée et la négociation ouverte", () => {
    expect(isAwaitingRevision({ status: "en_negociation", revisionRequestedAt: new Date() })).toBe(true);
    expect(isAwaitingRevision({ status: "en_negociation", revisionRequestedAt: null })).toBe(false);
    expect(isAwaitingRevision({ status: "devis_valide", revisionRequestedAt: new Date() })).toBe(false);
  });
});

describe("présélection (Shortlister)", () => {
  it("bascule envoyee ⇄ preselectionnee", () => {
    expect(shortlistTarget("envoyee", true)).toBe("preselectionnee");
    expect(shortlistTarget("preselectionnee", false)).toBe("envoyee");
  });
  it("refuse toute autre transition", () => {
    // Favori sans quitter la négociation (2026-12-29) : seule `reserveRank` change.
    expect(shortlistTarget("en_negociation", true)).toBe("en_negociation");
    expect(shortlistTarget("acceptee", true)).toBeNull();
    expect(shortlistTarget("refusee", true)).toBeNull();
    expect(shortlistTarget("envoyee", false)).toBeNull();
    expect(shortlistTarget("preselectionnee", true)).toBeNull();
  });
  it("une candidature présélectionnée reste refusable et révisable", () => {
    expect(canClientRejectDevis({ status: "preselectionnee", ...R })).toBe(true);
    expect(canClientRequestRevision({ hasDevis: true, status: "preselectionnee", revisionAlreadyRequested: false, ...R })).toBe(true);
  });
});
