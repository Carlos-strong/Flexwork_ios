import { describe, expect, it } from "vitest";
import { acceptBlockedReason, acceptConsequence, closedAnnonceHref } from "@/lib/proposal-choice";

const open = { missionOpen: true, reserveOpen: false, placesLeft: 1, isQuote: false };
const p = (status: string, more = {}) => ({ status, reserveRank: null, revisionRequestedAt: null, devisData: {}, ...more });

describe("accepter le devis vaut choix du prestataire", () => {
  it("annonce ouverte : une candidature à prix fixe s'accepte dès son envoi, un devis en négociation", () => {
    expect(acceptBlockedReason(p("envoyee"), open)).toBeNull();
    expect(acceptBlockedReason(p("en_negociation"), { ...open, isQuote: true })).toBeNull();
    expect(acceptBlockedReason(p("en_negociation", { devisData: null }), { ...open, isQuote: true })).toMatch(/Aucun devis/);
  });

  it("bloque pendant une révision, sans place libre, ou une candidature refusée", () => {
    expect(acceptBlockedReason(p("en_negociation", { revisionRequestedAt: "2026-12-30" }), open)).toMatch(/Révision demandée/);
    expect(acceptBlockedReason(p("envoyee"), { ...open, placesLeft: 0 })).toMatch(/places/);
    expect(acceptBlockedReason(p("refusee"), open)).toMatch(/refusée/);
  });

  it("annonce close : seule la réserve s'accepte, au devis comme au prix fixe", () => {
    const closed = { ...open, missionOpen: false, reserveOpen: true };
    expect(acceptBlockedReason(p("preselectionnee"), closed)).toBeNull();
    expect(acceptBlockedReason(p("preselectionnee"), { ...closed, isQuote: true })).toBeNull();
    expect(acceptBlockedReason(p("envoyee"), closed)).toMatch(/réserve/);
    expect(acceptBlockedReason(p("preselectionnee"), { ...closed, reserveOpen: false })).toMatch(/Annonce close/);
  });

  it("annonce la fermeture quand la dernière place est prise", () => {
    expect(acceptConsequence(1, 2)).toMatch(/L'annonce se ferme/);
    expect(acceptConsequence(3, 2)).toMatch(/2 places à pourvoir/);
    expect(acceptConsequence(1, 0)).not.toMatch(/ferme/);
  });

  it("une annonce close mène au prestataire retenu, jamais à un second écran de validation", () => {
    expect(closedAnnonceHref("a", [{ id: "e1" }])).toBe("/missions/e1");
    expect(closedAnnonceHref("a", [{ id: "e1" }, { id: "e2" }])).toBe("/missions/a/suivi");
    expect(closedAnnonceHref("a", [])).toBe("/missions/a/proposals");
  });
});
