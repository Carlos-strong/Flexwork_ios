import { isArchived } from "@/lib/mission-archive";
import { declaredMetierIds, missionMetierWhere } from "@/lib/metier-eligibility";
import { missionModeWhereForRole } from "@/lib/on-site-only";
import { payoutBlockersFor } from "@/lib/payout-blockers-query";
import { NextResponse } from "next/server";
import { openAnnonceWhere } from "@/lib/mission-expiry";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { weightedJalonsProgress } from "@/lib/jalons";

import { PROVIDER_PAYOUT_TYPES } from "@/lib/escrow-instructions";
import { retentionAmount } from "@/lib/jalons";
import { escrowBalancesFor } from "@/lib/escrow";
import { missionDomainFilter } from "@/lib/domain-match";
import { initials } from "@/lib/initials";
import { clientPublicName } from "@/lib/person-name";

// Agrégation des données réelles pour la vue d'accueil des dashboards prestataire
// (/dashboard/expert-digital, expert-btp, artisan, manoeuvre) — ces pages affichaient
// jusqu'ici des chiffres et listes entièrement fictifs, alors que /missions/<role> (via
// ProviderMissionsBoard) et /api/missions exposent déjà les vraies données de mission. Cet
// endpoint complète ce qui manquait pour l'aperçu du dashboard : missions déjà contractées
// (le GET /api/missions provider ne renvoie que les missions "publiee" ouvertes à
// candidature, jamais celles déjà en cours), revenus réels, et activité réelle.
//
// Pas de "wallet"/solde ici par conception : le schéma est explicite (voir
// PspEscrowOperation) — la plateforme instruit des paiements PSP, elle ne détient et ne
// gère aucun solde interne. "Revenus totaux" est donc la somme des RELEASE confirmés reçus,
// jamais un solde retirable.

const IN_PROGRESS_STATUSES = [
  "proposition_acceptee",
  "contrat_genere",
  "contrat_signe",
  "fonds_sous_sequestre",
  "en_cours",
  "livrable_soumis",
  // Litige en cours (2026-11-25) : la mission reste celle du prestataire, en pause — elle
  // disparaissait jusqu'ici de sa liste.
  "mediation_ouverte",
] as const;

const COMPLETED_STATUSES = ["validee", "cloturee"] as const;

// Progression approximative à partir du statut de mission quand le contrat n'utilise pas
// de jalons (paiement unique — voir le commentaire sur PspEscrowOperation.jalonId) : reste
// une donnée réelle (dérivée du statut réel), pas une valeur inventée, juste moins précise
// qu'un calcul jalon par jalon.
const STATUS_PROGRESS: Record<string, number> = {
  proposition_acceptee: 10,
  contrat_genere: 20,
  contrat_signe: 30,
  fonds_sous_sequestre: 50,
  en_cours: 60,
  livrable_soumis: 90,
};


export async function GET() {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  }
  const userId = (session.user as typeof session.user & { id: string }).id;

  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { profiles: true },
  });
  if (!user) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  const mainDomain = user.profiles.find((p) => p.isDefault)?.mainDomain ?? user.profiles[0]?.mainDomain ?? null;

  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const startOfMonth = new Date();
  startOfMonth.setDate(1);
  startOfMonth.setHours(0, 0, 0, 0);

  // Filtres écrits une seule fois : chacun servait à deux ou trois lectures qui recopiaient la
  // même clause, avec le risque habituel qu'une correction n'en touche qu'une.
  const completedMissionWhere = {
    status: { in: [...COMPLETED_STATUSES] },
    contract: { providerId: userId },
  };
  const payoutWhere = {
    instructionType: { in: PROVIDER_PAYOUT_TYPES },
    status: "confirmed" as const,
    contract: { providerId: userId },
  };

  const [openMissions, inProgressMissions, completedTotal, completedThisMonth, proposals, releases, releasesThisMonth, notifications, completedMissions] =
    await Promise.all([
      // Missions ouvertes correspondant au domaine — mêmes règles que GET /api/missions
      // pour rester cohérent avec /missions/<role>.
      prisma.mission.findMany({
        where: {
          ...openAnnonceWhere(),
          // Artisan : missions de ses métiers déclarés (src/lib/metier-eligibility.ts) ; sinon le
          // rapprochement par domaine habituel.
          ...(missionMetierWhere(user.role, declaredMetierIds(user.profiles), missionDomainFilter(mainDomain)) ??
            missionDomainFilter(mainDomain)),
          ...missionModeWhereForRole(user.role),
        },
        include: { client: { select: { firstname: true, lastname: true, country: true } } },
        orderBy: { createdAt: "desc" },
        take: 3,
      }),
      // Missions déjà contractées pour ce prestataire, encore actives.
      prisma.mission.findMany({
        where: { status: { in: [...IN_PROGRESS_STATUSES] }, contract: { providerId: userId } },
        include: {
          client: { select: { firstname: true, lastname: true } },
          contract: { include: { jalons: { select: { status: true, montant: true, observedProgress: true, submittedAt: true, completeSubmittedAt: true, clientValidatedAt: true } } } },
        },
        orderBy: { updatedAt: "desc" },
        // Toutes ses missions actives (2026-11-25) — 5 seulement jusqu'ici : la page Missions du
        // prestataire, seule à lire cette liste, en cachait le reste.
        take: 100,
      }),
      prisma.mission.count({ where: completedMissionWhere }),
      prisma.mission.count({ where: { ...completedMissionWhere, updatedAt: { gte: startOfMonth } } }),
      prisma.missionProposal.findMany({ where: { providerId: userId }, select: { status: true } }),
      // Total et cumul du mois : deux agrégats qui ne diffèrent que par la borne de date. Ils
      // restent DEUX requêtes — elles partent en parallèle dans ce `Promise.all`, donc les
      // fondre en une seule (SUM ... FILTER en SQL brut, seule façon de faire une somme
      // conditionnelle) ne gagnerait aucun temps d'horloge et coûterait le typage du schéma.
      // Ce qui était réellement dupliqué, en revanche, c'est le filtre : il est désormais écrit
      // une fois (`payoutWhere`), et les trois lectures des versements en dérivent.
      prisma.pspEscrowOperation.aggregate({ where: payoutWhere, _sum: { amount: true } }),
      prisma.pspEscrowOperation.aggregate({
        where: { ...payoutWhere, pspConfirmedAt: { gte: startOfMonth } },
        _sum: { amount: true },
      }),
      prisma.notification.findMany({
        where: { userId },
        orderBy: { createdAt: "desc" },
        take: 4,
      }),
      // Missions terminées (2026-11-25) — comptées jusqu'ici, jamais listées : le filtre
      // « Livrées » de la page Missions restait vide.
      prisma.mission.findMany({
        where: completedMissionWhere,
        include: {
          client: { select: { firstname: true, lastname: true } },
          contract: { include: { jalons: { select: { status: true, montant: true, observedProgress: true, submittedAt: true, completeSubmittedAt: true, clientValidatedAt: true } } } },
        },
        orderBy: { updatedAt: "desc" },
        take: 50,
      }),
    ]);

  // ── Étapes de paiement de chaque mission (2026-11-26) ─────────────────────────────────────
  // Quatre étapes, dans l'ordre : « Livrée — en revue client » → « Validée » → « Versement en
  // cours » → « Versement effectué ». Règles :
  //   - l'avancement (même 100 %) ne fait entrer dans aucune étape : seule la SOUMISSION du
  //     livrable ouvre la revue, et seule la VALIDATION du client (`clientValidatedAt`) la clôt ;
  //   - « en cours » et « effectué » viennent EXCLUSIVEMENT des ordres de versement au
  //     prestataire et de leur confirmation par webhook PSP — jamais du seul statut de mission ;
  //   - un litige ouvert est un indicateur à part : il gèle la libération et masque l'étape ;
  //   - la retenue de garantie (contrats à jalons) a sa propre ligne et ne retient pas la mission
  //     en « versement en cours » ;
  //   - montants NETS : la plateforme ne prélève aucune commission sur un versement, le montant
  //     de l'ordre est ce que le prestataire reçoit.
  // Un état indéterminable (mission soldée sans aucun ordre de versement…) est journalisé comme
  // anomalie et signalé à l'écran, jamais rangé en silence dans un état plausible.
  const payoutMissionIds = [...inProgressMissions, ...completedMissions].map((m) => m.id);
  // Raisons de non-versement (2026-11-29, src/lib/payout-blockers.ts) : compte de versement,
  // séquestre, refus de l'opérateur, validation attendue, retenue à échéance…
  const blockersBy = await payoutBlockersFor(payoutMissionIds, "prestataire");
  const payoutOps = payoutMissionIds.length
    ? await prisma.pspEscrowOperation.findMany({
        where: {
          instructionType: { in: PROVIDER_PAYOUT_TYPES },
          status: { in: ["pending", "confirmed"] },
          contract: { missionId: { in: payoutMissionIds }, providerId: userId },
        },
        select: {
          amount: true,
          status: true,
          instructionType: true,
          instructionSentAt: true,
          pspConfirmedAt: true,
          contract: { select: { missionId: true } },
        },
      })
    : [];
  // Litiges des contrats listés (2026-11-26) : une soumission touchée par un litige n'a plus de
  // libération automatique (src/lib/tacit-acceptance.ts, disputedSinceSubmission) — l'écran ne
  // doit donc plus en annoncer l'échéance.
  const mediations = payoutMissionIds.length
    ? await prisma.mediation.findMany({
        where: { contract: { missionId: { in: payoutMissionIds }, providerId: userId } },
        select: { createdAt: true, contract: { select: { missionId: true } } },
      })
    : [];
  const lastDisputeBy = new Map<string, Date>();
  for (const md of mediations) {
    const id = md.contract.missionId;
    const prev = lastDisputeBy.get(id);
    if (!prev || md.createdAt > prev) lastDisputeBy.set(id, md.createdAt);
  }

  type Agg = { paid: number; pending: number; sentAt: Date | null; confirmedAt: Date | null };
  const emptyAgg = (): Agg => ({ paid: 0, pending: 0, sentAt: null, confirmedAt: null });
  const payoutBy = new Map<string, { release: Agg; retention: Agg }>();
  for (const op of payoutOps) {
    const id = op.contract?.missionId;
    if (!id) continue;
    const agg = payoutBy.get(id) ?? { release: emptyAgg(), retention: emptyAgg() };
    const b = op.instructionType === "retention_release" ? agg.retention : agg.release;
    if (op.status === "confirmed") {
      b.paid += op.amount;
      if (op.pspConfirmedAt && (!b.confirmedAt || op.pspConfirmedAt > b.confirmedAt)) b.confirmedAt = op.pspConfirmedAt;
    } else {
      b.pending += op.amount;
    }
    if (!b.sentAt || op.instructionSentAt > b.sentAt) b.sentAt = op.instructionSentAt;
    payoutBy.set(id, agg);
  }

  type PayoutMission = {
    id: string;
    status: string;
    submittedAt: Date | null;
    completeSubmittedAt: Date | null;
    clientValidatedAt: Date | null;
    observedProgress: number;
    contract: {
      acceptanceDeadlineDays: number;
      retentionRate: number;
      jalons: { status: string; montant: number; submittedAt: Date | null; completeSubmittedAt: Date | null; clientValidatedAt: Date | null }[];
    } | null;
  };
  type PayoutStep = "revue" | "validee" | "en_cours" | "effectue";
  const payoutOf = (m: PayoutMission) => {
    const agg = payoutBy.get(m.id) ?? { release: emptyAgg(), retention: emptyAgg() };
    const rel = agg.release;
    const jalons = m.contract?.jalons ?? [];
    const litige = m.status === "mediation_ouverte";

    let step: PayoutStep | null;
    let reviewSince: Date | null = null;
    // Point de départ du délai tacite : la soumission À 100 % (2026-12-02), pas toute soumission.
    let tacitSince: Date | null = null;
    if (jalons.length > 0) {
      const inReview = jalons.filter((j) => j.status === "livrable_soumis");
      // `valide` : validé (par le client, ou tacitement) en attente de versement.
      const validatedUnpaid = jalons.some((j) => (j.clientValidatedAt || j.status === "valide") && j.status !== "libere");
      const allPaid = jalons.every((j) => j.status === "libere");
      reviewSince = inReview.length ? new Date(Math.min(...inReview.map((j) => (j.submittedAt ?? new Date()).getTime()))) : null;
      const complete = inReview.map((j) => j.completeSubmittedAt).filter((d): d is Date => !!d);
      tacitSince = complete.length ? new Date(Math.min(...complete.map((d) => d.getTime()))) : null;
      step =
        rel.pending > 0 ? "en_cours"
        : inReview.length > 0 ? "revue"
        : validatedUnpaid ? "validee"
        : allPaid && rel.paid > 0 ? "effectue"
        : null;
    } else {
      // Validée : geste du client, statut soldé, ou ordre FINAL déjà émis (acceptation tacite ou
      // validation à 100 % — un palier progressif, lui, part sous 100 %).
      const validated =
        !!m.clientValidatedAt || ["validee", "cloturee"].includes(m.status) || (rel.pending > 0 && m.observedProgress >= 100);
      reviewSince = m.status === "livrable_soumis" ? m.submittedAt : null;
      tacitSince = m.status === "livrable_soumis" ? m.completeSubmittedAt : null;
      step =
        rel.pending > 0 && validated ? "en_cours"
        : validated && rel.paid > 0 && rel.pending === 0 ? "effectue"
        : validated ? "validee"
        : m.status === "livrable_soumis" ? "revue"
        // Financement progressif : un palier versé AVANT la validation finale reste un
        // versement en cours d'exécution, pas une étape de paiement.
        : null;
    }

    // Anomalie : mission soldée côté statut mais aucun ordre de versement ne l'atteste.
    const anomaly = !litige && ["validee", "cloturee"].includes(m.status) && rel.paid === 0 && rel.pending === 0;
    if (anomaly) {
      console.warn("[provider-summary] versement indéterminable : mission soldée sans ordre de versement", { missionId: m.id, status: m.status });
    }

    // Échéance de libération automatique (acceptation tacite) pendant la revue client.
    const days = m.contract?.acceptanceDeadlineDays ?? 0;
    const lastDispute = lastDisputeBy.get(m.id);
    const disputedReview = step === "revue" && !!reviewSince && !!lastDispute && lastDispute >= reviewSince;
    const autoReleaseAt =
      step === "revue" && days > 0 && tacitSince && !disputedReview ? new Date(tacitSince.getTime() + days * 86400000).toISOString() : null;

    // Retenue de garantie — ligne à part.
    const rate = m.contract?.retentionRate ?? 0;
    const retentionTotal = rate > 0 ? Math.round(jalons.reduce((sum, j) => sum + retentionAmount(j.montant, rate), 0)) : 0;
    const ret = agg.retention;
    const retention =
      retentionTotal > 0
        ? {
            rate,
            amount: retentionTotal,
            state: ret.paid >= retentionTotal - 1 ? ("versee" as const) : ret.pending > 0 ? ("en_cours" as const) : ("retenue" as const),
            // Date réelle quand elle existe (ordre émis / confirmé) ; sinon la libération suit la
            // clôture du dernier jalon — aucune date n'est fixée à l'avance.
            date: (ret.paid >= retentionTotal - 1 ? ret.confirmedAt : ret.pending > 0 ? ret.sentAt : null)?.toISOString() ?? null,
          }
        : null;

    return {
      step: litige ? null : step,
      litige,
      anomaly,
      paid: Math.round(rel.paid),
      pending: Math.round(rel.pending),
      autoReleaseAt: litige ? null : autoReleaseAt,
      // Revue touchée par un litige clos : libération selon l'issue du litige, pas de délai.
      disputedReview: !litige && disputedReview,
      retention,
    };
  };

  // "Activité récente" : flux reconstruit à partir des tables d'événements réels. Depuis le
  // 2026-09-09, la table Notification porte TOUS les types d'événements (elle alimente la
  // cloche du navbar) et non plus seulement le KYC ; ce flux-ci reste néanmoins bâti sur les
  // tables métier, pour garder son détail par mission. On le construit donc à partir de :  missions
  // signalées comme correspondant au profil (MissionNotification), candidatures acceptées,
  // et paiements confirmés (PspEscrowOperation). Chaque entrée reste un événement réel, pas
  // une donnée inventée — seule sa mise en forme en "flux d'activité" est reconstruite ici.
  const [matchedMissionRows, acceptedProposalRows, releaseRows] = await Promise.all([
    prisma.missionNotification.findMany({
      where: { userId },
      select: { id: true, type: true, message: true, createdAt: true, mission: { select: { titre: true } } },
      orderBy: { createdAt: "desc" },
      take: 6,
    }),
    prisma.missionProposal.findMany({
      where: { providerId: userId, status: "acceptee" },
      include: { mission: { select: { titre: true } } },
      orderBy: { createdAt: "desc" },
      take: 4,
    }),
    prisma.pspEscrowOperation.findMany({
      where: payoutWhere,
      include: { contract: { include: { mission: { select: { titre: true } } } } },
      orderBy: { pspConfirmedAt: "desc" },
      take: 4,
    }),
  ]);

  // Libellé + icône selon le type d'événement mission (MissionNotification.type) — les types
  // contrat/signature (contrat_genere, provider_signed, contract_locked, contract_expired)
  // portent leur message déjà formaté ; mission_match conserve le libellé historique
  // reconstruit depuis le titre de mission.
  const MISSION_NOTIF_META: Record<string, { icon: string; fallback: (titre: string) => string }> = {
    mission_match: { icon: "📋", fallback: (titre) => `Nouvelle mission correspondant à ton profil : ${titre}` },
    contract_generated: { icon: "📝", fallback: (titre) => `Contrat généré pour « ${titre} » — signez-le` },
    contract_locked: { icon: "🤝", fallback: (titre) => `Mission engagée — contrat signé pour « ${titre} »` },
    contract_expired: { icon: "⏳", fallback: (titre) => `Contrat annulé faute de contre-signature pour « ${titre} »` },
    deliverable_rejected: { icon: "↩️", fallback: (titre) => `Livrable rejeté pour « ${titre} » — resoumettez des preuves corrigées` },
    deliverable_validated: { icon: "✅", fallback: (titre) => `Livrable validé pour « ${titre} » — libération en cours` },
    proof_rejected: { icon: "❌", fallback: (titre) => `Une preuve a été rejetée pour « ${titre} » — fournissez une preuve corrigée` },
    progress_checkpoint: { icon: "📍", fallback: (titre) => `Point d'étape confirmé par le client pour « ${titre} »` },
  };

  const activityFeed = [
    ...notifications.map((n) => ({ id: n.id, message: n.message, time: n.createdAt, icon: n.type === "kyc_verifie" ? "✅" : "⚠️" })),
    ...matchedMissionRows.map((n) => {
      const meta = MISSION_NOTIF_META[n.type] ?? MISSION_NOTIF_META.mission_match;
      return { id: n.id, message: n.message ?? meta.fallback(n.mission.titre), time: n.createdAt, icon: meta.icon };
    }),
    ...acceptedProposalRows.map((p) => ({ id: p.id, message: `Candidature acceptée : ${p.mission.titre}`, time: p.createdAt, icon: "✅" })),
    ...releaseRows
      .filter((r) => r.pspConfirmedAt)
      .map((r) => ({
        id: r.id,
        message: `Paiement reçu : ${Math.round(r.amount).toLocaleString("fr-FR")} ${r.currency}${r.contract?.mission ? ` — ${r.contract.mission.titre}` : ""}`,
        time: r.pspConfirmedAt as Date,
        icon: "💰",
      })),
  ]
    .sort((a, b) => b.time.getTime() - a.time.getTime())
    .slice(0, 4);

  // ── Ce qui est engagé et pas encore reçu (2026-09-15) ─────────────────────────────────────
  // « Revenus totaux » ne dit que le passé. Un prestataire a surtout besoin de savoir ce qui lui
  // est DÛ : validé mais pas versé, en route vers son compte, retenu en garantie, gelé par un
  // litige. Ces montants existaient contrat par contrat ; ils sont ici agrégés, avec la même
  // règle de calcul que le panneau du séquestre (escrowBalancesFor), en un nombre constant de
  // requêtes quel que soit le nombre de missions.
  // TOUS les contrats du prestataire, sans filtre de statut. Exclure les missions « remboursées »
  // cachait des fonds encore engagés : un accord de médiation qui rembourse une part au client
  // passe la mission `remboursee` alors qu'une autre part peut rester gelée à son nom (constaté par
  // le test de workflow complet, 2026-09-15). Un contrat soldé ne pèse rien dans les totaux, et
  // `escrowBalancesFor` reste à nombre constant de requêtes.
  const openContracts = await prisma.prestationContract.findMany({
    where: { providerId: userId },
    select: { id: true },
  });
  const openIds = openContracts.map((c) => c.id);
  const [balances, inFlightAgg] = await Promise.all([
    escrowBalancesFor(openIds),
    prisma.payable.aggregate({
      where: { contractId: { in: openIds }, status: "instructed" },
      _sum: { amount: true },
    }),
  ]);
  const escrow = { owed: 0, awaitingFunding: 0, retained: 0, blocked: 0, inFlight: inFlightAgg._sum.amount ?? 0 };
  for (const b of balances.values()) {
    escrow.owed += b.owedToProvider;
    escrow.awaitingFunding += Math.max(0, b.releasable - b.owedToProvider);
    escrow.retained += b.retained;
    escrow.blocked += b.blocked;
  }

  const pendingProposals = proposals.filter((p) => p.status === "envoyee").length;
  const decidedProposals = proposals.filter((p) => p.status === "acceptee" || p.status === "refusee");
  const acceptedProposals = proposals.filter((p) => p.status === "acceptee").length;
  const successRate = decidedProposals.length > 0 ? Math.round((acceptedProposals / decidedProposals.length) * 100) : null;

  const newMissionsToday = openMissions.filter((m) => m.createdAt >= startOfToday).length;

  return NextResponse.json({
    user: {
      name: user.firstname || user.lastname || "Prestataire",
      initials: initials(user.firstname, user.lastname, "PR"),
      // Null si pas de photo : les vues retombent sur les initiales SANS lancer de requête
      // 404 inutile sur /api/users/[id]/avatar (elle cassait le rendu de la navbar + bas de
      // sidebar avec des erreurs console).
      avatarUrl: user.avatarPath ? `/api/users/${userId}/avatar` : null,
    },
    stats: {
      missionsCompleted: completedTotal,
      missionsCompletedThisMonth: completedThisMonth,
      revenueTotal: releases._sum.amount ?? 0,
      revenueThisMonth: releasesThisMonth._sum.amount ?? 0,
      pendingProposals,
      successRate,
    },
    escrow,
    newMissionsToday,
    recommended: openMissions.map((m) => ({
      id: m.id,
      titre: m.titre,
      domaine: m.domaine,
      budget: m.budget,
      currency: m.currency,
      budgetType: m.budgetType,
      delaiJours: m.delaiJours,
      client: clientPublicName(m.client),
      country: m.client?.country ?? null,
    })),
    inProgress: inProgressMissions.map((m) => {
      const jalons = m.contract?.jalons ?? [];
      // Pondéré par montant (règle 18.14, voir weightedJalonsProgress) — un jalon en cours de
      // validation partielle (observedProgress < 100, pas encore `libere`) pèse déjà dans
      // l'avancement, proportionnellement à son montant, plutôt que de compter pour 0 tant
      // qu'il n'est pas intégralement payé.
      // Sans jalon, une fois l'exécution lancée, l'avancement RÉEL constaté par le client
      // (2026-11-25) — l'approximation par statut affichait 90 % pour tout livrable soumis, qu'il
      // soit constaté à 14 % ou à 100 %. Avant le séquestre, le repli par statut reste parlant.
      const executing = ["fonds_sous_sequestre", "en_cours", "livrable_soumis", "mediation_ouverte"].includes(m.status);
      const progress =
        jalons.length > 0
          ? weightedJalonsProgress(jalons)
          : executing
            ? m.observedProgress
            : STATUS_PROGRESS[m.status] ?? 0;
      const echeance = new Date(m.createdAt);
      echeance.setDate(echeance.getDate() + m.delaiJours);
      return {
        id: m.id,
        titre: m.titre,
        client: clientPublicName(m.client),
        budget: m.budget,
        currency: m.currency,
        progress,
        echeance: echeance.toISOString(),
        status: m.status,
        // Sur un contrat à jalons, mission.status ne passe jamais à "livrable_soumis" — seul
        // jalon.status le fait, jalon par jalon (voir src/lib/psp-webhook.ts). Sans ce champ,
        // le prestataire ne voyait jamais "En révision" pour une mission à jalons dont l'un
        // d'eux attend réellement la vérification du client — cette carte restait bloquée
        // sur "En cours" (et `status` lui-même était absent de la réponse jusqu'ici, donc
        // aucune mission, jalons ou non, n'affichait jamais "En révision").
        hasPendingJalon: jalons.some((j) => j.status === "livrable_soumis"),
        payout: { ...payoutOf(m), blockers: blockersBy.get(m.id) ?? [] },
      };
    }),
    // Archivage (2026-11-29, src/lib/mission-archive.ts) : une mission définitivement clôturée et
    // payée part dans les Archives. Une anomalie de versement la garde ici, à vérifier.
    completed: completedMissions
      .map((m) => ({
      id: m.id,
      titre: m.titre,
      client: clientPublicName(m.client),
      budget: m.budget,
      currency: m.currency,
      progress: 100,
      status: m.status,
      completedAt: m.updatedAt.toISOString(),
      payout: { ...payoutOf(m), blockers: blockersBy.get(m.id) ?? [] },
    }))
      .filter((m) => !isArchived(m.status) || m.payout.anomaly),
    activity: activityFeed.map((a) => ({ id: a.id, message: a.message, icon: a.icon, createdAt: a.time.toISOString() })),
  });
}
