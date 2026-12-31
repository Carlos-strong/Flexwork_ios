// Garantie de signature et de financement après la sélection d'un candidat (2026-11-27).
//
// Avant : à l'échéance de 48 h, seule la signature du prestataire était effacée
// (src/lib/contract-expiry.ts) — la sélection restait, l'exclusivité aussi, et un client qui ne
// signait ou ne finançait pas bloquait le prestataire retenu indéfiniment.
//
// Désormais chaque état d'attente d'un engagement porte une ÉCHÉANCE STOCKÉE sur la mission,
// posée au moment où l'attente commence et jamais recalculée (changer une durée de
// configuration ne touche pas les missions en cours) :
//
//   contrat_genere ── signature du prestataire ──► firstSignatureDueAt   (défaut : prestataire)
//   contrat_genere ── contre-signature du client ─► counterSignatureDueAt (défaut : client)
//   contrat_signe  ── dépôt confirmé par le PSP ──► fundingDueAt          (défaut : client)
//
// L'ordre de signature est imposé côté serveur (le prestataire signe en premier, POST
// /api/signature/sign) : tant que personne n'a signé, la partie attendue est le prestataire.
//
// À l'échéance, la sélection est ANNULÉE (cancelEngagementForDefault) avec les mêmes effets
// qu'un désistement (src/lib/engagement-withdrawal.ts) : engagement `annulee`, candidature
// `annulee_definitive` (exclusivité levée), place libérée sur l'annonce. Le contrat est marqué
// annulé pour défaut, ses signatures et sa piste d'audit sont conservées. La partie défaillante
// est enregistrée (`defaultParty`, `defaultKind`) : c'est la base du compteur d'abandons du
// client ; l'autre partie ne subit rien et est notifiée.
import { prisma } from "@/lib/db";
import { notifyMissionUser } from "@/lib/mission-notify";
import { SignatureService } from "@/lib/signature";
import { emitContractRefund } from "@/lib/escrow";
import { PLACE_TAKING_ENGAGEMENT, placesRecherchees, reserveUntil } from "@/lib/mission-expiry";
import { PREFUNDING_FUNDING_HOURS_DEFAULT } from "@/lib/client-abandons-rules";

// ── Configuration ─────────────────────────────────────────────────────────────────────────
// Valeurs de départ à confirmer (consigne 2026-11-27). Lues à chaque appel : une variable
// d'environnement modifiée s'applique aux NOUVELLES échéances seulement.
function envNumber(name: string, fallback: number): number {
  const raw = process.env[name];
  const n = raw === undefined || raw === "" ? NaN : Number(raw);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function reminderHoursFromEnv(): number[] {
  const raw = process.env.ENGAGEMENT_REMINDER_HOURS;
  const parsed = (raw ?? "")
    .split(",")
    .map((v) => Number(v.trim()))
    .filter((n) => Number.isFinite(n) && n > 0);
  return (parsed.length > 0 ? parsed : [24, 6]).sort((a, b) => b - a);
}

export function deadlineConfig() {
  return {
    firstSignatureHours: envNumber("ENGAGEMENT_FIRST_SIGNATURE_HOURS", 48),
    counterSignatureHours: envNumber("ENGAGEMENT_COUNTER_SIGNATURE_HOURS", 48),
    fundingHours: envNumber("ENGAGEMENT_FUNDING_HOURS", 72),
    /** Client au palier 3 du compteur d'abandons : financement immédiat, délai réduit (étape 4). */
    prefundingHours: envNumber("ENGAGEMENT_PREFUNDING_HOURS", PREFUNDING_FUNDING_HOURS_DEFAULT),
    /** Dépôt initié sans résultat du PSP : l'annulation attend au plus ce délai après l'échéance. */
    pendingHoldGraceMinutes: envNumber("ENGAGEMENT_PENDING_HOLD_GRACE_MINUTES", 30),
    /** Fenêtre de réserve rouverte sur une annonce échue après une annulation pour défaut. */
    reserveAfterDefaultDays: envNumber("ENGAGEMENT_RESERVE_AFTER_DEFAULT_DAYS", 7),
    /** Délai laissé au prestataire pour accepter une relance proposée par le client. */
    relaunchAcceptHours: envNumber("ENGAGEMENT_RELAUNCH_ACCEPT_HOURS", 24),
    /** Rappels avant chaque échéance, en heures (du plus tôt au plus tard). */
    reminderHours: reminderHoursFromEnv(),
  };
}

const HOUR_MS = 60 * 60 * 1000;
const addHours = (from: Date, hours: number) => new Date(from.getTime() + hours * HOUR_MS);

export const firstSignatureDueFrom = (from: Date = new Date()) => addHours(from, deadlineConfig().firstSignatureHours);
export const counterSignatureDueFrom = (from: Date = new Date()) => addHours(from, deadlineConfig().counterSignatureHours);
export const fundingDueFrom = (from: Date = new Date()) => addHours(from, deadlineConfig().fundingHours);

/**
 * Échéance de financement d'un client donné (étape 4, palier 3 — option retenue le 2026-11-27) :
 * à partir de 3 abandons, le financement doit suivre immédiatement la signature — délai réduit à
 * `prefundingHours` au lieu de `fundingHours`. Un vrai dépôt avant publication supposerait un
 * séquestre sans contrat, que le PSP ne permet pas.
 */
export async function fundingDueForClient(clientId: string, from: Date = new Date()): Promise<Date> {
  const { clientAbandonStanding } = await import("@/lib/client-abandons");
  const standing = await clientAbandonStanding(clientId, from);
  const cfg = deadlineConfig();
  return addHours(from, standing.prefundingRequired ? Math.min(cfg.prefundingHours, cfg.fundingHours) : cfg.fundingHours);
}

export type DefaultKind = "premiere_signature" | "contre_signature" | "financement";
export type DefaultParty = "client" | "prestataire";

const KIND_LABEL: Record<DefaultKind, string> = {
  premiere_signature: "défaut de signature du prestataire",
  contre_signature: "défaut de contre-signature du client",
  financement: "défaut de financement",
};

/** Partie défaillante pour chaque échéance — règle pure. */
export function defaultingParty(kind: DefaultKind): DefaultParty {
  return kind === "premiere_signature" ? "prestataire" : "client";
}

type DeadlineMission = {
  status: string;
  firstSignatureDueAt: Date | null;
  counterSignatureDueAt: Date | null;
  fundingDueAt: Date | null;
  contract: { providerSignedAt: Date | null; clientSignedAt: Date | null } | null;
};

/** Échéance en cours d'une mission, ou null si aucune attente n'est en jeu. Règle pure. */
export function pendingDeadline(m: DeadlineMission): { kind: DefaultKind; dueAt: Date | null } | null {
  if (!m.contract) return null;
  if (m.status === "contrat_genere") {
    if (!m.contract.providerSignedAt) return { kind: "premiere_signature", dueAt: m.firstSignatureDueAt };
    if (!m.contract.clientSignedAt) return { kind: "contre_signature", dueAt: m.counterSignatureDueAt };
    return null;
  }
  if (m.status === "contrat_signe") return { kind: "financement", dueAt: m.fundingDueAt };
  return null;
}

// ── Annulation pour défaut ────────────────────────────────────────────────────────────────

/**
 * Annule l'engagement `missionId` pour défaut à l'échéance `kind`. Revérifie l'état SOUS
 * VERROU : une signature ou un dépôt confirmé arrivé entre-temps l'emporte, rien n'est annulé.
 * Idempotent (un second appel ne trouve plus l'état attendu).
 */
export async function cancelEngagementForDefault(
  missionId: string,
  kind: DefaultKind,
  now: Date = new Date(),
): Promise<boolean> {
  const party = defaultingParty(kind);
  const outcome = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Mission" WHERE id = ${missionId} FOR UPDATE`;
    const m = await tx.mission.findUnique({
      where: { id: missionId },
      select: {
        id: true,
        titre: true,
        status: true,
        clientId: true,
        parentMissionId: true,
        firstSignatureDueAt: true,
        counterSignatureDueAt: true,
        fundingDueAt: true,
        contract: { select: { id: true, providerId: true, providerSignedAt: true, clientSignedAt: true } },
        proposals: { where: { status: { in: ["acceptee", "devis_valide"] } }, select: { id: true, providerId: true }, take: 1 },
      },
    });
    if (!m || !m.contract) return null;
    const pending = pendingDeadline(m);
    if (!pending || pending.kind !== kind) return null; // l'état a changé : signé ou financé entre-temps
    // Indisponibilité AVÉRÉE du PSP (étape 4) : un dépôt a été tenté mais sa transmission a échoué
    // côté plateforme/PSP. L'annulation a lieu, sans abandon compté au client. Un paiement refusé
    // (`failed`, solde insuffisant…) n'en est pas une : il peut venir du client.
    const pspIncident =
      kind === "financement" &&
      (await tx.pspEscrowOperation.count({
        where: {
          contractId: m.contract.id,
          instructionType: "hold",
          status: { not: "confirmed" },
          OR: [{ dispatchStatus: "echec_envoi" }, { lastDispatchError: { not: null } }],
        },
      })) > 0;
    await tx.mission.update({
      where: { id: m.id },
      data: {
        status: "annulee",
        annuleeAt: now,
        annulationMotif: `Annulation automatique — ${KIND_LABEL[kind]} dans le délai imparti.`,
        annuleePar: "systeme",
        defaultParty: party,
        defaultKind: kind,
        defaultPspIncident: pspIncident,
      },
    });
    const retained = m.proposals[0] ?? null;
    if (retained) {
      await tx.missionProposal.update({ where: { id: retained.id }, data: { status: "annulee_definitive" } });
    }
    await tx.prestationContract.update({
      where: { id: m.contract.id },
      data: {
        cancelledAt: now,
        cancellationReason: kind === "financement" ? "defaut_financement" : "defaut_signature",
      },
    });
    return { mission: m, providerId: retained?.providerId ?? m.contract.providerId, pspIncident };
  });
  if (!outcome) return false;
  const { mission, providerId, pspIncident } = outcome;
  // Abandon compté au client (étape 4) : son défaut, après la signature du prestataire, hors incident PSP.
  const abandonCounted = party === "client" && !pspIncident;

  // Piste d'audit du contrat : conservée et prolongée (signatures comprises).
  await SignatureService.addAuditEntry(
    mission.contract!.id,
    kind === "financement" ? "CONTRACT_CANCELLED_FUNDING_DEFAULT" : "CONTRACT_CANCELLED_SIGNATURE_DEFAULT",
    `Contrat annulé — ${KIND_LABEL[kind]} avant l'échéance. Sélection annulée automatiquement.`,
  );

  const reserveHint = mission.parentMissionId ? await reopenAnnonceAfterDefault(mission.parentMissionId, now) : "";
  const providerFault = party === "prestataire";
  const notes = await Promise.allSettled([
    notifyMissionUser({
      missionId: mission.id,
      userId: providerId,
      type: "engagement_annule_defaut",
      message: providerFault
        ? `« ${mission.titre} » : vous n'avez pas signé le contrat dans le délai. La sélection est annulée.`
        : `« ${mission.titre} » : le client n'a pas ${kind === "financement" ? "déposé les fonds" : "contre-signé le contrat"} dans le délai. La sélection est annulée, sans pénalité pour vous ; vous êtes libre de candidater ailleurs.`,
      email: {
        subject: `Sélection annulée — ${mission.titre}`,
        text: providerFault
          ? `Vous n'avez pas signé le contrat de « ${mission.titre} » dans le délai imparti : la sélection est annulée.`
          : `Le client n'a pas ${kind === "financement" ? "déposé les fonds sous séquestre" : "contre-signé le contrat"} de « ${mission.titre} » dans le délai imparti. La sélection est annulée sans aucune pénalité pour vous, et vous êtes libre de candidater à d'autres missions.`,
      },
    }),
    notifyMissionUser({
      missionId: mission.parentMissionId ?? mission.id,
      userId: mission.clientId,
      type: "engagement_annule_defaut",
      message: providerFault
        ? `« ${mission.titre} » : le prestataire retenu n'a pas signé dans le délai. La sélection est annulée, sans pénalité pour vous.${reserveHint}`
        : `« ${mission.titre} » : ${kind === "financement" ? "les fonds n'ont pas été déposés" : "le contrat n'a pas été contre-signé"} dans le délai. La sélection est annulée${abandonCounted ? " et cet abandon est enregistré" : " ; l'incident du prestataire de paiement étant établi, aucun abandon n'est compté"}.${reserveHint}`,
      email: {
        subject: `Sélection annulée — ${mission.titre}`,
        text: providerFault
          ? `Le prestataire retenu pour « ${mission.titre} » n'a pas signé le contrat dans le délai imparti. La sélection est annulée, sans pénalité pour vous.${reserveHint}`
          : `${kind === "financement" ? "Les fonds de" : "Le contrat de"} « ${mission.titre} » ${kind === "financement" ? "n'ont pas été déposés sous séquestre" : "n'a pas été contre-signé"} dans le délai imparti. La sélection est annulée${abandonCounted ? " et cet abandon est enregistré sur votre compte" : " ; un incident du prestataire de paiement ayant été constaté, aucun abandon n'est compté"}.${reserveHint}`,
      },
    }),
  ]);
  for (const n of notes) if (n.status === "rejected") console.error("[engagement-deadlines] notification :", n.reason);

  // Avertissement au client avec sa situation (étape 4, palier 1 et suivants).
  if (abandonCounted) {
    try {
      const { clientAbandonStanding, abandonWarningText } = await import("@/lib/client-abandons");
      const standing = await clientAbandonStanding(mission.clientId, now);
      const text = abandonWarningText(standing, deadlineConfig().prefundingHours);
      await notifyMissionUser({
        missionId: mission.parentMissionId ?? mission.id,
        userId: mission.clientId,
        type: "abandon_avertissement",
        message: text,
        email: { subject: `Abandon enregistré — ${mission.titre}`, text },
      });
    } catch (err) {
      console.error("[engagement-deadlines] avertissement d'abandon :", err);
    }
  }
  return true;
}

/**
 * Sort de l'annonce après l'annulation d'un de ses engagements (consigne 2.4) :
 *   - annonce encore ouverte : la place libérée la rend de nouveau disponible, rien d'autre ;
 *   - annonce échue : la réserve est rouverte `reserveAfterDefaultDays` jours, et si plus aucun
 *     engagement ne tient de place, l'annonce passe à `expiree_sans_attribution`.
 * Retourne la phrase à ajouter à la notification du client.
 */
export async function reopenAnnonceAfterDefault(annonceId: string, now: Date = new Date()): Promise<string> {
  let annonce = await prisma.mission.findUnique({
    where: { id: annonceId },
    select: { id: true, status: true, dateExpiration: true, maxCandidatures: true, reserveOpenUntil: true },
  });
  if (!annonce) return "";
  const expired = !!annonce.dateExpiration && annonce.dateExpiration.getTime() <= now.getTime();
  if (annonce.status === "publiee" && !expired) {
    return " Votre annonce est toujours ouverte : vous pouvez retenir un autre candidat.";
  }
  if (annonce.status === "publiee" && expired) {
    // La clôture n'est pas encore passée : on l'applique d'abord (refus des candidatures non
    // retenues, levée de leur exclusivité), comme le ferait la tâche planifiée.
    const { closeExpiredAnnonces } = await import("@/lib/scheduled-tasks");
    await closeExpiredAnnonces(now);
    annonce = await prisma.mission.findUnique({
      where: { id: annonceId },
      select: { id: true, status: true, dateExpiration: true, maxCandidatures: true, reserveOpenUntil: true },
    });
    if (!annonce) return "";
  }
  if (annonce.status !== "annonce_close" && annonce.status !== "expiree_sans_attribution") return "";

  const reserveEnd = new Date(now.getTime() + deadlineConfig().reserveAfterDefaultDays * 24 * HOUR_MS);
  const active = await prisma.mission.count({ where: { parentMissionId: annonce.id, ...PLACE_TAKING_ENGAGEMENT } });
  const unassigned = active === 0;
  const reopened = await prisma.mission.update({
    where: { id: annonce.id },
    data: {
      reserveOpenUntil: annonce.reserveOpenUntil && annonce.reserveOpenUntil > reserveEnd ? annonce.reserveOpenUntil : reserveEnd,
      ...(unassigned ? { status: "expiree_sans_attribution" } : {}),
    },
  });
  const until = (reserveUntil(reopened) ?? reserveEnd).toLocaleDateString("fr-FR", { day: "numeric", month: "long" });
  const reserve = await prisma.missionProposal.count({ where: { missionId: annonce.id, status: "preselectionnee" } });
  const free = placesRecherchees(annonce) - active;
  if (free <= 0) return "";
  return reserve > 0
    ? ` La date limite de l'annonce est passée : jusqu'au ${until}, vous pouvez repêcher un candidat dans vos favoris, ou republier l'annonce.`
    : ` La date limite de l'annonce est passée et votre réserve est vide : vous pouvez republier l'annonce.`;
}

/** Mission remboursée (accord de médiation…) : dit au client que la place est libre, et qui peut la prendre. */
export async function notifyPlaceFreed(engagementId: string, now: Date = new Date()): Promise<void> {
  try {
    const e = await prisma.mission.findUnique({ where: { id: engagementId }, select: { titre: true, clientId: true, parentMissionId: true } });
    if (!e?.parentMissionId) return;
    const hint = await reopenAnnonceAfterDefault(e.parentMissionId, now);
    if (!hint) return;
    const text = `La mission « ${e.titre} » est remboursée : la place est de nouveau libre.${hint}`;
    await notifyMissionUser({ missionId: e.parentMissionId, userId: e.clientId, type: "place_liberee", message: text, email: { subject: `Place libérée — ${e.titre}`, text } });
  } catch (err) {
    console.error(`[engagement-deadlines] place libérée, engagement ${engagementId} :`, err);
  }
}

// ── Traitement planifié des échéances ─────────────────────────────────────────────────────

/**
 * Parcourt les engagements en attente (signature ou financement) et annule ceux dont
 * l'échéance est dépassée. Une échéance absente (mission antérieure à la règle) est posée à
 * partir de maintenant, jamais rétroactivement : on ne sanctionne pas un délai jamais annoncé.
 * Exécuté toutes les 10 minutes (worker `contract-expirations`, ou cron système).
 */
export async function processEngagementDeadlines(now: Date = new Date()): Promise<{
  cancelled: number;
  suspended: number;
  initialized: number;
}> {
  const waiting = await prisma.mission.findMany({
    where: { status: { in: ["contrat_genere", "contrat_signe"] }, contract: { isNot: null } },
    select: {
      id: true,
      clientId: true,
      status: true,
      firstSignatureDueAt: true,
      counterSignatureDueAt: true,
      fundingDueAt: true,
      contract: { select: { id: true, providerSignedAt: true, clientSignedAt: true } },
    },
  });
  let cancelled = 0;
  let suspended = 0;
  let initialized = 0;
  const grace = deadlineConfig().pendingHoldGraceMinutes * 60 * 1000;
  for (const m of waiting) {
    const pending = pendingDeadline(m);
    if (!pending) continue;
    if (!pending.dueAt) {
      const field =
        pending.kind === "premiere_signature" ? "firstSignatureDueAt" : pending.kind === "contre_signature" ? "counterSignatureDueAt" : "fundingDueAt";
      const dueAt =
        pending.kind === "premiere_signature"
          ? firstSignatureDueFrom(now)
          : pending.kind === "contre_signature"
            ? counterSignatureDueFrom(now)
            : await fundingDueForClient(m.clientId, now);
      await prisma.mission.update({ where: { id: m.id }, data: { [field]: dueAt } });
      initialized++;
      continue;
    }
    if (pending.dueAt.getTime() > now.getTime()) continue;
    // Dépôt initié sans résultat du PSP (consigne 2.5) : on attend ce résultat, au plus
    // `pendingHoldGraceMinutes` après l'échéance.
    if (pending.kind === "financement" && now.getTime() < pending.dueAt.getTime() + grace) {
      const inFlight = await prisma.pspEscrowOperation.count({
        where: { contractId: m.contract!.id, instructionType: "hold", status: "pending" },
      });
      if (inFlight > 0) {
        suspended++;
        continue;
      }
    }
    if (await cancelEngagementForDefault(m.id, pending.kind, now)) cancelled++;
  }
  return { cancelled, suspended, initialized };
}

/**
 * Échéance dépassée au moment d'une action (signature, dépôt) : l'action est refusée et
 * l'annulation appliquée sans attendre le prochain passage planifié. Retourne le type de défaut
 * si l'engagement est (désormais) annulé pour cette raison, sinon null.
 */
export async function enforceDeadlineNow(missionId: string, now: Date = new Date()): Promise<DefaultKind | null> {
  const m = await prisma.mission.findUnique({
    where: { id: missionId },
    select: {
      status: true,
      firstSignatureDueAt: true,
      counterSignatureDueAt: true,
      fundingDueAt: true,
      contract: { select: { providerSignedAt: true, clientSignedAt: true } },
    },
  });
  if (!m) return null;
  const pending = pendingDeadline(m);
  if (!pending?.dueAt || pending.dueAt.getTime() > now.getTime()) return null;
  await cancelEngagementForDefault(missionId, pending.kind, now);
  return pending.kind;
}

export const DEADLINE_EXPIRED_MESSAGE: Record<DefaultKind, string> = {
  premiere_signature: "Le délai de signature est dépassé : la sélection a été annulée.",
  contre_signature: "Le délai de contre-signature est dépassé : la sélection a été annulée.",
  financement: "Le délai de financement est dépassé : la sélection a été annulée.",
};

// ── Dépôt confirmé après l'annulation (consigne 2.5) ──────────────────────────────────────

/**
 * Le PSP confirme un dépôt sur un engagement déjà annulé : les fonds sont rendus
 * intégralement au client, la mission n'est PAS réactivée. Le client peut proposer une
 * relance (proposeRelaunch). Appelé par le webhook (src/lib/psp-webhook.ts).
 */
export async function refundLateHold(contractId: string): Promise<void> {
  const contract = await prisma.prestationContract.findUnique({
    where: { id: contractId },
    select: { clientId: true, missionId: true, mission: { select: { titre: true, currency: true } } },
  });
  if (!contract) return;
  const refund = await emitContractRefund({ contractId, currency: contract.mission.currency });
  await notifyMissionUser({
    missionId: contract.missionId,
    userId: contract.clientId,
    type: "depot_tardif_rembourse",
    message: `« ${contract.mission.titre} » : votre dépôt est arrivé après l'annulation de la sélection. Il vous est remboursé intégralement${refund ? ` (${Math.round(refund.amount).toLocaleString("fr-FR")} ${refund.currency})` : ""}. Vous pouvez proposer une relance au prestataire.`,
    email: {
      subject: `Dépôt remboursé — ${contract.mission.titre}`,
      text: `Votre dépôt pour « ${contract.mission.titre} » a été confirmé après l'annulation de la sélection pour défaut de financement. Il vous est remboursé intégralement. Si vous souhaitez toujours travailler avec ce prestataire, vous pouvez lui proposer une relance depuis la page de la mission : il aura ${deadlineConfig().relaunchAcceptHours} heures pour l'accepter.`,
    },
  }).catch((err) => console.error("[engagement-deadlines] notification dépôt tardif :", err));
}

// ── Relance après annulation pour défaut de financement ───────────────────────────────────

export type RelaunchError =
  | "not_found"
  | "not_relaunchable"
  | "relaunch_not_proposed"
  | "relaunch_expired"
  | "places_full"
  | "active_negotiation_exists";

/** Le client propose une relance au prestataire de l'engagement annulé pour défaut de financement. */
export async function proposeRelaunch(missionId: string, clientId: string, now: Date = new Date()) {
  const m = await prisma.mission.findUnique({
    where: { id: missionId },
    select: { id: true, titre: true, clientId: true, status: true, defaultKind: true, contract: { select: { providerId: true } } },
  });
  if (!m || m.clientId !== clientId) return { ok: false as const, error: "not_found" as RelaunchError };
  if (m.status !== "annulee" || m.defaultKind !== "financement" || !m.contract) {
    return { ok: false as const, error: "not_relaunchable" as RelaunchError };
  }
  const expiresAt = addHours(now, deadlineConfig().relaunchAcceptHours);
  await prisma.mission.update({ where: { id: m.id }, data: { relaunchProposedAt: now, relaunchExpiresAt: expiresAt } });
  await notifyMissionUser({
    missionId: m.id,
    userId: m.contract.providerId,
    type: "relance_proposee",
    message: `« ${m.titre} » : le client propose de relancer la mission. Vous avez ${deadlineConfig().relaunchAcceptHours} heures pour accepter.`,
    email: {
      subject: `Relance proposée — ${m.titre}`,
      text: `Le client de « ${m.titre} » propose de relancer la mission annulée pour défaut de financement. Vous avez ${deadlineConfig().relaunchAcceptHours} heures pour accepter depuis la page de la mission ; sans réponse, rien ne change.`,
    },
  }).catch((err) => console.error("[engagement-deadlines] notification relance :", err));
  return { ok: true as const, expiresAt };
}

/**
 * Le prestataire accepte la relance : l'engagement revient à `contrat_signe` (le contrat signé
 * des deux parties est réactivé, la trace de l'annulation reste dans la piste d'audit), avec une
 * NOUVELLE échéance de financement. Refusé si la place a été prise entre-temps ou si le
 * prestataire est déjà engagé dans une autre négociation.
 */
export async function acceptRelaunch(missionId: string, providerId: string, now: Date = new Date()) {
  const fail = (error: RelaunchError) => ({ ok: false as const, error });
  const result = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Mission" WHERE id = ${missionId} FOR UPDATE`;
    const m = await tx.mission.findUnique({
      where: { id: missionId },
      select: {
        id: true,
        titre: true,
        clientId: true,
        status: true,
        budgetType: true,
        defaultKind: true,
        relaunchProposedAt: true,
        relaunchExpiresAt: true,
        parentMissionId: true,
        parentMission: { select: { id: true, maxCandidatures: true } },
        contract: { select: { id: true, providerId: true } },
        proposals: { where: { status: "annulee_definitive", providerId }, select: { id: true }, take: 1 },
      },
    });
    if (!m || !m.contract || m.contract.providerId !== providerId) return fail("not_found");
    if (m.status !== "annulee" || m.defaultKind !== "financement") return fail("not_relaunchable");
    if (!m.relaunchProposedAt || !m.relaunchExpiresAt) return fail("relaunch_not_proposed");
    if (m.relaunchExpiresAt.getTime() <= now.getTime()) return fail("relaunch_expired");
    if (m.parentMission) {
      const taken = await tx.mission.count({ where: { parentMissionId: m.parentMission.id, ...PLACE_TAKING_ENGAGEMENT } });
      if (taken >= placesRecherchees(m.parentMission)) return fail("places_full");
    }
    const { ACTIVE_NEGOCIATION_STATUSES, EXCLUSIVITY_RELEASING_MISSION_STATUSES } = await import("@/lib/devis");
    const busy = await tx.missionProposal.count({
      where: {
        providerId,
        status: { in: [...ACTIVE_NEGOCIATION_STATUSES] },
        missionId: { not: m.id },
        mission: { status: { notIn: [...EXCLUSIVITY_RELEASING_MISSION_STATUSES, "annulee"] } },
      },
    });
    if (busy > 0) return fail("active_negotiation_exists");

    await tx.mission.update({
      where: { id: m.id },
      data: {
        status: "contrat_signe",
        fundingDueAt: await fundingDueForClient(m.clientId, now),
        annuleeAt: null,
        annulationMotif: null,
        annuleePar: null,
        defaultParty: null,
        defaultKind: null,
        relaunchProposedAt: null,
        relaunchExpiresAt: null,
      },
    });
    if (m.proposals[0]) {
      await tx.missionProposal.update({
        where: { id: m.proposals[0].id },
        data: { status: m.budgetType === "QUOTE" ? "devis_valide" : "acceptee" },
      });
    }
    await tx.prestationContract.update({ where: { id: m.contract.id }, data: { cancelledAt: null, cancellationReason: null } });
    return { ok: true as const, mission: m };
  });
  if (!result.ok) return result;
  const m = result.mission;
  await SignatureService.addAuditEntry(m.contract!.id, "CONTRACT_RELAUNCHED", "Contrat réactivé — relance proposée par le client et acceptée par le prestataire.");
  await notifyMissionUser({
    missionId: m.id,
    userId: m.clientId,
    type: "relance_acceptee",
    message: `« ${m.titre} » : le prestataire accepte la relance. Déposez les fonds sous séquestre avant l'échéance pour démarrer.`,
    email: {
      subject: `Relance acceptée — ${m.titre}`,
      text: `Le prestataire de « ${m.titre} » accepte la relance. Déposez les fonds sous séquestre depuis la page de la mission avant la nouvelle échéance (${deadlineConfig().fundingHours} heures).`,
    },
  }).catch((err) => console.error("[engagement-deadlines] notification relance acceptée :", err));
  return { ok: true as const };
}

// ── Rappels avant échéance (étape 3) ──────────────────────────────────────────────────────
// À la partie attendue, `reminderHours` (24 h puis 6 h par défaut) avant l'échéance, par
// notification et e-mail. Évolution prévue : SMS / WhatsApp, quand un fournisseur réel sera
// branché — aucun envoi n'est simulé ici. Aucun rappel si l'état a changé : l'échéance en cours
// est relue à chaque passage (une fois signé ou financé, il n'y a plus rien à rappeler).

/** Partie à qui s'adresse le rappel d'une échéance. */
export const reminderRecipient = (kind: DefaultKind): DefaultParty => defaultingParty(kind);

export const reminderKey = (kind: DefaultKind, hours: number, dueAt: Date) => `${kind}:${hours}:${dueAt.toISOString()}`;

/**
 * Rappels dus à `now` pour une échéance : le seuil franchi le plus proche de l'échéance, s'il
 * n'a pas déjà été envoyé. Les seuils plus lointains franchis en même temps (premier passage
 * tardif) sont marqués sans envoi — un seul rappel, le plus urgent. Règle pure.
 */
export function dueReminder(
  kind: DefaultKind,
  dueAt: Date,
  sent: readonly string[],
  now: Date,
  hours: readonly number[] = deadlineConfig().reminderHours,
): { send: number | null; mark: string[] } {
  const remaining = dueAt.getTime() - now.getTime();
  if (remaining <= 0) return { send: null, mark: [] };
  const crossed = hours.filter((h) => remaining <= h * HOUR_MS);
  if (crossed.length === 0) return { send: null, mark: [] };
  const fresh = crossed.filter((h) => !sent.includes(reminderKey(kind, h, dueAt)));
  if (fresh.length === 0) return { send: null, mark: [] };
  const mostUrgent = Math.min(...crossed);
  const send = fresh.includes(mostUrgent) ? mostUrgent : null;
  return { send, mark: fresh.map((h) => reminderKey(kind, h, dueAt)) };
}

function reminderText(kind: DefaultKind, titre: string, dueAt: Date, now: Date) {
  const when = dueAt.toLocaleString("fr-FR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Porto-Novo" });
  // Temps RÉELLEMENT restant, pas le seuil franchi : une échéance courte (financement immédiat,
  // 2 h) franchit les deux seuils dès le départ.
  const hoursLeft = Math.max(1, Math.round((dueAt.getTime() - now.getTime()) / HOUR_MS));
  const left = `${hoursLeft} heure${hoursLeft > 1 ? "s" : ""}`;
  switch (kind) {
    case "premiere_signature":
      return {
        message: `Rappel — il vous reste ${left} pour signer le contrat de « ${titre} » (échéance : ${when}). Sans signature, la sélection sera annulée.`,
        subject: `Plus que ${left} pour signer — ${titre}`,
        text: `Le contrat de la mission « ${titre} » attend votre signature. Échéance : ${when}. Passé ce délai, la sélection est annulée automatiquement.`,
      };
    case "contre_signature":
      return {
        message: `Rappel — il vous reste ${left} pour contre-signer le contrat de « ${titre} » (échéance : ${when}). Sans contre-signature, la sélection sera annulée et un abandon enregistré.`,
        subject: `Plus que ${left} pour contre-signer — ${titre}`,
        text: `Le prestataire a signé le contrat de la mission « ${titre} ». Contre-signez avant le ${when}. Passé ce délai, la sélection est annulée et un abandon est enregistré sur votre compte.`,
      };
    case "financement":
      return {
        message: `Rappel — il vous reste ${left} pour déposer les fonds de « ${titre} » sous séquestre (échéance : ${when}). Sans dépôt, la sélection sera annulée et un abandon enregistré.`,
        subject: `Plus que ${left} pour financer — ${titre}`,
        text: `Le contrat de la mission « ${titre} » est signé. Déposez les fonds sous séquestre avant le ${when} depuis la page de la mission. Un paiement échoué peut être relancé pendant ce délai. Passé l'échéance, la sélection est annulée et un abandon est enregistré sur votre compte.`,
      };
  }
}

/** Envoie les rappels dus. Exécuté avec le traitement des échéances (toutes les 10 minutes). */
export async function sendDeadlineReminders(now: Date = new Date()): Promise<{ sent: number }> {
  const waiting = await prisma.mission.findMany({
    where: { status: { in: ["contrat_genere", "contrat_signe"] }, contract: { isNot: null } },
    select: {
      id: true,
      titre: true,
      status: true,
      clientId: true,
      firstSignatureDueAt: true,
      counterSignatureDueAt: true,
      fundingDueAt: true,
      deadlineReminders: true,
      contract: { select: { providerId: true, providerSignedAt: true, clientSignedAt: true } },
    },
  });
  let sent = 0;
  for (const m of waiting) {
    const pending = pendingDeadline(m);
    if (!pending?.dueAt) continue;
    const { send, mark } = dueReminder(pending.kind, pending.dueAt, m.deadlineReminders, now);
    if (mark.length === 0) continue;
    // Marquer AVANT d'envoyer, sous condition : deux passages concurrents n'envoient pas deux fois.
    const claimed = await prisma.mission.updateMany({
      where: { id: m.id, NOT: { deadlineReminders: { hasSome: mark } } },
      data: { deadlineReminders: { push: mark } },
    });
    if (claimed.count === 0 || send === null) continue;
    const userId = reminderRecipient(pending.kind) === "client" ? m.clientId : m.contract!.providerId;
    const t = reminderText(pending.kind, m.titre, pending.dueAt, now);
    await notifyMissionUser({
      missionId: m.id,
      userId,
      type: `rappel_${pending.kind}`,
      message: t.message,
      email: { subject: t.subject, text: t.text },
    }).catch((err) => console.error("[engagement-deadlines] rappel :", err));
    sent++;
  }
  return { sent };
}
