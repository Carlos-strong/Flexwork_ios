import { prisma } from "@/lib/db";
import { escrowBalancesFor } from "@/lib/escrow";
import { KYC_DOC_TYPES } from "@/lib/kyc-status";
import { PROVIDER_PAYOUT_TYPES } from "@/lib/escrow-instructions";
import { retentionAmount } from "@/lib/jalons";
import { paymentAwaiting } from "@/lib/payment-gate";
import { payoutBlockers, type PayoutBlocker, type PayoutFacts, type PayoutViewer } from "@/lib/payout-blockers";

// Faits en base des raisons de non-versement (2026-11-29) — pendant serveur de
// src/lib/payout-blockers.ts. Un nombre FIXE de requêtes quel que soit le nombre de missions :
// les pages qui listent plusieurs missions (missions du prestataire, candidatures reçues) le
// lisent en une fois.

/** Raisons de non-versement par mission (missions avec contrat uniquement ; les autres : absentes). */
export async function payoutBlockersFor(missionIds: string[], viewer: PayoutViewer, now = new Date()): Promise<Map<string, PayoutBlocker[]>> {
  const result = new Map<string, PayoutBlocker[]>();
  const ids = [...new Set(missionIds)];
  if (ids.length === 0) return result;

  const missions = await prisma.mission.findMany({
    where: { id: { in: ids }, contract: { isNot: null } },
    select: {
      id: true,
      status: true,
      currency: true,
      verifiedAt: true,
      submittedAt: true,
      completeSubmittedAt: true,
      clientValidatedAt: true,
      contract: {
        select: {
          id: true,
          validationMode: true,
          acceptanceDeadlineDays: true,
          retentionRate: true,
          retentionDueAt: true,
          jalons: { select: { status: true, montant: true, verifiedAt: true, submittedAt: true, completeSubmittedAt: true, clientValidatedAt: true } },
          provider: { select: { id: true, kycStatus: true, payoutAccount: { select: { status: true, refusalReason: true } } } },
        },
      },
    },
  });
  const contractIds = missions.flatMap((m) => (m.contract ? [m.contract.id] : []));

  const providerIds = [...new Set(missions.flatMap((m) => (m.contract ? [m.contract.provider.id] : [])))];
  const [payables, pendingOps, retentionOps, mediations, balances, identityDocs] = await Promise.all([
    prisma.payable.findMany({
      where: { contractId: { in: contractIds }, status: { in: ["validated", "failed"] } },
      select: { contractId: true, status: true, amount: true, nextRetryAt: true, validatedAt: true },
    }),
    prisma.pspEscrowOperation.findMany({
      where: { contractId: { in: contractIds }, instructionType: { in: PROVIDER_PAYOUT_TYPES }, status: "pending" },
      select: { contractId: true, amount: true, instructionSentAt: true },
    }),
    // Retenue déjà instruite ou versée : elle n'est plus « à échéance ».
    prisma.pspEscrowOperation.findMany({
      where: { contractId: { in: contractIds }, instructionType: "retention_release", status: { in: ["pending", "confirmed"] } },
      select: { contractId: true },
    }),
    // Une soumission touchée par un litige n'a plus de versement automatique (tacit-acceptance).
    prisma.mediation.findMany({ where: { contractId: { in: contractIds } }, select: { contractId: true, createdAt: true } }),
    escrowBalancesFor(contractIds),
    // Pièces d'identité des prestataires (KYC) : complètes ? dernier motif de refus ?
    prisma.kycDocument.findMany({
      where: { userId: { in: providerIds }, type: { in: [...KYC_DOC_TYPES] } },
      orderBy: { createdAt: "desc" },
      select: { userId: true, type: true, status: true, rejectionReason: true },
    }),
  ]);
  const retentionDone = new Set(retentionOps.map((o) => o.contractId));

  for (const m of missions) {
    const c = m.contract!;
    const mine = payables.filter((p) => p.contractId === c.id);
    const failed = mine.filter((p) => p.status === "failed");
    const ops = pendingOps.filter((o) => o.contractId === c.id);
    // Une portée DÉJÀ décidée — validée par le client, ou (sans jalon) dont l'ordre de versement
    // est parti, acceptation tacite comprise — n'attend plus personne : son statut ne bouge qu'à
    // la confirmation du PSP, et sans cette garde l'écran réclamait encore la validation du client.
    const missionDecided = !!m.clientValidatedAt || (c.jalons.length === 0 && ops.length > 0);
    const awaiting = paymentAwaiting({
      validationMode: c.validationMode,
      mission: missionDecided ? { status: "decidee" } : m,
      jalons: c.jalons.map((j) => (j.clientValidatedAt ? { status: "decidee" } : j)),
    });

    // Acceptation tacite : depuis la soumission la plus ancienne en revue, sauf litige depuis.
    const inReview = c.jalons.length > 0 ? c.jalons.filter((j) => j.status === "livrable_soumis") : m.status === "livrable_soumis" ? [m] : [];
    const earliest = (dates: (Date | null)[]) => dates.filter((d): d is Date => !!d).sort((a, b) => a.getTime() - b.getTime())[0] ?? null;
    const since = earliest(inReview.map((r) => r.submittedAt));
    // Le délai ne court que depuis une soumission À 100 % (2026-12-02).
    const tacitSince = earliest(inReview.map((r) => r.completeSubmittedAt));
    const disputed = !!since && mediations.some((md) => md.contractId === c.id && md.createdAt >= since);
    const autoReleaseAt =
      awaiting === "client" && tacitSince && !disputed && c.acceptanceDeadlineDays > 0 ? new Date(tacitSince.getTime() + c.acceptanceDeadlineDays * 86_400_000) : null;

    const retentionTotal = c.retentionRate > 0 ? c.jalons.reduce((s, j) => s + retentionAmount(j.montant, c.retentionRate), 0) : 0;
    const facts: PayoutFacts = {
      missionId: m.id,
      missionStatus: m.status,
      currency: m.currency,
      owed: mine.filter((p) => p.status === "validated").reduce((s, p) => s + p.amount, 0),
      owedSince: mine.filter((p) => p.status === "validated").map((p) => p.validatedAt).sort((a, b) => a.getTime() - b.getTime())[0] ?? null,
      failed: {
        amount: failed.reduce((s, p) => s + p.amount, 0),
        nextRetryAt: failed.map((p) => p.nextRetryAt).filter((d): d is Date => !!d).sort((a, b) => a.getTime() - b.getTime())[0] ?? null,
      },
      pending: {
        amount: ops.reduce((s, o) => s + o.amount, 0),
        since: ops.map((o) => o.instructionSentAt).sort((a, b) => a.getTime() - b.getTime())[0] ?? null,
      },
      available: balances.get(c.id)?.available ?? 0,
      identity: {
        status: c.provider.kycStatus,
        docsComplete: new Set(identityDocs.filter((d) => d.userId === c.provider.id).map((d) => d.type)).size >= KYC_DOC_TYPES.length,
        rejectionReason: identityDocs.find((d) => d.userId === c.provider.id && d.status === "rejete" && d.rejectionReason)?.rejectionReason ?? null,
      },
      payoutAccount: c.provider.payoutAccount ?? null,
      awaiting,
      autoReleaseAt,
      retention: retentionTotal > 0 && m.status === "validee" && !retentionDone.has(c.id) ? { amount: retentionTotal, dueAt: c.retentionDueAt } : null,
    };
    result.set(m.id, payoutBlockers(facts, viewer, now));
  }
  return result;
}
