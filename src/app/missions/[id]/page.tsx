"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { PROFESSIONAL_TYPE_LABELS } from "@/lib/provider-options";
import { useSession } from "next-auth/react";
import { MISSION_STATUS_STYLE, isContractFullySigned } from "@/lib/mission-status";
import { COMPLETED_BADGE } from "@/lib/mission-completion";
import { applicationDeadlineLabel, isOpenForApplications } from "@/lib/mission-expiry";
import { missionsHrefForRole, candidaturesHrefForRole, archivesHrefForRole, type Role } from "@/lib/role-dashboard";
import { isArchived } from "@/lib/mission-archive";
import { DevisPanel, FixedPricePanel } from "@/components/devis/devis-panel";
import type { DevisProposalPayload } from "@/components/devis/types";
import { MessageBubble } from "@/components/chat/MessageBubble";
import { isProposalEngaged } from "@/lib/messaging-visibility";
import { fetchDedupe } from "@/lib/fetch-dedupe";
import ClientValidationWorkspace from "@/components/validation-client/ClientValidationWorkspace";
import { canOpenMediation } from "@/lib/mediation-rules";
import { VALIDATION_MODE_LABEL } from "@/lib/validation-mode";
import { ON_SITE_ONLY_MESSAGE, isModeAllowedForRole } from "@/lib/on-site-only";
import { EscrowAccountPanel } from "@/components/escrow/escrow-account-panel";
import { AttendancePanel } from "@/components/spot-time/attendance-panel";
import { getFinancingMode } from "@/lib/financing-modes";
import { fixedBudgetCap } from "@/lib/fixed-budget";
import { clientJalonsOf, clientPaymentSummary } from "@/lib/client-payment-model";
import { riskLevelLabel } from "@/lib/metier-risk";
import { ATTENDANCE_VALIDATION_LABEL } from "@/lib/spot-time";
import { PublicMissionView } from "@/components/mission/PublicMissionView";
import { ProposalApplyForm, timeTermsOf } from "@/components/mission/ProposalApplyForm";
import { HeldProposalSummary, type HeldProposalDraft } from "@/components/mission/HeldProposalSummary";
import type { PublicMission } from "@/lib/public-mission";
import { personFullName } from "@/lib/person-name";
import { ArrowRight, Calendar, Clock, FileText, MapPin, Scale, ShieldCheck } from "lucide-react";
import { Avatar } from "@/components/avatar";
import { categoryColor } from "@/components/dashboard/proto-ui";
import { heldCandidatureHref } from "@/components/dashboard/nav";
import { isClosedAnnonceStatus } from "@/lib/mission-expiry";
import { closedAnnonceHref } from "@/lib/proposal-choice";
import { EngagementDeadlinePanel } from "@/components/engagement/EngagementDeadlinePanel";
import { StartPanel } from "@/components/engagement/StartPanel";
import { PAYMENT_RELIABILITY_LABEL, type PaymentReliability } from "@/lib/client-abandons-rules";
import { MissionSpecSection } from "@/components/mission/MissionSpecSection";

type OfferDetail = {
  id: string;
  titre: string;
  description: string;
  montant: number;
  currency: string;
  status: string;
  sentAt: string | null;
  createdAt: string;
  mission: { id: string };
};

// Mêmes libellés que OffresSection.tsx (dashboard prestataire) — une seule source de vérité
// pour l'affichage du statut d'une offre serait préférable, mais les deux vues restent
// suffisamment petites pour que la duplication documentée soit acceptable ici.
const OFFER_STATUS_LABEL: Record<string, string> = {
  brouillon: "Reçue",
  envoyee: "Reçue",
  acceptee: "Acceptée",
  refusee: "Refusée",
  annulee: "Refusée",
  expiree: "Expirée",
};

type MissionDetail = {
  id: string;
  /** Prestataire titulaire du contrat de cette mission (GET /api/missions/[id]). */
  isContractProvider?: boolean;
  titre: string;
  description: string;
  /** Texte du cahier des charges (masqué de ses coordonnées hors parties, 2026-12-16). */
  cahierDesCharges?: string | null;
  domaine: string;
  budget: number;
  currency: string;
  delaiJours: number;
  // Dérivés serveur de GET /api/missions/[id] (voir src/app/api/missions/[id]/route.ts) : le
  // prix et le délai réellement CONVENUS (figés au contrat = proposition acceptée), dès que le
  // contrat existe — sinon null (la page retombe sur budget/delaiJours publiés).
  contractPrice: number | null;
  contractDelaiJours: number | null;
  riskLevel: string;
  insuranceRequired: boolean;
  status: string;
  clientId: string;
  // Fiabilité de paiement du client, neutre (2026-11-27, src/lib/client-abandons-rules.ts).
  clientStats?: { paymentReliability?: PaymentReliability | null };
  client: { id: string; firstname: string | null; lastname: string | null; avatarPath: string | null; country?: string | null; kycStatus?: string | null; createdAt?: string } | null;
  createdAt: string;
  isOwner: boolean;
  /** Travail validé à 100 % — parties du contrat uniquement (src/lib/mission-completion.ts). */
  workValidated?: boolean;
  ville?: string | null;
  /** distance | presentiel | hybride — artisans et manœuvres : présentiel seul (src/lib/on-site-only.ts). */
  mode?: string | null;
  /** Artisan : la mission relève-t-elle de ses métiers ? (src/lib/metier-eligibility.ts) */
  metierEligibility?: { ok: true } | { ok: false; reason: string; message: string };
  quartier?: string | null;
  professionalType: string | null;
  requiredLevel: string | null;
  budgetType: string | null;
  financingModeKey: string | null;
  imposedFinancingModeKey?: string | null;
  clientJalons?: unknown;
  budgetMin?: number | null;
  budgetMax?: number | null;
  timeRate: number | null;
  timeMaxQuantity: number | null;
  attendanceValidation: "totale" | "partielle" | null;
  validationMode: "client" | "opr";
  isSiteManager?: boolean;
  tags: string[];
  maxRevisionRounds: number;
  dateExpiration: string | null;
  // Annonce et engagements (2026-11-10).
  parentMissionId?: string | null;
  parentMission?: { id: string; titre: string } | null;
  placesRecherchees?: number;
  prestatairesRetenus?: number;
  engagements?: {
    id: string;
    status: string;
    createdAt: string;
    provider: { id: string; firstname: string | null; lastname: string | null; avatarPath: string | null } | null;
  }[];
  /** Engagements définitivement clôturés, retirés de la liste : ils sont dans les Archives. */
  archivedEngagements?: number;
};

// Libellés alignés sur les filières (source unique : src/lib/provider-options.ts). Le client
// qui choisit la cible d'une mission doit lire les mêmes mots que le prestataire qui choisit
// sa filière.
const PROFESSIONAL_TYPE_LABEL: Record<string, string> = PROFESSIONAL_TYPE_LABELS;

const BUDGET_TYPE_LABEL: Record<string, string> = {
  FIXED: "Prix fixe",
  // Mêmes mots que le « Modèle de contrat » du formulaire de publication (2026-09-28).
  RATE: "Au temps",
  QUOTE: "Devis",
};

// Statuts où le séquestre est l'étape active côté client (contrat signé → paiement en
// cours/terminé) : la page mission expose l'accès au séquestre au même rythme que le statut
// réel de la mission.
const ESCROW_ACTIVE_STATUSES = new Set([
  "contrat_signe",
  "fonds_sous_sequestre",
  "en_cours",
  "livrable_soumis",
  "validee",
  "mediation_ouverte",
]);



// Détail d'une mission — accessible au client propriétaire et aux prestataires.
// Affiche le statut, les informations clés et les actions disponibles.
export default function MissionDetailPage() {
  const params = useParams();
  const router = useRouter();
  const missionId = params.id as string;
  // Candidat ciblé par le bouton "Contacter" de la liste de candidatures (section
  // « Candidature ») — lu via window.location plutôt que useSearchParams pour rester un
  // simple useEffect, sans exiger de Suspense boundary (même convention que profile/page.tsx).
  const [requestedProviderId, setRequestedProviderId] = useState<string | null>(null);
  // `?candidater=1` (2026-11-03) : bouton « Candidater » des cartes de l'accueil. Le visiteur
  // passe par la connexion (ou l'inscription) et revient ici avec le formulaire déjà ouvert.
  const [wantsToApply, setWantsToApply] = useState(false);
  // `?chat=1` (2026-11-11) : bouton « Ouvrir le chat » des cartes de candidature — la bulle de
  // messagerie avec le candidat ciblé (`providerId`) s'ouvre directement.
  const [wantsChat, setWantsChat] = useState(false);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    setRequestedProviderId(q.get("providerId"));
    setWantsChat(q.get("chat") === "1");
    setWantsToApply(q.get("candidater") === "1");
  }, []);
  const { data: session, status: sessionStatus } = useSession();
  const userId = (session?.user as { id?: string } | undefined)?.id;
  const role = (session?.user as { role?: string } | undefined)?.role;
  const isClient = role === "client";
  const isAdmin = (session?.user as { isAdmin?: boolean } | undefined)?.isAdmin === true;
  const missionsHref = missionsHrefForRole(role as Parameters<typeof missionsHrefForRole>[0]);

  const [mission, setMission] = useState<MissionDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [myProposal, setMyProposal] = useState<DevisProposalPayload | null | undefined>(undefined);
  const [myOffer, setMyOffer] = useState<OfferDetail | null | undefined>(undefined);
  // Candidatures reçues — affiché au client propriétaire (pastille "Statut • N candidatures",
  // façon maquette) ET utilisé pour résoudre l'interlocuteur non ambigu de la bulle de
  // messagerie (section H) quand le client a plusieurs candidats.
  const [proposals, setProposals] = useState<DevisProposalPayload[] | null>(null);
  const proposalsCount = proposals?.length ?? null;
  const [offerRespondError, setOfferRespondError] = useState<string | null>(null);
  const [respondingOffer, setRespondingOffer] = useState(false);

  // Candidature à prix fixe/taux retenue faute de KYC vérifié (brouillon serveur,
  // src/lib/proposal-drafts.ts) : `undefined` tant qu'on ne sait pas, `null` s'il n'y en a pas.
  // Le formulaire lui-même vit dans ProposalApplyForm (fiche mission et page de mise à jour).
  const [heldDraft, setHeldDraft] = useState<HeldProposalDraft | null | undefined>(undefined);
  useEffect(() => {
    if (myProposal !== null) return;
    let stale = false;
    fetch(`/api/proposal-drafts?missionId=${encodeURIComponent(missionId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { kycVerified: boolean; items: { kind: string; payload: Record<string, unknown>; updatedAt: string }[] } | null) => {
        if (stale) return;
        const item = d && !d.kycVerified ? d.items.find((i) => i.kind === "proposal") : undefined;
        setHeldDraft(item ? { payload: item.payload, updatedAt: item.updatedAt } : null);
      })
      .catch(() => {
        if (!stale) setHeldDraft(null);
      });
    return () => {
      stale = true;
    };
  }, [myProposal, missionId]);

  // Mémoïsées : elles sont passées en `onChanged` à deux panneaux enfants (lignes 572/741),
  // et une nouvelle identité à chaque rendu y relançait des effets. Elles ne dépendent que de
  // l'identité de la session et de la mission — donc rien qui bouge en cours de page.
  const loadMyOffer = useCallback(async () => {
    if (!userId || isClient) {
      setMyOffer(null);
      return;
    }
    try {
      const res = await fetchDedupe("/api/offers");
      const data = res.ok ? await res.json() : { items: [] };
      const found = (data.items ?? []).find((o: OfferDetail) => o.mission.id === missionId);
      setMyOffer(found ?? null);
    } catch {
      setMyOffer(null);
    }
  }, [userId, isClient, missionId]);

  async function respondToOffer(action: "accept" | "decline") {
    if (!myOffer) return;
    setRespondingOffer(true);
    setOfferRespondError(null);
    const res = await fetch(`/api/offers/${myOffer.id}/${action}`, { method: "POST" });
    setRespondingOffer(false);
    if (!res.ok) {
      setOfferRespondError("Échec de l'envoi de votre réponse. Réessayez.");
      return;
    }
    // Offre acceptée : le prestataire est retenu, son parcours se poursuit sur l'ENGAGEMENT
    // créé pour lui (2026-11-10) — l'offre et la candidature l'y ont suivi.
    const { engagementId } = (await res.json().catch(() => ({}))) as { engagementId?: string | null };
    if (action === "accept" && engagementId) {
      router.push(`/missions/${engagementId}`);
      return;
    }
    await loadMyOffer();
  }

  const loadMyProposal = useCallback(async () => {
    if (!userId || isClient) {
      setMyProposal(null);
      return;
    }
    try {
      const res = await fetchDedupe(`/api/missions/${missionId}/my-proposal`);
      setMyProposal(res.ok ? await res.json() : null);
    } catch {
      setMyProposal(null);
    }
  }, [userId, isClient, missionId]);

  useEffect(() => {
    fetchDedupe(`/api/missions/${missionId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then(setMission)
      .finally(() => setLoading(false));
  }, [missionId]);

  useEffect(() => {
    loadMyProposal();
  }, [loadMyProposal]);

  useEffect(() => {
    loadMyOffer();
  }, [loadMyOffer]);

  useEffect(() => {
    if (!mission?.isOwner) return;
    fetchDedupe(`/api/missions/${missionId}/proposals`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setProposals(d.items ?? []))
      .catch(() => {});
  }, [missionId, mission?.isOwner]);

  // Retour ici après connexion : la mission elle-même, avec l'intention de candidater conservée.
  const selfHref = `/missions/${missionId}${wantsToApply ? "?candidater=1" : ""}`;

  // Visiteur venu par « Candidater » : l'API refuse la mission sans session — on l'envoie se
  // connecter (ou s'inscrire depuis /signin), retour ici ensuite.
  useEffect(() => {
    if (wantsToApply && sessionStatus === "unauthenticated" && !loading && !mission) {
      router.replace(`/signin?callbackUrl=${encodeURIComponent(selfHref)}`);
    }
  }, [wantsToApply, sessionStatus, loading, mission, router, selfHref]);

  // Fiche PUBLIQUE (2026-11-09) : un visiteur non connecté lit une mission publiée — champs
  // filtrés par le serveur (src/lib/public-mission.ts). `undefined` = pas encore demandée,
  // `null` = mission non publique (brouillon, engagée, inexistante).
  const [publicMission, setPublicMission] = useState<PublicMission | null | undefined>(undefined);
  useEffect(() => {
    if (wantsToApply || sessionStatus !== "unauthenticated" || loading || mission) return;
    let alive = true;
    fetch(`/api/missions/${missionId}/public`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => alive && setPublicMission(d))
      .catch(() => alive && setPublicMission(null));
    return () => {
      alive = false;
    };
  }, [wantsToApply, sessionStatus, loading, mission, missionId]);

  // Prestataire de retour avec `?candidater=1` : le formulaire s'ouvre de lui-même
  // (ProposalApplyForm, openInitially) et le bloc est amené à l'écran, une seule fois.
  const [applyIntentHandled, setApplyIntentHandled] = useState(false);
  useEffect(() => {
    if (!wantsToApply || applyIntentHandled || !mission || myProposal === undefined) return;
    if (mission.budgetType !== "QUOTE" && myProposal === null && heldDraft === undefined) return;
    setApplyIntentHandled(true);
    // Mission au devis, aucun devis encore (2026-12-18) : on va droit à la page de soumission —
    // la carte intermédiaire « Candidater avec un devis » n'existe plus.
    if (mission.budgetType === "QUOTE" && myProposal === null && !mission.isOwner && !isClient && isOpenForApplications(mission) && isModeAllowedForRole(role, mission.mode) && mission.metierEligibility?.ok !== false) {
      router.replace(`/missions/${mission.id}/devis`);
      return;
    }
    requestAnimationFrame(() => document.getElementById("candidater")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }, [wantsToApply, applyIntentHandled, mission, myProposal, heldDraft, isClient, role, router]);

  // Annonce CLOSE (2026-12-30) : elle n'a ni contrat ni livrable. Elle affichait pourtant l'écran de
  // validation, en double de celui de l'engagement — on mène désormais au prestataire retenu.
  const closedHref = mission?.isOwner && isClosedAnnonceStatus(mission.status) ? closedAnnonceHref(mission.id, mission.engagements ?? []) : null;
  useEffect(() => {
    if (closedHref) router.replace(closedHref);
  }, [closedHref, router]);

  if (loading || closedHref) return <div className="min-h-screen bg-[#F6F5FA] flex items-center justify-center text-[14px] text-[#6B6478]">Chargement...</div>;
  // Visiteur non connecté : l'API répond 401, la mission reste donc nulle — annoncer
  // « Mission introuvable » désignait alors une cause fausse (la mission existe, c'est la
  // session qui manque) et laissait l'utilisateur sans moyen d'aller plus loin. On l'envoie
  // se connecter, avec retour sur cette mission.
  if (!mission && sessionStatus === "unauthenticated") {
    // Venu par « Candidater » : direction la connexion sans étape intermédiaire (effet plus haut).
    if (wantsToApply) return <div className="min-h-screen bg-[#F6F5FA] flex items-center justify-center text-[14px] text-[#6B6478]">Redirection vers la connexion...</div>;
    if (publicMission === undefined) return <div className="min-h-screen bg-[#F6F5FA] flex items-center justify-center text-[14px] text-[#6B6478]">Chargement...</div>;
    if (publicMission) return <PublicMissionView mission={publicMission} />;
    // Mission non publique (engagée, clôturée…) : seules ses parties la consultent, connectées.
    return (
      <div className="min-h-screen bg-[#F6F5FA] flex flex-col items-center justify-center gap-3 px-4 text-center">
        <p className="text-[14px] text-[#6B6478]">Connectez-vous pour consulter cette mission.</p>
        <Link
          href={`/signin?callbackUrl=${encodeURIComponent(selfHref)}`}
          className="inline-flex h-10 px-5 rounded-full bg-[#4C1D95] text-white text-[14px] font-semibold items-center"
          style={{ textDecoration: "none" }}
        >
          Se connecter
        </Link>
      </div>
    );
  }
  if (!mission) return <div className="min-h-screen bg-[#F6F5FA] flex items-center justify-center text-[14px] text-[#6B6478]">Mission introuvable.</div>;

  // Le CLIENT PROPRIÉTAIRE d'une mission ENGAGÉE (contrat existant, hors brouillon/publiée)
  // voit directement la vue « Validation Client » (vérification des preuves/livrables) dans
  // le chrome client — remplace le détail générique à cette adresse (2026-09-03),
  // correspondance du pattern prestataire missions/[id]/deliverable. Sur une mission encore
  // brouillon/publiée, le propriétaire garde le détail ci-dessous (gérer ses propositions).
  // Les prestataires/visiteurs gardent toujours le détail mission (candidature, offre,
  // livrable à soumettre…).
  if (mission.isOwner && mission.status !== "brouillon" && mission.status !== "publiee") {
    return <ClientValidationWorkspace missionId={mission.id} />;
  }
  // Mode OPR : le responsable de chantier désigné sur le contrat vérifie dans le même espace.
  if (mission.isSiteManager) {
    return <ClientValidationWorkspace missionId={mission.id} role="site_manager" />;
  }

  // MISSION_STATUS_STYLE (src/lib/mission-status.ts) — même source que /missions et le
  // dashboard client, plutôt qu'une 3e copie locale qui, comme les deux précédentes,
  // omettait "fonds_sous_sequestre" et "validee" (statuts posés par le webhook PSP).
  // « Terminé » dès le travail validé à 100 % (2026-11-28), comme le bandeau de la page livrable.
  // Un litige ouvert n'est jamais masqué.
  const st =
    mission.workValidated && mission.status !== "mediation_ouverte"
      ? COMPLETED_BADGE
      : MISSION_STATUS_STYLE[mission.status as keyof typeof MISSION_STATUS_STYLE] ?? MISSION_STATUS_STYLE.brouillon;

  // Interlocuteur de la bulle de messagerie (section H) — non ambigu ET engagé :
  //   - prestataire (!isOwner) → le client, mais UNIQUEMENT s'il a lui-même candidaté et que
  //     la négociation est ouverte. Jusqu'ici la bulle s'affichait sur n'importe quelle
  //     mission consultée, y compris sans aucune candidature : n'importe quel prestataire
  //     pouvait ouvrir un canal vers n'importe quel client du catalogue.
  //   - client (isOwner) → le candidat visé par ?providerId= (bouton "Contacter" de la liste
  //     de candidatures), sinon le seul candidat s'il n'y en a qu'un, sinon aucune bulle
  //     (ambiguïté non résolue plutôt que de deviner lequel contacter) — et là aussi
  //     seulement si sa candidature est encore vivante.
  // Le prédicat est partagé et testé (src/lib/messaging-visibility.ts) plutôt que recopié ici.
  let interlocutor: { id: string; name: string; avatarPath: string | null } | null = null;
  if (!mission.isOwner && mission.client) {
    if (myProposal && isProposalEngaged(myProposal.status)) {
      const name = personFullName(mission.client) || "Client";
      interlocutor = { id: mission.client.id, name, avatarPath: mission.client.avatarPath };
    }
  } else if (mission.isOwner && proposals) {
    const targeted = requestedProviderId ? proposals.find((p) => p.provider.id === requestedProviderId) : null;
    const candidate = targeted ?? (proposals.length === 1 ? proposals[0] : null);
    if (candidate && isProposalEngaged(candidate.status)) {
      const name = personFullName(candidate.provider) || "Prestataire";
      interlocutor = { id: candidate.provider.id, name, avatarPath: candidate.provider.avatarPath ?? null };
    }
  }
  // Une seule vraie donnée de montant à mettre en avant dans la barre mobile : le devis en
  // cours si mode QUOTE, sinon la candidature à prix fixe/taux, sinon le budget de la mission.
  // Action du prestataire (2026-12-18) : au devis, « Soumettre un devis » mène à la page de
  // soumission, puis « Voir mon devis » une fois envoyé ; sinon « Candidater » ouvre le formulaire.
  // Artisan / manœuvre (2026-12-20) : missions en présentiel uniquement — ni candidature ni
  // devis sur une mission à distance ou hybride (refusé aussi par candidature-guard.ts).
  const modeBlocked = !mission.isOwner && !isClient && !isModeAllowedForRole(role, mission.mode);
  // Artisan hors de ses métiers (2026-12-20) : même traitement que le mode — pas de candidature,
  // une explication à la place (la garde serveur refuse de toute façon).
  const metierBlock = !mission.isOwner && !isClient && mission.metierEligibility && !mission.metierEligibility.ok ? mission.metierEligibility : null;
  const applyBlocked = modeBlocked || !!metierBlock;
  const canApply = !mission.isOwner && !isClient && isOpenForApplications(mission) && !applyBlocked;
  const applyCta: ApplyCta | null = !canApply || myProposal === undefined
    ? null
    : mission.budgetType === "QUOTE"
      ? myProposal === null
        ? { href: `/missions/${mission.id}/devis`, label: "Soumettre un devis" }
        : { href: "#candidater", label: "Voir mon devis" }
      : { href: "#candidater", label: myProposal ? "Voir ma candidature" : "Candidater" };
  const highlightAmount = myProposal?.devisData?.totalTTC ?? myProposal?.montant ?? mission.budget;
  // Le lien de retour ramène le prestataire vers SES candidatures (là où il vient
  // naturellement de cette page) plutôt que la liste générale des missions ; le client
  // (jamais candidat) garde "Retour aux missions" vers sa propre liste, inchangé.
  // Mission définitivement clôturée (2026-11-29, src/lib/mission-archive.ts) : elle a quitté
  // toutes les listes et ne vit plus que dans les Archives. Pour ses parties, la fiche devient
  // une pièce d'archive : fil d'Ariane et retour vers les Archives, plus de pilotage.
  const archived = isArchived(mission.status) && (mission.isOwner || !!mission.isContractProvider);
  const archivesHref = archivesHrefForRole(role as Role);
  const backHref = archived ? archivesHref : !isClient && !mission.isOwner ? candidaturesHrefForRole(role as Role) : missionsHref;
  const backLabel = archived ? "Retour aux archives" : !isClient && !mission.isOwner ? "Retour aux candidatures" : "Retour aux missions";

  return (
    <div className="min-h-screen bg-[#F6F5FA] text-[#191224]">
      <div className="fluid-doc [--fw:1200px] mx-auto px-4 lg:px-6 pb-[110px] lg:pb-10 pt-5 space-y-4">
        {/* Bandeau d'évolution (MissionTracker) retiré de la fiche mission (2026-11-24). Son accès
            à la médiation est repris en bas de la carte « Paiement protégé » (MissionAside). */}

        {/* Prestataire partie au contrat : échéance en cours, ou annulation pour défaut et
            relance proposée par le client (2026-11-27). */}
        {mission.isContractProvider && !archived && <EngagementDeadlinePanel missionId={mission.id} isClient={false} isProvider />}
        {mission.isContractProvider && !archived && <StartPanel missionId={mission.id} />}

        {archived && (
          <div role="status" className="rounded-2xl border border-[#E7E2F0] bg-white px-4 py-3 text-[14px] text-[#3F3850] flex flex-wrap items-center justify-between gap-2">
            <span>
              <span className="font-bold text-[#191224]">🗄 Mission clôturée et archivée.</span>{" "}
              Le prestataire a été payé. Fiche et contrat en lecture seule.
            </span>
            <span className="flex flex-wrap items-center gap-3">
              <Link href={`/missions/${mission.id}/reviews`} className="font-semibold text-[#4C1D95] hover:underline" style={{ textDecoration: "none" }}>
                ⭐ Donner un avis
              </Link>
              <Link href={archivesHref} className="font-semibold text-[#4C1D95] hover:underline" style={{ textDecoration: "none" }}>
                Voir les Archives →
              </Link>
            </span>
          </div>
        )}

        {/* Fil d'Ariane */}
        <div className="flex items-center gap-1.5 text-[13px] text-[#6B6478] flex-wrap">
          <Link href={archived ? archivesHref : missionsHref} className="hover:text-[#191224]" style={{ textDecoration: "none" }}>{archived ? "Archives" : "Missions"}</Link>
          <span>›</span>
          <span className="text-[#191224] font-medium">{mission.titre}</span>
        </div>

        {/* Maquette « fiche mission » (2026-11-11) : contenu principal à gauche, encadrés
            « Paiement protégé » et « Date limite » à droite. Toutes les sections d'action
            (candidature, devis, offre, pièces jointes, séquestre…) suivent dans la colonne
            principale, inchangées. */}
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px] items-start">
        <div className="min-w-0 space-y-4">

        {/* Fiche : en-tête dégradé + budget + description + conditions */}
        <article className="bg-white border border-[#E7E2F0] rounded-3xl overflow-hidden">
          <header className="p-5 lg:p-7 text-white" style={{ background: `linear-gradient(120deg, ${categoryColor(mission.domaine || mission.titre)}, #0f766e)` }}>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-[13px] font-bold bg-black/25 px-2.5 py-1 rounded-full">
                <span className="w-1.5 h-1.5 rounded-full bg-white" aria-hidden /> {st.label}{mission.domaine ? ` • ${mission.domaine.replace(/[-_]+/g, " ")}` : ""}
              </span>
              <span className="text-[12px] font-semibold bg-black/20 px-2 py-1 rounded-full">ID #{mission.id.slice(-8).toUpperCase()}</span>
            </div>
            <h1 className="font-display font-extrabold leading-[1.08] mt-3" style={{ fontSize: "clamp(24px, 3vw, 34px)" }}>{mission.titre}</h1>
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[14px] font-medium text-white/90">
              {(mission.ville || mission.client?.country) && (
                <span className="inline-flex items-center gap-1"><MapPin className="w-4 h-4" aria-hidden />{[mission.quartier, mission.ville].filter(Boolean).join(", ") || mission.client?.country}</span>
              )}
              <span className="inline-flex items-center gap-1"><Clock className="w-4 h-4" aria-hidden />{mission.contractDelaiJours ?? mission.delaiJours} jour{(mission.contractDelaiJours ?? mission.delaiJours) > 1 ? "s" : ""}{mission.contractDelaiJours ? " (contrat)" : ""}</span>
              <span className="inline-flex items-center gap-1"><Calendar className="w-4 h-4" aria-hidden />Publiée le {new Date(mission.createdAt).toLocaleDateString("fr-FR")}</span>
              <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[12px] font-bold ${mission.riskLevel === "high" ? "bg-[#FEECEB] text-[#B42318]" : mission.riskLevel === "medium" ? "bg-[#FFF6E3] text-[#B45309]" : "bg-white/20 text-white"}`}>
                Risque {riskLevelLabel(mission.riskLevel).toLowerCase()}
              </span>
              {mission.insuranceRequired && <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[12px] font-bold bg-[#FEECEB] text-[#B42318]">Assurance obligatoire</span>}
            </div>
          </header>

          <div className="p-5 lg:p-6 space-y-5">
            {/* Budget + candidatures */}
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                {/* Dès qu'une proposition est acceptée (contrat généré), le montant affiché est le
                    prix CONVENU (montant de la contre-proposition acceptée, figé au contrat), pas le
                    budget initialement publié — synchronisé sur le statut de la mission. */}
                <div className="text-[13px] text-[#6B6478]">
                  {mission.contractPrice
                    ? "Prix convenu (contrat)"
                    : mission.budgetType === "QUOTE" ? "Budget indicatif" : "Budget publié"}
                </div>
                <div className="font-display font-extrabold text-[#047857] leading-none mt-1" style={{ fontSize: "clamp(26px, 3.2vw, 34px)" }}>
                  {/* Au devis sans prix convenu : la fourchette indicative du client, ou « Sur
                      devis » — le budget enregistré y vaut 0 et s'affichait « 0 FCFA ». */}
                  {!mission.contractPrice && mission.budgetType === "QUOTE"
                    ? quoteBudgetLabel(mission.budgetMin, mission.budgetMax, mission.currency === "XOF" ? "FCFA" : mission.currency)
                    : `${(mission.contractPrice ?? mission.budget).toLocaleString("fr-FR")} ${mission.currency === "XOF" ? "FCFA" : mission.currency}`}
                </div>
                {!mission.contractPrice && timeTermsOf(mission) && mission.timeRate && (
                  <div className="text-[14px] text-[#6B6478] mt-1">
                    Plafond — {mission.timeRate.toLocaleString("fr-FR")} / {timeTermsOf(mission)!.unit.one} × {timeTermsOf(mission)!.maxQuantity}
                  </div>
                )}
              </div>
              {applyCta && (
                // Mobile : la carte « Date limite » passe sous le contenu — l'action reste en tête.
                <Link href={applyCta.href} className="lg:hidden inline-flex px-4 py-2 rounded-full bg-[#4C1D95] text-white text-[14px] font-bold hover:bg-[#3B1578]" style={{ textDecoration: "none" }}>
                  {applyCta.label}
                </Link>
              )}
              {mission.isOwner && mission.status === "publiee" && (
                <div className="text-right">
                  {proposalsCount !== null && <div className="text-[14px] font-bold text-[#191224]">{proposalsCount} candidature{proposalsCount > 1 ? "s" : ""}</div>}
                  <Link href={`/missions/${mission.id}/proposals`} className="mt-2 inline-flex px-4 py-2 rounded-full bg-[#4C1D95] text-white text-[14px] font-bold hover:bg-[#3B1578]" style={{ textDecoration: "none" }}>
                    {mission.budgetType === "QUOTE" ? "Voir les devis reçus" : "Voir les candidatures"}
                  </Link>
                </div>
              )}
            </div>

            {/* Engagement : la mission d'UN prestataire retenu sur une annonce (2026-11-10). */}
            {mission.parentMission && (
              <p className="text-[14px] text-[#4A4258]">
                Engagement issu de l&apos;annonce{" "}
                <Link href={`/missions/${mission.parentMission.id}`} className="font-semibold text-[#4C1D95] hover:underline">
                  « {mission.parentMission.titre} »
                </Link>
              </p>
            )}
            {/* Annonce : période de candidature et places (2026-11-10). */}
            {!mission.parentMissionId && (mission.status === "publiee" || isClosedAnnonceStatus(mission.status)) && (
              <AnnonceFacts mission={mission} />
            )}

            <p className="text-[15px] leading-[1.65] text-[#191224] whitespace-pre-wrap">{mission.description}</p>

            {/* Cahier des charges (2026-12-16) : texte, puis fichiers selon src/lib/mission-spec.ts. */}
            <MissionSpecSection missionId={mission.id} text={mission.cahierDesCharges} />

            {/* Conditions publiées */}
            <div>
              <h2 className="font-display font-bold text-[16px] text-[#191224] mb-3">Conditions de la mission</h2>
              <dl className="grid sm:grid-cols-2 gap-2 text-[14px]">
                <Condition label="Domaine" value={mission.domaine} />
                {mission.professionalType && (
                  <Condition label="Recherché" value={`${PROFESSIONAL_TYPE_LABEL[mission.professionalType] ?? mission.professionalType}${mission.requiredLevel ? ` — Niveau ${mission.requiredLevel}` : ""}`} />
                )}
                {mission.budgetType && <Condition label="Rémunération" value={BUDGET_TYPE_LABEL[mission.budgetType] ?? mission.budgetType} />}
                {/* Vérification / validation : condition d'exécution publiée — le prestataire sait,
                    avant de candidater, qui constatera son travail. */}
                <Condition
                  label="Vérification"
                  title={VALIDATION_MODE_LABEL[mission.validationMode ?? "client"].definition}
                  value={mission.validationMode === "opr" ? "OPR / responsable chantier — il vérifie, le client valide définitivement" : "Par le client lui-même"}
                />
                {/* Au temps, le mode fait partie des conditions publiées. Sinon, fixe ou par jalons
                    se décide dans le devis du prestataire (2026-10-01). */}
                {getFinancingMode(mission.financingModeKey ?? "")?.family === "temps" ? (
                  <>
                    <Condition label="Financement" value={getFinancingMode(mission.financingModeKey ?? "")!.label} />
                    <Condition
                      label="Pointage"
                      title={ATTENDANCE_VALIDATION_LABEL[mission.attendanceValidation ?? "partielle"].definition}
                      value={ATTENDANCE_VALIDATION_LABEL[mission.attendanceValidation ?? "partielle"].label}
                    />
                  </>
                ) : mission.budgetType ? (
                  <Condition label="Paiement" value={clientPaymentSummary(mission)} />
                ) : null}
              </dl>
              {/* Jalons définis par le client (2026-12-18) : le prestataire les chiffre dans son
                  devis et peut en ajouter après. */}
              {(clientJalonsOf(mission)?.length ?? 0) > 0 && (
                <div className="mt-3 rounded-2xl border border-[#E7E2F0] px-4 py-3">
                  <div className="text-[13px] text-[#6B6478] mb-1.5">Jalons définis par le client</div>
                  <ol className="space-y-1 text-[14px] text-[#191224] list-decimal pl-5">
                    {clientJalonsOf(mission)!.map((j, i) => (
                      <li key={i}>
                        {j.description}
                        {j.echeance && <span className="text-[#6B6478]"> — {j.echeance}</span>}
                      </li>
                    ))}
                  </ol>
                </div>
              )}
              {mission.tags && mission.tags.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {mission.tags.map((tag) => (
                    <span key={tag} className="inline-flex px-2.5 py-1 rounded-full bg-[#EFEAF8] text-[#4A4258] text-[13px] font-medium">{tag}</span>
                  ))}
                </div>
              )}
            </div>

            {/* Client de la mission */}
            {mission.client && (
              <div className="rounded-2xl bg-[#EFEAF8] p-4 flex items-center gap-3">
                <Avatar
                  src={mission.client.avatarPath ? `/api/users/${mission.client.id}/avatar` : null}
                  initials={((mission.client.firstname?.[0] ?? "") + (mission.client.lastname?.[0] ?? "")).toUpperCase() || "C"}
                  gradient="from-[#4C1D95] to-[#6D28D9]"
                  size={44}
                />
                <div className="min-w-0">
                  <div className="font-bold text-[15px] text-[#191224]">{personFullName(mission.client) || "Client"}{mission.isOwner ? " (vous)" : ""}</div>
                  <div className="text-[14px] text-[#6B6478] flex flex-wrap gap-x-1.5">
                    {mission.client.kycStatus === "verifie" && <span className="inline-flex items-center gap-1 font-semibold text-[#047857]"><ShieldCheck className="w-3.5 h-3.5" aria-hidden />Identité vérifiée</span>}
                    {mission.client.createdAt && <span>{mission.client.kycStatus === "verifie" ? "• " : ""}Membre depuis {new Date(mission.client.createdAt).toLocaleDateString("fr-FR", { month: "long", year: "numeric" })}</span>}
                  </div>
                  {!mission.isOwner && mission.clientStats?.paymentReliability && (
                    <div
                      className={`mt-0.5 text-[13px] ${mission.clientStats.paymentReliability === "honores" ? "text-[#047857]" : "text-[#92400E]"}`}
                      title="Sur les 12 derniers mois : sélections annulées faute de contre-signature ou de financement par le client"
                    >
                      {PAYMENT_RELIABILITY_LABEL[mission.clientStats.paymentReliability]}
                    </div>
                  )}
                </div>
              </div>
            )}

            {mission.isOwner && mission.status === "publiee" && (
              <Link href={`/missions/${mission.id}/proposals`} className="flex items-center justify-center gap-2 w-full py-3.5 rounded-full bg-[#4C1D95] text-white text-[15px] font-bold hover:bg-[#3B1578]" style={{ textDecoration: "none" }}>
                {mission.budgetType === "QUOTE" ? "Gérer les devis" : "Gérer les candidatures"} <ArrowRight className="w-4 h-4" aria-hidden />
              </Link>
            )}
          </div>
        </article>

        {/* Mode devis (QUOTE) */}
        {/* Sans devis encore, plus de carte « Candidater avec un devis » (2026-12-18) : le bouton
            « Soumettre un devis » (carte « Date limite », et en tête sur mobile) mène à la page dédiée. */}
        {mission.budgetType === "QUOTE" && !mission.isOwner && !isClient && myProposal !== null && (myProposal === undefined ? (
          <div className="bg-white border border-[#E7E2F0] rounded-xl p-4 lg:p-5">
            <p className="text-[14px] text-[#6B6478]">Chargement de votre candidature...</p>
          </div>
        ) : (
          <div id="candidater" className="scroll-mt-20">
          <DevisPanel
            missionId={mission.id}
            maxRounds={mission.maxRevisionRounds ?? 3}
            proposal={myProposal}
            isClient={false}
            canSubmit={isOpenForApplications(mission) && !applyBlocked}
            onChanged={loadMyProposal}
            currency={mission.currency}
            hideTracker
            hideRevisions
          />
          </div>
        ))}

        {/* Compte en mode client sur la mission d'un autre (2026-11-03) : candidater exige
            l'espace prestataire. Sans cet encadré, un visiteur inscrit depuis « Candidater »
            revenait sur une mission sans aucune action possible ni explication. */}
        {isClient && !isAdmin && !mission.isOwner && isOpenForApplications(mission) && (
          <div id="candidater" className="scroll-mt-20 bg-white border border-[#E7E2F0] rounded-xl p-4 lg:p-5">
            <h3 className="text-[14px] font-semibold mb-1">Candidater à cette mission</h3>
            <p className="text-[14px] text-[#6B6478] mb-3">
              Ouvrez votre espace prestataire (même compte), puis revenez proposer votre prix.
            </p>
            <Link
              href={`/devenir-prestataire?returnTo=${encodeURIComponent(`/missions/${missionId}?candidater=1`)}`}
              className="inline-flex h-10 px-5 rounded-full bg-[#4C1D95] text-white text-[14px] font-semibold items-center hover:bg-[#3B1578]"
              style={{ textDecoration: "none" }}
            >
              Ouvrir mon espace prestataire
            </Link>
          </div>
        )}

        {/* Candidater à prix fixe/taux (hors mode QUOTE) — pendant du bloc DevisPanel
            ci-dessus pour le mode devis. N'apparaît que si aucune candidature n'est encore
            partie (myProposal === null) et que la mission accepte des candidatures.
            Candidature déjà enregistrée mais retenue faute de KYC vérifié (2026-12-10) : la
            fiche n'en montre que le résumé, avec un lien vers la page de mise à jour — une
            seule candidature par mission, le formulaire complet n'est plus redéployé ici. */}
        {!modeBlocked && metierBlock && !myProposal && isOpenForApplications(mission) && (
          <div id="candidater" className="scroll-mt-20 bg-white border border-[#E7E2F0] rounded-xl p-4 lg:p-5">
            <h3 className="text-[14px] font-semibold mb-1">Mission hors de vos métiers</h3>
            <p className="text-[14px] text-[#6B6478] mb-3">{metierBlock.message}</p>
            <Link
              href={`/profile?tab=domaines&returnTo=${encodeURIComponent(`/missions/${missionId}`)}`}
              className="inline-flex h-10 px-5 rounded-full border border-[#4C1D95] text-[#4C1D95] text-[14px] font-semibold items-center hover:bg-[#4C1D95]/5"
              style={{ textDecoration: "none" }}
            >
              Gérer mes métiers
            </Link>
          </div>
        )}

        {modeBlocked && !myProposal && isOpenForApplications(mission) && (
          <div id="candidater" className="scroll-mt-20 bg-white border border-[#E7E2F0] rounded-xl p-4 lg:p-5">
            <h3 className="text-[14px] font-semibold mb-1">Mission non accessible à votre filière</h3>
            <p className="text-[14px] text-[#6B6478]">
              {ON_SITE_ONLY_MESSAGE} Cette mission se déroule {mission.mode === "distance" ? "à distance" : "en hybride"}.
            </p>
          </div>
        )}

        {mission.budgetType !== "QUOTE" && !mission.isOwner && !isClient && !applyBlocked && myProposal === null && heldDraft !== undefined && isOpenForApplications(mission) && (
          <div id="candidater" className="scroll-mt-20 bg-white border border-[#E7E2F0] rounded-xl p-4 lg:p-5">
            {heldDraft ? (
              <HeldProposalSummary mission={mission} draft={heldDraft} />
            ) : (
              <>
                <h3 className="text-[14px] font-semibold mb-2">Candidater à cette mission</h3>
                <ProposalApplyForm
                  mission={mission}
                  role={role}
                  openInitially={wantsToApply}
                  heldRedirectHref={heldCandidatureHref(role, missionId)}
                />
              </>
            )}
          </div>
        )}

        {/* Offre reçue (model Offer — envoyée par le client à partir d'une candidature) ──
            Distincte de "Ma candidature" ci-dessous : une offre formelle n'existe que si le
            client a explicitement fait progresser une proposition (voir POST
            /api/missions/[id]/proposals/[proposalId]/offer). */}
        {!mission.isOwner && !isClient && myOffer && (
          <div className="bg-white border border-[#E7E2F0] rounded-xl p-4 lg:p-5">
            <div className="flex items-center justify-between">
              <h3 className="text-[14px] font-semibold">Offre reçue</h3>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FFF6E3] text-[#D97706] text-[12px] font-semibold border border-[#FDE68A]">
                {OFFER_STATUS_LABEL[myOffer.status] ?? myOffer.status}
              </span>
            </div>
            <p className="mt-3 text-[14px] font-semibold text-[#191224]">{myOffer.titre}</p>
            <div className="mt-2 flex items-center justify-between text-[14px]">
              <span className="text-[#6B6478]">Montant proposé</span>
              <strong className="font-fraunces text-[#047857] text-[16px]">{myOffer.montant.toLocaleString("fr-FR")} {myOffer.currency}</strong>
            </div>
            {myOffer.description && <p className="mt-2 text-[14px] text-[#4A4258] leading-relaxed">{myOffer.description}</p>}
            <p className="mt-2 text-[12px] text-[#9A93A8]">Envoyée le {new Date(myOffer.sentAt ?? myOffer.createdAt).toLocaleDateString("fr-FR")}</p>
            {offerRespondError && <div className="mt-2 rounded-lg border border-[#FECACA] bg-[#FEECEB] p-2.5 text-[13px] text-[#B42318]">{offerRespondError}</div>}
            {myOffer.status === "envoyee" && (
              <div className="flex gap-2 mt-3">
                <button disabled={respondingOffer} onClick={() => respondToOffer("accept")} className="h-10 px-5 rounded-full bg-[#4C1D95] text-white text-[14px] font-semibold hover:bg-[#3B1578] disabled:opacity-50">
                  {respondingOffer ? "…" : "Accepter l'offre"}
                </button>
                <button disabled={respondingOffer} onClick={() => respondToOffer("decline")} className="h-10 px-5 rounded-lg border border-[#E7E2F0] bg-white text-[14px] font-medium hover:bg-[#F6F5FA] disabled:opacity-50">
                  Refuser
                </button>
              </div>
            )}
          </div>
        )}

        {/* Ma candidature (missions à prix fixe/taux, hors mode devis) — même modèle de
            négociation par rounds que le mode devis (FixedPricePanel réutilise
            NegotiationTracker/DevisDetails/RequestRevision/Revisions, voir
            src/components/devis/devis-panel.tsx) : round tracker, prix courant, demande de
            révision, resoumission par le prestataire, acceptation finale par le client
            (POST .../accept — jamais .../devis/validate, voir le commentaire dans
            devis-panel.tsx). Avant ce correctif, cette carte était en lecture seule (aucune
            négociation possible, seul un accord immédiat ou rien). */}
        {mission.budgetType !== "QUOTE" && !mission.isOwner && myProposal && (
          <FixedPricePanel
            missionId={mission.id}
            maxRounds={mission.maxRevisionRounds ?? 3}
            proposal={myProposal}
            isClient={false}
            onChanged={loadMyProposal}
            currency={mission.currency}
            hideTracker
            hideRevisions
            timeMission={mission.budgetType === "RATE"}
            imposedModeKey={mission.imposedFinancingModeKey ?? null}
            cap={fixedBudgetCap(mission)}
          />
        )}

        {/* Simplification (2026-11-24) : carte « Ma candidature » (round + étapes), « Historique
            des révisions » et « Pièces jointes » retirés de la fiche mission. Les preuves de
            travail passent par l'espace livrable (/missions/[id]/deliverable). */}

        {/* Compte du séquestre (2026-09-14) — vue PRESTATAIRE. Sur une mission engagée, le
            client est redirigé vers son espace de validation (voir plus haut) : cette page est
            donc celle du prestataire, et c'est ici qu'il doit pouvoir constater ce qui lui est
            reconnu dû mais pas encore versé. Sans cela, la distinction « validé ≠ payé » ne
            protégeait que celui qui paie.
            La route renvoie 404 tant qu'aucun contrat n'existe, et le panneau ne rend alors
            rien — inutile de dupliquer ici la condition de statut. */}
        {!mission.isOwner && <EscrowAccountPanel missionId={mission.id} />}

        {/* Relevés de présence — contrats au temps uniquement. Le panneau ne rend rien sur les
            autres contrats (la route répond 409 `not_a_time_contract`), inutile de dupliquer ici
            une condition que le serveur porte déjà. */}
        {!mission.isOwner && <AttendancePanel missionId={mission.id} />}

        {/* Actions (desktop) */}
        <div className="hidden lg:flex items-center flex-wrap gap-2 pt-2">
          <div className="flex items-center gap-2 flex-wrap">
            {ESCROW_ACTIVE_STATUSES.has(mission.status) && mission.isOwner && (
              <Link href={`/missions/${mission.id}/escrow`} className="inline-flex h-10 px-5 rounded-full bg-[#191224] text-white text-[14px] font-semibold items-center hover:bg-black" style={{ textDecoration: "none" }}>
                Paiement sous séquestre
              </Link>
            )}
            {mission.status === "cloturee" && (
              <Link href={`/missions/${mission.id}/reviews`} className="inline-flex h-10 px-5 rounded-lg border border-[#E7E2F0] bg-white text-[14px] font-medium items-center hover:bg-[#F6F5FA]" style={{ textDecoration: "none" }}>
                Donner un avis
              </Link>
            )}
          </div>
        </div>

        <div className="hidden lg:block">
          <Link href={backHref} className="text-[#6B6478] text-[14px]" style={{ textDecoration: "none" }}>
            ← {backLabel}
          </Link>
        </div>

        </div>{/* fin colonne principale */}

        <MissionAside
          mission={mission}
          isOwner={mission.isOwner}
          applyCta={applyCta}
          // Boutons en bas de la carte « Paiement protégé » (2026-11-24) — visibles sur toutes
          // tailles d'écran. « Voir le contrat » dès qu'un contrat peut exister ; « Accéder au
          // pilotage » seulement une fois le contrat signé par les deux parties, directement vers
          // la gestion de cette mission (/missions/[id]/deliverable).
          contractHref={mission.status !== "brouillon" && mission.status !== "publiee" ? `/missions/${mission.id}/contract` : null}
          pilotageHref={isContractFullySigned(mission.status) && !archived ? `/missions/${mission.id}/deliverable` : null}
          // Médiation (reprise du bandeau retiré) : parties au contrat seulement, mêmes règles
          // de statut que la route (src/lib/mediation-rules.ts).
          mediation={
            !(mission.isOwner || mission.isContractProvider)
              ? null
              : mission.status === "mediation_ouverte"
                ? { href: `/missions/${mission.id}/mediation`, label: "Voir la médiation" }
                : canOpenMediation(mission.status, mission.workValidated)
                  ? { href: `/missions/${mission.id}/mediation`, label: "Signaler un désaccord — médiation" }
                  : null
          }
        />
        </div>{/* fin grille */}
      </div>

      {/* Barre d'action fixe — mobile uniquement */}
      <div className="lg:hidden fixed bottom-0 left-0 right-0 bg-white border-t border-[#E7E2F0] p-3 z-40" style={{ boxShadow: "0 -8px 24px rgba(15,23,42,0.06)" }}>
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="text-[12px] uppercase tracking-widest text-[#6B6478] font-semibold">{mission.budgetType === "QUOTE" ? "Devis" : "Budget"}</div>
            <div className="text-[18px] font-bold text-[#047857] leading-none mt-0.5">
              {highlightAmount.toLocaleString("fr-FR")} <span className="text-[13px] font-semibold">{mission.currency}</span>
            </div>
          </div>
          <Link href={backHref} className="h-11 px-6 rounded-xl border border-[#E7E2F0] text-[#6B6478] text-[14px] font-medium inline-flex items-center" style={{ textDecoration: "none" }}>
            {backLabel}
          </Link>
        </div>
      </div>

      {interlocutor && userId && (
        <MessageBubble
          missionId={missionId}
          currentUserId={userId}
          interlocutorId={interlocutor.id}
          interlocutorName={interlocutor.name}
          interlocutorAvatarPath={interlocutor.avatarPath}
          initialOpen={wantsChat}
        />
      )}
    </div>
  );
}

// Faits de l'annonce (2026-11-10) : jusqu'à quand elle reçoit des candidatures, combien de
// prestataires le client recherche et combien il en a déjà retenus — et, pour le client, la
// liste des prestataires retenus avec un lien vers leur engagement.
function AnnonceFacts({ mission }: { mission: MissionDetail }) {
  const deadline = isClosedAnnonceStatus(mission.status) ? "Candidatures closes" : applicationDeadlineLabel(mission.dateExpiration);
  const places = mission.placesRecherchees ?? 1;
  const retenus = mission.prestatairesRetenus ?? 0;
  const engagements = mission.engagements ?? [];
  return (
    <div className="mt-3 space-y-2">
      <div className="flex flex-wrap gap-2 text-[13px]">
        {deadline && (
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-semibold ${
              isOpenForApplications(mission) ? "border-[#4C1D95]/25 bg-[#4C1D95]/5 text-[#4C1D95]" : "border-[#E7E2F0] bg-[#F6F5FA] text-[#6B6478]"
            }`}
          >
            🗓 {deadline}
          </span>
        )}
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E7E2F0] bg-[#F6F5FA] px-2.5 py-1 font-semibold text-[#3F3850]">
          👥 {places} prestataire{places > 1 ? "s" : ""} recherché{places > 1 ? "s" : ""} · {retenus} retenu{retenus > 1 ? "s" : ""}
        </span>
      </div>
      {!mission.isOwner && retenus >= places && isOpenForApplications(mission) && (
        <p className="text-[13px] text-[#6B6478]">
          Le client a trouvé ses prestataires : candidatures closes.
        </p>
      )}
      {mission.isOwner && engagements.length > 0 && (
        <ul className="space-y-1.5" aria-label="Prestataires retenus">
          {engagements.map((e) => {
            const name = [e.provider?.firstname, e.provider?.lastname].filter(Boolean).join(" ") || "Prestataire";
            const est = MISSION_STATUS_STYLE[e.status as keyof typeof MISSION_STATUS_STYLE] ?? MISSION_STATUS_STYLE.brouillon;
            return (
              <li key={e.id}>
                <Link
                  href={`/missions/${e.id}`}
                  className="flex items-center justify-between gap-3 rounded-lg border border-[#E7E2F0] px-3 py-2 text-[14px] hover:bg-[#F6F5FA]"
                  style={{ textDecoration: "none" }}
                >
                  <span className="font-semibold text-[#191224]">{name}</span>
                  <span className={`rounded-full px-2 py-0.5 text-[12px] font-semibold ${est.bg} ${est.text}`}>{est.label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {mission.isOwner && (mission.archivedEngagements ?? 0) > 0 && (
        <Link href="/client/archives" className="inline-block text-[13px] font-semibold text-[#4C1D95] hover:underline">
          {mission.archivedEngagements} mission{(mission.archivedEngagements ?? 0) > 1 ? "s" : ""} clôturée{(mission.archivedEngagements ?? 0) > 1 ? "s" : ""} — voir les Archives →
        </Link>
      )}
    </div>
  );
}

function Condition({ label, value, title }: { label: string; value: string; title?: string }) {
  return (
    <div className="rounded-xl border border-[#E7E2F0] px-3 py-2.5">
      <dt className="text-[12px] font-semibold uppercase tracking-wider text-[#6B6478]">{label}</dt>
      <dd className="mt-0.5 text-[#191224] font-medium" title={title}>{value}</dd>
    </div>
  );
}

type ApplyCta = { href: string; label: string };

// Colonne latérale de la maquette (2026-11-11). « Paiement protégé » ne promet que ce que la
// plateforme fait réellement : séquestre avant démarrage, libération à la validation, médiation.
function MissionAside({
  mission,
  isOwner,
  applyCta,
  contractHref,
  pilotageHref,
  mediation,
}: {
  mission: MissionDetail;
  isOwner: boolean;
  /** Action du prestataire dans la carte « Date limite » (null : aucune). */
  applyCta: ApplyCta | null;
  contractHref: string | null;
  pilotageHref: string | null;
  mediation: { href: string; label: string } | null;
}) {
  const deadline = mission.status === "publiee" && mission.dateExpiration ? new Date(mission.dateExpiration) : null;
  return (
    <aside className="space-y-4 lg:sticky lg:top-20">
      <div className="bg-white border border-[#E7E2F0] rounded-3xl p-5">
        <ShieldCheck className="w-6 h-6 text-[#047857]" aria-hidden />
        <h2 className="font-display font-bold text-[17px] text-[#191224] mt-2">Paiement protégé</h2>
        <p className="text-[14px] text-[#6B6478] mt-1">Fonds séquestrés avant démarrage. Libération à la validation de chaque jalon.</p>
        <ul className="mt-3 space-y-2 text-[14px] text-[#191224]">
          <li>✓ Aucun versement sans validation du client</li>
          <li>✓ Médiation en cas de litige</li>
          <li>✓ Contrat signé par les deux parties</li>
        </ul>
        {(pilotageHref || contractHref) && (
          <div className="mt-4 space-y-2 border-t border-[#EFEAF8] pt-4">
            {pilotageHref && (
              <Link
                href={pilotageHref}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-full bg-[#191224] text-[14px] font-semibold text-white hover:bg-black transition-colors"
                style={{ textDecoration: "none" }}
              >
                Accéder au pilotage de la mission →
              </Link>
            )}
            {contractHref && (
              <Link
                href={contractHref}
                className={`flex h-11 w-full items-center justify-center gap-2 rounded-full text-[14px] font-semibold transition-colors ${
                  pilotageHref
                    ? "border border-[#E7E2F0] bg-white text-[#191224] hover:border-[#4C1D95] hover:text-[#4C1D95]"
                    : "bg-[#4C1D95] text-white hover:bg-[#3B1578]"
                }`}
                style={{ textDecoration: "none" }}
              >
                <FileText className="h-4 w-4" aria-hidden /> Voir le contrat
              </Link>
            )}
          </div>
        )}
        {mediation && (
          <Link
            href={mediation.href}
            className="mt-3 flex items-center justify-center gap-1.5 text-[13px] font-semibold text-[#B42318] hover:underline"
            style={{ textDecoration: "none" }}
          >
            <Scale className="h-3.5 w-3.5" aria-hidden /> {mediation.label}
          </Link>
        )}
      </div>
      {deadline && (
        <div className="rounded-3xl p-5 text-white bg-[#4C1D95]">
          <div className="font-display font-bold text-[16px]">Date limite : {deadline.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })}</div>
          <p className="text-[14px] text-white/85 mt-1.5">
            {isOwner
              ? "Comparez les candidatures et retenez un prestataire avant cette date."
              : "Les candidatures sont reçues jusqu'à cette date."}
          </p>
          {isOwner ? (
            <Link href={`/missions/${mission.id}/proposals`} className="mt-3 inline-flex px-4 py-2 rounded-full bg-white text-[#4C1D95] text-[14px] font-bold hover:bg-[#F0EAFF]" style={{ textDecoration: "none" }}>
              Comparer les profils
            </Link>
          ) : applyCta ? (
            <Link href={applyCta.href} className="mt-3 inline-flex px-4 py-2 rounded-full bg-white text-[#4C1D95] text-[14px] font-bold hover:bg-[#F0EAFF]" style={{ textDecoration: "none" }}>
              {applyCta.label}
            </Link>
          ) : null}
        </div>
      )}
    </aside>
  );
}

/** Budget d'une mission au devis : fourchette indicative du client, ou « Sur devis ». */
function quoteBudgetLabel(min: number | null | undefined, max: number | null | undefined, currency: string): string {
  const fmt = (n: number) => n.toLocaleString("fr-FR");
  if (min && max) return min === max ? `${fmt(min)} ${currency}` : `${fmt(min)} – ${fmt(max)} ${currency}`;
  if (max) return `Jusqu'à ${fmt(max)} ${currency}`;
  if (min) return `À partir de ${fmt(min)} ${currency}`;
  return "Sur devis";
}
