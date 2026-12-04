import { ARCHIVED_STATUS } from "@/lib/mission-archive";
import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { escrowBalancesFor } from "@/lib/escrow";
import { escrowFinancialState } from "@/lib/escrow-state";
import { PROVIDER_PAYOUT_TYPES } from "@/lib/escrow-instructions";
import { paymentAwaiting } from "@/lib/payment-gate";
import { personFullName } from "@/lib/person-name";
import { clientPaymentStep } from "@/lib/client-payment-step";
import { releasableBeforeRetention } from "@/lib/jalons";

// Rubrique « Paiements » du client (2026-09-15, refonte 2026-11-29).
//
// Une ligne par contrat EN COURS : ce que le client a engagé, versé, ce qui lui reste au
// séquestre — et surtout l'ÉTAPE SUIVANTE, dite du point de vue de celui qui paie
// (src/lib/client-payment-step.ts) : financer, autoriser le paiement, attendre le responsable
// de chantier, suivre une médiation, attendre l'échéance de la retenue… Mêmes chiffres que le
// panneau du séquestre de chaque mission (escrowBalancesFor), en un nombre constant de requêtes.
//
// Les missions clôturées (prestataire crédité) y figurent aussi, marquées `archived` — étape
// « Mission clôturée », statut « Payé » —, en plus des Archives (src/lib/mission-archive.ts).
const CONTRACTS_SHOWN = 50;

export async function GET() {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  const userId = (session.user as typeof session.user & { id: string }).id;

  const person = { select: { id: true, firstname: true, lastname: true, avatarPath: true } } as const;
  const select = {
    id: true,
    missionId: true,
    clientSignedAt: true,
    providerSignedAt: true,
    validationMode: true,
    retentionRate: true,
    retentionDueAt: true,
    spotTimeTerms: { select: { id: true } },
    provider: person,
    jalons: { select: { status: true, verifiedAt: true, montant: true } },
    mission: { select: { titre: true, status: true, currency: true, verifiedAt: true, parentMission: { select: { titre: true } } } },
  } as const;
  // Contrats en cours, PUIS missions clôturées (prestataire crédité, 2026-11-29) : le tableau des
  // paiements liste aussi les prestataires payés — chacun reste par ailleurs aux Archives.
  const [active, closed] = await Promise.all([
    prisma.prestationContract.findMany({
      where: { clientId: userId, clientSignedAt: { not: null }, mission: { status: { not: ARCHIVED_STATUS } } },
      orderBy: { createdAt: "desc" },
      take: CONTRACTS_SHOWN,
      select,
    }),
    prisma.prestationContract.findMany({
      where: { clientId: userId, mission: { status: ARCHIVED_STATUS } },
      orderBy: { createdAt: "desc" },
      take: CONTRACTS_SHOWN,
      select,
    }),
  ]);
  const contracts = [...active, ...closed];

  const ids = contracts.map((c) => c.id);
  const [balances, inFlight, lastOps] = await Promise.all([
    escrowBalancesFor(ids),
    // Versements transmis à l'opérateur, pas encore confirmés : l'argent est en route.
    prisma.pspEscrowOperation.groupBy({
      by: ["contractId"],
      where: { contractId: { in: ids }, instructionType: { in: PROVIDER_PAYOUT_TYPES }, status: "pending" },
      _sum: { amount: true },
    }),
    // Dernier mouvement du séquestre par contrat : sert au filtre de période de la page.
    prisma.pspEscrowOperation.groupBy({ by: ["contractId"], where: { contractId: { in: ids } }, _max: { instructionSentAt: true } }),
  ]);
  const inFlightBy = new Map(inFlight.map((o) => [o.contractId, o._sum.amount ?? 0]));
  const lastOpBy = new Map(lastOps.map((o) => [o.contractId, o._max.instructionSentAt]));

  const items = contracts.map((c) => {
    const b = balances.get(c.id)!;
    const missing = Math.max(0, b.releasable - b.available);
    const awaiting = paymentAwaiting({ validationMode: c.validationMode, mission: c.mission, jalons: c.jalons });
    const payoutInFlight = inFlightBy.get(c.id) ?? 0;
    // Montant qu'une validation du client libérerait maintenant (« En attente de libération ») :
    // jalons soumis — transmis par le responsable en mode OPR —, retenue de garantie déduite ;
    // sans jalon, le reste du prix.
    const awaitingRelease =
      awaiting !== "client"
        ? 0
        : c.jalons.length > 0
          ? c.jalons
              .filter((j) => j.status === "livrable_soumis" && (c.validationMode !== "opr" || j.verifiedAt))
              .reduce((s, j) => s + releasableBeforeRetention(j.montant, c.retentionRate), 0)
          : Math.max(0, b.contractual - b.released);
    const lastActivity = lastOpBy.get(c.id) ?? c.clientSignedAt;
    return {
      missionId: c.missionId,
      archived: c.mission.status === ARCHIVED_STATUS,
      // Le titre de l'annonce prime : c'est ce que le client a publié.
      titre: c.mission.parentMission?.titre ?? c.mission.titre,
      missionStatus: c.mission.status,
      currency: c.mission.currency,
      isTimeContract: !!c.spotTimeTerms,
      provider: { id: c.provider.id, name: personFullName(c.provider) || "Prestataire", avatarPath: c.provider.avatarPath },
      financialState: escrowFinancialState(b, c.mission.status),
      contractual: b.contractual,
      funded: b.funded,
      released: b.released,
      refunded: b.refunded,
      held: b.held,
      owedToProvider: b.owedToProvider,
      // Reconnu dû au-delà de ce que le séquestre couvre : le seul chiffre qui appelle un geste.
      missing,
      fundingPending: b.fundingPending,
      payoutInFlight,
      awaitingRelease,
      signedAt: c.clientSignedAt?.toISOString() ?? null,
      lastActivityAt: lastActivity?.toISOString() ?? null,
      // Retenue de garantie : part du séquestre acquise au prestataire, versée à l'échéance.
      retention: c.retentionRate > 0 && b.retained > 0 ? { amount: b.retained, dueAt: c.retentionDueAt?.toISOString() ?? null } : null,
      step: clientPaymentStep({
        missionId: c.missionId,
        missionStatus: c.mission.status,
        providerSigned: !!c.providerSignedAt,
        funded: b.funded,
        fundingPending: b.fundingPending,
        missing,
        awaiting,
        payoutInFlight,
        retentionDueAt: c.retentionDueAt,
        held: b.held,
      }),
    };
  });

  // Totaux sur TOUS les contrats signés, clôturés compris : un versement au prestataire se
  // déduit du montant séquestré au départ — `held = funded − released − refunded`.
  const totals = items.reduce(
    (t, i) => ({
      funded: t.funded + i.funded,
      released: t.released + i.released,
      refunded: t.refunded + i.refunded,
      held: t.held + i.held,
      missing: t.missing + i.missing,
    }),
    { funded: 0, released: 0, refunded: 0, held: 0, missing: 0 }
  );
  const awaitingRelease = items.reduce((s, i) => s + i.awaitingRelease, 0);

  // Bilan des missions clôturées. Reliquat encore détenu = en cours de remboursement automatique.
  const archived = items
    .filter((i) => i.archived)
    .reduce((a, i) => ({ count: a.count + 1, released: a.released + i.released, refunded: a.refunded + i.refunded, refundPending: a.refundPending + i.held }), {
      count: 0,
      released: 0,
      refunded: 0,
      refundPending: 0,
    });

  return NextResponse.json({ items, totals: { ...totals, awaitingRelease }, archived, toAct: items.filter((i) => i.step.yours).length });
}
