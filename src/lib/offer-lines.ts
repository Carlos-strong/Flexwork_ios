// Offre à prix fixe chiffrée comme un DEVIS (2026-12-29) : description, quantité, unité, prix
// unitaire HT, montant, échéance, puis main d'œuvre et TVA. Une ligne = un jalon. Même calcul que
// le devis (computeDevisData) ; au contrat, main d'œuvre et TVA sont réparties sur les jalons
// (jalonsFromDevisLines, src/lib/financing-modes.ts).
//
// Partagé par la candidature et la révision : en révision, chaque ligne garde sa version du round
// précédent (`base`), pour dire ce qui change avant l'envoi.
import { computeDevisData, roundAmount, type DevisData } from "@/lib/devis";
import { laborAmount, laborRateFrom } from "@/lib/devis-labor";
import { DEFAULT_DEVIS_UNIT, normalizeDevisUnit } from "@/lib/devis-units";
import { uuid } from "@/lib/uuid";

/** Jalon tel qu'il est envoyé au serveur (proposalSchema.jalons). `montant` = quantité × PU, arrondi. */
export type OfferJalon = {
  titre: string;
  montant: number;
  // Absents des brouillons antérieurs au 2026-12-29 : la ligne vaut alors 1 forfait à `montant`.
  quantity?: number;
  unit?: string;
  unitPrice?: number;
  echeance?: string;
};

type OfferLine = { description: string; quantity: number; unit: string; unitPrice: number; echeance: string };

export type OfferRow = {
  key: string;
  /** Ligne du round précédent ; null pour une ligne nouvelle. */
  base: OfferLine | null;
  description: string;
  quantity: number;
  unit: string;
  /** Texte tant qu'il est saisi. */
  unitPrice: string;
  echeance: string;
  removed: boolean;
};

export type OfferRowState = "inchange" | "modifie" | "ajoute" | "retire";

export function newOfferRow(description = ""): OfferRow {
  return { key: uuid(), base: null, description, quantity: 1, unit: DEFAULT_DEVIS_UNIT, unitPrice: "", echeance: "", removed: false };
}

/** Point de départ d'une candidature : une ligne au titre de la mission — un prix fixe, au prix près. */
export function initialOfferRows(titre?: string | null): OfferRow[] {
  return [newOfferRow(titre?.trim().slice(0, 200))];
}

export function rowsFromJalons(jalons: OfferJalon[]): OfferRow[] {
  return jalons.map((j) => {
    const price = j.unitPrice ?? j.montant;
    return {
      ...newOfferRow(j.titre),
      quantity: j.unitPrice !== undefined && j.quantity ? j.quantity : 1,
      unit: normalizeDevisUnit(j.unit),
      unitPrice: price > 0 ? String(price) : "",
      echeance: j.echeance ?? "",
    };
  });
}

/** La ligne `key` devient deux lignes ; la première garde son origine, la seconde est nouvelle. */
export function splitOfferRow(rows: OfferRow[], key: string): OfferRow[] {
  return rows.flatMap((r) => {
    if (r.key !== key || r.removed) return [r];
    const text = (n: number) => (n > 0 ? String(n) : "");
    const [a, b] = splitLine({ quantity: r.quantity, unitPrice: Number(r.unitPrice) || 0 });
    return [
      { ...r, quantity: a.quantity, unitPrice: text(a.unitPrice) },
      { ...newOfferRow(r.description), quantity: b.quantity, unit: r.unit, unitPrice: text(b.unitPrice), echeance: r.echeance },
    ];
  });
}

/** Champs d'une ligne remis à leur valeur d'origine (« Rétablir »). */
export function baseFields(base: OfferLine): Omit<OfferRow, "key" | "base"> {
  return { ...base, unitPrice: base.unitPrice > 0 ? String(base.unitPrice) : "", removed: false };
}

/** Grille de départ d'une révision. Une offre antérieure aux jalons devient un jalon unique, à son prix. */
export function revisionRowsOf(devis: DevisData | null, montant: number): OfferRow[] {
  const source =
    devis?.jalonsProposes && devis.lineItems.length
      ? devis.lineItems
      : [{ description: devis?.lineItems[0]?.description ?? "", quantity: 1, unit: DEFAULT_DEVIS_UNIT, unitPrice: montant, echeance: undefined }];
  return source.map((l, i) => {
    const base: OfferLine = {
      description: l.description.trim().slice(0, 200),
      quantity: l.quantity,
      unit: normalizeDevisUnit(l.unit),
      unitPrice: l.unitPrice,
      echeance: l.echeance?.trim() ?? "",
    };
    return { key: `base-${i}`, base, ...baseFields(base) };
  });
}

/** Taux de main d'œuvre et de TVA du round précédent (0 pour une offre sans jalons). */
export function previousRates(devis: DevisData | null): { laborRate: number; tvaRate: number } {
  if (!devis?.jalonsProposes) return { laborRate: 0, tvaRate: 0 };
  const subtotal = devis.lineItems.reduce((sum, l) => sum + l.total, 0);
  return { laborRate: laborRateFrom(subtotal, devis.laborCost), tvaRate: devis.tvaRate };
}

/**
 * Scinde une ligne en deux, au même total (2026-12-30) : la quantité se partage quand elle le peut,
 * sinon le prix. C'est ici, dans l'offre ou sa révision, qu'un jalon se découpe — plus au paiement.
 */
export function splitLine(line: { quantity: number; unitPrice: number }): [typeof line, typeof line] {
  const { quantity, unitPrice } = line;
  const total = roundAmount(quantity * unitPrice);
  if (Number.isInteger(quantity) && quantity >= 2) {
    const first = Math.ceil(quantity / 2);
    if (roundAmount(first * unitPrice) + roundAmount((quantity - first) * unitPrice) === total) {
      return [{ quantity: first, unitPrice }, { quantity: quantity - first, unitPrice }];
    }
  }
  const half = Math.ceil(total / 2);
  return [{ quantity: 1, unitPrice: half }, { quantity: 1, unitPrice: total - half }];
}

export function rowTotal(row: Pick<OfferRow, "quantity" | "unitPrice">): number {
  return roundAmount(row.quantity * (Number(row.unitPrice) || 0));
}

export function offerRowState(row: OfferRow): OfferRowState {
  if (!row.base) return "ajoute";
  if (row.removed) return "retire";
  const b = row.base;
  const same =
    row.description.trim() === b.description &&
    row.quantity === b.quantity &&
    row.unit === b.unit &&
    Number(row.unitPrice) === b.unitPrice &&
    row.echeance.trim() === b.echeance;
  return same ? "inchange" : "modifie";
}

const isBlank = (r: OfferRow) => !r.base && !r.description.trim() && !(Number(r.unitPrice) > 0);

/** Lignes à envoyer : ni retirées, ni ajoutées puis laissées vides. Une ligne d'origine vidée reste, pour être signalée. */
export function jalonsOf(rows: OfferRow[]): OfferJalon[] {
  return rows
    .filter((r) => !r.removed && !isBlank(r))
    .map((r) => ({
      titre: r.description.trim(),
      montant: rowTotal(r),
      quantity: r.quantity,
      unit: r.unit,
      unitPrice: Number(r.unitPrice) || 0,
      ...(r.echeance.trim() ? { echeance: r.echeance.trim() } : {}),
    }));
}

/** Contenu ou ordre des lignes différent du round précédent. */
export function hasRowChanges(rows: OfferRow[]): boolean {
  if (rows.some((r) => (r.base ? offerRowState(r) !== "inchange" : !isBlank(r)))) return true;
  const kept = rows.filter((r) => r.base).map((r) => r.key);
  return kept.some((key, i) => key !== `base-${i}`);
}

/** Ligne de devis d'un jalon envoyé — ancien format compris (titre + montant). */
export function lineItemOf(j: OfferJalon) {
  return {
    description: j.titre,
    quantity: j.unitPrice !== undefined ? (j.quantity ?? 1) : 1,
    unit: normalizeDevisUnit(j.unit),
    unitPrice: j.unitPrice ?? j.montant,
    ...(j.echeance ? { echeance: j.echeance } : {}),
  };
}

/** Totaux de l'offre, main d'œuvre saisie en pourcentage du sous-total. */
export function offerTotals(jalons: OfferJalon[], laborRate: number, tvaRate: number): DevisData {
  const subtotal = jalons.reduce((sum, j) => sum + j.montant, 0);
  return computeDevisData(jalons.map(lineItemOf), "", "", tvaRate, laborAmount(subtotal, laborRate));
}
