import NextAuth, { CredentialsSignin } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { prisma } from "@/lib/db";
import { normalizeIdentifier, verifyOtp, type OtpFailure } from "@/lib/otp";
import { isSessionRevoked, newSessionId, revokeSession } from "@/lib/session-revocation";
import type { OtpPurpose } from "@prisma/client";
import { cookies } from "next/headers";
import { LOCALE_COOKIE, LOCALE_COOKIE_OPTIONS, isLocale } from "@/i18n/config";
import { canImpersonate } from "@/lib/demo-accounts";

// Échec de connexion PRÉCIS (2026-11-09). `authorize` rendait `null` pour tout : l'écran
// /verify-otp ne pouvait qu'afficher « Code invalide ou expiré », que le code soit faux,
// expiré, épuisé (5 essais) ou le compte suspendu — l'utilisateur ne savait pas quoi faire.
// Auth.js transmet `code` au client (signIn(...).code). Aucun de ces motifs n'en apprend plus
// à un tiers que /api/auth/login/request-otp, qui dit déjà si le compte existe et s'il est actif.
export type OtpSigninCode = OtpFailure | "account_not_found" | "account_inactive" | "invalid_request";
class OtpSigninError extends CredentialsSignin {
  constructor(code: OtpSigninCode) {
    super(code);
    this.code = code;
  }
}

const OTP_PURPOSES: readonly OtpPurpose[] = ["login", "signup"];
const LAST_SEEN_REFRESH_MS = 15 * 60 * 1000;

// Le secret signe/chiffre les JWT de session — quiconque le connaît peut forger une
// session valide pour n'importe quel compte. Refuser explicitement de démarrer en
// production avec le placeholder par défaut plutôt que de le laisser passer en silence.
if (
  process.env.NODE_ENV === "production" &&
  (!process.env.AUTH_SECRET || process.env.AUTH_SECRET === "change-me-in-each-environment")
) {
  throw new Error(
    "AUTH_SECRET manquant ou laissé à sa valeur placeholder en production — générer un secret propre à cet environnement avant de démarrer."
  );
}

export const { handlers, auth, signIn, signOut, unstable_update } = NextAuth({
  session: { strategy: "jwt" },
  pages: { signIn: "/signin" },
  providers: [
    Credentials({
      // `id` pilote le routage (signIn("otp", …), /api/auth/callback/otp) — `name` n'est
      // qu'un libellé d'affichage. Sans `id` explicite, Auth.js v5 retombe sur le type de
      // provider ("credentials"), et tout appel signIn("otp", …) échoue silencieusement
      // avec error=Configuration : aucune connexion n'aboutissait avant ce correctif.
      id: "otp",
      name: "otp",
      credentials: {
        identifier: { label: "Email ou téléphone", type: "text" },
        code: { label: "Code OTP", type: "text" },
        purpose: { label: "purpose", type: "text" },
      },
      async authorize(credentials) {
        const rawIdentifier = credentials?.identifier;
        const code = credentials?.code;
        const purpose = (credentials?.purpose ?? "login") as OtpPurpose;

        // `purpose` vient du client : une valeur hors liste faisait échouer Prisma (enum) et
        // remontait en erreur serveur « Configuration ». Le code, lui, fait six chiffres.
        if (
          typeof rawIdentifier !== "string" ||
          typeof code !== "string" ||
          !/^\d{6}$/.test(code) ||
          !OTP_PURPOSES.includes(purpose)
        ) {
          throw new OtpSigninError("invalid_request");
        }
        const identifier = normalizeIdentifier(rawIdentifier);

        // Plutôt qu'un findFirst avec OR (qui peut bypasser l'index unique),
        // on cible directement le bon champ selon que l'identifiant contient un @.
        // On utilise `select` pour ne lire que les colonnes nécessaires au retour,
        // au lieu de toutes les colonnes User (dont les relations).
        const user = await prisma.user.findFirst({
          where: identifier.includes("@")
            ? { email: identifier }
            : { tel: identifier },
          select: { id: true, email: true, tel: true, role: true, status: true, isAdmin: true, locale: true },
        });
        if (!user) throw new OtpSigninError("account_not_found");

        // `status` (actif/suspendu/banni) était vérifié nulle part avant ce correctif —
        // un compte suspendu/banni pouvait se (re)connecter normalement. Refuser la
        // connexion ici, au point d'authentification, quel que soit le canal.
        if (user.status !== "active") throw new OtpSigninError("account_inactive");

        const result = await verifyOtp({ userId: user.id, purpose, code });
        if (!result.ok) throw new OtpSigninError(result.reason);

        // Seul le canal réellement vérifié est marqué comme tel — l'OTP de signup part par
        // e-mail (src/lib/otp.ts), le téléphone n'est donc pas confirmé par ce même code.
        // Le fixer à `true` ici affirmerait une vérification SMS qui n'a jamais eu lieu.
        if (purpose === "signup") {
          await prisma.user.update({
            where: { id: user.id },
            data: { emailVerified: new Date() },
          });
        }

        // La langue suit le COMPTE (2026-12-18) : à la connexion, le cookie reprend celle
        // enregistrée sur l'utilisateur (pays d'inscription, puis son dernier choix FR/EN), y
        // compris sur un nouvel appareil. Un échec ici ne doit jamais bloquer la connexion.
        if (isLocale(user.locale)) {
          try {
            cookies().set(LOCALE_COOKIE, user.locale, LOCALE_COOKIE_OPTIONS);
          } catch (err) {
            console.error("[auth] cookie de langue non posé :", err);
          }
        }

        return { id: user.id, email: user.email, name: user.tel, role: user.role, isAdmin: user.isAdmin };
      },
    }),
  ],
  events: {
    // Déconnexion réelle (2026-11-09) : la session est révoquée côté serveur, pas seulement
    // son cookie effacé — voir src/lib/session-revocation.ts. Une erreur ici est journalisée
    // par Auth.js et le cookie est effacé quand même.
    async signOut(message) {
      if ("token" in message) await revokeSession(message.token);
    },
  },
  callbacks: {
    async jwt({ token, user, trigger, session }) {
      const t = token as typeof token & { id?: string; sid?: string; role?: string; isAdmin?: boolean; impersonatorId?: string };
      if (user) {
        t.id = user.id;
        t.sid = newSessionId();
        t.role = (user as typeof user & { role?: string }).role;
        t.isAdmin = (user as typeof user & { isAdmin?: boolean }).isAdmin ?? false;
        return t;
      }

      // Requête sur un token déjà émis (pas un signIn) — le JWT est stateless et signé :
      // sans cette revérification, un compte supprimé ou suspendu APRÈS l'émission du
      // token resterait « connecté » jusqu'à expiration du cookie (jusqu'à 30 jours),
      // pour toutes les routes qui ne font que lire la session sans retoucher la base.
      // Retourner `null` ici fait effacer le cookie de session par Auth.js
      // (@auth/core/lib/actions/session.js) et rend auth() null partout dans l'app dès
      // la requête suivante — déconnexion automatique de toute session dont le compte
      // n'existe plus ou n'est plus actif (suspendu/banni).
      if (!t.id) return null;

      // Pilotage d'un compte de démonstration (2026-12-28, src/lib/demo-accounts.ts). Demandé par
      // `unstable_update` (POST /api/admin/comptes-demo/[id]/act-as, POST /api/demo/stop), mais
      // la donnée d'un `update` vient aussi du navigateur (useSession().update) : le droit est
      // donc revérifié ICI, en base, et jamais déduit de ce qui est reçu.
      if (trigger === "update" && session && typeof session === "object") {
        const demo = (session as { demo?: { actAs?: unknown; stop?: unknown } }).demo;
        const actor = t.impersonatorId ?? t.id;
        if (demo?.stop && t.impersonatorId) {
          await prisma.adminAuditLog.create({
            data: { adminId: t.impersonatorId, action: "demo_act_as_stop", targetType: "User", targetId: t.id, justification: "Fin du pilotage du compte démo" },
          });
          t.id = t.impersonatorId;
          delete t.impersonatorId;
        } else if (typeof demo?.actAs === "string" && (await canImpersonate(actor, demo.actAs))) {
          await prisma.adminAuditLog.create({
            data: { adminId: actor, action: "demo_act_as_start", targetType: "User", targetId: demo.actAs, justification: "Pilotage du compte démo" },
          });
          t.impersonatorId = actor;
          t.id = demo.actAs;
        }
      } else if (t.impersonatorId && !(await canImpersonate(t.impersonatorId, t.id))) {
        // Le droit a disparu en cours de route (rôle retiré, compte démo suspendu ou retiré) :
        // la session revient à l'administrateur.
        t.id = t.impersonatorId;
        delete t.impersonatorId;
      }

      // Session fermée par une déconnexion (src/lib/session-revocation.ts) : le cookie a pu
      // être réécrit après coup par une requête en vol — il est refusé, et effacé.
      const [dbUser, revoked] = await Promise.all([
        prisma.user.findUnique({
          where: { id: t.id },
          select: { status: true, role: true, isAdmin: true },
        }),
        t.sid ? isSessionRevoked(t.sid) : Promise.resolve(false),
      ]);
      if (revoked) return null;
      if (!dbUser || dbUser.status !== "active") return null;

      // Session ouverte avant l'introduction du `sid` : on lui en attribue un, pour que sa
      // prochaine déconnexion soit révocable elle aussi (le cookie réémis le porte).
      if (!t.sid) t.sid = newSessionId();

      // Rafraîchit rôle/isAdmin depuis la base à chaque requête : une promotion/
      // rétrogradation admin ou un changement de rôle prend effet immédiatement,
      // sans attendre l'expiration du JWT existant.
      t.role = dbUser.role;
      t.isAdmin = dbUser.isAdmin;

      // Dernière activité (badge « Disponible », src/lib/provider-card.ts) : une écriture au plus
      // par quart d'heure et par session, jamais bloquante pour la requête.
      const seenAt = (t as { seenAt?: number }).seenAt ?? 0;
      if (Date.now() - seenAt > LAST_SEEN_REFRESH_MS) {
        (t as { seenAt?: number }).seenAt = Date.now();
        await prisma.user.update({ where: { id: t.id }, data: { lastSeenAt: new Date() } }).catch(() => null);
      }
      return t;
    },
    async session({ session, token }) {
      const t = token as typeof token & { id?: string; role?: string; isAdmin?: boolean; impersonatorId?: string };
      if (session.user && t.id) {
        session.user.id = t.id;
        if (t.impersonatorId) session.user.impersonatorId = t.impersonatorId;
        session.user.role = t.role ?? "client";
        session.user.isAdmin = t.isAdmin ?? false;
      }
      return session;
    },
  },
});
