"use client";

// Candidatures reçues — maquette « cartes + comparatif » (2026-11-11), vue du CLIENT
// propriétaire sur /missions/[id]/proposals, en mode prix fixe comme en mode devis.
//
// Données réelles uniquement (GET /api/missions/[id]/proposals) : note moyenne (Review), missions
// menées à terme, compétences déclarées, message, prix et délai proposés, statut. Aucune
// étiquette inventée : le badge de chaque carte est le statut réel de la candidature.
//
// Actions des cartes :
//   - Voir profil       → /profil/[id]?missionId= (comme dans le tiroir) ;
//   - Shortlister       → POST .../shortlist (envoyee ⇄ preselectionnee, voir shortlistTarget) ;
//   - Voir le devis     → tiroir de l'offre : l'ACCEPTER y vaut choix du prestataire (2026-12-30),
//                         demander une révision, ou refuser (motif obligatoire) ;
//   - Ouvrir le chat    → /missions/[id]?providerId=&chat=1, bulle ouverte sur ce candidat.

import Link from "next/link";
import { useEffect, useState } from "react";
import { Activity, CheckCircle2, FileText, Hourglass, LayoutGrid, List, LogOut, MessageCircle, PenLine, RefreshCw, Scale, Star, Wallet, type LucideIcon } from "lucide-react";
import { Avatar } from "@/components/avatar";
import { authorDisplayName, type DevisProposalPayload } from "@/components/devis/types";
import { isProposalEngaged } from "@/lib/messaging-visibility";
import { canWithdrawEngagement, favoritesAvailable } from "@/lib/engagement-withdrawal-rules";
import { isFavorite, reservePositions } from "@/lib/reserve-rules";
import { RELIABILITY_LABEL } from "@/lib/engagement-reliability-rules";
import { PHASE_LABEL } from "@/lib/mission-phase";

// Couleurs des avatars de la maquette (violet, émeraude, ambre, bleu) — classes littérales pour
// que Tailwind les génère.
const AVATAR_GRADIENTS = [
  "from-[#6D28D9] to-[#6D28D9]",
  "from-[#047857] to-[#047857]",
  "from-[#B45309] to-[#B45309]",
  "from-[#1D4ED8] to-[#1D4ED8]",
  "from-[#4C1D95] to-[#4C1D95]",
];

type Props = {
  missionId: string;
  proposals: DevisProposalPayload[];
  /** Candidatures après filtre — celles affichées en cartes et dans le comparatif. */
  visible: DevisProposalPayload[];
  isQuote: boolean;
  currency: string;
  missionDelaiJours: number | null;
  missionOpen: boolean;
  statusLabel: (p: DevisProposalPayload) => string;
  onOpen: (proposalId: string) => void;
  onChanged: () => void;
  /** Filtres, rendus sous l'en-tête. */
  toolbar?: React.ReactNode;
  /** Candidatures retenues (déplacées sur leur engagement) — section « Prestataires retenus ». */
  retained?: DevisProposalPayload[];
  /** Places recherchées sur l'annonce. */
  placesTotal?: number;
  /** Afficher les retenus dans la grille (filtres « Toutes » et « Prestataires retenus »). */
  showRetained?: boolean;
  /** Annonce close dont la réserve (candidats présélectionnés) peut encore être mobilisée. */
  reserveOpen?: boolean;
  /** Retenus tous financés : les autres candidats ne figurent plus que dans « Favoris ». */
  settled?: boolean;
};

const ICON_BTN = "grid h-9 w-9 place-items-center rounded-full border border-[#E7E2F0] bg-white text-[#4A4258] transition hover:border-[#4C1D95]";

// Identité d'un candidat dans le tableau : avatar, nom (lien vers le profil), note et missions.
function CandidateIdentity({ p, gradient, missionId }: { p: DevisProposalPayload; gradient: string; missionId: string }) {
  const missions = p.missionsCompleted ?? 0;
  return (
    <div className="flex items-center gap-3 min-w-0">
      <Avatar src={p.provider.avatarPath ? `/api/users/${p.provider.id}/avatar` : null} initials={initialsOf(p)} size={36} gradient={gradient} />
      <div className="min-w-0">
        <Link href={`/profil/${p.provider.id}?missionId=${missionId}`} className="block max-w-[240px] truncate font-bold text-[#191224] hover:text-[#6D28D9]" style={{ textDecoration: "none" }} title="Voir le profil">
          {authorDisplayName(p.provider)}
        </Link>
        <div className="text-[13px] text-[#6B6478] flex items-center gap-1">
          <Star className="w-3.5 h-3.5 fill-[#F59E0B] text-[#F59E0B]" aria-hidden />
          {p.averageRating != null ? p.averageRating.toFixed(1) : "Nouveau"} • {missions} mission{missions > 1 ? "s" : ""}
        </div>
        {p.engagementReliability && (
          <div
            className={`text-[12px] ${p.engagementReliability === "tenus" ? "text-[#047857]" : "text-[#92400E]"}`}
            title="Sur les 12 derniers mois : désistements du prestataire après avoir été retenu, absence de signature comprise"
          >
            {RELIABILITY_LABEL[p.engagementReliability]}
          </div>
        )}
      </div>
    </div>
  );
}

// Étape et action attendue du client pour un prestataire RETENU (2026-11-29) — d'après la phase
// de son engagement (src/lib/engagement-rows.ts displayPhase, la même que « Mes missions ») :
// contrat à générer / signer, séquestre à financer, livrable à valider, médiation… Une fois la
// mission lancée, l'action ne reste plus bloquée sur « Contrat ».
type RetainedStep = {
  /** Libellé court (tableau) et phrase (cartes) de l'étape en cours. */
  short: string;
  long: string;
  cta: { label: string; longLabel: string; href: string; cls: string; Icon: LucideIcon; title?: string } | null;
};

const CTA_NEUTRAL = "bg-white border-[#E7E2F0] text-[#191224] hover:border-[#4C1D95]";
const CTA_TODO = "bg-[#FDE047] border-[#FACC15] text-[#713F12] hover:bg-[#FACC15]";
const CTA_WAIT = "bg-[#F97316] border-[#EA580C] text-white hover:bg-[#EA580C]";
const CTA_GO = "bg-[#D1FAE5] border-[#A7F3D0] text-[#065F46] hover:bg-[#A7F3D0]";
const CTA_PRIMARY = "bg-[#4C1D95] border-[#4C1D95] text-white hover:bg-[#3B1578]";
const CTA_DANGER = "bg-[#FEECEB] border-[#FCA5A5] text-[#B42318] hover:bg-[#FCD5D2]";

// OPR (src/lib/payment-gate.ts) : le responsable de chantier doit vérifier et transmettre avant que
// le client puisse autoriser le paiement. Le lien mène au suivi, où le client peut le relancer
// ou en désigner un autre.
function awaitingSiteManager(base: string): RetainedStep {
  return {
    short: "En attente du responsable de chantier",
    long: "Le responsable de chantier (OPR) doit vérifier et transmettre le livrable : vous pourrez ensuite autoriser le paiement.",
    cta: {
      label: "En attente OPR",
      longLabel: "En attente du responsable de chantier",
      href: `${base}/validation-client`,
      cls: CTA_WAIT,
      Icon: Hourglass,
      title: "En attente de la vérification du responsable de chantier (OPR)",
    },
  };
}

function retainedStep(eng: NonNullable<DevisProposalPayload["engagement"]>): RetainedStep {
  const c = eng.contract;
  const base = `/missions/${eng.id}`;
  const contractLink = { label: "Contrat", longLabel: "Voir le contrat", href: `${base}/contract`, cls: CTA_NEUTRAL, Icon: FileText };
  switch (eng.phase) {
    case "financement":
      return {
        short: "Séquestre à financer",
        long: "Contrat signé : financez le séquestre pour lancer la mission.",
        cta: { label: "Financer", longLabel: "Financer le séquestre", href: `${base}/escrow`, cls: CTA_PRIMARY, Icon: Wallet },
      };
    case "en_cours":
      return {
        short: "Mission en cours",
        long: "Mission en cours : suivez l'avancement et les livrables.",
        cta: { label: "Livrables", longLabel: "Suivre les livrables", href: base, cls: CTA_NEUTRAL, Icon: Activity },
      };
    case "a_valider":
      if (eng.paymentAwaiting === "site_manager") return awaitingSiteManager(base);
      return {
        short: "Livrable à valider",
        long: "Un livrable attend votre validation.",
        cta: { label: "Valider", longLabel: "Valider le livrable", href: base, cls: CTA_TODO, Icon: CheckCircle2 },
      };
    case "litige":
      return {
        short: "Médiation en cours",
        long: "Une médiation est ouverte sur cette mission.",
        cta: { label: "Médiation", longLabel: "Suivre la médiation", href: `${base}/mediation`, cls: CTA_DANGER, Icon: Scale },
      };
    case "garantie": {
      // Tous les jalons payés ; la retenue part 7 jours après le dernier (Article 4) — plus de
      // litige possible (src/lib/mediation-rules.ts).
      const due = eng.retentionDueAt ? new Date(eng.retentionDueAt).toLocaleDateString("fr-FR", { day: "2-digit", month: "short" }) : null;
      return {
        short: due ? `Retenue versée le ${due}` : PHASE_LABEL.garantie,
        long: due ? `Mission validée — la retenue de garantie sera versée le ${due}, puis la mission sera archivée.` : "Mission validée — versement de la retenue de garantie en cours.",
        cta: contractLink,
      };
    }
    case "terminee":
      // Terminée sans litige (un litige ouvert donne la phase « litige »), pas encore soldée :
      //   - OPR, livrable pas encore transmis → « En attente du responsable de chantier » ;
      //   - livrable à valider par le client   → « Autoriser le paiement » (ValidationClientView) ;
      //   - rien à décider                     → validation faite, versement en cours.
      if (eng.status !== "cloturee" && eng.paymentAwaiting === "site_manager") return awaitingSiteManager(base);
      if (eng.status !== "cloturee" && eng.paymentAwaiting !== "client")
        return { short: "Versement en cours", long: "Paiement autorisé : le versement au prestataire est en cours.", cta: contractLink };
      if (eng.status !== "cloturee")
        return {
          short: "Paiement à autoriser",
          long: "Mission terminée : autorisez le paiement du prestataire.",
          cta: { label: "Autoriser le paiement", longLabel: "Autoriser le paiement", href: `${base}/validation-client`, cls: CTA_PRIMARY, Icon: Wallet },
        };
      return { short: "Mission clôturée", long: "Prestataire crédité : mission clôturée.", cta: contractLink };
    case "remboursee":
    case "annulee":
      return { short: PHASE_LABEL[eng.phase], long: `Mission ${PHASE_LABEL[eng.phase].toLowerCase()}.`, cta: null };
    default: {
      // Contrat à générer / signer (et repli prudent pour toute autre phase).
      const signed = !!c?.clientSignedAt && !!c?.providerSignedAt;
      if (!c)
        return {
          short: "Contrat à générer",
          long: "Contrat à générer — le prestataire signera en premier.",
          cta: { label: "Générer", longLabel: "Générer le contrat", href: `${base}/contract`, cls: CTA_TODO, Icon: PenLine, title: "Générer le contrat" },
        };
      if (signed) return { short: "Contrat signé", long: "Contrat signé par les deux parties.", cta: { ...contractLink, cls: CTA_GO } };
      if (c.providerSignedAt)
        return {
          short: "À vous de contre-signer",
          long: "Le prestataire a signé : à vous de contre-signer.",
          cta: { label: "Signer", longLabel: "Contre-signer le contrat", href: `${base}/contract`, cls: CTA_GO, Icon: PenLine },
        };
      return {
        short: "Signature du prestataire attendue",
        long: "En attente de la signature du prestataire.",
        cta: { label: "En attente", longLabel: "En attente de signature", href: `${base}/contract`, cls: CTA_WAIT, Icon: Hourglass, title: "En attente de la signature du prestataire" },
      };
    }
  }
}

const fmtMoney = (n: number, currency: string) => `${n.toLocaleString("fr-FR")} ${currency === "XOF" ? "FCFA" : currency}`;

function priceOf(p: DevisProposalPayload, isQuote: boolean): number | null {
  if (isQuote) return p.devisData?.totalTTC ?? null;
  return p.montant;
}
function delayOf(p: DevisProposalPayload, missionDelaiJours: number | null): string {
  if (p.delaiPropose) return `${p.delaiPropose} jour${p.delaiPropose > 1 ? "s" : ""}`;
  if (p.devisData?.delay) return p.devisData.delay;
  return missionDelaiJours ? `${missionDelaiJours} jour${missionDelaiJours > 1 ? "s" : ""}` : "—";
}
function initialsOf(p: DevisProposalPayload) {
  return authorDisplayName(p.provider).split(" ").map((w) => w[0]).join("").toUpperCase().slice(0, 2) || "?";
}

export function ProposalCards({ missionId, proposals, visible, isQuote, currency, missionDelaiJours, missionOpen, statusLabel, onOpen, onChanged, toolbar, retained = [], placesTotal = 1, showRetained = true, reserveOpen = false, settled = false }: Props) {
  const [compare, setCompare] = useState(false);
  // Présentation (2026-11-24) : TABLEAU par défaut — une ligne par candidat, toutes les actions
  // des cartes — ou cartes, au choix (mémorisé dans ce navigateur, sans garantie).
  const [view, setView] = useState<"table" | "cards">("table");
  useEffect(() => {
    try {
      const v = localStorage.getItem("fw:proposals-view");
      if (v === "cards" || v === "table") setView(v);
    } catch {
      /* stockage indisponible : vue par défaut */
    }
  }, []);
  const chooseView = (v: "table" | "cards") => {
    setView(v);
    try {
      localStorage.setItem("fw:proposals-view", v);
    } catch {
      /* ignoré */
    }
  };
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Une seule grille (2026-11-11) : les retenus d'abord (filtres « Toutes » et « Prestataires
  // retenus »), puis les candidatures en attente du filtre courant. Le comparatif porte sur
  // exactement les cartes affichées.
  const shownRetained = showRetained ? retained : [];
  // « Changer ce prestataire » : seulement si un favori disponible peut le remplacer (2026-11-11).
  const favoris = proposals.filter(isFavorite).length;
  const canChangeProvider = favoritesAvailable({
    annonceStatus: missionOpen ? "publiee" : reserveOpen ? "annonce_close" : "autre",
    reserveOpen,
    favoris,
  });
  const compared = [...shownRetained, ...visible];
  const shortlisted = proposals.filter(isFavorite).length;
  const listed = (settled ? 0 : proposals.length) + retained.length;
  const refused = proposals.filter((p) => p.status === "refusee").length;
  const gradientOf = (p: DevisProposalPayload) => AVATAR_GRADIENTS[Math.max(0, proposals.findIndex((x) => x.id === p.id)) % AVATAR_GRADIENTS.length];

  // Réserve classée (2026-12-29) : le numéro suit l'ordre de préférence du client.
  const positions = reservePositions(proposals);
  function badgeLabel(p: DevisProposalPayload): string {
    const n = positions.get(p.id);
    if (p.reserveDeclinedAt) return "A quitté la réserve";
    if (!n) return statusLabel(p);
    if (reserveOpen) return `En réserve n°${n}`;
    return p.status === "en_negociation" ? `${statusLabel(p)} · favori n°${n}` : `Favori n°${n}`;
  }
  // État d'une candidature en attente, commun au tableau et aux cartes.
  function rowState(p: DevisProposalPayload) {
    const starred = isFavorite(p);
    const chosen = p.status === "acceptee" || p.status === "devis_valide";
    return {
      starred,
      canStar: missionOpen && (p.status === "envoyee" || p.status === "en_negociation" || starred),
      // La conversation s'ouvre sur la fiche de l'annonce : elle n'existe plus après la clôture.
      canChat: missionOpen && isProposalEngaged(p.status),
      chosen,
      badgeCls: p.status === "refusee" ? "bg-[#FEECEB] text-[#B42318]" : chosen ? "bg-[#E7F7EF] text-[#047857]" : "bg-[#F0EAFF] text-[#4C1D95]",
      openLabel: isQuote || p.devisData?.jalonsProposes ? "Voir le devis" : "Voir l'offre",
    };
  }
  const canMoveFirst = (p: DevisProposalPayload) => (missionOpen || reserveOpen) && (positions.get(p.id) ?? 0) > 1;
  async function moveFirst(p: DevisProposalPayload) {
    setPendingId(p.id);
    setError(null);
    const res = await fetch(`/api/missions/${missionId}/proposals/${p.id}/shortlist`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ first: true }),
    });
    setPendingId(null);
    if (!res.ok) {
      setError("L'ordre de la réserve n'a pas pu être modifié (la candidature a changé entre-temps).");
      return;
    }
    onChanged();
  }

  async function toggleShortlist(p: DevisProposalPayload) {
    setPendingId(p.id);
    setError(null);
    const res = await fetch(`/api/missions/${missionId}/proposals/${p.id}/shortlist`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ shortlisted: !isFavorite(p) }),
    });
    setPendingId(null);
    if (!res.ok) {
      setError("Cette candidature ne peut plus être présélectionnée (elle a changé entre-temps).");
      return;
    }
    onChanged();
  }

  const criteria: { label: string; value: (p: DevisProposalPayload) => string }[] = [
    { label: "Note", value: (p) => (p.averageRating != null ? `${p.averageRating.toFixed(1)} / 5` : "Pas encore notée") },
    { label: "Missions", value: (p) => String(p.missionsCompleted ?? 0) },
    { label: "Engagements", value: (p) => (p.engagementReliability ? RELIABILITY_LABEL[p.engagementReliability] : "Pas d'historique") },
    { label: "Prix", value: (p) => { const v = priceOf(p, isQuote); return v != null ? fmtMoney(v, currency) : "—"; } },
    { label: "Délai", value: (p) => delayOf(p, missionDelaiJours) },
    { label: "Statut", value: (p) => (p.engagement ? `Retenu · ${retainedStep(p.engagement).short}` : statusLabel(p)) },
  ];

  const offerCell = (p: DevisProposalPayload) => {
    const price = priceOf(p, isQuote);
    return (
      <>
        <span className="block font-bold text-[#047857] whitespace-nowrap">{price != null ? fmtMoney(price, currency) : "—"}</span>
        <span className="block text-[13px] text-[#6B6478] whitespace-nowrap">{delayOf(p, missionDelaiJours)}</span>
      </>
    );
  };

  return (
    <section className="space-y-4" aria-labelledby="candidatures-recues">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 id="candidatures-recues" className="font-display font-extrabold leading-tight text-[#191224]" style={{ fontSize: "clamp(24px, 3vw, 32px)" }}>
            Candidatures reçues
          </h1>
          <p className="mt-1 text-[15px] text-[#6B6478]">
            {listed} profil{listed > 1 ? "s" : ""} • {retained.length}/{placesTotal} retenu{retained.length > 1 ? "s" : ""} • {shortlisted} favori(s) • {refused} refusé(s)
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
        {compared.length > 0 && (
          <div role="group" aria-label="Présentation des candidatures" className="inline-flex rounded-full border border-[#E7E2F0] bg-white p-1">
            {([
              { id: "table", label: "Tableau", Icon: List },
              { id: "cards", label: "Cartes", Icon: LayoutGrid },
            ] as const).map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => chooseView(id)}
                aria-pressed={view === id}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[14px] font-bold transition ${
                  view === id ? "bg-[#191224] text-white" : "text-[#4A4258] hover:text-[#191224]"
                }`}
              >
                <Icon className="w-4 h-4" aria-hidden /> {label}
              </button>
            ))}
          </div>
        )}
        {compared.length >= 2 && (
          <button
            type="button"
            onClick={() => setCompare((c) => !c)}
            aria-expanded={compare}
            className="px-5 py-3 rounded-full border border-[#4C1D95] text-[#4C1D95] text-[15px] font-bold hover:bg-[#F0EAFF] transition"
          >
            {compare ? "Masquer le comparatif" : `Comparer les ${compared.length} profils`}
          </button>
        )}
        </div>
      </div>

      {toolbar}
      {settled && shortlisted > 0 && (
        <p className="text-[14px] text-[#6B6478]">
          Financement confirmé : les candidats non retenus ont quitté la liste. Vous les retrouvez dans vos{" "}
          <Link href={`/client/favoris?mission=${missionId}`} className="font-semibold text-[#4C1D95] hover:underline">favoris</Link>, jusqu&apos;à la fin de la mission.
        </p>
      )}
      {error && <p role="alert" className="rounded-2xl bg-[#FEECEB] px-4 py-3 text-[14px] text-[#B42318]">{error}</p>}

      {compare && compared.length >= 2 && (
        <div className="rounded-2xl border border-[#E7E2F0] bg-white overflow-x-auto pop">
          <table className="rt w-full min-w-[560px] text-[14px]">
            <thead>
              <tr className="bg-[#EFEAF8]">
                <th scope="col" className="text-left py-3.5 px-4 font-bold text-[#191224] normal-case tracking-normal text-[14px] bg-transparent">Prestataire</th>
                {criteria.map((c) => (
                  <th key={c.label} scope="col" className="text-left py-3.5 px-4 font-bold text-[#191224] normal-case tracking-normal text-[14px] bg-transparent whitespace-nowrap">{c.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {compared.map((p) => (
                <tr key={p.id} className="border-t border-[#E7E2F0] hover:bg-transparent">
                  <th scope="row" className="text-left py-3.5 px-4 font-bold text-[#191224] bg-transparent normal-case tracking-normal text-[14px]">{authorDisplayName(p.provider)}</th>
                  {criteria.map((c) => (
                    <td key={c.label} className="py-3.5 px-4 text-[#191224]">{c.value(p)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {compared.length === 0 ? (
        <p className="rounded-2xl border border-[#E7E2F0] bg-white p-6 text-center text-[14px] text-[#6B6478]">
          {proposals.length + retained.length === 0 ? "Aucune candidature reçue pour cette mission." : "Aucun prestataire dans ce filtre."}
        </p>
      ) : view === "table" ? (
        <div className="rounded-2xl border border-[#E7E2F0] bg-white overflow-x-auto [-webkit-overflow-scrolling:touch]">
          <table className="rt w-full min-w-[640px] text-[14px]">
            <thead>
              <tr className="bg-[#F6F5FA] text-[12px] uppercase tracking-wide text-[#6B6478]">
                <th scope="col" className="text-left font-semibold py-3 px-4">Prestataire</th>
                <th scope="col" className="text-left font-semibold py-3 px-3">{isQuote ? "Devis TTC" : "Prix"}</th>
                <th scope="col" className="text-left font-semibold py-3 px-3">Statut</th>
                <th scope="col" className="text-right font-semibold py-3 px-4">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFEAF8]">
              {shownRetained.map((p, i) => {
                const eng = p.engagement!;
                const step = retainedStep(eng);
                return (
                  <tr key={p.id} className="align-middle">
                    <td className="py-3 px-4">
                      <CandidateIdentity p={p} gradient={AVATAR_GRADIENTS[i % AVATAR_GRADIENTS.length]} missionId={eng.id} />
                    </td>
                    <td className="py-3 px-3">{offerCell(p)}</td>
                    <td className="py-3 px-3">
                      <span className="inline-flex text-[12px] font-semibold px-2 py-0.5 rounded-full bg-[#E7F7EF] text-[#047857]">Retenu</span>
                      <span className="block mt-1 text-[13px] text-[#6B6478]">{step.short}</span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <Link href={`/missions/${eng.id}/publique`} aria-label={`Suivi de la mission de ${authorDisplayName(p.provider)}`} title="Suivi de la mission" className={ICON_BTN}>
                          <Activity className="w-4 h-4" aria-hidden />
                        </Link>
                        {/* Action attendue selon la phase de l'engagement (retainedStep). */}
                        {step.cta && (
                          <Link
                            href={step.cta.href}
                            className={`inline-flex items-center gap-1.5 h-9 px-4 rounded-full border text-[14px] font-bold whitespace-nowrap ${step.cta.cls}`}
                            style={{ textDecoration: "none" }}
                            title={step.cta.title ?? step.cta.longLabel}
                          >
                            <step.cta.Icon className="w-3.5 h-3.5" aria-hidden /> {step.cta.label}
                          </Link>
                        )}
                      </div>
                      {canChangeProvider && canWithdrawEngagement({ parentMissionId: missionId, status: eng.status, contract: eng.contract }) && (
                        <div className="mt-1 flex justify-end">
                          <WithdrawButton engagementId={eng.id} providerName={authorDisplayName(p.provider)} onDone={onChanged} variant="link" />
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
              {visible.map((p) => {
                const st = rowState(p);
                return (
                  <tr key={p.id} className={`align-middle ${p.status === "refusee" ? "opacity-60" : ""}`}>
                    <td className="py-3 px-4">
                      <CandidateIdentity p={p} gradient={gradientOf(p)} missionId={missionId} />
                    </td>
                    <td className="py-3 px-3">{offerCell(p)}</td>
                    <td className="py-3 px-3">
                      <span className={`inline-flex text-[12px] font-semibold px-2 py-0.5 rounded-full whitespace-nowrap ${st.badgeCls}`}>{badgeLabel(p)}</span>
                      {canMoveFirst(p) && (
                        <button type="button" onClick={() => moveFirst(p)} disabled={pendingId === p.id} className="mt-1 block text-[13px] font-semibold text-[#4C1D95] hover:underline disabled:opacity-40" title="Placer en tête de votre réserve">
                          Passer n°1
                        </button>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center justify-end gap-1.5">
                        {(st.canStar || st.starred) && (
                          <button
                            type="button"
                            onClick={() => toggleShortlist(p)}
                            disabled={!st.canStar || pendingId === p.id}
                            aria-pressed={st.starred}
                            aria-label={st.starred ? "Retirer des favoris" : "Mettre en favori"}
                            title={!st.canStar ? "Les favoris se choisissent tant que l'annonce est ouverte" : st.starred ? "Retirer des favoris" : "Mettre en favori"}
                            className={`${ICON_BTN} disabled:cursor-not-allowed disabled:opacity-60 ${st.starred ? "!border-[#F59E0B] !bg-[#FFF6E3]" : ""}`}
                          >
                            <Star className={`w-4 h-4 ${st.starred ? "fill-[#F59E0B] text-[#F59E0B]" : ""}`} aria-hidden />
                          </button>
                        )}
                        {st.canChat && (
                          <Link href={`/missions/${missionId}?providerId=${p.provider.id}&chat=1`} aria-label="Ouvrir le chat" title="Ouvrir le chat" className={ICON_BTN}>
                            <MessageCircle className="w-4 h-4" aria-hidden />
                          </Link>
                        )}
                        {st.chosen ? (
                          <Link href={`/missions/${missionId}/contract`} className="inline-flex items-center h-9 px-4 rounded-full bg-[#047857] text-white text-[14px] font-bold hover:bg-[#065F46] whitespace-nowrap" style={{ textDecoration: "none" }}>
                            Voir le contrat
                          </Link>
                        ) : (
                          <button type="button" onClick={() => onOpen(p.id)} className="inline-flex items-center h-9 px-4 rounded-full border border-[#4C1D95] bg-white text-[14px] font-bold text-[#4C1D95] hover:bg-[#F0EAFF] whitespace-nowrap">
                            {st.openLabel}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {missionOpen && visible.length > 0 && (
            <p className="px-4 py-2.5 border-t border-[#EFEAF8] text-[13px] text-[#6B6478]">
              Ouvrez une offre pour l&apos;accepter, demander une révision ou la refuser.
            </p>
          )}
        </div>
      ) : (
        <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
          {/* Prestataires retenus : leur candidature vit sur leur engagement ; chaque carte mène
              à la signature de SON contrat. */}
          {shownRetained.map((p, i) => {
              const eng = p.engagement!;
              const c = eng.contract;
              const step = retainedStep(eng);
              return (
                <CandidateCard
                  key={p.id}
                  p={p}
                  gradient={AVATAR_GRADIENTS[i % AVATAR_GRADIENTS.length]}
                  badge={{ label: "Retenu", cls: "bg-[#E7F7EF] text-[#047857]" }}
                  isQuote={isQuote}
                  currency={currency}
                  missionDelaiJours={missionDelaiJours}
                  priceLabel="Prix retenu"
                >
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <Link
                      href={`/profil/${p.provider.id}?missionId=${eng.id}`}
                      className="flex items-center justify-center py-2.5 rounded-full border border-[#E7E2F0] text-[14px] font-bold text-[#191224] hover:border-[#4C1D95]"
                      style={{ textDecoration: "none" }}
                    >
                      Voir profil
                    </Link>
                    <Link
                      href={`/missions/${eng.id}/publique`}
                      className="flex items-center justify-center py-2.5 rounded-full border border-[#E7E2F0] text-[14px] font-bold text-[#191224] hover:border-[#4C1D95]"
                      style={{ textDecoration: "none" }}
                    >
                      Voir le suivi
                    </Link>
                  </div>
                  <p className="mt-3 text-[13px] text-[#6B6478] text-center">{step.long}</p>
                  {step.cta && (
                    <Link
                      href={step.cta.href}
                      className={`mt-2 flex items-center justify-center gap-2 py-3 rounded-full border text-[14px] font-bold transition ${step.cta.cls}`}
                      style={{ textDecoration: "none" }}
                    >
                      <step.cta.Icon className="w-4 h-4" aria-hidden />
                      {step.cta.longLabel}
                    </Link>
                  )}
                  {/* Désistement (2026-11-11) : tant que le contrat n'est pas signé des deux parties. */}
                  {canWithdrawEngagement({ parentMissionId: missionId, status: eng.status, contract: c }) &&
                    (canChangeProvider ? (
                      <WithdrawButton engagementId={eng.id} providerName={authorDisplayName(p.provider)} onDone={onChanged} />
                    ) : (
                      <p className="mt-2 text-center text-[13px] text-[#6B6478]">
                        {missionOpen
                          ? "⭐ Mettez un candidat en favori pour pouvoir changer de prestataire."
                          : "Aucun favori disponible pour changer de prestataire."}
                      </p>
                    ))}
                </CandidateCard>
              );
          })}
          {visible.map((p) => {
            const st = rowState(p);
            const secondary = "flex items-center justify-center gap-1.5 py-2.5 rounded-full border border-[#E7E2F0] text-[14px] font-bold text-[#191224] hover:border-[#4C1D95]";
            return (
              <CandidateCard
                key={p.id}
                p={p}
                gradient={gradientOf(p)}
                badge={{ label: badgeLabel(p), cls: st.badgeCls }}
                isQuote={isQuote}
                currency={currency}
                missionDelaiJours={missionDelaiJours}
              >
                <div className="mt-3 flex flex-wrap gap-2 [&>*]:flex-1 [&>*]:whitespace-nowrap [&>*]:px-3">
                  <Link href={`/profil/${p.provider.id}?missionId=${missionId}`} className={secondary} style={{ textDecoration: "none" }}>
                    Profil
                  </Link>
                  {(st.canStar || st.starred) && (
                    <button
                      type="button"
                      onClick={() => toggleShortlist(p)}
                      disabled={!st.canStar || pendingId === p.id}
                      aria-pressed={st.starred}
                      title={st.canStar ? undefined : "Les favoris se choisissent tant que l'annonce est ouverte"}
                      className={`${secondary} disabled:cursor-not-allowed disabled:opacity-60 ${st.starred ? "!border-[#F59E0B] bg-[#FFF6E3] !text-[#B45309]" : ""}`}
                    >
                      <Star className={`w-4 h-4 ${st.starred ? "fill-[#F59E0B] text-[#F59E0B]" : ""}`} aria-hidden /> Favori
                    </button>
                  )}
                  {st.canChat && (
                    <Link href={`/missions/${missionId}?providerId=${p.provider.id}&chat=1`} className={secondary} style={{ textDecoration: "none" }}>
                      <MessageCircle className="w-4 h-4" aria-hidden /> Chat
                    </Link>
                  )}
                </div>
                {canMoveFirst(p) && (
                  <button type="button" onClick={() => moveFirst(p)} disabled={pendingId === p.id} className="mt-2 w-full py-1 text-[14px] font-semibold text-[#4C1D95] hover:underline disabled:opacity-40">
                    Passer n°1 de la réserve
                  </button>
                )}
                {st.chosen ? (
                  <Link href={`/missions/${missionId}/contract`} className="mt-2 flex items-center justify-center py-3 rounded-full bg-[#047857] text-white text-[14px] font-bold hover:bg-[#065F46]" style={{ textDecoration: "none" }}>
                    Voir le contrat
                  </Link>
                ) : (
                  <button type="button" onClick={() => onOpen(p.id)} className="mt-2 w-full py-3 rounded-full bg-[#4C1D95] text-white text-[14px] font-bold hover:bg-[#3B1578]">
                    {st.openLabel}
                  </button>
                )}
              </CandidateCard>
            );
          })}
        </div>
      )}
    </section>
  );
}

// Haut de carte commun aux candidatures en attente et aux prestataires retenus : identité,
// note, missions, statut, message, compétences, prix et délai. Les actions sont passées en
// `children`, sous le prix.
function CandidateCard({
  p,
  gradient,
  badge,
  isQuote,
  currency,
  missionDelaiJours,
  priceLabel,
  children,
}: {
  p: DevisProposalPayload;
  gradient: string;
  badge: { label: string; cls: string };
  isQuote: boolean;
  currency: string;
  missionDelaiJours: number | null;
  priceLabel?: string;
  children: React.ReactNode;
}) {
  const price = priceOf(p, isQuote);
  return (
    <article className="rounded-3xl border border-[#E7E2F0] bg-white p-5 flex flex-col pop">
      <div className="flex items-start gap-3">
        <Avatar src={p.provider.avatarPath ? `/api/users/${p.provider.id}/avatar` : null} initials={initialsOf(p)} size={56} gradient={gradient} />
        <div className="min-w-0">
          <h2 className="font-bold text-[16px] text-[#191224] truncate">{authorDisplayName(p.provider)}</h2>
          <p className="text-[14px] text-[#4A4258] flex items-center gap-1">
            <Star className="w-4 h-4 fill-[#F59E0B] text-[#F59E0B]" aria-hidden />
            {p.averageRating != null ? p.averageRating.toFixed(1) : "Nouveau"} • {p.missionsCompleted ?? 0} mission{(p.missionsCompleted ?? 0) > 1 ? "s" : ""}
          </p>
          <span className={`inline-flex mt-1 text-[12px] font-semibold px-2 py-0.5 rounded-full ${badge.cls}`}>{badge.label}</span>
        </div>
      </div>

      <p className="mt-4 text-[14px] leading-relaxed text-[#191224] line-clamp-3">{p.message || "Aucun message joint à cette candidature."}</p>
      {(p.skills?.length ?? 0) > 0 && (
        <ul className="mt-3 flex flex-wrap gap-1.5">
          {p.skills!.map((s) => (
            <li key={s} className="rounded-full bg-[#EFEAF8] px-2.5 py-1 text-[13px] text-[#191224]">{s}</li>
          ))}
        </ul>
      )}

      <div className="mt-auto pt-4">
        <div className="flex items-end justify-between gap-2">
          <div>
            <p className="text-[14px] text-[#6B6478]">{priceLabel ?? (isQuote ? "Devis TTC" : "Prix proposé")}</p>
            <p className="font-extrabold text-[16px] text-[#047857]">{price != null ? fmtMoney(price, currency) : "—"}</p>
          </div>
          <div className="text-right">
            <p className="text-[14px] text-[#6B6478]">Délai</p>
            <p className="font-extrabold text-[16px] text-[#191224]">{delayOf(p, missionDelaiJours)}</p>
          </div>
        </div>
        {children}
      </div>
    </article>
  );
}

// « Retirer ce prestataire » (2026-11-11) — le client annule l'engagement d'un prestataire
// retenu (désistement annoncé, absence de réponse), motif obligatoire. POST /api/missions/[id]/
// withdraw sur l'ENGAGEMENT ; sa place se libère et peut être pourvue par un candidat de la
// réserve.
export function WithdrawButton({
  engagementId,
  providerName,
  onDone,
  label = "Changer ce prestataire",
  reasonLabel,
  hint = "Son engagement sera annulé et sa place libérée : vous choisirez ensuite un autre candidat, par exemple parmi vos favoris.",
  variant = "button",
}: {
  engagementId: string;
  providerName: string;
  onDone: () => void;
  label?: string;
  reasonLabel?: string;
  hint?: string;
  /** « button » : bouton pleine largeur (carte d'un retenu) ; « link » : lien discret ;
   *  « danger » : bouton plein rouge (désistement du prestataire). */
  variant?: "button" | "link" | "danger";
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit() {
    setPending(true);
    setError(null);
    const res = await fetch(`/api/missions/${engagementId}/withdraw`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason }),
    });
    setPending(false);
    if (!res.ok) {
      const d = (await res.json().catch(() => ({}))) as { message?: string };
      setError(d.message ?? "Le retrait a échoué. Réessayez.");
      return;
    }
    setOpen(false);
    onDone();
  }
  const trigger = (
    <button
      type="button"
      onClick={() => setOpen(true)}
      aria-haspopup={variant === "danger" ? "dialog" : undefined}
      className={
        variant === "button"
          ? "mt-2 w-full flex items-center justify-center gap-2 py-3 rounded-full border border-[#E7E2F0] bg-white text-[14px] font-bold text-[#191224] hover:border-[#B42318] hover:text-[#B42318] transition"
          : variant === "danger"
            ? "inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-[#B42318] px-4 text-[14px] font-semibold text-white hover:bg-[#912018] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B42318]/40 focus-visible:ring-offset-2 transition"
            : "mt-2 self-center text-[13px] font-semibold text-[#B42318] hover:underline"
      }
    >
      {variant === "button" && <RefreshCw className="w-4 h-4" aria-hidden />}
      {variant === "danger" && <LogOut className="w-4 h-4" aria-hidden />}
      {label}
    </button>
  );

  // Variante « danger » (désistement du prestataire) : le motif se saisit dans une modale.
  if (variant === "danger") {
    return (
      <>
        {trigger}
        {open && (
          <WithdrawDialog
            id={`withdraw-${engagementId}`}
            title={label}
            reasonLabel={reasonLabel ?? "Motif"}
            hint={hint}
            reason={reason}
            onReasonChange={setReason}
            error={error}
            pending={pending}
            onCancel={() => {
              setOpen(false);
              setError(null);
            }}
            onSubmit={submit}
          />
        )}
      </>
    );
  }

  if (!open) return trigger;
  return (
    <div className="mt-3 rounded-2xl border border-[#F5C2BE] bg-[#FEECEB] p-3 text-left">
      <label htmlFor={`withdraw-${engagementId}`} className="text-[13px] font-semibold text-[#912018]">
        {reasonLabel ?? `Pourquoi changer ${providerName} ?`} <span aria-hidden>*</span>
      </label>
      <textarea
        id={`withdraw-${engagementId}`}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        rows={2}
        placeholder="Ex. : le prestataire s'est désisté par message, ne répond plus…"
        className="mt-1 text-[14px]"
      />
      <p className="mt-1 text-[12px] text-[#912018]">{hint}</p>
      {error && <p role="alert" className="mt-1 text-[13px] font-semibold text-[#B42318]">{error}</p>}
      <div className="mt-2 flex gap-2">
        <button
          type="button"
          onClick={submit}
          disabled={pending || reason.trim().length < 3}
          className="px-3 py-2 rounded-full bg-[#B42318] text-white text-[13px] font-bold disabled:opacity-50"
        >
          {pending ? "Confirmation…" : variant === "button" ? "Confirmer le changement" : "Confirmer le retrait"}
        </button>
        <button type="button" onClick={() => setOpen(false)} disabled={pending} className="px-3 py-2 rounded-full border border-[#E7E2F0] bg-white text-[13px] font-bold">
          Annuler
        </button>
      </div>
    </div>
  );
}

// Modale de désistement (2026-11-24) : feuille ancrée en bas d'écran sur mobile, carte centrée
// à partir de sm. Échap et un clic sur le fond la ferment (sauf pendant l'envoi) ; le défilement
// de la page est bloqué tant qu'elle est ouverte. Même gabarit que ChoiceRecap.
function WithdrawDialog({
  id,
  title,
  reasonLabel,
  hint,
  reason,
  onReasonChange,
  error,
  pending,
  onCancel,
  onSubmit,
}: {
  id: string;
  title: string;
  reasonLabel: string;
  hint: string;
  reason: string;
  onReasonChange: (v: string) => void;
  error: string | null;
  pending: boolean;
  onCancel: () => void;
  onSubmit: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !pending) onCancel();
    };
    window.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [onCancel, pending]);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby={`${id}-title`}>
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => !pending && onCancel()} />
      <div className="relative w-full max-w-[520px] max-h-[90dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white p-5 sm:p-6 text-left shadow-[0_20px_60px_rgba(25,18,36,0.25)] pop">
        <div className="flex items-start gap-3">
          <span aria-hidden className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[#FEECEB] text-[#B42318]">
            <LogOut className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <h2 id={`${id}-title`} className="font-display text-[18px] font-bold leading-snug text-[#191224]">
              {title} ?
            </h2>
            <p className="mt-1 text-[14px] leading-relaxed text-[#6B6478]">{hint}</p>
          </div>
        </div>

        <label htmlFor={id} className="mt-5 block text-[14px] font-semibold text-[#191224]">
          {reasonLabel} <span aria-hidden className="text-[#B42318]">*</span>
        </label>
        <textarea
          id={id}
          value={reason}
          onChange={(e) => onReasonChange(e.target.value)}
          rows={4}
          autoFocus
          required
          placeholder="Ex. : indisponibilité, désaccord sur le périmètre…"
          className="mt-2 block w-full resize-y rounded-xl border border-[#E7E2F0] bg-white px-3 py-2.5 text-[14px] text-[#191224] placeholder:text-[#9A93A8] focus:border-[#B42318] focus:outline-none focus:ring-2 focus:ring-[#B42318]/20"
        />
        <p className="mt-1.5 text-[13px] text-[#9A93A8]">3 caractères minimum.</p>
        {error && (
          <p role="alert" className="mt-2 rounded-lg bg-[#FEECEB] px-3 py-2 text-[14px] font-semibold text-[#B42318]">
            {error}
          </p>
        )}

        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onCancel}
            disabled={pending}
            className="inline-flex h-11 sm:h-10 items-center justify-center rounded-lg border border-[#E7E2F0] bg-white px-4 text-[14px] font-semibold text-[#191224] hover:bg-[#F6F5FA] disabled:opacity-50"
          >
            Annuler
          </button>
          <button
            type="button"
            onClick={onSubmit}
            disabled={pending || reason.trim().length < 3}
            className="inline-flex h-11 sm:h-10 items-center justify-center gap-2 rounded-lg bg-[#B42318] px-4 text-[14px] font-semibold text-white hover:bg-[#912018] disabled:opacity-50"
          >
            <LogOut className="h-4 w-4" aria-hidden />
            {pending ? "Confirmation…" : "Confirmer le désistement"}
          </button>
        </div>
      </div>
    </div>
  );
}
