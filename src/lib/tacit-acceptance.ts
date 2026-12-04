import { closeMission } from "@/lib/mission-closure";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { utcTimestamp } from "@/lib/sql-time";
import { contractPrice, emitScopedRelease, releasedAmounts } from "@/lib/escrow";
import {
  MONTANT_EPSILON,
  releasableBeforeRetention,
  remainingReleasableAmount,
} from "@/lib/jalons";
import { closeJalonFullyReleased } from "@/lib/psp-webhook";
import { notifyMissionParties } from "@/lib/mission-notify";
import { escrowScope, type DeliverableScope } from "@/lib/deliverable-scope";
import { assertProofsValidated } from "@/lib/proof-appreciation";
import { canClientFinalize } from "@/lib/validation-mode";
import { isTacitlyAccepted } from "@/lib/tacit-acceptance-rules";
import { isProviderPayable } from "@/lib/mobile-money";

// ── Versement à la FIN de la mission (2026-11-25) ──────────────────────────────────────────
// Second fait générateur, servi par le même balayage : une portée TERMINÉE — constatée à 100 %
// par le client, chaque preuve validée, transmise par le responsable en mode OPR — est libérée
// au prestataire depuis le séquestre SANS attendre le délai contractuel. Le point d'étape à
// 100 % le fait déjà dans la foulée (src/lib/deliverable-actions.ts, handleCheckpoint) ; ce
// balayage rattrape ce qui n'a pas pu partir à ce moment-là (séquestre rechargé depuis, compte
// de versement vérifié depuis, portée passée à 100 % avant cette règle…). Même exclusion que
// l'acceptation tacite : AUCUN versement tant qu'un litige (médiation) est pendant.
export type ReleaseTrigger = "tacit" | "completed";

/** La portée est-elle terminée au sens du versement automatique ? */
export async function isCompletedForRelease(scope: DeliverableScope, submittedAt: Date | null = null): Promise<boolean> {
  if (scope.observedProgress < 100) return false;
  if (!canClientFinalize(scope.validationMode, scope.verifiedAt)) return false;
  // Validation EXPLICITE du client exigée (2026-11-26) : un point d'étape à 100 % enregistré par
  // le CLIENT lui-même (« Enregistrer et terminer la mission »), après la soumission en revue.
  // Un simple constat à 100 % (observe-progress) n'est pas une validation ; le taux DÉCLARÉ par
  // le prestataire n'entre jamais en compte. Vaut en « Moi-même » comme en OPR, où les 100 % du
  // responsable attendent toujours la confirmation du client.
  const confirmed = await prisma.progressCheckpoint.count({
    where: {
      missionId: scope.missionId,
      jalonId: scope.jalonId,
      progress: { gte: 100 },
      validatedById: scope.clientId,
      ...(submittedAt ? { createdAt: { gte: submittedAt } } : {}),
    },
  });
  if (confirmed === 0) return false;
  return (await assertProofsValidated({ missionId: scope.missionId, jalonId: scope.jalonId })) === null;
}

/**
 * Litige survenu pendant la revue de CETTE soumission (2026-11-26) : médiation ouverte après
 * `submittedAt`, qu'elle soit encore en cours ou close. Aucune libération automatique ne peut
 * alors partir — ni par le délai tacite, ni par la fin de mission : les fonds ne bougent plus
 * que sur ce que l'issue du litige ordonne (versement, remboursement, maintien bloqué). Sans
 * cette règle, la mission retrouvait à la clôture du litige son statut d'avant (« livrable
 * soumis ») avec l'ANCIENNE date de soumission : délai déjà écoulé, le balayage suivant versait
 * tout — y compris après un désaccord, qui dégèle l'intégralité du séquestre. Une NOUVELLE
 * soumission du prestataire (submittedAt postérieur au litige) relance un délai complet.
 */
export async function disputedSinceSubmission(contractId: string, submittedAt: Date | null): Promise<boolean> {
  const count = await prisma.mediation.count({
    where: { contractId, ...(submittedAt ? { createdAt: { gte: submittedAt } } : {}) },
  });
  return count > 0;
}

// Acceptation tacite du livrable (2026-09-14) — application de la clause que le contrat fait
// signer aux deux parties :
//
//   « 3. À défaut de contestation dans ce délai, le jalon est réputé accepté et son paiement
//      est déclenché automatiquement (acceptation tacite) »   (src/lib/contract-clauses.ts)
//
// ── Pourquoi ce fichier existe ─────────────────────────────────────────────────────────────
// `PrestationContract.acceptanceDeadlineDays` (7 par défaut) était stocké, affiché dans le
// contrat, repris dans les CGU et sur la page « Comment ça marche », et appliqué NULLE PART.
// `src/lib/checkin-tool.ts` alignait même son délai de contestation « sur le délai
// d'acceptation tacite » — sur une règle qui n'existait pas. Un contrat qui promet un
// automatisme que le code n'exécute pas n'est pas un détail d'implémentation : c'est une clause
// opposable que la plateforme ne tient pas, au détriment du prestataire, qui reste suspendu au
// bon vouloir d'un client silencieux.
//
// ── Ce que cette règle contourne, délibérément ─────────────────────────────────────────────
// La validation ordinaire (handleValidate, src/lib/deliverable-actions.ts) exige deux choses du
// CLIENT : qu'il ait constaté 100 % (`observedProgress`) et qu'il ait apprécié chaque preuve
// (`assertProofsValidated`). L'acceptation tacite contourne exactement ces deux gardes — et
// c'est tout son objet. Elles matérialisent l'action du client ; ici, c'est son SILENCE qui
// vaut acceptation. Les maintenir reviendrait à ne jamais déclencher la clause, puisqu'un
// client qui n'a rien fait n'a par définition ni constaté ni apprécié.
//
// Ce qui n'est PAS contourné, en revanche : le plafond libérable, la retenue de garantie, le
// cumul de ce qui est déjà parti, et le verrou d'émission. Le calcul monétaire est le même que
// celui d'une validation manuelle, à l'octet près — seul le FAIT GÉNÉRATEUR change.

/** Échéance au-delà de laquelle le silence du client vaut acceptation. */
export { tacitAcceptanceDeadline, isTacitlyAccepted } from "@/lib/tacit-acceptance-rules";

export type TacitOutcome =
  | { applied: true; missionId: string; jalonId: string | null; amount: number }
  | { applied: false; missionId: string; jalonId: string | null; reason: string };

// Un livrable en attente de décision, avec tout ce qu'il faut pour trancher et libérer.
type Candidate = {
  scope: DeliverableScope;
  submittedAt: Date | null;
  /** Soumission à 100 % (2026-12-02) : seul point de départ du délai d'acceptation tacite. */
  completeSubmittedAt: Date | null;
  acceptanceDeadlineDays: number;
  missionStatus: string;
};

/**
 * Livrables actuellement soumis, toutes portées confondues.
 *
 * Une SEULE requête pour les deux portées : les contrats sont chargés avec leurs jalons, et
 * c'est la présence de jalons qui décide de la portée — exactement la règle de
 * `resolveClientDeliverableScope`. Les balayer séparément aurait recréé la paire de chemins
 * jumeaux que src/lib/deliverable-scope.ts a supprimée.
 *
 * `mediation_ouverte` est exclu ici, à la source : une médiation EST une contestation. Laisser
 * le délai courir pendant un litige ferait payer automatiquement ce qui est précisément en
 * train d'être contesté — le pire mode de défaillance imaginable pour cette règle.
 */
async function findCandidates(contractIds?: string[]): Promise<Candidate[]> {
  const contracts = await prisma.prestationContract.findMany({
    where: {
      ...(contractIds ? { id: { in: contractIds } } : {}),
      mission: { status: { not: "mediation_ouverte" } },
      OR: [
        { jalons: { some: { status: "livrable_soumis" } } },
        { mission: { status: "livrable_soumis" } },
      ],
    },
    include: {
      mission: true,
      provider: { select: { kycStatus: true, payoutAccount: { select: { status: true } } } },
      jalons: {
        select: {
          id: true,
          titre: true,
          montant: true,
          status: true,
          observedProgress: true,
          clientValidatedAt: true,
          submittedAt: true,
          completeSubmittedAt: true,
          verifiedAt: true,
        },
      },
    },
  });

  const candidates: Candidate[] = [];
  for (const contract of contracts) {
    // Validé par le client, versement retenu faute de prestataire payable (identité ou compte de
    // versement) : la décision est prise et le payable attend — c'est la vérification du compte qui
    // le libère (src/lib/payout-release.ts). Le balayage n'a rien à y refaire (2026-12-02). Un
    // séquestre insuffisant, lui, reste ici : la recharge n'a pas d'autre relance que ce balayage.
    const payable = isProviderPayable(contract.provider.kycStatus, contract.provider.payoutAccount?.status);
    const awaitsPayoutAccount = (validatedAt: Date | null) => !!validatedAt && !payable;
    const base = {
      missionId: contract.missionId,
      contractId: contract.id,
      clientId: contract.clientId,
      providerId: contract.providerId,
      currency: contract.mission.currency,
      missionTitre: contract.mission.titre,
      financingMode: contract.financingMode,
      retentionRate: contract.retentionRate,
      // Le délai tacite court depuis la SOUMISSION À 100 % (2026-12-02), en mode OPR comme en
      // « Moi-même » : il
      // protège le prestataire de l'inaction du responsable autant que de celle du client.
      validationMode: contract.validationMode,
      siteManagerId: contract.siteManagerId,
      actorRole: "client" as const,
    };

    if (contract.jalons.length > 0) {
      for (const jalon of contract.jalons) {
        if (jalon.status !== "livrable_soumis") continue;
        if (awaitsPayoutAccount(jalon.clientValidatedAt)) continue;
        candidates.push({
          scope: {
            ...base,
            kind: "jalon",
            jalonId: jalon.id,
            jalonTitre: jalon.titre,
            status: jalon.status,
            observedProgress: jalon.observedProgress,
            montant: jalon.montant,
            verifiedAt: jalon.verifiedAt,
          },
          submittedAt: jalon.submittedAt,
          completeSubmittedAt: jalon.completeSubmittedAt,
          acceptanceDeadlineDays: contract.acceptanceDeadlineDays,
          missionStatus: contract.mission.status,
        });
      }
      continue;
    }

    if (contract.mission.status !== "livrable_soumis") continue;
    if (awaitsPayoutAccount(contract.mission.clientValidatedAt)) continue;
    candidates.push({
      scope: {
        ...base,
        kind: "mission",
        jalonId: null,
        jalonTitre: null,
        status: contract.mission.status,
        observedProgress: contract.mission.observedProgress,
        montant: contractPrice(contract),
        verifiedAt: contract.mission.verifiedAt,
      },
      submittedAt: contract.mission.submittedAt,
      completeSubmittedAt: contract.mission.completeSubmittedAt,
      acceptanceDeadlineDays: contract.acceptanceDeadlineDays,
      missionStatus: contract.mission.status,
    });
  }
  return candidates;
}

/**
 * Applique l'acceptation tacite à UNE portée : libère le solde dû et clôt le livrable.
 *
 * Le calcul monétaire est celui de `handleValidate` — même plafond, même cumul, même émission
 * verrouillée. Il n'est pas factorisé avec lui parce que `handleValidate` est un handler HTTP
 * (il lit `auth()`, parse une requête et renvoie une `NextResponse`) : l'appeler depuis un cron
 * aurait demandé de lui fabriquer une fausse session et une fausse requête, c'est-à-dire de
 * faire passer un automatisme pour un geste humain dans les journaux d'audit comme dans les
 * notifications. Ce qui méritait d'être partagé l'est déjà : `escrowScope`,
 * `releasableBeforeRetention`, `remainingReleasableAmount`, `emitScopedRelease`.
 */
export async function applyTacitAcceptance(scope: DeliverableScope, trigger: ReleaseTrigger = "tacit"): Promise<TacitOutcome> {
  const identity = { missionId: scope.missionId, jalonId: scope.jalonId };

  // Les fonds doivent être séquestrés : sans HOLD confirmé, il n'y a rien à libérer et accepter
  // tacitement n'aurait aucun effet monétaire.
  const holds = await prisma.pspEscrowOperation.count({
    where: { contractId: scope.contractId, instructionType: "hold", status: "confirmed" },
  });
  if (holds === 0) return { applied: false, ...identity, reason: "funds_not_held" };

  const plafond = releasableBeforeRetention(scope.montant, scope.retentionRate);
  const { inFlight, confirmed } = await releasedAmounts(escrowScope(scope));
  const releaseAmount = remainingReleasableAmount(plafond, inFlight);

  // Progression constatée portée à 100 % : `weightedJalonsProgress` (src/lib/jalons.ts) lit
  // `observedProgress` comme SEULE source d'avancement, et documente qu'un jalon `libere` vaut
  // nécessairement 100. Libérer sans l'écrire laisserait un jalon payé affiché à 0 % d'avancement
  // et fausserait la progression globale de la mission — l'invariant est explicite, il doit être
  // tenu par ce chemin comme par l'autre.
  const markObserved = async () => {
    if (scope.jalonId) {
      await prisma.jalon.updateMany({
        where: { id: scope.jalonId, status: "livrable_soumis" },
        data: { observedProgress: 100 },
      });
    } else {
      await prisma.mission.updateMany({
        where: { id: scope.missionId, status: "livrable_soumis" },
        data: { observedProgress: 100 },
      });
    }
  };

  if (releaseAmount <= 0) {
    // Tout est déjà parti. Mais est-ce ARRIVÉ ? `inFlight` compte les `pending` (règle 18.3) :
    // clôturer sur du non-confirmé serait une clôture optimiste. Même prudence que
    // `handleValidate` — la prochaine passe du balayage repassera.
    if (confirmed < plafond - MONTANT_EPSILON) {
      return { applied: false, ...identity, reason: "release_pending" };
    }
    await markObserved();
    if (scope.jalonId) {
      await closeJalonFullyReleased(scope.jalonId, scope.contractId, scope.missionId);
    } else {
      await closeMission(scope.missionId);
    }
    await notifyReleased(scope, 0, trigger);
    return { applied: true, ...identity, amount: 0 };
  }

  await markObserved();

  const released = await emitScopedRelease({
    contractId: scope.contractId,
    jalonId: scope.jalonId,
    missionId: scope.missionId,
    currency: scope.currency,
    plafond,
    retentionRate: scope.retentionRate,
    targetCumulative: plafond,
  });
  if (!released.ok) {
    // Séquestre insuffisant : le payable est enregistré et reste dû, mais rien n'est versé.
    // Le balayage repassera — c'est le sens même d'un cron idempotent.
    if (released.reason === "escrow_insufficient") {
      return { applied: false, ...identity, reason: "escrow_insufficient" };
    }
    // Compte de versement du prestataire non vérifié : même attente, levée par sa vérification
    // (releaseAwaitingPayouts) — le balayage suivant constatera le versement en vol.
    if (released.reason === "payout_unverified") {
      return { applied: false, ...identity, reason: "payout_unverified" };
    }
    // Course perdue : une validation manuelle du client est passée entre-temps et a tout libéré.
    // C'est le bon dénouement — le client a fini par se prononcer — et il n'y a rien à ajouter.
    return { applied: false, ...identity, reason: "already_released" };
  }
  const operation = released.operation;

  // Même garde que `handleValidate` : la PSP virtuelle en autoconfirm peut avoir déjà fait
  // passer le jalon à `libere` dans le même appel. Écrire `valide` par-dessus le rendrait inerte.
  if (scope.jalonId) {
    await prisma.jalon.updateMany({
      where: { id: scope.jalonId, status: "livrable_soumis" },
      data: { status: "valide" },
    });
  }

  await notifyReleased(scope, operation.amount, trigger);
  return { applied: true, ...identity, amount: operation.amount };
}

// Notification explicite des DEUX parties. Le client doit apprendre qu'un paiement est parti
// sans son geste — c'est la contrepartie de son silence, et la seule chose qui rende la clause
// loyale en pratique : elle ne doit jamais être découverte après coup sur un relevé.
async function notifyReleased(scope: DeliverableScope, amount: number, trigger: ReleaseTrigger) {
  if (trigger === "completed") return notifyCompletedReleased(scope, amount);
  return notifyTacitlyAccepted(scope, amount);
}

// Mission (ou jalon) terminée : le versement est la suite normale du constat à 100 % du client.
async function notifyCompletedReleased(scope: DeliverableScope, amount: number) {
  const cible = scope.jalonTitre ? `le jalon « ${scope.jalonTitre} »` : `la mission « ${scope.missionTitre} »`;
  const montant = amount > 0 ? `${amount.toLocaleString("fr-FR")} ${scope.currency}` : null;
  await notifyMissionParties({
    missionId: scope.missionId,
    type: "deliverable_completed_released",
    counterpart: {
      userId: scope.providerId,
      message: `Mission terminée — ${cible} est achevé à 100 %${montant ? ` : ${montant} libérés depuis le séquestre` : ""}.`,
      email: {
        subject: `Paiement libéré — ${scope.jalonTitre ?? scope.missionTitre}`,
        text: `${cible[0].toUpperCase()}${cible.slice(1)} est terminé (100 % constatés par le client, sans litige en cours). Le paiement a été libéré automatiquement depuis le séquestre.${montant ? ` Montant : ${montant}.` : ""}`,
      },
    },
    actor: {
      userId: scope.clientId,
      message: `Mission terminée — ${cible} est achevé à 100 %${montant ? ` : ${montant} libérés au prestataire depuis le séquestre` : ""}.`,
    },
  });
}

async function notifyTacitlyAccepted(scope: DeliverableScope, amount: number) {
  const cible = scope.jalonTitre ? `le jalon « ${scope.jalonTitre} »` : "la mission";
  const montant = amount > 0 ? `${amount.toLocaleString("fr-FR")} ${scope.currency}` : null;
  await notifyMissionParties({
    missionId: scope.missionId,
    type: "deliverable_tacitly_accepted",
    counterpart: {
      userId: scope.providerId,
      message: `Acceptation tacite — ${cible} a été réputé accepté faute de contestation du client dans le délai contractuel.${montant ? ` ${montant} libérés.` : ""}`,
      email: {
        subject: `Acceptation tacite — ${scope.jalonTitre ?? scope.missionTitre}`,
        text: `Le client ne s'est pas prononcé dans le délai contractuel : ${cible} est réputé accepté et son paiement a été déclenché automatiquement.${montant ? ` Montant libéré : ${montant}.` : ""}`,
      },
    },
    actor: {
      userId: scope.clientId,
      message: `Acceptation tacite — ${cible} a été réputé accepté faute de contestation de votre part dans le délai contractuel.${montant ? ` ${montant} libérés au prestataire.` : ""}`,
      email: {
        subject: `Acceptation tacite — ${scope.missionTitre}`,
        text: `Le délai contractuel de contestation est écoulé sans réponse de votre part. Conformément au contrat, ${cible} est réputé accepté et son paiement a été libéré au prestataire.${montant ? ` Montant : ${montant}.` : ""}`,
      },
    },
  });
}

export type SweepReport = {
  examined: number;
  applied: number;
  amount: number;
  skipped: { reason: string; missionId: string; jalonId: string | null }[];
};

/**
 * Balayage complet : accepte tacitement tout livrable dont le délai est écoulé.
 *
 * Séquentiel et non parallèle : chaque acceptation écrit au séquestre et prend le verrou de la
 * ligne de contrat (`emitScopedRelease`). Deux jalons d'un MÊME contrat traités en parallèle se
 * disputeraient ce verrou pour rien — la boucle est plus lente et strictement plus sûre, et le
 * volume attendu (les livrables oubliés depuis plus d'une semaine) ne justifie pas l'inverse.
 *
 * Une portée qui échoue n'interrompt pas les autres : l'erreur est consignée et le balayage
 * continue. Un cron qui s'arrête au premier incident laisserait tous les livrables suivants en
 * attente sans que rien ne le signale.
 */
export async function runTacitAcceptanceSweep(now: Date = new Date()): Promise<SweepReport> {
  return processCandidates(await findCandidates(), now);
}

/**
 * Contrats ayant AU MOINS un livrable dont le délai tacite est écoulé (2026-10-01), ou constaté à
 * 100 % (versement à la fin de la mission, 2026-11-25 — la décision fine reste celle de
 * `isCompletedForRelease`, relue par contrat).
 *
 * Le balayage complet charge tous les livrables soumis, avec leurs contrats et jalons, pour n'en
 * retenir qu'une poignée — un coût qui croît avec l'activité, pas avec le travail à faire. Le
 * worker part d'ici : le délai est comparé EN BASE (`submittedAt + délai < maintenant`), et seuls
 * les contrats échus sont chargés, chacun dans son propre job. Mêmes exclusions que
 * `findCandidates` (médiation ouverte, délai nul ou négatif = règle désactivée) ; la décision
 * finale reste celle de `isTacitlyAccepted`, relue par contrat.
 */
// Prestataire payable (identité ET compte de versement vérifiés) — pendant SQL de
// `isProviderPayable` (src/lib/mobile-money.ts), pour la sélection du worker.
const PAYABLE_PROVIDER_SQL = Prisma.sql`EXISTS (
  SELECT 1 FROM "User" u JOIN "PayoutAccount" pa ON pa."userId" = u.id
   WHERE u.id = c."providerId" AND u."kycStatus" = 'verifie' AND pa.status = 'verifie'
)`;

export async function findDueTacitContractIds(now: Date = new Date(), limit = 5000): Promise<string[]> {
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT c.id
      FROM "PrestationContract" c
      JOIN "Mission" m ON m.id = c."missionId"
     WHERE m.status <> 'mediation_ouverte'
       AND (
         EXISTS (
           SELECT 1 FROM "Jalon" j
            WHERE j."contractId" = c.id
              AND j.status = 'livrable_soumis'
              AND (
                (c."acceptanceDeadlineDays" > 0 AND j."completeSubmittedAt" + c."acceptanceDeadlineDays" * interval '1 day' < ${utcTimestamp(now)})
                OR j."observedProgress" >= 100
              )
              AND NOT EXISTS (SELECT 1 FROM "Mediation" md WHERE md."contractId" = c.id AND md."createdAt" >= j."submittedAt")
              AND (j."clientValidatedAt" IS NULL OR ${PAYABLE_PROVIDER_SQL})
         )
         OR (
           m.status = 'livrable_soumis'
           AND (
             (c."acceptanceDeadlineDays" > 0 AND m."completeSubmittedAt" + c."acceptanceDeadlineDays" * interval '1 day' < ${utcTimestamp(now)})
             OR m."observedProgress" >= 100
           )
           AND NOT EXISTS (SELECT 1 FROM "Mediation" md WHERE md."contractId" = c.id AND md."createdAt" >= m."submittedAt")
           AND NOT EXISTS (SELECT 1 FROM "Jalon" j WHERE j."contractId" = c.id)
           AND (m."clientValidatedAt" IS NULL OR ${PAYABLE_PROVIDER_SQL})
         )
       )
     LIMIT ${limit}`;
  return rows.map((r) => r.id);
}

/** Acceptation tacite des livrables échus d'UN contrat — l'unité de travail du worker. */
export async function runTacitAcceptanceForContract(contractId: string, now: Date = new Date()): Promise<SweepReport> {
  return processCandidates(await findCandidates([contractId]), now);
}

async function processCandidates(candidates: Candidate[], now: Date): Promise<SweepReport> {
  const report: SweepReport = { examined: candidates.length, applied: 0, amount: 0, skipped: [] };

  for (const candidate of candidates) {
    const identity = { missionId: candidate.scope.missionId, jalonId: candidate.scope.jalonId };
    // Soumission touchée par un litige : plus de libération automatique (voir plus haut).
    if (await disputedSinceSubmission(candidate.scope.contractId, candidate.submittedAt)) {
      report.skipped.push({ ...identity, reason: "disputed_submission" });
      continue;
    }
    // Terminée (100 % validés par le client) : versée sans attendre ; sinon, l'acceptation tacite.
    const trigger: ReleaseTrigger | null = (await isCompletedForRelease(candidate.scope, candidate.submittedAt))
      ? "completed"
      : isTacitlyAccepted(candidate.completeSubmittedAt, candidate.acceptanceDeadlineDays, now)
        ? "tacit"
        : null;
    if (!trigger) {
      report.skipped.push({ ...identity, reason: "within_deadline" });
      continue;
    }
    try {
      const outcome = await applyTacitAcceptance(candidate.scope, trigger);
      if (outcome.applied) {
        report.applied++;
        report.amount += outcome.amount;
      } else {
        report.skipped.push({ ...identity, reason: outcome.reason });
      }
    } catch (error) {
      console.error("[tacit-acceptance] échec", identity, error);
      report.skipped.push({ ...identity, reason: "error" });
    }
  }

  return report;
}

/**
 * Mesure à blanc du balayage : combien de livrables l'acceptation tacite libérerait maintenant.
 *
 * Même sélection que `runTacitAcceptanceSweep` (mêmes candidats, même échéance), sans rien
 * appliquer. Sert à l'écran « Queues » de l'administration, qui montre ce qu'une tâche a en
 * attente sans jamais l'exécuter : exécuter ce balayage libère des fonds, et aucun rôle
 * d'administration n'a ce pouvoir (§13 — la médiation ne libère rien unilatéralement).
 */
export async function countDueTacitAcceptances(now: Date = new Date()): Promise<{ candidates: number; due: number }> {
  const candidates = await findCandidates();
  let due = 0;
  for (const c of candidates) {
    if (await disputedSinceSubmission(c.scope.contractId, c.submittedAt)) continue;
    if (isTacitlyAccepted(c.completeSubmittedAt, c.acceptanceDeadlineDays, now) || (await isCompletedForRelease(c.scope, c.submittedAt))) due++;
  }
  return { candidates: candidates.length, due };
}
