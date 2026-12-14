// Avenant à un contrat à jalons (2026-12-14) — logique pure, partagée par les routes
// /api/missions/[id]/avenants et par l'écran litige / corrections, pour que l'écran ne propose
// jamais un geste que l'API refuse.
//
// Règle métier : tant qu'un jalon est validé, aucun litige n'est possible sur ce jalon
// (src/lib/mediation-rules.ts). Le client qui souhaite d'autres corrections ouvre une révision
// à l'amiable dans la messagerie (sans effet financier). Si le PRESTATAIRE réclame une
// rémunération pour ce travail supplémentaire, il propose un avenant : un jalon complémentaire
// (titre, description, montant, délai) que le client accepte ou refuse.
//
// Accepté, l'avenant ajoute un jalon `en_attente` à la suite du contrat ; il se finance et se
// valide comme les autres. Cela suppose un contrat financé JALON PAR JALON et sans retenue de
// garantie :
//   - financement unique (`upfront`) : le séquestre déjà constitué ne couvre pas le jalon ajouté,
//     et la route de financement par jalon le refuse ;
//   - retenue de garantie : son total est écrit à l'Article 4 du contrat signé (même raison qui
//     interdit la scission d'un jalon, .../jalons/[jalonId]/split).
// Dans ces deux cas, l'avenant n'est pas proposable : les parties conviennent d'une nouvelle
// mission.

import { z } from "zod";
import { isJalonValidated } from "@/lib/mediation-rules";

export const AVENANT_STATUS_LABEL = {
  propose: "En attente de réponse du client",
  accepte: "Accepté — jalon ajouté au contrat",
  refuse: "Refusé par le client",
} as const;

export const avenantProposalSchema = z.object({
  sourceJalonId: z.string().min(1),
  titre: z.string().trim().min(3).max(120),
  description: z.string().trim().min(20).max(4000),
  montant: z.number().positive().max(1_000_000_000),
  delaiJours: z.number().int().min(1).max(365).optional(),
});

export const avenantResponseSchema = z.object({
  accept: z.boolean(),
  note: z.string().trim().max(2000).optional(),
});

/** Statuts de mission où un avenant peut être proposé ou accepté : contrat en exécution. */
const AVENANT_MISSION_STATUSES = ["fonds_sous_sequestre", "en_cours", "livrable_soumis"] as const;

export type AvenantBlocker =
  | "mission_not_active"
  | "contract_upfront"
  | "contract_retention"
  | "jalon_not_validated";

/** Raison pour laquelle un avenant n'est pas proposable sur ce contrat, ou null. */
export function avenantContractBlocker(c: {
  missionStatus: string;
  fundingGranularity: string;
  retentionRate: number;
}): AvenantBlocker | null {
  if (!(AVENANT_MISSION_STATUSES as readonly string[]).includes(c.missionStatus)) return "mission_not_active";
  if (c.fundingGranularity === "upfront") return "contract_upfront";
  if (c.retentionRate > 0) return "contract_retention";
  return null;
}

/** Un avenant ne se rattache qu'à un jalon déjà validé par le client. */
export function avenantJalonBlocker(j: { status: string; clientValidatedAt?: Date | string | null }): AvenantBlocker | null {
  return isJalonValidated(j) ? null : "jalon_not_validated";
}

export const AVENANT_BLOCKER_MESSAGE: Record<AvenantBlocker, string> = {
  mission_not_active: "Un avenant ne peut être proposé que pendant l'exécution de la mission.",
  contract_upfront:
    "Ce contrat est financé en une fois : un avenant n'est pas possible. Convenez d'une nouvelle mission pour ce travail supplémentaire.",
  contract_retention:
    "Ce contrat comporte une retenue de garantie : un avenant n'est pas possible. Convenez d'une nouvelle mission pour ce travail supplémentaire.",
  jalon_not_validated: "Un avenant ne se rattache qu'à un jalon déjà validé. Tant qu'il ne l'est pas, demandez des modifications sur ce jalon.",
};

/** Titre du jalon ajouté par l'avenant n° `numero`. */
export function avenantJalonTitle(numero: number, titre: string): string {
  return `Avenant n°${numero} — ${titre}`;
}

/** Message de messagerie qui ouvre une révision à l'amiable sur un jalon validé. */
export function amicableRevisionMessage(jalon: { ordre: number; titre: string }, details: string): string {
  return `[Révision à l'amiable — Jalon ${jalon.ordre} « ${jalon.titre} »]\n${details.trim()}`;
}
