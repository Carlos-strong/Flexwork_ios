"use client";

import { ReservePanel } from "@/components/engagement/ReservePanel";
import { allRetainedFunded, isFavorite } from "@/lib/reserve-rules";
import { useCallback, useEffect, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import Link from "next/link";
import { KycRequiredBanner } from "@/components/kyc/KycRequiredBanner";
import { applicationDeadlineLabel, placesRecherchees } from "@/lib/mission-expiry";
import { useSession } from "next-auth/react";
import { Avatar } from "@/components/avatar";
import { countryFlag } from "@/components/person-card";
import { DevisDetails, Revisions, DevisPanel, FixedPricePanel, MissionFlowSteps, ClientNegotiationFooter } from "@/components/devis/devis-panel";
import { PROPOSAL_STATUS_LABEL, authorDisplayName, type DevisProposalPayload } from "@/components/devis/types";
import { isRevisionPending, REVISION_REQUESTED_BADGE, REVISION_REQUESTED_LABEL } from "@/lib/proposal-status";
import { revisionsExhausted, revisionsUsed } from "@/lib/devis";
import { candidaturesHrefForRole } from "@/lib/role-dashboard";
import { fetchDedupe } from "@/lib/fetch-dedupe";
import { fixedBudgetCap } from "@/lib/fixed-budget";
import { PaymentModelBadge } from "@/components/financing/payment-model-picker";
import { ProposalCards, WithdrawButton } from "@/components/devis/ProposalCards";
import { canWithdrawEngagement } from "@/lib/engagement-withdrawal-rules";
import { isClosedAnnonceStatus } from "@/lib/mission-expiry";
import { acceptBlockedReason, acceptConsequence } from "@/lib/proposal-choice";

type MissionMeta = {
  budgetType: string | null;
  imposedFinancingModeKey?: string | null;
  maxRevisionRounds: number;
  status: string;
  currency: string;
  titre: string;
  delaiJours?: number | null;
  budget?: number;
  // Réserve (2026-11-11) : fin de la période où un candidat présélectionné peut être retenu
  // après la clôture de l'annonce (null si l'annonce n'est pas close).
  reserveUntil?: string | null;
  parentMissionId?: string | null;
  // Annonce (2026-11-10).
  dateExpiration?: string | null;
  maxCandidatures?: number | null;
  contract?: { clientSignedAt: string | null; providerSignedAt: string | null } | null;
  engagements?: {
    id: string;
    status: string;
    proposals: { provider: { firstname: string | null; lastname: string | null } }[];
    contract: { clientSignedAt: string | null; providerSignedAt: string | null } | null;
  }[];
};

const CONTRACT_TILE_LABEL: Record<string, string> = {
  contrat_genere: "Généré",
  contrat_signe: "Signé",
  fonds_sous_sequestre: "Signé",
  en_cours: "Signé",
  livrable_soumis: "Signé",
  validee: "Signé",
  cloturee: "Signé",
};
// Statuts mission indiquant qu'un contrat existe déjà — utilisé pour le filtre "Contrat
// signé" (voir plus bas) : pas un statut de MissionProposal (le devis gagnant reste
// "devis_valide", jamais "acceptee", dans ce parcours — voir POST .../devis/validate).
const CONTRACT_EXISTS_STATUSES = new Set(Object.keys(CONTRACT_TILE_LABEL));

const STATUS_BADGE: Record<string, string> = {
  envoyee: "bg-[#FFF6E3] text-[#D97706] border border-[#FDE68A]",
  en_negociation: "bg-[#FFF6E3] text-[#D97706] border border-[#FDE68A]",
  devis_valide: "bg-[#E7F7EF] text-[#047857] border border-[#A7F3D0]",
  acceptee: "bg-[#F0EAFF] text-[#4C1D95] border border-[#A7F3D0]",
  refusee: "bg-[#FEECEB] text-[#B42318] border border-[#FECACA]",
  annulee_definitive: "bg-[#EFEAF8] text-[#6B6478] border border-[#E7E2F0]",
};

// Statut affiché en tenant compte de la négociation par révisions (2026-09-09) : tant qu'une
// révision est réellement en attente, on affiche « Révision demandée » au lieu du statut brut
// — signal visible d'une nouvelle version attendue, côté client comme prestataire. La règle
// (drapeau posé ET négociation non close) est partagée avec les sections « Mes candidatures »
// et « Propositions » : voir src/lib/proposal-status.ts.
function statusLabelFor(p: { status: string; revisionRequestedAt: string | null }): string {
  return isRevisionPending(p) ? REVISION_REQUESTED_LABEL : (PROPOSAL_STATUS_LABEL[p.status] ?? p.status);
}
function statusBadgeFor(p: { status: string; revisionRequestedAt: string | null }): string {
  return isRevisionPending(p) ? REVISION_REQUESTED_BADGE : (STATUS_BADGE[p.status] ?? "bg-[#EFEAF8] text-[#6B6478]");
}

// « Prestataires retenus » (2026-11-11) : filtre à côté de « Toutes » — les retenus (sur leur
// engagement) et les candidatures en attente partagent une seule grille de cartes.
type FilterId = "all" | "retenus" | "favoris" | "en_negociation" | "devis_valide" | "refusee" | "contrat_signe";
const FILTERS: { id: FilterId; label: string }[] = [
  { id: "all", label: "Toutes" },
  { id: "retenus", label: "Prestataires retenus" },
  // Favoris (2026-11-11) : candidats shortlistés — la liste de réserve à la clôture.
  { id: "favoris", label: "⭐ Favoris" },
  { id: "en_negociation", label: "En négociation" },
  { id: "devis_valide", label: "Devis validé" },
  { id: "refusee", label: "Refusée" },
  { id: "contrat_signe", label: "Contrat signé" },
];

function matchesFilter(p: DevisProposalPayload, filter: FilterId, missionStatus: string | undefined, settled: boolean): boolean {
  if (filter === "all") return !settled; // retenus tous financés : les autres quittent la liste
  if (filter === "retenus") return false; // les retenus viennent de `retained`, pas de cette liste
  if (filter === "favoris") return isFavorite(p);
  if (filter === "contrat_signe") return p.status === "devis_valide" && !!missionStatus && CONTRACT_EXISTS_STATUSES.has(missionStatus);
  return p.status === filter;
}

// Statuts atteignables par une candidature prix fixe/taux — jamais devis_valide (réservé au
// mode devis, l'acceptation finale prix fixe passe par .../accept, voir le commentaire dans
// src/components/devis/devis-panel.tsx au-dessus de FixedPricePanel). "en_negociation" y
// figure depuis l'introduction de la négociation par rounds (2026-08-29, voir POST
// /api/missions/[id]/proposals) : round 1 reste "envoyee", round 2+ passe par là.
type FixedFilterId = "all" | "retenus" | "favoris" | "envoyee" | "en_negociation" | "acceptee" | "refusee";
const FIXED_FILTERS: { id: FixedFilterId; label: string }[] = [
  { id: "all", label: "Toutes" },
  { id: "retenus", label: "Prestataires retenus" },
  // Favoris (2026-11-11) : candidats shortlistés — la liste de réserve à la clôture.
  { id: "favoris", label: "⭐ Favoris" },
  { id: "envoyee", label: "Envoyées" },
  { id: "en_negociation", label: "En négociation" },
  { id: "acceptee", label: "Acceptée" },
  { id: "refusee", label: "Refusées" },
];
function matchesFixedFilter(p: DevisProposalPayload, filter: FixedFilterId, settled: boolean): boolean {
  if (filter === "retenus") return false; // les retenus viennent de `retained`
  if (filter === "favoris") return isFavorite(p);
  return filter === "all" ? !settled : p.status === filter;
}

// Gestion des propositions reçues — réservé au client propriétaire de la mission.
// Les deux modes (devis QUOTE et prix fixe/taux) partagent maintenant le même modèle de
// vue — tableau récapitulatif (desktop) / cartes (mobile) + tiroir de détail façon Offre-
// Soumise-Vue-Voir-Devis.html — chacun adapté à ses propres champs et contraintes :
//   - Mode devis : devisData (jalons, délai, TTC), rounds de négociation, actions
//     accepter/réviser/rejeter un devis précis (voir DevisDetails/AcceptOffer/
//     RequestRevision/RejectDevis, src/components/devis/devis-panel.tsx).
//   - Mode prix fixe/taux : montant + message simples, un seul statut atteignable en dehors
//     de "envoyee" (accepter LA candidature refuse automatiquement les autres — voir
//     src/lib/accept-proposal.ts), donc pas de filtre "négociation"/"devis validé", pas de
//     colonne délai/jalons, pas de timeline de révisions.
// Avant ce correctif, le mode prix fixe/taux gardait une UI historique à base de classes
// CSS globales (.card, .btn-primary, style={{}} inline) sans rapport avec le système de
// design utilisé partout ailleurs (Tailwind, palette #0f172a/#E2E8F0/#008751) — deux
// expériences visuellement incohérentes pour la même action côté client.
export default function ProposalsPage() {
  const params = useParams();
  const missionId = params.id as string;
  // Lien de la rubrique « Favoris » du client.
  const query = useSearchParams();
  const startOnFavorites = query.get("filtre") === "favoris";
  // Page rôle-aware (2026-09-03) : le client propriétaire gère TOUTES les propositions reçues
  // (ci-dessous) ; un PRESTATAIRE arrivant ici (bouton « Voir » du dashboard candidatures)
  // voit SA candidature dans le même modèle — l'API ne renvoie que sa candidature.
  const { data: session } = useSession();
  const role = (session?.user as { role?: string } | undefined)?.role;
  const isProvider = !!role && role !== "client";

  const [proposals, setProposals] = useState<DevisProposalPayload[] | null>(null);
  // Candidatures retenues, déplacées sur leur engagement (2026-11-11) — client propriétaire.
  const [retained, setRetained] = useState<DevisProposalPayload[]>([]);
  // Confirmation affichée après « Accepter le devis » depuis le tiroir
  // (2026-11-11) : on reste sur la liste, filtrée sur les prestataires retenus.
  const [notice, setNotice] = useState<string | null>(null);
  // La page défile dans le conteneur du tableau de bord, pas dans la fenêtre : on amène la
  // confirmation à l'écran plutôt que de remonter `window`.
  useEffect(() => {
    if (notice) document.getElementById("proposals-notice")?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [notice]);
  const [missionMeta, setMissionMeta] = useState<MissionMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<FilterId>(startOnFavorites ? "favoris" : "all");
  const [fixedFilter, setFixedFilter] = useState<FixedFilterId>(startOnFavorites ? "favoris" : "all");
  const [openId, setOpenId] = useState<string | null>(query.get("offre"));
  const [previewOpen, setPreviewOpen] = useState(false);

  const isQuote = missionMeta?.budgetType === "QUOTE";

  // Mémoïsée sur `missionId` : sa liste de dépendances ne contient que des valeurs stables
  // (le fetch et les setters d'état), donc son identité ne change QUE si la mission change —
  // l'effet ci-dessous se relance exactement aussi souvent qu'avant, mais sans mentir sur ce
  // qu'il utilise.
  const load = useCallback(async () => {
    const res = await fetchDedupe(`/api/missions/${missionId}/proposals`);
    if (res.ok) {
      const d = await res.json();
      setProposals(d.items ?? []);
      setRetained(d.retained ?? []);
      setMissionMeta(d.mission ?? null);
    }
    setLoading(false);
  }, [missionId]);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) return <div className="min-h-screen bg-[#F6F5FA] flex items-center justify-center text-[14px] text-[#6B6478]">Chargement...</div>;

  // ── Mode PRESTATAIRE : même modèle que la vue client, vue « Ma candidature » ──
  // Déviations assumées (règle R03) : une seule candidature (la sienne), statut réel,
  // panneau de négociation PREstataire (DevisPanel/FixedPricePanel, isClient=false) —
  // resoumission quand le client a demandé une révision, historique des rounds.
  if (isProvider) {
    const mine = (proposals ?? [])[0] ?? null;
    const backHref = candidaturesHrefForRole(role as Parameters<typeof candidaturesHrefForRole>[0]);
    return (
      <div className="fluid-doc [--fw:900px] mx-auto px-4 lg:px-6 py-5 space-y-4 text-[#191224]">
        <div className="text-xs text-[#6B6478]">
          <Link href={`/missions/${missionId}`} style={{ textDecoration: "none" }} className="hover:text-[#191224]">Mission</Link> › Ma candidature
        </div>

        {!missionMeta || proposals === null ? (
          <div className="bg-white border border-[#E7E2F0] rounded-xl p-10 text-center text-[14px] text-[#6B6478]">Chargement…</div>
        ) : !mine ? (
          <div className="bg-white border border-[#E7E2F0] rounded-xl p-12 text-center">
            <p className="text-[14px] text-[#6B6478]">Vous n&apos;avez pas candidaté à cette mission.</p>
            <Link href={backHref} className="mt-4 inline-block text-[14px] text-[#4C1D95] font-semibold" style={{ textDecoration: "none" }}>← Retour à mes candidatures</Link>
          </div>
        ) : (
          <>
            <div className="bg-white border border-[#E7E2F0] rounded-xl p-4 lg:p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-[18px] lg:text-[20px] font-bold leading-tight">{missionMeta.titre}</h1>
                  <p className="text-[13px] text-[#6B6478] mt-1">
                    Votre candidature envoyée le {new Date(mine.createdAt).toLocaleDateString("fr-FR")} 
                  </p>
                </div>
                <span className={`px-2.5 py-1 rounded-full text-[12px] font-semibold ${statusBadgeFor(mine)}`}>{statusLabelFor(mine)}</span>
              </div>
            </div>

            {mine.status === "preselectionnee" && missionMeta.reserveUntil && new Date(missionMeta.reserveUntil).getTime() > Date.now() && (
              <ReservePanel missionId={missionId} onChanged={load} />
            )}

            {isQuote ? (
              <DevisPanel missionId={missionId} maxRounds={missionMeta.maxRevisionRounds ?? 3} proposal={mine} isClient={false} onChanged={load} currency={missionMeta.currency} hideTracker />
            ) : (
              <FixedPricePanel missionId={missionId} maxRounds={missionMeta.maxRevisionRounds ?? 3} proposal={mine} isClient={false} onChanged={load} currency={missionMeta.currency} hideTracker timeMission={missionMeta.budgetType === "RATE"} imposedModeKey={missionMeta.imposedFinancingModeKey ?? null} cap={fixedBudgetCap({ budgetType: missionMeta.budgetType, budget: missionMeta.budget })} />
            )}

            {/* Bandeau contrat — en bas de page, juste après l'historique des révisions (2026-11-24). */}
            {(mine.status === "acceptee" || mine.status === "devis_valide") && (
              <ProviderContractPanel missionId={missionId} meta={missionMeta} onChanged={load} />
            )}

            <div>
              <Link href={backHref} className="inline-block text-[#6B6478] text-[14px]" style={{ textDecoration: "none" }}>
                ← Retour à mes candidatures
              </Link>
            </div>
          </>
        )}
      </div>
    );
  }

  const totalOffresEnvoyees = (proposals ?? []).reduce((s, p) => s + (p.offersSent ?? 0), 0);
  const contractLabel = missionMeta ? (CONTRACT_TILE_LABEL[missionMeta.status] ?? "À signer") : "—";
  const currency = missionMeta?.currency ?? "XOF";
  const openProposal = proposals?.find((p) => p.id === openId) ?? null;
  // Places encore libres sur l'annonce : placesRecherchees (maxCandidatures, 1 par défaut) moins les prestataires
  // déjà retenus — même règle que retainProposal (src/lib/accept-proposal.ts).
  const placesLeft = Math.max(0, placesRecherchees({ maxCandidatures: missionMeta?.maxCandidatures ?? null }) - (missionMeta?.engagements?.length ?? 0));
  const reserveOpen = !!missionMeta?.reserveUntil && new Date(missionMeta.reserveUntil).getTime() > Date.now();

  const settled = !!missionMeta && allRetainedFunded({ status: missionMeta.status, maxCandidatures: missionMeta.maxCandidatures ?? null }, missionMeta.engagements ?? []);

  // Accepter le devis dans le tiroir vaut choix du prestataire (2026-12-30).
  const annonceOpen = missionMeta?.status === "publiee";
  const footerProps = openProposal && {
    negotiable: annonceOpen,
    acceptBlocked: acceptBlockedReason(openProposal, { missionOpen: annonceOpen, reserveOpen, placesLeft, isQuote }),
    acceptNote: acceptConsequence(
      placesLeft,
      (proposals ?? []).filter((p) => p.id !== openProposal.id && ["envoyee", "preselectionnee", "en_negociation"].includes(p.status)).length,
    ),
  };
  // Annonce close : sa fiche renvoie au prestataire retenu, le retour mène donc à la liste.
  const back =
    missionMeta && isClosedAnnonceStatus(missionMeta.status)
      ? { href: "/client/missions", crumb: "Mes missions", label: "← Retour à mes missions" }
      : { href: `/missions/${missionId}`, crumb: "Mission", label: "← Retour au détail de la mission" };

  // ── Mode devis (QUOTE) — tableau + tiroir façon Offre-Soumise-Vue-Voir-Devis ──
  if (isQuote) {
    const filtered = (proposals ?? []).filter((p) => matchesFilter(p, filter, missionMeta?.status, settled));

    return (
      <div className="min-h-screen bg-[#F6F5FA] text-[#191224]">
        <div className="page-shell py-5 space-y-4">
          <div className="text-xs text-[#6B6478]">
            <Link href={back.href} style={{ textDecoration: "none" }} className="hover:text-[#191224]">{back.crumb}</Link> › Candidatures
          </div>
          {/* Retenir un prestataire exige une identité vérifiée : bandeau d'emblée (2026-11-10). */}
          <KycRequiredBanner enabled={missionMeta?.status === "publiee"} />
          {notice && (
            <p id="proposals-notice" role="status" className="flex items-start justify-between gap-3 rounded-2xl border border-[#A7F3D0] bg-[#E7F7EF] px-4 py-3 text-[14px] font-semibold text-[#065F46]">
              <span>✓ {notice}</span>
              <button type="button" onClick={() => setNotice(null)} aria-label="Fermer" className="text-[#065F46]/70 hover:text-[#065F46]">✕</button>
            </p>
          )}
          {missionMeta && <MissionHeaderPanel missionId={missionId} meta={missionMeta} />}
          {/* Maquette « Candidatures reçues » (2026-11-11) : cartes + comparatif. Les filtres
              existants restent sous l'en-tête ; le tiroir de détail porte les actions. */}
          <ProposalCards
            missionId={missionId}
            proposals={proposals ?? []}
            visible={filtered}
            isQuote
            currency={currency}
            missionDelaiJours={missionMeta?.delaiJours ?? null}
            missionOpen={missionMeta?.status === "publiee"}
            retained={retained}
            showRetained={filter === "all" || filter === "retenus"}
            reserveOpen={reserveOpen}
            settled={settled}
            placesTotal={placesRecherchees({ maxCandidatures: missionMeta?.maxCandidatures ?? null })}
            statusLabel={statusLabelFor}
            onOpen={setOpenId}
            onChanged={load}
            toolbar={
              <div className="flex gap-2 overflow-auto" style={{ scrollbarWidth: "none" }}>
                {FILTERS.map((f) => {
                  const count = (proposals ?? []).filter((p) => matchesFilter(p, f.id, missionMeta?.status, settled)).length + (f.id === "all" || f.id === "retenus" ? retained.length : 0);
                  const active = filter === f.id;
                  return (
                    <button
                      key={f.id}
                      onClick={() => setFilter(f.id)}
                      className={`px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition ${active ? "bg-[#191224] text-white" : "bg-white border border-[#E7E2F0] text-[#4A4258]"}`}
                    >
                      {f.label} ({count})
                    </button>
                  );
                })}
              </div>
            }
          />

          <Link href={back.href} className="inline-block text-[#6B6478] text-[14px]" style={{ textDecoration: "none" }}>
            {back.label}
          </Link>
        </div>

        {/* Tiroir "Voir" */}
        {openProposal && (
          <div className="fixed inset-0 z-50">
            <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => setOpenId(null)} />
            <div className="absolute right-0 top-0 h-full w-full lg:w-[620px] bg-[#F6F5FA] shadow-2xl flex flex-col">
              <div className="h-[64px] bg-white border-b border-[#E7E2F0] flex items-center justify-between px-5 shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                  <button onClick={() => setOpenId(null)} className="w-8 h-8 rounded-lg border border-[#E7E2F0] flex items-center justify-center shrink-0">✕</button>
                  <div className="min-w-0">
                    <div className="text-[12px] tracking-widest text-[#6B6478] uppercase font-semibold">Offre soumise</div>
                    <div className="font-semibold text-sm truncate">{authorDisplayName(openProposal.provider)} {openProposal.provider.country && countryFlag(openProposal.provider.country)} — {openProposal.devisData ? `${openProposal.devisData.totalTTC.toLocaleString("fr-FR")} ${currency}` : "—"}</div>
                  </div>
                  <span className={`ml-2 px-2.5 py-1 rounded-full text-[12px] font-semibold shrink-0 ${statusBadgeFor(openProposal)}`}>{statusLabelFor(openProposal)}</span>
                </div>
                {openProposal.devisData && (
                  <button onClick={() => setPreviewOpen(true)} className="h-8 px-3 rounded-full bg-[#191224] text-white text-xs flex items-center gap-1 shrink-0">👁 Aperçu</button>
                )}
              </div>

              <div className="flex-1 overflow-auto">
                <div className="p-5 space-y-4">

                  {/* Le tiroir recouvre la page : le bandeau d'identité y est repris, au-dessus du bouton. */}

                  <KycRequiredBanner enabled={missionMeta?.status === "publiee"} />
                  {/* Candidat */}
                  <div className="bg-white border border-[#E7E2F0] rounded-xl p-4">
                    <div className="flex items-center gap-3">
                      <Avatar src={openProposal.provider.avatarPath ? `/api/users/${openProposal.provider.id}/avatar` : null} initials={authorDisplayName(openProposal.provider).split(" ").map((w) => w[0]).join("").toUpperCase().slice(0, 2) || "?"} size={48} gradient="from-[#191224] to-[#3F3850]" />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold text-sm">{authorDisplayName(openProposal.provider)} {openProposal.provider.country && countryFlag(openProposal.provider.country)}</span>
                          {openProposal.averageRating != null && (
                            <span className="text-xs text-[#6B6478]"><span className="text-[#F7C948]">★</span> {openProposal.averageRating.toFixed(1)}</span>
                          )}
                        </div>
                        <div className="text-xs text-[#6B6478] mt-0.5">Candidature reçue le {new Date(openProposal.createdAt).toLocaleDateString("fr-FR")} • Révisions {revisionsUsed(openProposal.roundActuel)}/{missionMeta?.maxRevisionRounds ?? 3}</div>
                      </div>
                      <Link href={`/profil/${openProposal.provider.id}?missionId=${missionId}`} className="h-8 px-3 rounded-lg border border-[#E7E2F0] bg-white text-xs font-medium shrink-0" style={{ textDecoration: "none" }}>Voir profil</Link>
                    </div>
                    {openProposal.devisData?.notes && (
                      <div className="mt-3 text-sm text-[#4A4258] bg-[#F6F5FA] border border-[#E7E2F0] rounded-lg p-3 leading-relaxed whitespace-pre-wrap">{openProposal.devisData.notes}</div>
                    )}
                  </div>

                  {/* Devis détaillé */}
                  {openProposal.devisData ? (
                    <div className="bg-white border border-[#E7E2F0] rounded-xl p-4">
                      <div className="flex items-center justify-between mb-3">
                        <h3 className="font-semibold text-sm">Devis détaillé</h3>
                        <span className="text-[12px] text-[#6B6478]">Version {openProposal.roundActuel} • révisions {revisionsUsed(openProposal.roundActuel)}/{missionMeta?.maxRevisionRounds ?? 3}</span>
                      </div>
                      <DevisDetails devis={openProposal.devisData} currency={currency} />
                      <div className="mt-3 flex flex-wrap gap-2 text-[12px] text-[#6B6478]">
                        {openProposal.devisData.delay && <span className="px-2 py-1 rounded-full bg-[#EFEAF8] border border-[#E7E2F0]">Délai {openProposal.devisData.delay}</span>}
                        <span className="px-2 py-1 rounded-full bg-[#F0EAFF] border border-[#A7F3D0] text-[#4C1D95]">Exclusivité bloquée</span>
                      </div>
                    </div>
                  ) : (
                    <p className="text-[14px] text-[#6B6478]">Aucun devis soumis pour le moment.</p>
                  )}

                  {/* Timeline négociation */}
                  {openProposal.revisions.length > 0 && (
                    <div className="bg-white border border-[#E7E2F0] rounded-xl p-4">
                      <h4 className="font-semibold text-sm mb-3">Négociation — révisions {revisionsUsed(openProposal.roundActuel)}/{missionMeta?.maxRevisionRounds ?? 3}</h4>
                      <div className="space-y-3">
                        {openProposal.revisions.map((rev) => (
                          <div key={rev.id} className="flex gap-3">
                            <div className="w-6 h-6 rounded-full bg-[#4C1D95] text-white flex items-center justify-center text-[11px] shrink-0">{rev.roundNumber}</div>
                            <div className="text-xs">
                              <div className="font-medium">Devis soumis par {authorDisplayName(rev.author)}</div>
                              <div className="text-[#6B6478]">{new Date(rev.createdAt).toLocaleString("fr-FR")} • {rev.devisData.lineItems.length} jalons • {rev.devisData.totalTTC.toLocaleString("fr-FR")} {currency} TTC</div>
                            </div>
                          </div>
                        ))}
                        {openProposal.status === "en_negociation" && (
                          <div className="flex gap-3 opacity-50">
                            <div className="w-6 h-6 rounded-full border border-[#E7E2F0] flex items-center justify-center text-[11px] shrink-0">•</div>
                            <div className="text-xs">
                              {openProposal.revisionRequestedAt ? (
                                <>
                                  <div>En attente de la révision du prestataire</div>
                                  <div className="text-[#6B6478]">Vous avez demandé une nouvelle version de son devis</div>
                                </>
                              ) : (
                                <>
                                  <div>En attente de votre réponse</div>
                                  <div className="text-[#6B6478]">Retenir ce devis{revisionsExhausted(openProposal.roundActuel, missionMeta?.maxRevisionRounds ?? 3) ? "" : " ou demander une révision"}</div>
                                </>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Pièces jointes — aucun mécanisme d'envoi de fichier avec un devis
                      n'existe (POST /api/missions/[id]/devis n'accepte pas de fichier),
                      état honnête plutôt que des noms inventés. */}
                  <div className="bg-white border border-[#E7E2F0] rounded-xl p-4">
                    <h4 className="font-semibold text-sm mb-2">Pièces jointes</h4>
                    <p className="text-[13px] text-[#9A93A8] italic">Aucune pièce jointe pour ce devis.</p>
                  </div>
                </div>
              </div>

              {/* Pied de tiroir */}
              {footerProps && (openProposal.status === "en_negociation" || openProposal.status === "preselectionnee") ? (
                <div className="bg-white border-t border-[#E7E2F0] p-4 shrink-0">
                  <ClientNegotiationFooter
                    missionId={missionId}
                    proposal={openProposal}
                    maxRounds={missionMeta?.maxRevisionRounds ?? 3}
                    isQuote
                    {...footerProps}
                    onChanged={load}
                    onRetained={() => {
                      setNotice(`${authorDisplayName(openProposal.provider)} est retenu(e). Le prestataire signe le contrat en premier, puis vous contre-signez.`);
                      setFilter("retenus");
                      setOpenId(null);
                      load();
                    }}
                  />
                </div>
              ) : (
                <div className="bg-white border-t border-[#E7E2F0] p-4 shrink-0 text-[14px] text-[#6B6478]">
                  {openProposal.status === "refusee" ? (
                    <>Refusé{openProposal.devisRejectionReason && <> — motif : {openProposal.devisRejectionReason}</>}</>
                  ) : openProposal.status === "devis_valide" ? (
                    /* Devis validé = prestataire retenu : on enchaîne sur les étapes réelles
                       de la mission plutôt que de renvoyer le client se débrouiller ailleurs. */
                    <MissionFlowSteps missionId={missionId} missionStatus={missionMeta?.status} />
                  ) : (
                    statusLabelFor(openProposal)
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Aperçu — écran uniquement, aucun PDF généré */}
        {previewOpen && openProposal?.devisData && (
          <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 lg:p-8">
            <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setPreviewOpen(false)} />
            <div className="relative mx-auto max-w-[900px] w-full bg-white rounded-2xl max-h-[90vh] overflow-auto p-8">
              <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 rotate-[-30deg] text-[32px] font-extrabold text-black/[0.06] whitespace-nowrap pointer-events-none">BROUILLON — NON CONTRACTUEL</div>
              <div className="relative">
                <div className="flex justify-between items-start">
                  <div>
                    <div className="text-[12px] uppercase tracking-widest text-[#6B6478]">Devis</div>
                    <div className="font-bold text-lg">{authorDisplayName(openProposal.provider)} {openProposal.provider.country && countryFlag(openProposal.provider.country)}</div>
                    <div className="text-xs text-[#6B6478]">Round {openProposal.roundActuel} • {new Date(openProposal.createdAt).toLocaleDateString("fr-FR")}</div>
                  </div>
                  <button onClick={() => setPreviewOpen(false)} className="w-8 h-8 rounded-lg border border-[#E7E2F0]">✕</button>
                </div>
                <div className="mt-6">
                  <DevisDetails devis={openProposal.devisData} currency={currency} />
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ── Mode prix fixe / taux — même modèle de vue que le mode devis ci-dessus ──
  const fixedFiltered = (proposals ?? []).filter((p) => matchesFixedFilter(p, fixedFilter, settled));

  return (
    <div className="min-h-screen bg-[#F6F5FA] text-[#191224]">
      <div className="page-shell py-5 space-y-4">
        <div className="text-xs text-[#6B6478]">
          <Link href={back.href} style={{ textDecoration: "none" }} className="hover:text-[#191224]">{back.crumb}</Link> › Candidatures
        </div>
        {/* Retenir un prestataire exige une identité vérifiée : bandeau d'emblée (2026-11-10). */}
        <KycRequiredBanner enabled={missionMeta?.status === "publiee"} />
        {notice && (
          <p id="proposals-notice" role="status" className="flex items-start justify-between gap-3 rounded-2xl border border-[#A7F3D0] bg-[#E7F7EF] px-4 py-3 text-[14px] font-semibold text-[#065F46]">
            <span>✓ {notice}</span>
            <button type="button" onClick={() => setNotice(null)} aria-label="Fermer" className="text-[#065F46]/70 hover:text-[#065F46]">✕</button>
          </p>
        )}
        {missionMeta && <MissionHeaderPanel missionId={missionId} meta={missionMeta} />}
        {/* Maquette « Candidatures reçues » (2026-11-11) : cartes + comparatif. */}
        {(totalOffresEnvoyees > 0 || (missionMeta && missionMeta.status !== "publiee" && !isClosedAnnonceStatus(missionMeta.status))) && (
          <p className="text-sm text-[#6B6478]">
            {totalOffresEnvoyees > 0 && <>{totalOffresEnvoyees} offre{totalOffresEnvoyees > 1 ? "s" : ""} formelle{totalOffresEnvoyees > 1 ? "s" : ""} envoyée{totalOffresEnvoyees > 1 ? "s" : ""}. </>}
            {/* Une annonce n'a pas de contrat : chaque prestataire retenu a le sien, sur son
                engagement (2026-11-10). */}
            {missionMeta && missionMeta.status !== "publiee" && !isClosedAnnonceStatus(missionMeta.status) && <>Contrat : {contractLabel}.</>}
          </p>
        )}
        <ProposalCards
          missionId={missionId}
          proposals={proposals ?? []}
          visible={fixedFiltered}
          isQuote={false}
          currency={currency}
          missionDelaiJours={missionMeta?.delaiJours ?? null}
          missionOpen={missionMeta?.status === "publiee"}
          retained={retained}
          showRetained={fixedFilter === "all" || fixedFilter === "retenus"}
          reserveOpen={reserveOpen}
          settled={settled}
          placesTotal={placesRecherchees({ maxCandidatures: missionMeta?.maxCandidatures ?? null })}
          statusLabel={statusLabelFor}
          onOpen={setOpenId}
          onChanged={load}
          toolbar={
            <div className="flex gap-2 overflow-auto" style={{ scrollbarWidth: "none" }}>
              {FIXED_FILTERS.map((f) => {
                const count = (proposals ?? []).filter((p) => matchesFixedFilter(p, f.id, settled)).length + (f.id === "all" || f.id === "retenus" ? retained.length : 0);
                const active = fixedFilter === f.id;
                return (
                  <button
                    key={f.id}
                    onClick={() => setFixedFilter(f.id)}
                    className={`px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition ${active ? "bg-[#191224] text-white" : "bg-white border border-[#E7E2F0] text-[#4A4258]"}`}
                  >
                    {f.label} ({count})
                  </button>
                );
              })}
            </div>
          }
        />

        <Link href={back.href} className="inline-block text-[#6B6478] text-[14px]" style={{ textDecoration: "none" }}>
          {back.label}
        </Link>
      </div>

      {/* Tiroir "Voir" — même structure que le tiroir devis, sans devisData/rounds/révisions
          (contraintes propres au mode prix fixe/taux : une candidature = un seul montant,
          jamais de négociation). */}
      {openProposal && (
        <div className="fixed inset-0 z-50">
          <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => setOpenId(null)} />
          <div className="absolute right-0 top-0 h-full w-full lg:w-[620px] bg-[#F6F5FA] shadow-2xl flex flex-col">
            <div className="h-[64px] bg-white border-b border-[#E7E2F0] flex items-center justify-between px-5 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <button onClick={() => setOpenId(null)} className="w-8 h-8 rounded-lg border border-[#E7E2F0] flex items-center justify-center shrink-0">✕</button>
                <div className="min-w-0">
                  <div className="text-[12px] tracking-widest text-[#6B6478] uppercase font-semibold">Candidature</div>
                  <div className="font-semibold text-sm truncate">{authorDisplayName(openProposal.provider)} {openProposal.provider.country && countryFlag(openProposal.provider.country)} — {openProposal.montant.toLocaleString("fr-FR")} {currency}</div>
                </div>
                <span className={`ml-2 px-2.5 py-1 rounded-full text-[12px] font-semibold shrink-0 ${statusBadgeFor(openProposal)}`}>{statusLabelFor(openProposal)}</span>
              </div>
            </div>

            <div className="flex-1 overflow-auto">
              <div className="p-5 space-y-4">

                {/* Le tiroir recouvre la page : le bandeau d'identité y est repris, au-dessus du bouton. */}

                <KycRequiredBanner enabled={missionMeta?.status === "publiee"} />
                {/* Candidat */}
                <div className="bg-white border border-[#E7E2F0] rounded-xl p-4">
                  <div className="flex items-center gap-3">
                    <Avatar src={openProposal.provider.avatarPath ? `/api/users/${openProposal.provider.id}/avatar` : null} initials={authorDisplayName(openProposal.provider).split(" ").map((w) => w[0]).join("").toUpperCase().slice(0, 2) || "?"} size={48} gradient="from-[#191224] to-[#3F3850]" />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-sm">{authorDisplayName(openProposal.provider)} {openProposal.provider.country && countryFlag(openProposal.provider.country)}</span>
                        {openProposal.averageRating != null && (
                          <span className="text-xs text-[#6B6478]"><span className="text-[#F7C948]">★</span> {openProposal.averageRating.toFixed(1)}</span>
                        )}
                      </div>
                      <div className="text-xs text-[#6B6478] mt-0.5">
                        Candidature reçue le {new Date(openProposal.createdAt).toLocaleDateString("fr-FR")}
                        {(openProposal.offersSent ?? 0) > 0 && <> • {openProposal.offersSent} offre{(openProposal.offersSent ?? 0) > 1 ? "s" : ""} formelle{(openProposal.offersSent ?? 0) > 1 ? "s" : ""} envoyée{(openProposal.offersSent ?? 0) > 1 ? "s" : ""}</>}
                      </div>
                    </div>
                    <Link href={`/profil/${openProposal.provider.id}?missionId=${missionId}`} className="h-8 px-3 rounded-lg border border-[#E7E2F0] bg-white text-xs font-medium shrink-0" style={{ textDecoration: "none" }}>Voir profil</Link>
                  </div>
                  {openProposal.message && (
                    <div className="mt-3 text-sm text-[#4A4258] bg-[#F6F5FA] border border-[#E7E2F0] rounded-lg p-3 leading-relaxed whitespace-pre-wrap">{openProposal.message}</div>
                  )}
                </div>

                {/* Montant proposé — pendant de "Devis détaillé" côté QUOTE, réduit à ce
                    que ce mode porte réellement (un seul montant, pas de jalons), mais avec
                    le même round tracker : la négociation prix fixe/taux suit désormais le
                    même modèle par rounds que le devis (voir POST /api/missions/[id]/
                    proposals et FixedPricePanel, src/components/devis/devis-panel.tsx). */}
                <div className="bg-white border border-[#E7E2F0] rounded-xl p-4">
                  <div className="flex items-center justify-between mb-2">
                    <h3 className="font-semibold text-sm">Montant proposé</h3>
                    <span className="text-[12px] text-[#6B6478]">Version {openProposal.roundActuel} • révisions {revisionsUsed(openProposal.roundActuel)}/{missionMeta?.maxRevisionRounds ?? 3}</span>
                  </div>
                  <div className="text-[22px] font-bold text-[#047857]">{openProposal.montant.toLocaleString("fr-FR")} {currency}</div>
                  {/* Offre par jalons : même tableau que le devis (quantité, unité, prix unitaire,
                      total, main d'œuvre, TVA), repris au contrat. */}
                  {openProposal.devisData?.jalonsProposes ? (
                    <div className="mt-3"><DevisDetails devis={openProposal.devisData} currency={currency} /></div>
                  ) : (
                    <PaymentModelBadge modeKey={openProposal.devisData?.financingModeKey} className="mt-2" />
                  )}
                </div>

                <Revisions revisions={openProposal.revisions} />
              </div>
            </div>

            {/* Pied de tiroir — mêmes actions que le mode devis (statut "ouvert" =
                envoyee/en_negociation, voir OPEN_NEGOTIATION_STATUSES dans src/lib/devis.ts),
                sauf la route d'acceptation (.../accept et non .../devis/validate, voir AcceptOffer
                dans devis-panel.tsx). "Demander une révision" est en plus gardé par
                canClientRequestRevision (exige devisData) : quelques candidatures créées
                avant l'introduction de ce modèle de négociation (2026-08-29) n'en ont pas —
                sans cette garde, le bouton s'affichait quand même et l'API renvoyait 409
                "cannot_request_revision" au clic, sans qu'aucun message n'explique pourquoi. */}
            {footerProps && (openProposal.status === "envoyee" || openProposal.status === "preselectionnee" || openProposal.status === "en_negociation") ? (
              <div className="bg-white border-t border-[#E7E2F0] p-4 shrink-0">
                <ClientNegotiationFooter
                  missionId={missionId}
                  proposal={openProposal}
                  maxRounds={missionMeta?.maxRevisionRounds ?? 3}
                  isQuote={false}
                  timeMission={missionMeta?.budgetType === "RATE"}
                  {...footerProps}
                  onChanged={load}
                  onRetained={() => {
                    setNotice(`${authorDisplayName(openProposal.provider)} est retenu(e). Le prestataire signe le contrat en premier, puis vous contre-signez.`);
                    setFixedFilter("retenus");
                    setOpenId(null);
                    load();
                  }}
                />
              </div>
            ) : (
              <div className="bg-white border-t border-[#E7E2F0] p-4 shrink-0 text-[14px] text-[#6B6478]">
                {openProposal.status === "acceptee" ? (
                  /* Même enchaînement qu'en mode devis (voir MissionFlowSteps). */
                  <MissionFlowSteps missionId={missionId} missionStatus={missionMeta?.status} />
                ) : openProposal.status === "refusee" ? (
                  <>Refusée{openProposal.devisRejectionReason && <> — motif : {openProposal.devisRejectionReason}</>}</>
                ) : (
                  statusLabelFor(openProposal)
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// Annonce ouverte ou close : encadré des retenus. Sinon la mission est elle-même dans le
// parcours contrat (un engagement, ou une mission acceptée avant les annonces) : bouton direct
// vers sa page de signature.
function MissionHeaderPanel({ missionId, meta }: { missionId: string; meta: MissionMeta }) {
  if (meta.status === "publiee" || isClosedAnnonceStatus(meta.status)) return <RetainedPanel missionId={missionId} meta={meta} />;
  if (meta.status !== "proposition_acceptee" && !CONTRACT_EXISTS_STATUSES.has(meta.status)) return null;
  const cta = contractCta(meta.contract ?? null);
  const signed = !!meta.contract?.clientSignedAt && !!meta.contract?.providerSignedAt;
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-[#4C1D95]/25 bg-[#4C1D95]/5 p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="text-[14px] font-semibold text-[#191224]">
          {signed ? "Contrat signé par les deux parties" : "Prestataire retenu — étape suivante : le contrat"}
        </p>
        <p className="mt-0.5 text-[14px] text-[#4A4258]">
          {!meta.contract
            ? "Générez le contrat : le prestataire le signera en premier, puis vous contre-signerez."
            : signed
              ? "Consultez le contrat et poursuivez avec le séquestre des fonds."
              : meta.contract.providerSignedAt
                ? "Le prestataire a signé : c'est à vous de contre-signer."
                : "Le prestataire signe en premier ; vous pourrez contre-signer ensuite."}
        </p>
      </div>
      <Link
        href={`/missions/${missionId}/contract`}
        className={`inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg px-4 text-[14px] font-semibold ${
          cta.primary ? "bg-[#4C1D95] text-white hover:bg-[#00743f]" : "border border-[#D4CCE3] bg-white text-[#191224] hover:bg-[#F6F5FA]"
        }`}
        style={{ textDecoration: "none" }}
      >
        ✍️ {cta.primary ? cta.label : "Voir le contrat"} →
      </Link>
    </div>
  );
}

// Vue prestataire, candidature retenue : il signe le contrat EN PREMIER, puis le client.
function ProviderContractPanel({ missionId, meta, onChanged }: { missionId: string; meta: MissionMeta; onChanged: () => void }) {
  const c = meta.contract ?? null;
  const signed = !!c?.clientSignedAt && !!c?.providerSignedAt;
  // Contrat signé des deux parties : la candidature est terminée, la suite se gère depuis la
  // page de gestion de la mission (livrables) — le bandeau cède la place à ce seul bouton.
  if (signed) {
    return (
      <div className="flex justify-end">
        <Link
          href={`/missions/${missionId}/deliverable`}
          className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#4C1D95] px-4 text-[14px] font-semibold text-white hover:bg-[#00743f]"
          style={{ textDecoration: "none" }}
        >
          Gérer la mission →
        </Link>
      </div>
    );
  }
  const toSign = !!c && !c.providerSignedAt;
  const title = !c
    ? "Vous êtes retenu — le client prépare le contrat"
    : toSign
      ? "Vous êtes retenu — signez le contrat"
      : signed
        ? "Contrat signé par les deux parties"
        : "Vous avez signé — en attente de la contre-signature du client";
  const detail = !c
    ? "Vous serez notifié dès que le contrat sera généré : vous le signerez en premier."
    : toSign
      ? "Le contrat est prêt. Vous signez en premier ; le client contre-signera ensuite."
      : signed
        ? "Le client va maintenant bloquer les fonds sous séquestre."
        : "Le client a été notifié de votre signature.";
  // Désistement (2026-11-11) : tant que le contrat n'est pas signé des deux parties.
  const withdrawable = canWithdrawEngagement({ parentMissionId: meta.parentMissionId ?? null, status: meta.status, contract: c });
  return (
    <div className="space-y-2">
    <div className="flex flex-col gap-3 rounded-xl border border-[#4C1D95]/25 bg-[#4C1D95]/5 p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="text-[14px] font-semibold text-[#191224]">{title}</p>
        <p className="mt-0.5 text-[14px] text-[#4A4258]">{detail}</p>
      </div>
      {c && (
        <Link
          href={`/missions/${missionId}/contract`}
          className={`inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg px-4 text-[14px] font-semibold ${
            toSign ? "bg-[#4C1D95] text-white hover:bg-[#00743f]" : "border border-[#D4CCE3] bg-white text-[#191224] hover:bg-[#F6F5FA]"
          }`}
          style={{ textDecoration: "none" }}
        >
          ✍️ {toSign ? "Signer le contrat" : "Ouvrir le contrat"} →
        </Link>
      )}
    </div>
      {withdrawable && (
        <div className="flex justify-end">
          <WithdrawButton
            engagementId={missionId}
            providerName="vous"
            label="Me désister de cette mission"
            variant="danger"
            reasonLabel="Motif de votre désistement"
            hint="Votre engagement sera annulé et le client prévenu : il pourra retenir un autre candidat. Aucun contrat n'est encore signé par les deux parties."
            onDone={onChanged}
          />
        </div>
      )}
    </div>
  );
}

// Bouton vers la page contrat d'un engagement (le prestataire signe en premier, puis le client).
function contractCta(c: { clientSignedAt: string | null; providerSignedAt: string | null } | null): { label: string; primary: boolean } {
  if (!c) return { label: "Générer et signer le contrat", primary: true };
  if (c.clientSignedAt && c.providerSignedAt) return { label: "Voir le contrat signé", primary: false };
  if (c.providerSignedAt) return { label: "Signer le contrat", primary: true };
  return { label: "Contrat · en attente du prestataire", primary: false };
}

// Annonce (2026-11-10) : période de candidature, places, et prestataires déjà retenus — chacun
// avec un lien vers son engagement, où se poursuit son parcours (contrat, séquestre…).
function RetainedPanel({ missionId, meta }: { missionId: string; meta: MissionMeta }) {
  const places = meta.maxCandidatures && meta.maxCandidatures > 0 ? meta.maxCandidatures : 1;
  const engagements = meta.engagements ?? [];
  const deadline = isClosedAnnonceStatus(meta.status) ? "Candidatures closes" : applicationDeadlineLabel(meta.dateExpiration ?? null);
  const full = engagements.length >= places;
  const left = places - engagements.length;
  return (
    <div className="rounded-xl border border-[#E7E2F0] bg-white p-4">
      <div className="flex flex-wrap items-center gap-2 text-[14px]">
        {deadline && (
          <span className="rounded-full border border-[#4C1D95]/25 bg-[#4C1D95]/5 px-2.5 py-1 font-semibold text-[#4C1D95]">🗓 {deadline}</span>
        )}
        <span className={`rounded-full border px-2.5 py-1 font-semibold ${full ? "border-[#191224] bg-[#191224] text-white" : "border-[#E7E2F0] bg-[#F6F5FA] text-[#3F3850]"}`}>
          👥 {engagements.length}/{places} prestataire{places > 1 ? "s" : ""} retenu{engagements.length > 1 ? "s" : ""}
        </span>
      </div>
      <p className="mt-2 text-[13px] text-[#6B6478]">
        {meta.status === "expiree_sans_attribution"
          ? meta.reserveUntil && new Date(meta.reserveUntil).getTime() > Date.now()
            ? `Sélection annulée (contrat non signé ou non payé à temps). Jusqu'au ${new Date(meta.reserveUntil).toLocaleDateString("fr-FR", { day: "numeric", month: "long" })}, choisissez un candidat de votre réserve ou republiez.`
            : "Annonce expirée. Vous pouvez la republier."
          : meta.status === "annonce_close"
          ? (meta.engagements ?? []).length > 0
            ? "Candidatures closes. Vos candidats non retenus restent repêchables dans vos favoris jusqu'à la fin de la mission."
            : meta.reserveUntil && new Date(meta.reserveUntil).getTime() > Date.now()
            ? `Candidatures closes. Votre réserve reste disponible jusqu'au ${new Date(meta.reserveUntil).toLocaleDateString("fr-FR", { day: "numeric", month: "long" })}.`
            : "Candidatures closes."
          : full
            ? "Vous avez trouvé vos prestataires."
            : `Vous pouvez retenir encore ${left} prestataire${left > 1 ? "s" : ""}.`}
      </p>
      {/* Republication pré-remplie (2026-11-27, src/lib/mission-republish.ts). */}
      {isClosedAnnonceStatus(meta.status) && full === false && (
        <Link
          href={`/missions/new?republier=${missionId}`}
          className="mt-2 inline-flex items-center rounded-full border border-[#4C1D95] px-3.5 py-1.5 text-[13px] font-semibold text-[#4C1D95] hover:bg-[#F0EAFF]"
          style={{ textDecoration: "none" }}
        >
          Republier l&apos;annonce
        </Link>
      )}
      {meta.status === "publiee" && (
        <p className="mt-1 text-[13px] text-[#4C1D95]">
          ⭐ Mettez vos favoris de côté : ils forment votre réserve si le prestataire retenu se désiste ou doit être remplacé.
        </p>
      )}
      {/* Les prestataires retenus s'affichent en cartes sous l'en-tête, chacune avec son bouton
          « Signature du contrat » (ProposalCards, 2026-11-11). */}
    </div>
  );
}
