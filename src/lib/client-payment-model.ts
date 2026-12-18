// Modèle de paiement et jalons fixés par le CLIENT à la publication (2026-12-18).
//
// Depuis le 2026-10-01, le prestataire choisissait dans son devis « prix fixe » ou « par jalons »
// (src/lib/financing-modes.ts). Le client peut désormais l'imposer en publiant :
//   - un modèle (`imposedFinancingModeKey`) : le prestataire s'y conforme, le serveur refuse
//     tout autre ; sans modèle imposé, la règle du 2026-10-01 s'applique telle quelle ;
//   - en mode devis et par jalons, les jalons eux-mêmes (`clientJalons`) : ils ouvrent le devis
//     dans cet ordre, ni retirés ni renommés ; le prestataire les chiffre et peut en AJOUTER
//     après eux.
//
// Fichier PUR (aucun import Prisma) : les règles se testent sans base, et la publication, le
// devis et la candidature appliquent exactement les mêmes.

import { getFinancingMode, isDevisPaymentModeKey, type FinancingModeDescriptor } from "@/lib/financing-modes";

export type ClientJalon = { description: string; echeance?: string };

export const MAX_CLIENT_JALONS = 20;
export const CLIENT_JALON_MAX_LENGTH = 200;

export type ClientPaymentModelInput = {
  budgetType: string;
  imposedFinancingModeKey?: string | null;
  clientJalons?: unknown;
};

export type ClientPaymentModel = { imposedFinancingModeKey: string | null; clientJalons: ClientJalon[] | null };

/**
 * Valide ce que le client impose à la publication. Le modèle n'a de sens que pour une mission
 * à prix fixe ou au devis (une mission au temps a son propre mode) ; les jalons, seulement au
 * devis et avec un modèle par jalons — sinon il n'y a pas de lignes où les poser.
 */
export function parseClientPaymentModel(
  input: ClientPaymentModelInput,
): { ok: true; value: ClientPaymentModel } | { ok: false; error: string } {
  const key = input.imposedFinancingModeKey ?? null;
  if (key === null || key === "") {
    if (input.clientJalons != null) return { ok: false, error: "client_jalons_require_jalon_model" };
    return { ok: true, value: { imposedFinancingModeKey: null, clientJalons: null } };
  }
  if (input.budgetType !== "FIXED" && input.budgetType !== "QUOTE") return { ok: false, error: "payment_model_not_applicable" };
  if (!isDevisPaymentModeKey(key)) return { ok: false, error: "payment_mode_invalid" };
  const mode = getFinancingMode(key)!;

  if (input.clientJalons == null) return { ok: true, value: { imposedFinancingModeKey: key, clientJalons: null } };
  if (input.budgetType !== "QUOTE" || mode.family !== "jalon") return { ok: false, error: "client_jalons_require_jalon_model" };
  const jalons = normalizeClientJalons(input.clientJalons);
  if (!jalons) return { ok: false, error: "client_jalons_invalid" };
  return { ok: true, value: { imposedFinancingModeKey: key, clientJalons: jalons } };
}

/** Liste de jalons saisie par le client, nettoyée ; null si elle est vide ou invalide. */
export function normalizeClientJalons(raw: unknown): ClientJalon[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_CLIENT_JALONS) return null;
  const out: ClientJalon[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") return null;
    const description = String((item as { description?: unknown }).description ?? "").trim();
    const echeance = String((item as { echeance?: unknown }).echeance ?? "").trim();
    if (!description || description.length > CLIENT_JALON_MAX_LENGTH || echeance.length > 60) return null;
    out.push(echeance ? { description, echeance } : { description });
  }
  return out;
}

/** Jalons du client tels que stockés sur la mission (colonne Json), ou null. */
export function clientJalonsOf(mission: { clientJalons?: unknown }): ClientJalon[] | null {
  return mission.clientJalons == null ? null : normalizeClientJalons(mission.clientJalons);
}

/** Modèle imposé d'une mission, s'il en a un valide. */
export function imposedModeOf(mission: { imposedFinancingModeKey?: string | null }): FinancingModeDescriptor | null {
  const key = mission.imposedFinancingModeKey;
  return key && isDevisPaymentModeKey(key) ? getFinancingMode(key) : null;
}

/**
 * Le devis (ou la candidature) d'un prestataire respecte-t-il ce que le client a imposé ?
 *   - modèle imposé : le mode proposé doit être celui-là ;
 *   - jalons du client : les premières lignes du devis sont ces jalons, dans l'ordre, avec la
 *     même description ; des lignes supplémentaires peuvent suivre.
 */
export function checkAgainstClientModel(
  mission: { imposedFinancingModeKey?: string | null; clientJalons?: unknown },
  proposal: { financingModeKey?: string | null; lineItems?: { description: string }[] },
): { ok: true } | { ok: false; error: "payment_mode_imposed" | "client_jalons_missing" } {
  const imposed = imposedModeOf(mission);
  if (imposed && proposal.financingModeKey !== imposed.key) return { ok: false, error: "payment_mode_imposed" };
  const jalons = clientJalonsOf(mission);
  if (jalons && proposal.lineItems) {
    const lines = proposal.lineItems;
    if (lines.length < jalons.length) return { ok: false, error: "client_jalons_missing" };
    for (let i = 0; i < jalons.length; i++) {
      if (lines[i].description.trim() !== jalons[i].description) return { ok: false, error: "client_jalons_missing" };
    }
  }
  return { ok: true };
}

/**
 * Lignes du devis à afficher au prestataire : les jalons du client en tête (verrouillés), puis
 * ses propres lignes. Une ligne déjà chiffrée pour un jalon (révision, brouillon) garde sa
 * quantité, son unité et son prix ; une ligne du prestataire qui reprend la description d'un
 * jalon n'est pas dupliquée.
 */
export function withClientJalons<T extends { description: string; echeance?: string }>(
  items: T[],
  jalons: ClientJalon[] | null,
  blank: (j: ClientJalon) => T,
): { items: T[]; lockedCount: number } {
  if (!jalons?.length) return { items, lockedCount: 0 };
  const rest = [...items];
  const head = jalons.map((j) => {
    const i = rest.findIndex((it) => it.description.trim() === j.description);
    if (i === -1) return blank(j);
    const [found] = rest.splice(i, 1);
    return { ...found, description: j.description, echeance: found.echeance || j.echeance };
  });
  // Lignes vides (ligne de départ d'un nouveau devis) : remplacées par les jalons du client.
  return { items: [...head, ...rest.filter((it) => it.description.trim() !== "")], lockedCount: jalons.length };
}

/** Libellé « Paiement » des conditions publiées d'une mission fixe ou au devis (hors temps). */
export function clientPaymentSummary(mission: { imposedFinancingModeKey?: string | null; clientJalons?: unknown }): string {
  const imposed = imposedModeOf(mission);
  if (!imposed) return "Prix fixe ou par jalons — proposé par le prestataire";
  if (imposed.family === "fixe") return "Prix fixe — imposé par le client";
  const jalons = clientJalonsOf(mission);
  return `Par jalons (${imposed.label}) — imposé par le client${jalons?.length ? `, ${jalons.length} jalon${jalons.length > 1 ? "s" : ""} défini${jalons.length > 1 ? "s" : ""}` : ""}`;
}
