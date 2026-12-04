// Archives (2026-11-29) — une mission dont le paiement est confirmé passe à `cloturee` (webhook
// PSP, src/lib/psp-webhook.ts) : elle est DÉFINITIVEMENT close. Elle quitte alors les listes de
// travail (candidatures reçues, Mes missions, missions du prestataire) et rejoint la rubrique
// « Archives », historique en lecture seule. Aucun geste ne la rouvre.

export const ARCHIVED_STATUS = "cloturee" as const;

export function isArchived(status: string | null | undefined): boolean {
  return status === ARCHIVED_STATUS;
}

/**
 * Groupe annonce + engagements (src/lib/annonce-groups.ts) entièrement archivé : la mission
 * elle-même est clôturée, ou c'est une annonce fermée dont TOUS les engagements actifs sont
 * clôturés. Une annonce encore ouverte reste à l'écran même si un retenu est archivé.
 */
export function isGroupArchived(g: { mission: { status: string }; engagements: { status: string }[] }): boolean {
  if (isArchived(g.mission.status)) return true;
  const live = g.engagements.filter((e) => e.status !== "annulee");
  return g.mission.status !== "publiee" && live.length > 0 && live.every((e) => isArchived(e.status));
}

/**
 * Identifiants à retirer des listes de travail (2026-11-29) : chaque mission clôturée, et tout
 * groupe annonce + engagements entièrement archivé (l'annonce comprise). Une annonce encore
 * active reste, sans ses engagements clôturés.
 */
export function archivedMissionIds<M extends { id: string; status: string; parentMissionId?: string | null }>(missions: M[]): Set<string> {
  const ids = new Set<string>();
  const byParent = new Map<string, M[]>();
  for (const m of missions) {
    if (isArchived(m.status)) ids.add(m.id);
    if (m.parentMissionId) byParent.set(m.parentMissionId, [...(byParent.get(m.parentMissionId) ?? []), m]);
  }
  for (const m of missions) {
    if (m.parentMissionId) continue;
    const engagements = byParent.get(m.id) ?? [];
    if (isGroupArchived({ mission: m, engagements })) {
      // Groupe archivé : l'annonce et TOUS ses engagements partent avec elle (désistements compris).
      ids.add(m.id);
      for (const e of engagements) ids.add(e.id);
    }
  }
  return ids;
}

/** La liste sans ses missions archivées — elles ne vivent plus que dans les Archives. */
export function withoutArchived<M extends { id: string; status: string; parentMissionId?: string | null }>(missions: M[]): M[] {
  const archived = archivedMissionIds(missions);
  return missions.filter((m) => !archived.has(m.id));
}
