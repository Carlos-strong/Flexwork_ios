import type { Locale } from "@/i18n/config";

// Libellés anglais du référentiel (2026-12-18).
//
// Le libellé FRANÇAIS reste la référence partout où il est enregistré ou comparé : unicité en
// base, tags de rapprochement mission ⇄ prestataire (`hasSome`), copies dénormalisées
// (`Mission.domaine`, `Gig.domaine`, `Profile.mainDomain`). L'anglais n'est que de l'AFFICHAGE :
// on choisit le libellé au moment de l'écrire à l'écran, jamais avant.

type Labelled = { libelle: string; libelleEn?: string | null };
type Described = { description?: string | null; descriptionEn?: string | null };

/** Libellé à afficher : l'anglais s'il existe et que l'interface est en anglais, sinon le français. */
export function pickLabel(row: Labelled, locale: Locale | string): string {
  return locale === "en" && row.libelleEn ? row.libelleEn : row.libelle;
}

export function pickDescription(row: Described, locale: Locale | string): string | null {
  return (locale === "en" && row.descriptionEn ? row.descriptionEn : row.description) ?? null;
}

/**
 * Lecture d'un libellé anglais reçu par l'API d'administration :
 *   - clé absente (`undefined`) → laisser la colonne intacte ;
 *   - `null` ou chaîne vide     → effacer (retour à l'affichage du français) ;
 *   - texte                     → enregistré, espaces de bord retirés.
 */
export function parseEnglishLabel(value: unknown): { ok: true; value: string | null | undefined } | { ok: false } {
  if (value === undefined) return { ok: true, value: undefined };
  if (value === null) return { ok: true, value: null };
  if (typeof value !== "string") return { ok: false };
  const trimmed = value.trim();
  if (trimmed.length > 200) return { ok: false };
  return { ok: true, value: trimmed || null };
}
