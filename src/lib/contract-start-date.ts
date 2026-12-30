// Date de début inscrite au contrat (2026-12-29) — règle pure.
//
// Le contrat portait la date de sa GÉNÉRATION, jamais celle convenue : une mission prévue dans
// trois semaines affichait un début, et donc une échéance, faux. Ordre de priorité :
//   1. la date du devis accepté — le dernier accord des deux parties. Elle n'a pas de champ : la
//      page devis l'écrit en tête des notes (voir aussi src/lib/proposal-draft-restore.ts) ;
//   2. la date souhaitée par le client à la publication (Mission.dateDebut) ;
//   3. à défaut (« dès que possible »), la date de génération.
// Une date déjà passée quand le contrat est généré n'est plus tenable : elle est ignorée.
const DEVIS_START_DATE = /^Date de début souhaitée : (\d{2})\/(\d{2})\/(\d{4})(?=\s|$)/;

/** Date de début écrite en tête des notes d'un devis, à minuit UTC. Null si absente ou impossible. */
export function devisStartDate(devisData: unknown): Date | null {
  const notes = (devisData as { notes?: unknown } | null | undefined)?.notes;
  const m = typeof notes === "string" ? notes.match(DEVIS_START_DATE) : null;
  if (!m) return null;
  const iso = `${m[3]}-${m[2]}-${m[1]}`;
  const d = new Date(`${iso}T00:00:00.000Z`);
  // « 31/02 » glisserait au mois suivant : refusé plutôt que corrigé.
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso ? d : null;
}

export function contractStartDate(
  input: { devisData?: unknown; missionStart?: Date | null },
  now: Date = new Date(),
): Date {
  const today = now.toISOString().slice(0, 10);
  for (const d of [devisStartDate(input.devisData), input.missionStart]) {
    if (d && d.toISOString().slice(0, 10) >= today) return d;
  }
  return now;
}
