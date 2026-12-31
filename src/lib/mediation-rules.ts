// Règles d'ouverture d'une médiation — partagées par la route (POST /api/missions/[id]/mediation)
// et par l'interface qui propose de l'ouvrir (bandeau de suivi, src/components/mission/MissionSummaryHeader.tsx).
// Logique pure, sans Prisma (même convention que review-rules.ts) : les deux gardes doivent
// tomber ensemble, sinon l'écran propose un geste que l'API refuse, ou l'inverse.

// Phases où une médiation est recevable : les fonds sont engagés et la mission n'est pas
// terminée. Volontairement restrictif — ouvrir une médiation coûte cher (elle suspend le
// cycle de vie de la mission), elle ne doit pas l'être « au cas où ».
//
// `validee` en est SORTI (2026-11-29) : tous les jalons sont validés et payés, seul le solde de
// la retenue de garantie est en vol — un litige l'aurait gelé après l'acceptation du client.
export const MEDIABLE_MISSION_STATUSES = [
  "fonds_sous_sequestre",
  "en_cours",
  "livrable_soumis",
] as const;

export function canOpenMediationAtStatus(status: string): boolean {
  return (MEDIABLE_MISSION_STATUSES as readonly string[]).includes(status);
}

/**
 * Médiation recevable (2026-11-29) : bon statut ET travail pas encore validé à 100 % par le
 * client (src/lib/mission-completion.ts, `workValidated` de GET /api/missions/[id]). La
 * validation à 100 % vaut acceptation définitive : plus de litige possible, le prestataire est
 * payé selon les clauses du contrat (Article 4 — libération du solde, retenue de garantie
 * versée après le dernier jalon). Sans cette garde, le statut restait `livrable_soumis` le
 * temps que le PSP confirme le versement, et un litige pouvait geler un paiement déjà acquis.
 */
export function canOpenMediation(status: string, workValidated: boolean | null | undefined): boolean {
  return canOpenMediationAtStatus(status) && !workValidated;
}

// ── Litige par jalon (2026-12-14) ─────────────────────────────────────────────────────────
//
// Sur un contrat à jalons, un litige porte sur UN jalon. Un jalon VALIDÉ par le client (statut
// `valide` : versement transmis ; `libere` : versement confirmé) n'est plus contestable : la
// validation vaut acceptation de ce jalon. Des corrections supplémentaires passent alors par une
// révision à l'amiable dans la messagerie ou, si le prestataire le réclame, par un avenant
// (src/lib/avenant-rules.ts).
//
// Seul un jalon ENGAGÉ et non validé est contestable : financé (`fonds_sous_sequestre`), livré
// (`livrable_soumis`) ou renvoyé en correction (`rejete`). Un jalon `en_attente` n'a ni fonds à
// geler ni travail livré.

export const VALIDATED_JALON_STATUSES = ["valide", "libere"] as const;
export const MEDIABLE_JALON_STATUSES = ["fonds_sous_sequestre", "livrable_soumis", "rejete"] as const;

export function isJalonValidated(j: { status: string; clientValidatedAt?: Date | string | null }): boolean {
  return (VALIDATED_JALON_STATUSES as readonly string[]).includes(j.status) || !!j.clientValidatedAt;
}

export function isJalonMediable(j: { status: string; clientValidatedAt?: Date | string | null }): boolean {
  return (MEDIABLE_JALON_STATUSES as readonly string[]).includes(j.status) && !j.clientValidatedAt;
}

/**
 * Médiation recevable compte tenu des jalons : sans jalon, la règle de la mission seule
 * s'applique ; avec jalons, il en faut au moins un encore contestable.
 */
export function canOpenMediationWithJalons(
  status: string,
  workValidated: boolean | null | undefined,
  jalons: { status: string; clientValidatedAt?: Date | string | null }[],
): boolean {
  if (!canOpenMediation(status, workValidated)) return false;
  return jalons.length === 0 || jalons.some(isJalonMediable);
}
