"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { fetchDedupe } from "@/lib/fetch-dedupe";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { FileText, Search, MessageCircle, Pencil, Send, Trash2 } from "lucide-react";
import { missionsHrefForRole } from "@/lib/role-dashboard";
import { providerUrl } from "@/lib/provider-urls";
import { trackCandidature, type ProposalTracking } from "@/lib/proposal-tracking";
import { isRevisionPending } from "@/lib/proposal-status";
import { Avatar } from "@/components/avatar";
import { countryFlag } from "@/lib/country-flag";
import { formatProposalAmount } from "@/lib/budget-format";
import { personFullName } from "@/lib/person-name";
import { refreshBadges } from "@/lib/badge-sync";
import { candidatureEditHref } from "@/components/dashboard/nav";
import {
  pendingApplicationAmount,
  trackPendingApplication,
  type PendingApplication as Draft,
  type PendingApplicationClient as Client,
  type PendingApplicationsState as DraftsState,
} from "@/lib/pending-application-tracking";

// ---------------------------------------------------------------------------
// « Mes candidatures » (/dashboard/<role>/candidatures) — tableau de gestion des candidatures
// (2026-12-10). Une ligne par candidature, quel que soit son état :
//  - pas encore envoyée : enregistrée en attente de la vérification d'identité, ou envoi
//    automatique refusé (src/lib/proposal-drafts.ts, GET /api/proposal-drafts) — modifier,
//    supprimer, envoyer ;
//  - envoyée (GET /api/dashboard/my-proposals) — statut détaillé, négociation, réponse du client.
// Le tableau suit l'ÉTAT DE LA CANDIDATURE, pas celui des missions : une candidature acceptée
// est devenue une mission, il s'arrête là et y renvoie (« Mes missions » : contrat, séquestre,
// livrables). Règle de suivi des candidatures envoyées : trackCandidature
// (src/lib/proposal-tracking.ts).
// ---------------------------------------------------------------------------

type Proposal = {
  id: string;
  montant: number;
  status: string;
  createdAt: string;
  // Champs de négociation/révision (2026-09-09) : roundActuel (≥ 1 = déjà révisé) et
  // revisionRequestedAt (non nul = le client attend une nouvelle version).
  roundActuel?: number;
  revisionRequestedAt?: string | null;
  mission: {
    id: string;
    titre: string;
    domaine?: string | null;
    budget: number;
    currency: string;
    budgetType: string | null;
    status: string;
    workValidated?: boolean;
    contract?: { clientSignedAt: string | null; providerSignedAt: string | null } | null;
    client?: Client | null;
  };
};

// Statut DÉTAILLÉ de la candidature, tel que le prestataire doit le lire.
type CandidatureStatus =
  | "En attente d'envoi"
  | "Envoyée"
  | "Présélectionnée"
  | "En réserve"
  | "En négociation"
  | "Révision demandée"
  | "Acceptée"
  | "Refusée"
  | "Négociation close"
  | "Mission fermée";

const STATUS_STYLE: Record<CandidatureStatus, string> = {
  "En attente d'envoi": "bg-[#FFF6E3] text-[#92400E] border-[#FCD34D]",
  "Envoyée": "bg-[#DBEAFE] text-[#1D4ED8] border-[#BFDBFE]",
  "Présélectionnée": "bg-[#EDE9FE] text-[#6D28D9] border-[#DDD6FE]",
  "En réserve": "bg-[#FFFBEB] text-[#78350F] border-[#FDE68A]",
  "En négociation": "bg-[#FEF9C3] text-[#854D0E] border-[#FDE68A]",
  "Révision demandée": "bg-[#FFF1EA] text-[#C2410C] border-[#F5B8A0]",
  "Acceptée": "bg-[#E7F7EF] text-[#047857] border-[#BBF7D0]",
  "Refusée": "bg-[#FEECEB] text-[#B42318] border-[#FECACA]",
  "Négociation close": "bg-[#F3F4F6] text-[#4B5563] border-[#E5E7EB]",
  "Mission fermée": "bg-[#F3F4F6] text-[#4B5563] border-[#E5E7EB]",
};

function proposalStatus(p: Proposal): CandidatureStatus {
  if (p.status === "refusee") return "Refusée";
  if (p.status === "annulee_definitive") return "Négociation close";
  if (isRevisionPending(p)) return "Révision demandée";
  if (p.status === "acceptee" || p.status === "devis_valide") return "Acceptée";
  if (p.status === "preselectionnee") return p.mission.status === "annonce_close" ? "En réserve" : "Présélectionnée";
  if (p.status === "en_negociation") return "En négociation";
  return "Envoyée";
}

type Group = "a_envoyer" | ProposalTracking["group"];

// Statut de gestion de la candidature (2026-12-14) : trois états seulement, ceux que le tableau
// de bord des candidatures gère.
//  - Ouverte : pas encore tranchée (à envoyer, en attente du client, en discussion) ;
//  - Retenue : le client l'a retenue, elle est devenue une mission ;
//  - Fermée  : refusée, négociation close, annonce fermée (places pourvues ou échéance), ou
//              mission terminée et clôturée.
type Lifecycle = "ouverte" | "retenue" | "fermee";

const LIFECYCLE_LABEL: Record<Lifecycle, string> = { ouverte: "Ouverte", retenue: "Retenue", fermee: "Fermée" };
const LIFECYCLE_STYLE: Record<Lifecycle, string> = {
  ouverte: "bg-[#DBEAFE] text-[#1D4ED8] border-[#BFDBFE]",
  retenue: "bg-[#E7F7EF] text-[#047857] border-[#BBF7D0]",
  fermee: "bg-[#F3F4F6] text-[#4B5563] border-[#E5E7EB]",
};

function lifecycleOf(group: Group, missionStatus?: string): Lifecycle {
  if (group === "close") return "fermee";
  if (group === "retenue") return missionStatus === "cloturee" || missionStatus === "annulee" ? "fermee" : "retenue";
  return "ouverte";
}

/** Contrat signé par les deux parties : la candidature retenue se pilote depuis la mission. */
function contractFullySigned(p: Proposal): boolean {
  return !!p.mission.contract?.clientSignedAt && !!p.mission.contract?.providerSignedAt;
}

// Le tableau n'affiche que le statut de chaque candidature (plus de frise d'étapes, 2026-12-10).
type Track = {
  group: Group;
  action: string;
  next: string;
  actionRequired: boolean;
  kycWaiting?: boolean;
};

const SEND_ERRORS: Record<string, string> = {
  kyc_not_verified: "Votre identité n'est pas encore vérifiée.",
  already_applied: "Vous avez déjà candidaté à cette mission.",
  mission_not_open: "Cette mission n'est plus ouverte aux candidatures.",
  mission_expired: "Cette mission a expiré.",
  self_dealing_forbidden: "Vous ne pouvez pas candidater à votre propre mission.",
};

/** Statut et suivi d'une candidature pas encore envoyée (règle commune, src/lib/pending-application-tracking.ts). */
function draftFields(d: Draft, s: DraftsState): { status: CandidatureStatus; track: Track } {
  const t = trackPendingApplication(d, s);
  return {
    status: t.status,
    track: { group: t.open ? "a_envoyer" : "close", action: t.action, next: t.next, actionRequired: t.actionRequired, kycWaiting: t.kycWaiting },
  };
}

type Row = {
  key: string;
  ref: string;
  titre: string;
  category: string;
  montant: string;
  status: CandidatureStatus;
  track: Track;
  version: number;
  client: string;
  clientId: string | null;
  clientAvatarPath: string | null;
  flag: string;
  dateLabel: string;
  date: string;
  dateMs: number;
  missionId: string;
  /** Candidature pas encore envoyée (brouillon serveur). */
  draft: Draft | null;
  lifecycle: Lifecycle;
  /** Retenue ET contrat signé des deux côtés : « Voir » et « Voir la mission » laissent place à « Missions ». */
  signed: boolean;
};

const FILTER_ALL = "Toutes";
const FILTER_ACTION = "Action requise";
const FILTERS: { id: string; lifecycle?: Lifecycle }[] = [
  { id: FILTER_ALL },
  { id: FILTER_ACTION },
  { id: "Ouvertes", lifecycle: "ouverte" },
  { id: "Retenues", lifecycle: "retenue" },
  { id: "Fermées", lifecycle: "fermee" },
];

// Ordre de traitement : à faire d'abord, puis le reste par avancement ; les plus récentes d'abord.
const GROUP_RANK: Record<Group, number> = { a_envoyer: 1, en_discussion: 2, en_attente: 3, retenue: 4, close: 5 };

const fmtDate = (iso: string) => new Date(iso).toLocaleDateString("fr-FR", { day: "2-digit", month: "short", year: "numeric" });

function clientFields(c: Client | null | undefined) {
  return {
    client: c ? personFullName(c) || "Client" : "Client",
    clientId: c?.id ?? null,
    clientAvatarPath: c?.avatarPath ?? null,
    flag: countryFlag(c?.country),
  };
}

export default function CandidaturesSection() {
  const { data: session } = useSession();
  const role = (session?.user as { role?: string } | undefined)?.role;
  const missionsHref = missionsHrefForRole(role as Parameters<typeof missionsHrefForRole>[0]);
  const myMissionsHref = providerUrl(role ?? "", "missions");
  const messagesHref = providerUrl(role ?? "", "messages");
  const [proposals, setProposals] = useState<Proposal[] | null>(null);
  const [drafts, setDrafts] = useState<DraftsState | null>(null);
  const [search, setSearch] = useState("");
  const [activeFilter, setActiveFilter] = useState(FILTER_ALL);
  const [sending, setSending] = useState<string | null>(null);
  const [rowError, setRowError] = useState<{ id: string; text: string; profileHref?: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadProposals = useCallback(() => {
    fetchDedupe("/api/dashboard/my-proposals")
      .then((r) => (r.ok ? r.json() : { items: [] }))
      .then((d) => setProposals(d.items ?? []))
      .catch(() => setProposals([]));
  }, []);
  const loadDrafts = useCallback(() => {
    fetch("/api/proposal-drafts")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: DraftsState | null) => setDrafts(d ?? { kycVerified: false, kycStatus: null, items: [] }))
      .catch(() => setDrafts({ kycVerified: false, kycStatus: null, items: [] }));
  }, []);
  useEffect(() => {
    loadProposals();
    loadDrafts();
  }, [loadProposals, loadDrafts]);

  async function sendDraft(d: Draft) {
    setRowError(null);
    setNotice(null);
    setSending(d.id);
    let res: Response;
    try {
      res = await fetch(d.endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(d.payload) });
    } catch {
      setSending(null);
      setRowError({ id: d.id, text: "Connexion au serveur impossible. Réessayez." });
      return;
    }
    setSending(null);
    if (res.ok) {
      setNotice(`Candidature envoyée au client : « ${d.mission.titre} ».`);
      refreshBadges();
      loadDrafts();
      loadProposals();
      return;
    }
    const data = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
    // Profil incomplet (garant, assurance) : l'action est sur le profil, avec retour ici.
    const profileHref =
      data.error === "garant_required" || data.error === "insurance_required"
        ? `/profile?tab=experience&returnTo=${encodeURIComponent(d.kind === "devis" ? `/missions/${d.mission.id}/devis` : `/missions/${d.mission.id}`)}`
        : data.error === "metier_mismatch" || data.error === "metier_required"
          ? `/profile?tab=domaines&returnTo=${encodeURIComponent(`/missions/${d.mission.id}`)}`
          : undefined;
    setRowError({ id: d.id, text: data.message ?? SEND_ERRORS[data.error ?? ""] ?? "Échec de l'envoi.", profileHref });
  }

  async function removeDraft(d: Draft) {
    if (!window.confirm(`Supprimer la candidature en brouillon pour « ${d.mission.titre} » ?`)) return;
    setNotice(null);
    const res = await fetch(`/api/proposal-drafts/${d.id}`, { method: "DELETE" }).catch(() => null);
    if (res?.ok) {
      refreshBadges();
      loadDrafts();
    } else {
      setRowError({ id: d.id, text: "La suppression a échoué. Réessayez." });
    }
  }

  const rows: Row[] = useMemo(() => {
    const sent: Row[] = (proposals ?? []).map((p) => {
      const t = trackCandidature(p, "provider");
      return {
        key: `p-${p.id}`,
        ref: p.id.slice(-6).toUpperCase(),
        titre: p.mission.titre,
        category: p.mission.domaine ?? "Mission",
        montant: formatProposalAmount(p),
        status: proposalStatus(p),
        track: { group: t.group, action: t.action, next: t.next, actionRequired: t.actionRequired },
        version: (p.roundActuel ?? 0) + 1,
        ...clientFields(p.mission.client),
        dateLabel: "Envoyée",
        date: fmtDate(p.createdAt),
        dateMs: new Date(p.createdAt).getTime(),
        missionId: p.mission.id,
        draft: null,
        lifecycle: lifecycleOf(t.group, p.mission.status),
        signed: (p.status === "acceptee" || p.status === "devis_valide") && contractFullySigned(p),
      };
    });
    const held: Row[] = drafts
      ? drafts.items.map((d) => ({
          key: `d-${d.id}`,
          ref: d.id.slice(-6).toUpperCase(),
          titre: d.mission.titre,
          category: d.mission.domaine ?? (d.kind === "devis" ? "Devis" : "Mission"),
          montant: pendingApplicationAmount(d),
          ...draftFields(d, drafts),
          version: 1,
          ...clientFields(d.mission.client),
          dateLabel: "Enregistrée",
          date: fmtDate(d.updatedAt),
          dateMs: new Date(d.updatedAt).getTime(),
          missionId: d.mission.id,
          draft: d,
        }))
        .map((r) => ({ ...r, lifecycle: lifecycleOf(r.track.group), signed: false }))
      : [];
    const rank = (r: Row) => (r.track.actionRequired ? 0 : GROUP_RANK[r.track.group]);
    return [...held, ...sent].sort((a, b) => rank(a) - rank(b) || b.dateMs - a.dateMs);
  }, [proposals, drafts]);

  const count = (f: (typeof FILTERS)[number]) =>
    f.id === FILTER_ALL ? rows.length : f.id === FILTER_ACTION ? rows.filter((r) => r.track.actionRequired).length : rows.filter((r) => r.lifecycle === f.lifecycle).length;

  const lifecycleCount = (l: Lifecycle) => rows.filter((r) => r.lifecycle === l).length;
  const statCards = [
    { label: "Ouvertes", value: lifecycleCount("ouverte"), sub: "à envoyer, en attente ou en discussion", color: "border-[#1D4ED8]", text: "text-[#1D4ED8]" },
    { label: "Retenues", value: lifecycleCount("retenue"), sub: "→ suivies dans Mes missions", color: "border-[#047857]", text: "text-[#047857]" },
    { label: "Fermées", value: lifecycleCount("fermee"), sub: "refusées, closes ou terminées", color: "border-gray-400", text: "" },
    { label: "Action requise", value: count(FILTERS[1]), sub: "à traiter de ton côté", color: "border-[#C2410C]", text: "text-[#C2410C]" },
  ];

  const filter = FILTERS.find((f) => f.id === activeFilter) ?? FILTERS[0];
  const q = search.trim().toLowerCase();
  const filtered = rows.filter((r) => {
    const okSearch = !q || r.titre.toLowerCase().includes(q) || r.category.toLowerCase().includes(q) || r.client.toLowerCase().includes(q) || r.ref.toLowerCase().includes(q);
    const okFilter = filter.id === FILTER_ALL ? true : filter.id === FILTER_ACTION ? r.track.actionRequired : r.lifecycle === filter.lifecycle;
    return okSearch && okFilter;
  });

  const loading = proposals === null || drafts === null;
  const kycHref = "/kyc";
  const kycLabel = drafts?.kycStatus === "en_attente" ? "Voir ma vérification" : "Vérifier mon identité";

  return (
    <div className="page-width space-y-6">
      {/* Titre */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-extrabold leading-none tracking-tight text-[#191224]">Mes candidatures</h1>
          <p className="text-[14px] text-gray-500 mt-2">Suis tes candidatures.</p>
        </div>
        <Link
          href={missionsHref}
          className="bg-gradient-to-r from-[#6D28D9] to-[#FF3E6C] text-white rounded-full px-5 py-[10px] text-[14px] font-bold shadow-[0_4px_14px_rgba(109,40,217,0.3)] hover:shadow-[0_6px_20px_rgba(109,40,217,0.4)] hover:translate-y-[-1px] transition-all flex items-center justify-center gap-2 shrink-0"
          style={{ textDecoration: "none" }}
        >
          Parcourir les missions
        </Link>
      </div>

      {/* Indicateurs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {statCards.map((s) => (
          <div key={s.label} className={`bg-white rounded-[16px] p-4 border-l-4 ${s.color} shadow-[0_1px_3px_rgba(0,0,0,0.05)]`}>
            <div className="text-[12px] font-bold tracking-widest text-gray-400 uppercase">{s.label}</div>
            <div className="text-[24px] font-extrabold mt-1 text-[#191224]">{loading ? "…" : s.value}</div>
            <div className={`text-[12px] mt-1 ${s.text || "text-gray-400"}`}>{s.sub}</div>
          </div>
        ))}
      </div>

      {/* Filtres + recherche */}
      <div className="flex flex-col lg:flex-row gap-3 lg:items-center justify-between">
        <div className="bg-white rounded-[16px] p-2 flex gap-2 overflow-x-auto border border-gray-100 shadow-sm">
          {FILTERS.map((f) => {
            const active = activeFilter === f.id;
            const isAction = f.id === FILTER_ACTION;
            return (
              <button
                key={f.id}
                onClick={() => setActiveFilter(f.id)}
                className={`whitespace-nowrap rounded-full px-4 py-[7px] text-[13px] font-bold transition ${
                  active ? (isAction ? "bg-[#C2410C] text-white shadow" : "bg-[#191224] text-white shadow") : "bg-[#F6F5FA] text-gray-600 hover:bg-gray-100"
                }`}
              >
                {f.id} <span className={`ml-1 ${active ? "text-white/70" : "text-gray-400"}`}>{loading ? "" : count(f)}</span>
              </button>
            );
          })}
        </div>
        <div className="flex items-center bg-white rounded-full px-4 py-2.5 lg:w-[300px] text-[14px] border border-gray-100 shadow-sm focus-within:border-violet-200 transition">
          <Search className="w-4 h-4 text-gray-400 mr-2 shrink-0" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Mission, client, référence..."
            aria-label="Rechercher une candidature"
            className="bg-transparent outline-none w-full placeholder:text-gray-400 text-[#191224]"
          />
        </div>
      </div>

      {notice && (
        <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-[14px] text-emerald-900">
          {notice}
        </p>
      )}

      {/* Tableau de gestion */}
      {loading ? (
        <div className="bg-white rounded-[20px] p-10 text-center text-[14px] text-gray-400">Chargement…</div>
      ) : rows.length === 0 ? (
        <div className="bg-white rounded-[20px] border border-gray-100 p-12 text-center">
          <div className="text-4xl mb-3">📋</div>
          <p className="text-[14px] text-zinc-500 font-medium">Aucune candidature pour l&apos;instant.</p>
          <Link href={missionsHref} className="mt-4 inline-flex h-9 px-5 rounded-full bg-[#6D28D9] text-white text-[13px] font-semibold items-center" style={{ textDecoration: "none" }}>
            Parcourir les missions
          </Link>
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-[20px] p-12 text-center border border-dashed border-gray-200">
          <div className="text-[24px] mb-2">🔍</div>
          <div className="font-bold text-[14px] text-[#191224]">Aucune candidature trouvée</div>
          <div className="text-[13px] text-gray-500 mt-1">Essaie un autre filtre ou mot-clé.</div>
        </div>
      ) : (
        <div className="bg-white rounded-[20px] border border-gray-100 shadow-sm overflow-x-auto">
          <table className="rt w-full min-w-[960px] text-left text-[14px]">
            <thead>
              <tr className="border-b border-gray-100 text-[12px] font-bold uppercase tracking-widest text-gray-400">
                <th scope="col" className="px-4 py-3">Mission · client</th>
                <th scope="col" className="px-4 py-3">Montant · date</th>
                <th scope="col" className="px-4 py-3">Candidature</th>
                <th scope="col" className="px-4 py-3">Statut</th>
                <th scope="col" className="px-4 py-3">Prochaine étape</th>
                <th scope="col" className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((r) => {
                const urgent = r.track.actionRequired;
                const accepted = r.track.group === "retenue";
                const closed = r.lifecycle === "fermee";
                const d = r.draft;
                const error = d && rowError?.id === d.id ? rowError : null;
                const titleHref = d ? `/missions/${r.missionId}` : r.signed ? `/missions/${r.missionId}/deliverable` : `/missions/${r.missionId}/proposals`;
                return (
                  <tr key={r.key} className={`border-b border-gray-50 last:border-0 align-top ${urgent ? "bg-[#FFF8F4]" : closed ? "opacity-70" : ""} hover:bg-[#FAF9FD]`}>
                    <td className="px-4 py-3 max-w-[260px]">
                      <Link href={titleHref} className="font-bold text-[#191224] hover:text-[#6D28D9] line-clamp-2" style={{ textDecoration: "none" }}>
                        {r.titre}
                      </Link>
                      <div className="mt-0.5 text-[12px] text-gray-400">
                        {r.category} · <span className="font-mono">#{r.ref}</span>
                      </div>
                      <div className="mt-2 flex items-center gap-1.5">
                        <Avatar
                          src={r.clientAvatarPath ? `/api/users/${r.clientId}/avatar` : null}
                          initials={r.client.charAt(0)}
                          size={20}
                          gradient="from-[#8B5CF6] to-[#6D28D9]"
                        />
                        <span className="text-[13px] font-semibold text-[#4A4258] truncate">{r.client}</span>
                        <span className="text-[13px]">{r.flag}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="font-bold text-[#191224] tabular-nums">{r.montant}</div>
                      <div className="mt-1 text-[12px] text-gray-400">
                        {r.dateLabel} le {r.date}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`inline-block whitespace-nowrap rounded-full border px-2.5 py-1 text-[12px] font-bold ${LIFECYCLE_STYLE[r.lifecycle]}`}>{LIFECYCLE_LABEL[r.lifecycle]}</span>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`inline-block whitespace-nowrap rounded-full border px-2.5 py-1 text-[12px] font-bold ${STATUS_STYLE[r.status]}`}>{r.status}</span>
                      {r.version > 1 && !accepted && !closed && <span className="ml-1.5 text-[11px] font-semibold text-gray-400">Version {r.version}</span>}
                    </td>
                    <td className="px-4 py-3 max-w-[260px]">
                      {r.track.kycWaiting ? (
                        // Identité en cours de vérification (2026-12-19) : un bouton vers le
                        // dossier plutôt qu'un texte d'attente. Il remplace celui de la colonne Actions.
                        <Link
                          href={kycHref}
                          className="inline-block rounded-full bg-[#191224] hover:bg-black px-3.5 py-1.5 text-[13px] font-bold text-white whitespace-nowrap transition"
                          style={{ textDecoration: "none" }}
                        >
                          Voir ma vérification
                        </Link>
                      ) : (
                        <>
                          {urgent && <div className="text-[11px] font-bold uppercase tracking-widest text-[#C2410C]">Action requise</div>}
                          <div className={`font-semibold ${urgent ? "text-[#C2410C]" : "text-[#191224]"}`}>{r.track.action}</div>
                          <div className="text-[13px] text-gray-500 mt-0.5">{r.track.next}</div>
                        </>
                      )}
                      {error && (
                        <div className="mt-1 text-[13px] text-red-600">
                          {error.text}
                          {error.profileHref && (
                            <>
                              {" "}
                              <Link href={error.profileHref} className="font-semibold underline">Compléter mon profil</Link>
                            </>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        {d ? (
                          <>
                            {/* Pas encore envoyée : vérifier l'identité, envoyer, modifier, supprimer. */}
                            {!drafts?.kycVerified && d.missionOpen && !r.track.kycWaiting && (
                              <Link
                                href={kycHref}
                                className={`rounded-full px-3.5 py-1.5 text-[13px] font-bold whitespace-nowrap transition ${urgent ? "bg-[#C2410C] hover:bg-[#9A3412] text-white" : "bg-[#191224] hover:bg-black text-white"}`}
                                style={{ textDecoration: "none" }}
                              >
                                {kycLabel}
                              </Link>
                            )}
                            {drafts?.kycVerified && d.missionOpen && (
                              <button
                                type="button"
                                onClick={() => sendDraft(d)}
                                disabled={sending === d.id}
                                className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[13px] font-bold whitespace-nowrap bg-[#C2410C] hover:bg-[#9A3412] text-white disabled:opacity-50"
                              >
                                <Send className="w-3.5 h-3.5" aria-hidden /> {sending === d.id ? "Envoi…" : "Envoyer"}
                              </button>
                            )}
                            {d.missionOpen && (
                              <Link
                                href={d.kind === "devis" ? `/missions/${d.mission.id}/devis` : candidatureEditHref(d.mission.id)}
                                className="inline-flex items-center gap-1.5 rounded-full border border-gray-200 bg-white px-3.5 py-1.5 text-[13px] font-bold whitespace-nowrap text-[#191224] hover:bg-gray-50"
                                style={{ textDecoration: "none" }}
                              >
                                <Pencil className="w-3.5 h-3.5" aria-hidden /> Modifier
                              </Link>
                            )}
                            <button
                              type="button"
                              onClick={() => removeDraft(d)}
                              title="Supprimer le brouillon"
                              aria-label={`Supprimer la candidature en brouillon — ${r.titre}`}
                              className="rounded-full border border-gray-200 bg-white p-2 text-gray-500 hover:bg-red-50 hover:text-red-600"
                            >
                              <Trash2 className="w-4 h-4" aria-hidden />
                            </button>
                          </>
                        ) : r.signed ? (
                          <>
                            {/* Contrat signé des deux côtés (2026-12-14) : un seul accès, vers la gestion
                                des livrables et le suivi de la mission jusqu'à 100 % livré. */}
                            <Link
                              href={`/missions/${r.missionId}/deliverable`}
                              className="rounded-full px-3.5 py-1.5 text-[13px] font-bold whitespace-nowrap transition bg-[#6D28D9] hover:bg-[#5B21B6] text-white"
                              style={{ textDecoration: "none" }}
                            >
                              Missions
                            </Link>
                            <Link
                              href={`${messagesHref}?missionId=${r.missionId}`}
                              title="Messagerie"
                              aria-label={`Messagerie — ${r.titre}`}
                              className="bg-[#F6F5FA] hover:bg-gray-100 rounded-full p-2 flex items-center justify-center"
                              style={{ textDecoration: "none" }}
                            >
                              <MessageCircle className="w-4 h-4 text-zinc-500" />
                            </Link>
                          </>
                        ) : (
                          <>
                            <Link
                              href={`/missions/${r.missionId}/proposals`}
                              className={`rounded-full px-3.5 py-1.5 text-[13px] font-bold whitespace-nowrap transition ${urgent ? "bg-[#C2410C] hover:bg-[#9A3412] text-white" : "bg-[#191224] hover:bg-black text-white"}`}
                              style={{ textDecoration: "none" }}
                            >
                              {urgent ? "Traiter" : "Voir"}
                            </Link>
                            {accepted && (
                              <Link href={`/missions/${r.missionId}`} className="rounded-full px-3.5 py-1.5 text-[13px] font-bold whitespace-nowrap bg-[#E7F7EF] hover:bg-[#D1F0E0] text-[#047857]" style={{ textDecoration: "none" }}>
                                Voir la mission
                              </Link>
                            )}
                            {!closed && (
                              <Link
                                href={`${messagesHref}?missionId=${r.missionId}`}
                                title="Messagerie"
                                aria-label={`Messagerie — ${r.titre}`}
                                className="bg-[#F6F5FA] hover:bg-gray-100 rounded-full p-2 flex items-center justify-center"
                                style={{ textDecoration: "none" }}
                              >
                                <MessageCircle className="w-4 h-4 text-zinc-500" />
                              </Link>
                            )}
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex items-center gap-2 text-[13px] text-gray-400">
        <FileText className="w-4 h-4 shrink-0" />
        <span>
          Une candidature acceptée devient une mission, à suivre dans{" "}
          <Link href={myMissionsHref} className="font-semibold text-[#6D28D9] underline">Mes missions</Link>.
        </span>
      </div>
    </div>
  );
}
