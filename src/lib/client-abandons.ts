// Compteur d'abandons du client — lectures en base (2026-11-27, étape 4). Règles et paliers :
// src/lib/client-abandons-rules.ts.
import { prisma } from "@/lib/db";
import {
  ABANDON_WINDOW_DAYS,
  computeAbandonStanding,
  paymentReliability,
  type AbandonEvent,
  type AbandonStanding,
  type PaymentReliability,
} from "@/lib/client-abandons-rules";

export * from "@/lib/client-abandons-rules";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Abandons comptables : défaut du client après la signature du prestataire, ni incident PSP ni contesté. */
export const COUNTED_ABANDON_WHERE = {
  status: "annulee" as const,
  defaultParty: "client",
  defaultKind: { in: ["contre_signature", "financement"] },
  defaultPspIncident: false,
  abandonVoidedAt: null,
};

/** Événements du client sur la période (abandons comptables, missions financées menées à terme). */
async function abandonEvents(clientId: string, now: Date): Promise<{ events: AbandonEvent[]; engagements: number }> {
  const since = new Date(now.getTime() - ABANDON_WINDOW_DAYS * DAY_MS);
  const [abandons, completed, engagements] = await Promise.all([
    prisma.mission.findMany({
      where: { clientId, ...COUNTED_ABANDON_WHERE, annuleeAt: { gte: since } },
      select: { annuleeAt: true },
    }),
    // « Financée et menée à terme » : clôturée, avec un dépôt confirmé au séquestre.
    prisma.mission.findMany({
      where: {
        clientId,
        status: "cloturee",
        updatedAt: { gte: since },
        contract: { escrowOperations: { some: { instructionType: "hold", status: "confirmed" } } },
      },
      select: { clientValidatedAt: true, updatedAt: true },
    }),
    prisma.mission.count({ where: { clientId, contract: { isNot: null }, createdAt: { gte: since } } }),
  ]);
  return {
    events: [
      ...abandons.map((a) => ({ type: "abandon" as const, at: a.annuleeAt! })),
      ...completed.map((c) => ({ type: "completion" as const, at: c.clientValidatedAt ?? c.updatedAt })),
    ],
    engagements,
  };
}

export async function clientAbandonStanding(clientId: string, now: Date = new Date()): Promise<AbandonStanding> {
  const { events } = await abandonEvents(clientId, now);
  return computeAbandonStanding(events, now);
}

/** Indicateur neutre montré aux prestataires (fiche mission). */
export async function clientPaymentReliability(clientId: string, now: Date = new Date()): Promise<PaymentReliability | null> {
  const { events, engagements } = await abandonEvents(clientId, now);
  return paymentReliability(computeAbandonStanding(events, now).count, engagements);
}
