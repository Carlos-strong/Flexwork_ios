// Ouverture structurée d'un litige (maquette « Ouvrir un litige », 2026-11-27).
//
// Logique pure, sans Prisma (même convention que mediation-rules.ts) : partagée par la route
// POST /api/missions/[id]/mediation et par le formulaire de la page médiation, pour que
// l'écran ne propose jamais un choix que l'API refuse.
//
// Le dossier structuré (motif, description, proposition, pièces) est rangé dans
// `Mediation.clientElements` ou `Mediation.providerElements` selon la partie qui ouvre.
// `Mediation.reason` reste un texte lisible composé à partir de ces éléments : la file admin
// (/api/admin/mediations/queue) l'affiche tel quel.

import { z } from "zod";

export const MEDIATION_MOTIFS = [
  { value: "non_conforme", label: "Travail non conforme" },
  { value: "incomplet", label: "Travail incomplet" },
  { value: "retard", label: "Retard important" },
  { value: "autre", label: "Autre" },
] as const;

export type MediationMotif = (typeof MEDIATION_MOTIFS)[number]["value"];

export type MediationRole = "client" | "provider";

// Ce que la partie qui ouvre propose pour sortir du litige. Une proposition n'engage personne :
// la règle reste qu'un accord n'est effectif que si les deux parties l'acceptent.
export const MEDIATION_PROPOSALS = {
  remboursement_total: "Remboursement total au client",
  liberation_totale: "Paiement intégral au prestataire",
  repartition: "Répartition des fonds",
  reprise_travail: "Reprise du travail",
} as const;

export type MediationProposalKind = keyof typeof MEDIATION_PROPOSALS;

// Le client ne propose pas de payer intégralement (il ne contesterait pas), le prestataire ne
// propose pas de tout rembourser (il retirerait sa demande).
const PROPOSALS_BY_ROLE: Record<MediationRole, MediationProposalKind[]> = {
  client: ["remboursement_total", "repartition", "reprise_travail"],
  provider: ["liberation_totale", "repartition", "reprise_travail"],
};

export function proposalsForRole(role: MediationRole): MediationProposalKind[] {
  return PROPOSALS_BY_ROLE[role];
}

// Pièces jointes : photos, vidéos courtes et documents. 5 fichiers de 10 Mo au plus.
export const MAX_MEDIATION_PIECES = 5;
export const MAX_MEDIATION_PIECE_BYTES = 10 * 1024 * 1024;

export function isAllowedPieceType(mime: string): boolean {
  return mime.startsWith("image/") || mime.startsWith("video/") || mime === "application/pdf";
}

export const mediationOpeningSchema = z
  .object({
    motif: z.enum(MEDIATION_MOTIFS.map((m) => m.value) as [MediationMotif, ...MediationMotif[]]),
    description: z.string().trim().min(20).max(4000),
    proposal: z.enum(Object.keys(MEDIATION_PROPOSALS) as [MediationProposalKind, ...MediationProposalKind[]]),
    // Part des fonds séquestrés versée au prestataire, en pourcentage entier. Requise pour une
    // répartition, interdite sinon (elle serait trompeuse dans le dossier).
    providerSharePercent: z.number().int().min(1).max(99).optional(),
  })
  .refine((d) => (d.proposal === "repartition") === (d.providerSharePercent !== undefined), {
    message: "share_required_for_repartition",
    path: ["providerSharePercent"],
  });

export type MediationOpening = z.infer<typeof mediationOpeningSchema>;

export type MediationPiece = { path: string; name: string; mimeType: string; size: number };

export type MediationElements = MediationOpening & { pieces: MediationPiece[] };

export function motifLabel(motif: MediationMotif): string {
  return MEDIATION_MOTIFS.find((m) => m.value === motif)?.label ?? motif;
}

export function proposalLabel(opening: Pick<MediationOpening, "proposal" | "providerSharePercent">): string {
  if (opening.proposal === "repartition" && opening.providerSharePercent !== undefined) {
    const p = opening.providerSharePercent;
    return `Répartition : ${p} % au prestataire, ${100 - p} % au client`;
  }
  return MEDIATION_PROPOSALS[opening.proposal];
}

/** Motif lisible stocké dans `Mediation.reason`, affiché tel quel par la file admin. */
export function composeMediationReason(opening: MediationOpening, role: MediationRole, pieceCount: number): string {
  const by = role === "client" ? "client" : "prestataire";
  const parts = [
    `[${motifLabel(opening.motif)}] ${opening.description.trim()}`,
    `Proposition du ${by} : ${proposalLabel(opening)}.`,
  ];
  if (pieceCount > 0) parts.push(`${pieceCount} pièce${pieceCount > 1 ? "s" : ""} jointe${pieceCount > 1 ? "s" : ""}.`);
  return parts.join("\n");
}

/** Lecture défensive des éléments JSON (anciennes médiations : null ou forme libre). */
export function readMediationElements(raw: unknown): MediationElements | null {
  if (!raw || typeof raw !== "object") return null;
  const parsed = mediationOpeningSchema.safeParse(raw);
  if (!parsed.success) return null;
  const pieces = Array.isArray((raw as { pieces?: unknown }).pieces)
    ? ((raw as { pieces: unknown[] }).pieces.filter(
        (p): p is MediationPiece =>
          !!p && typeof p === "object" && typeof (p as MediationPiece).path === "string" && typeof (p as MediationPiece).name === "string"
      ))
    : [];
  return { ...parsed.data, pieces };
}

/** Identifiant de jeton signé d'une pièce : `<mediationId>-<index>` (les cuid n'ont pas de tiret). */
export function pieceTokenId(mediationId: string, index: number): string {
  return `${mediationId}-${index}`;
}

export function parsePieceTokenId(id: string): { mediationId: string; index: number } | null {
  const m = /^([a-z0-9]+)-(\d+)$/.exec(id);
  return m ? { mediationId: m[1], index: Number(m[2]) } : null;
}
