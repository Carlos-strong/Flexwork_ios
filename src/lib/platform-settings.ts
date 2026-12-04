// Réglages métier ajustables par l'admin (modèle PlatformSetting, 2026-11-27).
//
// Chaque réglage déclare ici son défaut et ses bornes : la base ne stocke qu'un texte, et une
// valeur absente, illisible ou hors bornes retombe sur le défaut plutôt que de casser la règle
// qui la lit.

import { prisma } from "@/lib/db";

export const PLATFORM_SETTINGS = {
  // Durée de la négociation directe entre client et prestataire après l'ouverture d'un litige.
  "mediation.negotiation_hours": {
    label: "Délai de négociation d'un litige (heures)",
    defaultValue: 14,
    min: 1,
    max: 720, // 30 jours
  },
} as const;

export type PlatformSettingKey = keyof typeof PLATFORM_SETTINGS;

export function isPlatformSettingKey(key: string): key is PlatformSettingKey {
  return Object.prototype.hasOwnProperty.call(PLATFORM_SETTINGS, key);
}

/** Valeur entière valide, ou null si hors bornes ou illisible. */
export function parseIntSetting(key: PlatformSettingKey, raw: unknown): number | null {
  const def = PLATFORM_SETTINGS[key];
  const n = typeof raw === "number" ? raw : typeof raw === "string" && raw.trim() !== "" ? Number(raw) : NaN;
  return Number.isInteger(n) && n >= def.min && n <= def.max ? n : null;
}

export async function getIntSetting(key: PlatformSettingKey): Promise<number> {
  const row = await prisma.platformSetting.findUnique({ where: { key } });
  return (row && parseIntSetting(key, row.value)) ?? PLATFORM_SETTINGS[key].defaultValue;
}

export function getMediationNegotiationHours(): Promise<number> {
  return getIntSetting("mediation.negotiation_hours");
}

export function negotiationDeadlineFrom(openedAt: Date, hours: number): Date {
  return new Date(openedAt.getTime() + hours * 60 * 60 * 1000);
}
