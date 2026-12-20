import { NextResponse } from "next/server";
import { providerKindForRole } from "@/lib/provider-options";
import type { WorkMode } from "@prisma/client";
import { isOnSiteOnlyProviderKind, isOnSiteOnlyRole, sanitizeWorkModes } from "@/lib/on-site-only";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { profileSchema, declaredLevelSchema } from "@/lib/validation";
import { isCategorieAgeOk } from "@/lib/age-categorie";
import { findPrimaryProfile } from "@/lib/profile-query";
import { providerCompletionOf } from "@/lib/provider-completion-query";

// US-102 (Phase 1) : profil générique, quel que soit le rôle. Ne conditionne aucune
// vérification de la plateforme — jamais bloqué par le statut KYC (modele-skillafrica-v3-
// Flexwork.md §9 : le KYC ne bloque jamais la complétion du profil).
export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  }
  const userId = (session.user as typeof session.user & { id: string }).id;

  const body = await req.json().catch(() => null);
  const parsed = profileSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_payload", details: parsed.error.flatten() }, { status: 400 });
  }

  // Compte et profil lus EN PARALLÈLE (2026-12-10), et du compte seulement ce que la route
  // utilise : la barrière d'âge et la photo du calcul de complétion.
  const [user, existing] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: { role: true, country: true, dateNaissance: true, kycStatus: true, avatarPath: true },
    }),
    findPrimaryProfile(userId),
  ]);
  if (!user) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  // A13 — la barrière d'âge n'est plus ici (2026-09-24).
  //
  // Elle s'évaluait sur la FILIÈRE du compte, donc à l'enregistrement d'importe quel onglet,
  // y compris ceux qui ne disent rien du travail (une biographie, une ville). Or la filière dit
  // COMMENT on exerce, pas QUEL travail on fait : depuis que « Prestataire indépendant » a
  // remplacé « Expert digital », elle ne délimite plus rien, et un électricien pouvait s'y
  // déclarer sans jamais rencontrer le contrôle.
  //
  // Le contrôle est descendu au MÉTIER, juste en dessous : c'est là que la catégorie est
  // connue, et c'est la catégorie qui dit le travail.

  // ⚠️ Pas de prisma.profile.upsert({ where: { userId } }) : depuis le passage multi-profils
  // (2026-08-06), Profile n'a plus de contrainte unique sur userId seul — seulement le
  // couple userId_label (@@unique([userId, label])). `where: { userId }` ne compile même
  // pas contre le type ProfileWhereUniqueInput généré ; en JS non strictement vérifié au
  // runtime ça levait une PrismaClientValidationError non interceptée = 500 systématique,
  // sans exception, sur CHAQUE tentative d'enregistrement du profil ("Domaine
  // d'intervention" ne pouvait jamais être sauvegardé).
  //
  // `findPrimaryProfile` (2026-09-23) remplace le findFirst({ where: { userId } }) recopié
  // ici et dans les autres routes profil : sans `orderBy`, PostgreSQL ne garantissait pas
  // de rendre toujours le même profil, et l'écran pouvait afficher un autre métier que
  // celui qu'on venait d'enregistrer. (Lu plus haut, en parallèle du compte.)

  // ── Le métier du catalogue fait foi (2026-09-23) ────────────────────────────────────────
  //
  //`mainDomain` ne stockait que le LIBELLÉ du métier, exactement comme `Mission.domaine`.
  // Un libellé suffit à rapprocher, mais il ne dit pas de quelle CATÉGORIE il vient : à la
  // réédition, la cascade de l'onglet Domaines se rouvrait vide et le profil ne pouvait plus
  // être reclassé proprement. La clé étrangère répare ça.
  //
  // Et, comme pour les missions, c'est la FK qui commande : le libellé envoyé par l'écran est
  // IGNORÉ au profit de celui du catalogue. Un écran qui se trompe — ou un appel direct — ne
  // peut donc pas inscrire un métier de fantaisie, ni faire diverger l'affichage du
  // rapprochement. Un métier inconnu est un refus, pas un enregistrement silencieux.
  //
  // Les profils antérieurs gardent leur texte seul : aucun backfill ne peut deviner de quel
  // métier il venait, et l'inventer serait pire que l'absence.
  let mainDomain = parsed.data.mainDomain;
  if (parsed.data.metierId) {
    const metier = await prisma.metier.findUnique({ where: { id: parsed.data.metierId } });
    if (!metier) {
      return NextResponse.json({ error: "metier_not_found" }, { status: 400 });
    }
    mainDomain = metier.libelle;

    // A13 — la barrière d'âge se dresse sur la CATÉGORIE du métier qu'on vient de choisir
    // (2026-09-24). Un métier n'est contrôlé que si un administrateur a marqué sa catégorie
    // dans la taxonomie — le seuil, lui, reste celui configuré par pays pour la filière du
    // compte. La distinction des refus est conservée : un âge INCONNU n'est pas un âge
    // insuffisant, et l'identité déjà vérifiée n'a plus rien à vérifier.
    const ageOk = await isCategorieAgeOk({
      categorieId: metier.categorieId,
      role: user.role,
      country: user.country,
      dateNaissance: user.dateNaissance,
      kycVerified: user.kycStatus === "verifie",
    });
    if (!ageOk.ok) {
      const error =
        ageOk.reason === "no_birth_date"
          ? "kyc_required_for_age"
          : "profile_below_minimum_age";
      return NextResponse.json({ error }, { status: 403 });
    }
  }

  // Métiers secondaires (2026-12-20) : tous dans le catalogue, et jamais le métier principal
  // (qui ouvre déjà ses missions) — retiré silencieusement plutôt que refusé.
  let secondaryMetierIds = parsed.data.secondaryMetierIds;
  if (secondaryMetierIds !== undefined) {
    const principal = parsed.data.metierId ?? existing?.metierId ?? null;
    secondaryMetierIds = secondaryMetierIds.filter((id) => id !== principal);
    if (secondaryMetierIds.length > 0) {
      const found = await prisma.metier.count({ where: { id: { in: secondaryMetierIds } } });
      if (found !== secondaryMetierIds.length) {
        return NextResponse.json({ error: "metier_not_found" }, { status: 400 });
      }
    }
  }

  // `Profile.mainDomain` est NON NULL en base, mais `profileSchema.mainDomain` est devenu
  // facultatif (2026-09-23) pour que les onglets du formulaire s'enregistrent séparément :
  // saisir sa biographie ne doit pas obliger à renvoyer son métier. L'exigence vit donc ici,
  // à l'endroit qui sait s'il y a déjà un profil — et elle ne vaut que pour la création.
  // Elle porte sur le libellé EFFECTIF : choisir un métier du catalogue suffit, même sans
  // renvoyer `mainDomain`.
  if (!existing && !mainDomain) {
    return NextResponse.json(
      {
        error: "main_domain_required",
        message: "Choisissez votre métier principal (onglet Domaines) avant d'enregistrer cette section.",
      },
      { status: 400 },
    );
  }

  // Le libellé dérivé remplace celui de l'écran, et la clé du métier inconnu est écartée.
  // Une clé absente laisse les colonnes intactes : l'onglet Localisation ne connaît pas le
  // métier et ne doit pas l'effacer.
  // Artisan / manœuvre (2026-12-20, src/lib/on-site-only.ts) : présentiel seul. Filière du
  // compte, ou type de prestataire (envoyé, sinon déjà enregistré, sinon dérivé du compte).
  const effectiveKind = parsed.data.providerKind ?? existing?.providerKind ?? providerKindForRole(user.role);
  const onSiteOnly = isOnSiteOnlyRole(user.role) || isOnSiteOnlyProviderKind(effectiveKind);
  // Les modes déjà enregistrés sont aussi nettoyés quand l'onglet Présentation fait passer le
  // profil en artisan / manœuvre sans renvoyer les modes.
  const workModes =
    parsed.data.workModes !== undefined
      ? sanitizeWorkModes(onSiteOnly, parsed.data.workModes)
      : onSiteOnly && existing && existing.workModes.some((m) => m !== "presentiel")
        ? sanitizeWorkModes(true, existing.workModes)
        : onSiteOnly && !existing
          ? ["presentiel"]
          : undefined;
  const data = {
    ...parsed.data,
    ...(mainDomain ? { mainDomain } : {}),
    ...(workModes !== undefined ? { workModes: workModes as WorkMode[] } : {}),
    ...(secondaryMetierIds !== undefined ? { secondaryMetierIds } : {}),
  };
  const profile = existing
    ? await prisma.profile.update({ where: { id: existing.id }, data })
    : await prisma.profile.create({
        data: {
          userId,
          label: "Principal",
          isDefault: true,
          // Type de prestataire repris du type d'activité choisi à l'activation (2026-12-18).
          providerKind: providerKindForRole(user.role) ?? undefined,
          ...data,
          mainDomain: data.mainDomain!,
        },
      });

  // Pourcentage à jour joint à la réponse (2026-12-10) : l'écran passe à l'étape suivante sans
  // refaire un GET /api/profile/completion. Les champs du profil restent à la racine, comme avant.
  const completion = await providerCompletionOf(profile, user.avatarPath);
  return NextResponse.json({ ...profile, completion });
}

// US-305 (Phase 3) : niveau et expérience purement auto-déclarés, aucun calcul serveur.
export async function PATCH(req: Request) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  }
  const userId = (session.user as typeof session.user & { id: string }).id;

  const body = await req.json().catch(() => null);
  const parsed = declaredLevelSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_payload", details: parsed.error.flatten() }, { status: 400 });
  }

  // Même correctif qu'au POST ci-dessus : { where: { userId } } n'est pas une clé unique valide.
  const existing = await findPrimaryProfile(userId);
  if (!existing) {
    return NextResponse.json({ error: "profile_required" }, { status: 409 });
  }
  const profile = await prisma.profile.update({
    where: { id: existing.id },
    data: parsed.data,
  });

  return NextResponse.json(profile);
}

export async function GET() {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  }
  const userId = (session.user as typeof session.user & { id: string }).id;

  // Même correctif : { where: { userId } } n'est plus une clé unique valide depuis le
  // passage multi-profils — findPrimaryProfile() n'a besoin d'aucune contrainte unique.
  const profile = await findPrimaryProfile(userId);
  if (!profile) return NextResponse.json({ error: "not_found" }, { status: 404 });

  return NextResponse.json(profile);
}
