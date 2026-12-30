import type { Prisma } from "@prisma/client";
// Favoris et réserve classée (2026-12-29) — règles pures, partagées par l'API et les écrans.
//
// Un FAVORI est une candidature `preselectionnee`, ou une candidature EN NÉGOCIATION que le client
// a marquée (`reserveRank`). Au devis, toute candidature chiffrée est en négociation : sans ce
// second cas, aucune mission au devis n'avait de réserve. À la clôture de l'annonce, les favoris en
// négociation passent `preselectionnee` (src/lib/annonce-close.ts) : la réserve ne connaît alors
// plus qu'un statut, et le prestataire n'est plus retenu par l'exclusivité des négociations.
//
// `reserveRank` ne porte qu'un ORDRE (le plus petit d'abord), pas le numéro affiché : retirer un
// favori ou passer un autre en tête ne renumérote donc personne.

type Ranked = { id: string; status: string; reserveRank?: number | null; createdAt: Date | string };

export function isFavorite(p: { status: string; reserveRank?: number | null }): boolean {
  return p.status === "preselectionnee" || (p.status === "en_negociation" && p.reserveRank != null);
}

export const FAVORITE_WHERE = {
  OR: [{ status: "preselectionnee" }, { status: "en_negociation", reserveRank: { not: null } }],
} satisfies Prisma.MissionProposalWhereInput;

/** Numéro de réserve affiché (1, 2, 3…) de chaque favori. */
export function reservePositions(proposals: readonly Ranked[]): Map<string, number> {
  const sorted = proposals.filter(isFavorite).sort(
    (a, b) =>
      (a.reserveRank ?? Number.MAX_SAFE_INTEGER) - (b.reserveRank ?? Number.MAX_SAFE_INTEGER) ||
      new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
  );
  return new Map(sorted.map((p, i) => [p.id, i + 1]));
}
