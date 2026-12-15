import type { AdminRole, Prisma, UserRole } from "@prisma/client";
import { ACCOUNT_KINDS, adminRoleOfKind, kindFields, type AccountKind } from "@/lib/admin-account-creation";

/**
 * Gestion des comptes par le superviseur (2026-12-15, décision produit) : modifier, suspendre,
 * supprimer. Même périmètre que la création (src/lib/admin-account-creation.ts) :
 *   · tous les comptes utilisateurs et les admins KYC / Modération / Médiation / Éditeur ;
 *   · JAMAIS un superviseur, ni son propre compte ;
 *   · aucune modification ne fait de quelqu'un un superviseur (le type n'existe pas).
 * La suspension est partagée avec la Modération, qui elle ne vise toujours aucun administrateur.
 */

type Target = { id: string; isAdmin: boolean; adminRole: AdminRole | null };

export type TargetRefusal = "cannot_target_self" | "cannot_target_superviseur";

/** Le superviseur peut-il agir sur ce compte ? `null` = oui, sinon le motif du refus. */
export function superviseurTargetRefusal(actorId: string, target: Target): TargetRefusal | null {
  if (target.id === actorId) return "cannot_target_self";
  if (target.isAdmin && target.adminRole === "superviseur") return "cannot_target_superviseur";
  return null;
}

/** Type de compte d'un utilisateur existant ; `null` pour un superviseur ou un admin sans rôle. */
export function accountKindOf(user: { role: UserRole; isAdmin: boolean; adminRole: AdminRole | null }): AccountKind | null {
  if (user.isAdmin) {
    const kind = `admin_${user.adminRole}`;
    return (ACCOUNT_KINDS as readonly string[]).includes(kind) ? (kind as AccountKind) : null;
  }
  return (ACCOUNT_KINDS as readonly string[]).includes(user.role) ? (user.role as AccountKind) : null;
}

/**
 * La nouvelle adresse doit-elle être saisie deux fois ? Oui dès qu'elle change sur un compte qui
 * EST ou DEVIENT administrateur : c'est là qu'une faute de frappe donne un pouvoir à un inconnu.
 */
export function needsEmailConfirmation(current: { email: string; isAdmin: boolean }, next: { email: string; kind: AccountKind }) {
  return next.email !== current.email && (current.isAdmin || !!adminRoleOfKind(next.kind));
}

/** Données à écrire pour une modification. La date d'ouverture de l'espace prestataire est conservée. */
export function editedUserData(
  input: { kind: AccountKind; email: string; tel: string; firstname: string; lastname: string; country: string; city?: string },
  current: { providerActivatedAt: Date | null },
  now: Date,
): Prisma.UserUpdateInput {
  const fields = kindFields(input.kind);
  return {
    email: input.email,
    tel: input.tel,
    firstname: input.firstname,
    lastname: input.lastname,
    country: input.country,
    city: input.city ?? null,
    ...fields,
    providerActivatedAt: fields.isProvider ? current.providerActivatedAt ?? now : current.providerActivatedAt,
  };
}

/**
 * Ce qui interdit la suppression définitive. Toutes les relations vers User sont en
 * `onDelete: Cascade` : supprimer un compte qui a travaillé effacerait aussi les contrats, les
 * paiements et les messages de l'AUTRE partie, et le journal d'audit d'un administrateur qui a agi.
 * Un tel compte se suspend ; seul un compte sans historique se supprime.
 */
export const HISTORY_RELATIONS = {
  missionsClient: "missions publiées",
  proposalsSoumises: "candidatures",
  contractsAsClient: "contrats (client)",
  contractsAsProvider: "contrats (prestataire)",
  gigsPublies: "services publiés",
  gigOrdersAsClient: "commandes (client)",
  gigOrdersAsProvider: "commandes (prestataire)",
  offersAsClient: "offres (client)",
  offersAsProvider: "offres (prestataire)",
  managedContracts: "chantiers suivis",
  managedMissions: "missions suivies",
  mediationsOuvertes: "médiations ouvertes",
  mediationsInstruites: "médiations instruites",
  adminAuditLogs: "actions d'administration",
  kycReviewsDone: "décisions KYC",
  payoutReviewsDone: "vérifications de versement",
  reportsHandled: "signalements traités",
  frontendReleases: "publications du site",
} as const satisfies Partial<Record<keyof Prisma.UserCountOutputType, string>>;

export type HistoryCounts = Record<keyof typeof HISTORY_RELATIONS, number>;

export const historyCountSelect = Object.fromEntries(
  Object.keys(HISTORY_RELATIONS).map((k) => [k, true]),
) as Record<keyof typeof HISTORY_RELATIONS, true>;

/** Ce qui bloque, en clair (« 2 contrats (client) ») ; vide = suppression possible. */
export function blockingHistory(counts: HistoryCounts): string[] {
  return (Object.keys(HISTORY_RELATIONS) as (keyof typeof HISTORY_RELATIONS)[])
    .filter((k) => counts[k] > 0)
    .map((k) => `${counts[k]} ${HISTORY_RELATIONS[k]}`);
}
