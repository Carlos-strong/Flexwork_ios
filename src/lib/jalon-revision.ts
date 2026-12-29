// Révision d'une offre par jalons (2026-12-29) : le prestataire repart de la GRILLE du round
// précédent — il ajuste, retire ou ajoute des jalons — au lieu de ressaisir une offre. Chaque
// ligne garde sa version d'origine (`base`), pour dire ce qui change avant l'envoi.
import type { DevisData } from "@/lib/devis";

export type RevisionRow = {
  key: string;
  /** Jalon du round précédent ; null pour un jalon ajouté pendant la révision. */
  base: { titre: string; montant: number } | null;
  titre: string;
  montant: string;
  removed: boolean;
};

export type RevisionRowState = "inchange" | "modifie" | "ajoute" | "retire";

/** Grille de départ. Une offre antérieure aux jalons devient un jalon unique, à son prix. */
export function revisionRowsOf(devis: DevisData | null, montant: number): RevisionRow[] {
  const source =
    devis?.jalonsProposes && devis.lineItems.length
      ? devis.lineItems.map((l) => ({ titre: l.description, montant: l.total }))
      : [{ titre: devis?.lineItems[0]?.description ?? "", montant }];
  return source.map((j, i) => {
    const base = { titre: j.titre.trim().slice(0, 200), montant: j.montant };
    return { key: `base-${i}`, base, titre: base.titre, montant: base.montant > 0 ? String(base.montant) : "", removed: false };
  });
}

export function revisionRowState(row: RevisionRow): RevisionRowState {
  if (!row.base) return "ajoute";
  if (row.removed) return "retire";
  return row.titre.trim() === row.base.titre && Number(row.montant) === row.base.montant ? "inchange" : "modifie";
}

/** Jalons à envoyer : ni retirés, ni ajoutés puis laissés vides. Un jalon d'origine vidé reste, pour être signalé. */
export function revisedJalonsOf(rows: RevisionRow[]): { titre: string; montant: number }[] {
  return rows
    .filter((r) => !r.removed && (r.base || r.titre.trim() || Number(r.montant) > 0))
    .map((r) => ({ titre: r.titre.trim(), montant: Number(r.montant) || 0 }));
}

export function hasJalonChanges(rows: RevisionRow[]): boolean {
  return rows.some((r) => {
    const state = revisionRowState(r);
    return state === "ajoute" ? !!r.titre.trim() || Number(r.montant) > 0 : state !== "inchange";
  });
}
