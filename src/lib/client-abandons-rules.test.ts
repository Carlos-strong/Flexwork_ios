import { describe, expect, it } from "vitest";
import { computeAbandonStanding, paymentReliability, type AbandonEvent } from "@/lib/client-abandons-rules";

// Compteur d'abandons du client (2026-11-27, étape 4) — règles pures.
const NOW = new Date("2026-12-01T12:00:00Z");
const DAY = 24 * 60 * 60 * 1000;
const daysAgo = (n: number) => new Date(NOW.getTime() - n * DAY);
const abandon = (n: number): AbandonEvent => ({ type: "abandon", at: daysAgo(n) });
const completion = (n: number): AbandonEvent => ({ type: "completion", at: daysAgo(n) });

describe("compteur d'abandons", () => {
  it("décompte sur 12 mois glissants", () => {
    expect(computeAbandonStanding([abandon(10), abandon(200), abandon(400)], NOW).count).toBe(2);
  });

  it("paliers : 1 avertissement seul, 2 bandeau, 3 financement préalable, 5 suspension", () => {
    const at = (n: number) => computeAbandonStanding(Array.from({ length: n }, (_, i) => abandon(i + 1)), NOW);
    expect(at(1)).toMatchObject({ count: 1, banner: false, prefundingRequired: false, suspendedUntil: null });
    expect(at(2)).toMatchObject({ banner: true, prefundingRequired: false, suspendedUntil: null });
    expect(at(3)).toMatchObject({ banner: true, prefundingRequired: true, suspendedUntil: null });
    expect(at(4).suspendedUntil).toBeNull();
    const five = at(5);
    expect(five.suspendedUntil).not.toBeNull();
    // 30 jours à compter du dernier abandon (il y a 1 jour) → 29 jours restants.
    expect(Math.round((five.suspendedUntil!.getTime() - NOW.getTime()) / DAY)).toBe(29);
  });

  it("la suspension prend fin 30 jours après le dernier abandon", () => {
    const old = computeAbandonStanding([abandon(40), abandon(41), abandon(42), abandon(43), abandon(44)], NOW);
    expect(old.count).toBe(5);
    expect(old.suspendedUntil).toBeNull();
    expect(old.prefundingRequired).toBe(true);
  });

  it("chaque mission financée et menée à terme efface un abandon déjà compté", () => {
    expect(computeAbandonStanding([abandon(30), abandon(20), completion(10)], NOW).count).toBe(1);
    expect(computeAbandonStanding([abandon(30), completion(20), completion(10)], NOW).count).toBe(0);
  });

  it("pas de crédit d'avance : une mission réussie AVANT un abandon ne l'efface pas", () => {
    expect(computeAbandonStanding([completion(30), abandon(10)], NOW).count).toBe(1);
  });
});

describe("indicateur de fiabilité de paiement (neutre)", () => {
  it("paliers, jamais un nombre brut", () => {
    expect(paymentReliability(0, 0)).toBeNull();
    expect(paymentReliability(0, 2)).toBe("honores");
    expect(paymentReliability(1, 3)).toBe("quelques_non_finalises");
    expect(paymentReliability(2, 3)).toBe("quelques_non_finalises");
    expect(paymentReliability(3, 3)).toBe("souvent_non_finalises");
  });
});
