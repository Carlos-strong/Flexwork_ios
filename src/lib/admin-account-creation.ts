import { z } from "zod";
import type { AdminRole, Prisma, UserRole } from "@prisma/client";
import { ADMIN_ROLE_META } from "@/lib/admin-roles";
import { PROVIDER_ROLES, PROVIDER_ROLE_LABELS } from "@/lib/provider-options";

/**
 * Création de comptes par le superviseur (2026-12-15) — POST /api/admin/users.
 *
 * Décision produit, prise en connaissance de la règle §13 qu'elle assouplit : le superviseur crée
 * des comptes de TOUS les types utilisateur, et des comptes administrateurs pour les quatre
 * pouvoirs qu'il ne détient pas (KYC, Modération, Médiation, Éditeur du site). Il ne crée JAMAIS
 * un autre superviseur : un pouvoir qui se reproduit lui-même n'a plus de contrôle au-dessus de
 * lui. Cette exclusion est le seul verrou restant — `admin-account-creation.test.ts` la vérifie.
 *
 * Les comptes naissent PRÉ-VALIDÉS (kycStatus « verifie ») : choix assumé pour le serveur de test.
 * Le consentement aux CGU, lui, n'est PAS enregistré : il ne se donne pas au nom d'autrui.
 */

export const CREATABLE_USER_ROLES = [
  "client",
  "expert_digital",
  "expert_btp_autres",
  "artisan",
  "manoeuvre",
  "responsable_chantier",
] as const satisfies readonly UserRole[];

export const CREATABLE_ADMIN_ROLES = ["kyc", "moderation", "mediation", "frontend"] as const satisfies readonly AdminRole[];

type CreatableAdminRole = (typeof CREATABLE_ADMIN_ROLES)[number];
type AdminKind = `admin_${CreatableAdminRole}`;

export const ACCOUNT_KINDS = [
  ...CREATABLE_USER_ROLES,
  "admin_kyc",
  "admin_moderation",
  "admin_mediation",
  "admin_frontend",
] as const satisfies readonly ((typeof CREATABLE_USER_ROLES)[number] | AdminKind)[];

export type AccountKind = (typeof ACCOUNT_KINDS)[number];

export function adminRoleOfKind(kind: AccountKind): AdminRole | null {
  return kind.startsWith("admin_") ? (kind.slice("admin_".length) as AdminRole) : null;
}

export function accountKindLabel(kind: AccountKind): string {
  const adminRole = adminRoleOfKind(kind);
  if (adminRole) return `Admin · ${ADMIN_ROLE_META[adminRole].label}`;
  if (kind === "client") return "Client";
  if (kind === "responsable_chantier") return "Responsable chantier";
  return PROVIDER_ROLE_LABELS[kind] ?? kind;
}

// Mêmes normalisations que l'inscription (signupSchema) : l'e-mail et le téléphone doivent avoir
// la forme que cherchent la demande de code et la détection des doublons. Partagés par la
// création et la modification (src/lib/admin-account-management.ts).
export const accountFieldsSchema = z.object({
  kind: z.enum(ACCOUNT_KINDS),
  email: z.string().trim().toLowerCase().email(),
  // Saisie en double pour les comptes ADMIN (2026-12-15) : une faute de frappe y crée un pouvoir
  // dont les codes de connexion partent chez un inconnu — c'est arrivé une fois (« devfullsatck32 »).
  emailConfirmation: z.string().trim().toLowerCase().optional(),
  tel: z.string().trim().transform((v) => v.replace(/\s+/g, "")).pipe(z.string().min(8).max(20)),
  firstname: z.string().trim().min(1).max(80),
  lastname: z.string().trim().min(1).max(80),
  country: z.string().trim().min(2).max(56),
  city: z.string().trim().max(80).optional().transform((v) => v || undefined),
  // Justification au journal d'audit, comme toute action d'administration (US-801).
  justification: z.string().trim().min(10).max(500),
});

export const createAccountSchema = accountFieldsSchema.refine(
  (v) => !adminRoleOfKind(v.kind) || v.emailConfirmation === v.email,
  { path: ["emailConfirmation"], message: "email_mismatch" },
);

/** Champs du modèle User qui découlent du type de compte. */
export function kindFields(kind: AccountKind): Pick<Prisma.UserCreateInput, "role" | "isAdmin" | "adminRole" | "isProvider"> {
  const adminRole = adminRoleOfKind(kind);
  // Même convention que scripts/create-admin.ts : un administrateur est un compte « client »
  // portant isAdmin — il n'a ni filière ni espace prestataire.
  if (adminRole) return { role: "client", isAdmin: true, adminRole, isProvider: false };
  const role = kind as UserRole;
  return { role, isAdmin: false, adminRole: null, isProvider: PROVIDER_ROLES.includes(role) };
}

export type CreateAccountInput = z.infer<typeof createAccountSchema>;

export function createdUserData(input: CreateAccountInput, now: Date): Prisma.UserCreateInput {
  const base = {
    email: input.email,
    tel: input.tel,
    firstname: input.firstname,
    lastname: input.lastname,
    country: input.country,
    city: input.city,
    kycStatus: "verifie" as const,
  };

  const fields = kindFields(input.kind);
  // Espace prestataire ouvert d'emblée, comme le fait /api/profile/become-provider.
  if (fields.isProvider) return { ...base, ...fields, providerActivatedAt: now };
  if (fields.isAdmin) return { ...base, role: fields.role, isAdmin: true, adminRole: fields.adminRole };
  return { ...base, role: fields.role };
}
