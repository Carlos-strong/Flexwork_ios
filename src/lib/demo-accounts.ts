// Comptes de démonstration (2026-12-28).
//
// 100 comptes fictifs (25 clients, 25 indépendants, 25 artisans, 25 manœuvres) créés par
// `npm run demo:seed` pour animer la plateforme pendant les tests. Trois règles :
//
//   1. Marquage en base (`User.isDemo`), jamais déduit de l'e-mail : c'est lui qui pilote
//      le tri, le retrait et les garde-fous. Le domaine d'e-mail réservé n'est qu'un repère.
//   2. Pilotage par le superviseur : « Agir en tant que » ouvre une session sur le compte démo
//      (src/auth.ts, callback jwt), tracée au journal d'audit. Seul un compte démo actif peut
//      être piloté — jamais un compte réel, jamais un administrateur.
//   3. Pas d'argent entre un compte démo et un compte réel : le séquestre refuse le financement
//      d'un contrat ou d'une commande mixte (`demoFundingRefusal`). Un démo peut sélectionner un
//      vrai candidat, mais le travail ne démarre jamais, faute de fonds.
//
// Retrait : un compte démo sans lien avec un compte réel est SUPPRIMÉ ; sinon il est suspendu et
// ses annonces ouvertes sont closes, pour ne rien effacer chez l'autre partie (même principe que
// src/lib/admin-account-management.ts → HISTORY_RELATIONS).

import type { Prisma, UserRole } from "@prisma/client";
import { prisma } from "@/lib/db";

export { DEMO_EMAIL_DOMAIN, isDemoEmail } from "@/lib/demo-email";

/** Réglage « un compte démo retiré pour chaque inscription réelle » (PlatformSetting, 0 ou 1). */
export const DEMO_AUTO_RETIRE_KEY = "demo.auto_retire";

// ── Garde-fou financier ────────────────────────────────────────────────────────────────────

export const DEMO_FUNDING_MESSAGE =
  "Financement impossible : l'une des deux parties est un compte de démonstration. Aucun paiement ne circule entre un compte démo et un compte réel.";

/** Paire client/prestataire qui mêle un compte démo et un compte réel ? */
export function isMixedDemoPair(clientIsDemo: boolean, providerIsDemo: boolean): boolean {
  return clientIsDemo !== providerIsDemo;
}

/** Refus de financement si le contrat (ou la commande) relie un démo à un compte réel. */
export async function demoFundingRefusal(
  clientId: string,
  providerId: string,
): Promise<{ ok: false; error: "demo_funding_blocked"; message: string; status: 403 } | null> {
  const users = await prisma.user.findMany({ where: { id: { in: [clientId, providerId] } }, select: { id: true, isDemo: true } });
  const isDemo = (id: string) => users.find((u) => u.id === id)?.isDemo ?? false;
  return isMixedDemoPair(isDemo(clientId), isDemo(providerId))
    ? { ok: false, error: "demo_funding_blocked", message: DEMO_FUNDING_MESSAGE, status: 403 }
    : null;
}

// ── Pilotage (« Agir en tant que ») ─────────────────────────────────────────────────────────

type ActorRow = { isAdmin: boolean; adminRole: string | null; status: string } | null;
type TargetRow = { isDemo: boolean; isAdmin: boolean; status: string } | null;

/** Règle pure : un superviseur actif pilote un compte démo actif, non administrateur. */
export function impersonationAllowed(actor: ActorRow, target: TargetRow): boolean {
  return (
    !!actor &&
    actor.isAdmin &&
    actor.adminRole === "superviseur" &&
    actor.status === "active" &&
    !!target &&
    target.isDemo &&
    !target.isAdmin &&
    target.status === "active"
  );
}

export async function canImpersonate(actorId: string, targetId: string): Promise<boolean> {
  if (actorId === targetId) return false;
  const [actor, target] = await Promise.all([
    prisma.user.findUnique({ where: { id: actorId }, select: { isAdmin: true, adminRole: true, status: true } }),
    prisma.user.findUnique({ where: { id: targetId }, select: { isDemo: true, isAdmin: true, status: true } }),
  ]);
  return impersonationAllowed(actor, target);
}

// ── Retrait ─────────────────────────────────────────────────────────────────────────────────

/** Liens d'un compte démo avec des comptes RÉELS — ceux qu'une suppression effacerait. */
export async function realLinksOf(userId: string): Promise<number> {
  const real = { isDemo: false } satisfies Prisma.UserWhereInput;
  const counts = await Promise.all([
    prisma.missionProposal.count({ where: { mission: { clientId: userId }, provider: real } }),
    prisma.missionProposal.count({ where: { providerId: userId, mission: { client: real } } }),
    prisma.prestationContract.count({ where: { OR: [{ clientId: userId, provider: real }, { providerId: userId, client: real }] } }),
    prisma.gigOrder.count({ where: { OR: [{ clientId: userId, provider: real }, { providerId: userId, client: real }] } }),
    prisma.offer.count({ where: { OR: [{ clientId: userId, provider: real }, { providerId: userId, client: real }] } }),
    prisma.message.count({ where: { mission: { OR: [{ clientId: userId }, { proposals: { some: { providerId: userId } } }] }, sender: real } }),
  ]);
  return counts.reduce((a, b) => a + b, 0);
}

export type RetireOutcome = { id: string; outcome: "deleted" | "suspended" | "skipped"; reason?: string };

/**
 * Retire un compte démo : suppression s'il n'a aucun lien avec un compte réel, suspension
 * sinon (annonces ouvertes closes, connexion refusée). Refuse tout compte qui n'est pas démo.
 */
export async function retireDemoAccount(userId: string, opts: { adminId?: string | null; reason: string }): Promise<RetireOutcome> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, email: true, isDemo: true, isAdmin: true } });
  if (!user || !user.isDemo || user.isAdmin) return { id: userId, outcome: "skipped", reason: "not_demo" };

  const links = await realLinksOf(userId);
  const audit = (action: string) =>
    opts.adminId
      ? prisma.adminAuditLog.create({
          data: { adminId: opts.adminId, action, targetType: "User", targetId: userId, justification: `[${user.email}] ${opts.reason}` },
        })
      : null;

  if (links === 0) {
    const ops = [audit("demo_account_deleted"), prisma.user.delete({ where: { id: userId } })].filter(Boolean);
    await prisma.$transaction(ops as Prisma.PrismaPromise<unknown>[]);
    return { id: userId, outcome: "deleted" };
  }

  const ops = [
    audit("demo_account_suspended"),
    prisma.user.update({ where: { id: userId }, data: { status: "suspended" } }),
    prisma.mission.updateMany({ where: { clientId: userId, status: "publiee" }, data: { status: "annonce_close" } }),
  ].filter(Boolean);
  await prisma.$transaction(ops as Prisma.PrismaPromise<unknown>[]);
  return { id: userId, outcome: "suspended", reason: `${links} lien(s) avec des comptes réels` };
}

/**
 * Compte démo à retirer en échange d'une arrivée réelle : même filière, de préférence même pays,
 * en commençant par ceux qu'on peut supprimer sans rien toucher chez un vrai utilisateur.
 */
export async function pickDemoToRetire(role: UserRole, country: string | null): Promise<string | null> {
  const candidates = await prisma.user.findMany({
    where: { isDemo: true, status: "active", role },
    select: { id: true, country: true },
    orderBy: { createdAt: "asc" },
  });
  if (candidates.length === 0) return null;
  const sameCountry = candidates.filter((c) => country && c.country === country);
  for (const pool of [sameCountry, candidates]) {
    for (const c of pool) if ((await realLinksOf(c.id)) === 0) return c.id;
  }
  return (sameCountry[0] ?? candidates[0]).id;
}

export async function isAutoRetireEnabled(): Promise<boolean> {
  const row = await prisma.platformSetting.findUnique({ where: { key: DEMO_AUTO_RETIRE_KEY } });
  return row?.value !== "0"; // activé par défaut
}

/**
 * Une arrivée RÉELLE (premier espace prestataire ouvert, première mission publiée) retire un
 * compte démo de la même filière. Jamais bloquant : l'inscription prime sur le ménage.
 */
export async function retireDemoForRealArrival(user: { id: string; role: UserRole; country: string | null; isDemo: boolean }): Promise<void> {
  if (user.isDemo) return;
  try {
    if (!(await isAutoRetireEnabled())) return;
    const target = await pickDemoToRetire(user.role, user.country);
    if (target) await retireDemoAccount(target, { reason: `Arrivée d'un compte réel (${user.role}, ${user.country ?? "pays inconnu"})` });
  } catch (err) {
    console.error("[demo] retrait automatique impossible :", err);
  }
}
