import { isArchived } from "@/lib/mission-archive";
import { checkMetierEligibility, declaredMetierIds, isMetierRestrictedRole, metierEligibilityMessage } from "@/lib/metier-eligibility";
import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { PLACE_TAKING_ENGAGEMENT, placesRecherchees } from "@/lib/mission-expiry";
import { contractPrice } from "@/lib/escrow";
import { missionFunds } from "@/lib/mission-funds";
import { isVirtualPspEnabled } from "@/lib/psp-virtual";
import { clientPaymentReliability } from "@/lib/client-abandons";
import { fullyValidatedMissionIds } from "@/lib/mission-completion-query";
import { maskContacts } from "@/lib/public-mission";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  }
  const userId = (session.user as typeof session.user & { id: string }).id;
  const { id } = await params;

  // `client` inclus ici uniquement pour l'affichage (bulle de messagerie côté prestataire,
  // src/components/chat/MessageBubble.tsx — l'interlocuteur du client propriétaire est
  // toujours non ambigu, contrairement au sens client→prestataire qui peut avoir plusieurs
  // candidats). `_count.proposals` : comptage sûr du nombre de candidatures, sans exposer
  // leur contenu (montants/positions des autres candidats) à qui appelle cette route — voir
  // la carte client de /missions/[id]/devis (page "Offre de candidature").
  const mission = await prisma.mission.findUnique({
    where: { id },
    include: {
      client: { select: { id: true, firstname: true, lastname: true, avatarPath: true, country: true, kycStatus: true, createdAt: true } },
      _count: { select: { proposals: true, engagements: { where: PLACE_TAKING_ENGAGEMENT } } },
      // Annonce et engagements (2026-11-10) : l'annonce d'origine d'un engagement, et les
      // engagements d'une annonce avec le prestataire retenu sur chacun.
      parentMission: { select: { id: true, titre: true } },
      engagements: {
        // Un engagement annulé (désistement, 2026-11-11) ne compte plus parmi les retenus.
        where: PLACE_TAKING_ENGAGEMENT,
        select: {
          id: true,
          status: true,
          createdAt: true,
          proposals: { select: { provider: { select: { id: true, firstname: true, lastname: true, avatarPath: true } } }, take: 1 },
        },
        orderBy: { createdAt: "asc" },
      },
      // Uniquement pour dériver contractPrice / escrowHoldStatus côté serveur — jamais
      // renvoyés bruts (voir le return ci-dessous, où le termsSnapshot est retiré).
      contract: {
        select: {
          termsSnapshot: true,
          escrowOperations: { select: { instructionType: true, status: true, pspReference: true, jalonId: true, amount: true } },
          validationMode: true,
          siteManagerId: true,
          providerId: true,
        },
      },
    },
  });
  if (!mission) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  // Stats réelles du client (carte "Client" de /missions/[id]/devis) — note moyenne (Review,
  // targetId = client, même agrégat que public-profile) et missions clôturées EN TANT QUE
  // CLIENT (clientId, pas providerId — l'agrégat de public-profile compterait toujours 0
  // pour un client, il est provider-only).
  const [clientReviews, clientMissionsCompleted, clientReliability] = await Promise.all([
    prisma.review.findMany({ where: { targetId: mission.clientId, suspendu: false }, select: { note: true } }),
    prisma.mission.count({ where: { clientId: mission.clientId, status: "cloturee" } }),
    // Fiabilité de paiement, formulée de façon neutre (2026-11-27, src/lib/client-abandons.ts).
    clientPaymentReliability(mission.clientId),
  ]);
  const clientStats = {
    averageRating: clientReviews.length ? clientReviews.reduce((s, r) => s + r.note, 0) / clientReviews.length : null,
    missionsCompleted: clientMissionsCompleted,
    memberSince: mission.client?.createdAt ?? null,
    kycVerified: mission.client?.kycStatus === "verifie",
    paymentReliability: clientReliability,
  };

  // Prix contractuel et statut du séquestre, dérivés CÔTÉ SERVEUR pour la page escrow. Le
  // client affiche le montant réellement séquestré (le prix du contrat = proposition
  // acceptée), pas le budget publié — et sait si une instruction HOLD est déjà en vol
  // (auto-déclenchée à la contre-signature) pour ne pas proposer un second paiement.
  const contract = mission.contract;
  const contractPriceVal = contract
    ? contractPrice({ mission, termsSnapshot: contract.termsSnapshot })
    : null;
  // Délai convenu = delaiJours figé dans le contrat (respecte delaiPropose de la
  // contre-proposition, sinon retombe sur mission.delaiJours) — pour que la page mission
  // affiche le délai réellement contracté dès que le contrat existe.
  const contractDelaiJours = (contract?.termsSnapshot as { delaiJours?: number } | null)?.delaiJours ?? null;
  // Hors jalon : le HOLD d'un seul jalon ne dit rien du financement du contrat. Celui qui attend
  // son autorisation d'abord, pour que l'écran de paiement puisse le reprendre.
  const holds = contract?.escrowOperations.filter((op) => op.instructionType === "hold") ?? [];
  const holdOp = holds.find((op) => op.status === "pending" && !op.jalonId && !op.pspReference?.startsWith("hold_recharge_")) ?? holds[0];
  const escrowHoldStatus = holdOp?.status ?? null;
  // PSP virtuelle (développement uniquement) : référence du HOLD en attente, pour que la page
  // séquestre propose d'autoriser le paiement sur l'écran Mobile Money simulé. Jamais exposée
  // en production — le vrai PSP pilote son propre flux.
  const escrowHoldReference =
    holdOp?.status === "pending" && isVirtualPspEnabled() ? (holdOp.pspReference ?? null) : null;
  const { contract: _contract, engagements, ...missionRest } = mission;
  const isOwner = mission.clientId === userId;
  // Travail validé à 100 % (2026-11-28, src/lib/mission-completion.ts) — réservé aux parties :
  // l'avancement du travail ne regarde pas un simple visiteur ou un candidat écarté.
  const isParty =
    !!contract && (isOwner || contract.providerId === userId || (contract.validationMode === "opr" && contract.siteManagerId === userId));
  const workValidated = isParty ? (await fullyValidatedMissionIds([mission.id])).has(mission.id) : undefined;

  // Artisan (2026-12-20, src/lib/metier-eligibility.ts) : la fiche dit d'emblée si la mission
  // relève de ses métiers, au lieu de laisser découvrir le refus au clic sur « Candidater ».
  // Même règle que la garde de candidature, qui reste seule à engager.
  const viewerRole = (session.user as { role?: string }).role;
  let metierEligibility: { ok: true } | { ok: false; reason: string; message: string } | undefined;
  if (!isOwner && isMetierRestrictedRole(viewerRole) && mission.metierId) {
    const profiles = await prisma.profile.findMany({ where: { userId }, select: { metierId: true, secondaryMetierIds: true } });
    const res = checkMetierEligibility({ role: viewerRole, missionMetierId: mission.metierId, providerMetierIds: declaredMetierIds(profiles) });
    if (res.ok) metierEligibility = res;
    else {
      const metier = await prisma.metier.findUnique({ where: { id: mission.metierId }, select: { libelle: true } });
      metierEligibility = { ok: false, reason: res.reason, message: metierEligibilityMessage(res.reason, metier?.libelle ?? mission.domaine) };
    }
  }

  return NextResponse.json({
    ...missionRest,
    metierEligibility,
    // Nombre de candidatures : interne au client propriétaire (2026-12-16). Un prestataire ou un
    // visiteur connecté ne reçoit que le décompte des retenus.
    _count: isOwner ? mission._count : { engagements: mission._count.engagements },
    // Cahier des charges (2026-12-16) : coordonnées masquées hors parties, comme sur la fiche
    // publique — un candidat ne doit pas joindre le client hors plateforme.
    cahierDesCharges:
      mission.cahierDesCharges && !isOwner && !isParty ? maskContacts(mission.cahierDesCharges) : mission.cahierDesCharges,
    contractPrice: contractPriceVal,
    contractDelaiJours,
    escrowHoldStatus,
    escrowHoldReference,
    isOwner,
    workValidated,
    // Argent confirmé par le PSP, pour les seules parties au contrat.
    funds: isParty ? missionFunds(contract!.escrowOperations) : undefined,
    // Places de l'annonce (2026-11-10, src/lib/mission-expiry.ts) — publiques : elles disent au
    // prestataire combien de profils le client cherche et combien il en a déjà retenus.
    placesRecherchees: placesRecherchees(mission),
    prestatairesRetenus: mission._count.engagements,
    // Qui a été retenu : réservé au client.
    // Archivage (2026-11-29, src/lib/mission-archive.ts) : un engagement définitivement clôturé
    // quitte la liste — il ne vit plus que dans les Archives. Il reste compté parmi les retenus
    // (`prestatairesRetenus`) : sa place a bien été pourvue.
    engagements: isOwner
      ? engagements
          .filter((e) => !isArchived(e.status))
          .map((e) => ({ id: e.id, status: e.status, createdAt: e.createdAt, provider: e.proposals[0]?.provider ?? null }))
      : undefined,
    archivedEngagements: isOwner ? engagements.filter((e) => isArchived(e.status)).length : undefined,
    // Mode OPR (2026-10-01) : le responsable de chantier désigné sur le CONTRAT ouvre la mission
    // dans sa vue de vérification. L'identifiant du responsable n'est pas exposé à tous.
    isSiteManager:
      !!contract && contract.validationMode === "opr" && !!contract.siteManagerId && contract.siteManagerId === userId,
    // Prestataire PARTIE au contrat (2026-11-11) — distinct d'un simple candidat ou visiteur.
    // Sert au bandeau de suivi : la médiation et l'avis ne sont proposés qu'aux deux parties,
    // seules admises par leurs routes. L'identifiant du prestataire n'est pas exposé pour autant.
    isContractProvider: !!contract && contract.providerId === userId,
    siteManagerId: mission.clientId === userId ? mission.siteManagerId : undefined,
    clientStats,
  });
}
