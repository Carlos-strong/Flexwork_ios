"use client";
import { useEffect, useState } from "react";
import { fetchDedupe } from "@/lib/fetch-dedupe";
import { PROVIDER_ROLE_LABELS } from "@/lib/provider-options";
import Link from "next/link";
import { Briefcase, ClipboardList, Search, MessageCircle, Rocket } from "lucide-react";
import { isDeliverableManagementOpen } from "@/lib/mission-status";
import { isArchived } from "@/lib/mission-archive";
import { PayoutBlockersBanner } from "@/components/payout/PayoutBlockers";
import type { PayoutBlocker } from "@/lib/payout-blockers";
import { Avatar } from "@/components/avatar";
import { useUserIdentity } from "@/components/user-identity";
import { countryFlag } from "@/lib/country-flag";
import { formatBudget } from "@/lib/budget-format";
import { personFullName } from "@/lib/person-name";

// ---------------------------------------------------------------------------
// UI/UX repris de Mes-Missions-Fixed.html (contenu uniquement — ni sidebar ni
// navbar du HTML, le dashboard Next.js a déjà les siens) : titre, stats, recherche,
// filtres, bascule grille/liste, cartes de missions, état vide. Alimenté par des
// données réelles : missions ouvertes (/api/missions) + missions du prestataire en
// cours (provider-summary).
// ---------------------------------------------------------------------------

type RawMission = {
  id: string;
  titre: string;
  domaine?: string | null;
  budget: number;
  currency: string;
  budgetType: string | null;
  delaiJours?: number | null;
  status: string;
  dateExpiration?: string | null;
  // Places de l'annonce (2026-11-10, GET /api/missions).
  placesRecherchees?: number;
  prestatairesRetenus?: number;
  // avatarPath est bien renvoye par l'API consommee ici (select cote route) : seul le type
  // local ne le declarait pas, ce qui faisait echouer next build sur son usage plus bas.
  client?: { id: string; firstname: string | null; lastname: string | null; country: string | null; avatarPath: string | null } | null;
};

type RawInProgress = {
  id: string;
  titre: string;
  client?: string;
  budget: number;
  currency: string;
  progress: number;
  echeance: string;
  status?: string;
  hasPendingJalon?: boolean;
  /** Étapes de paiement (2026-11-26, GET /api/dashboard/provider-summary — `payoutOf`). */
  payout?: RawPayout;
};

type RawPayout = {
  step: "revue" | "validee" | "en_cours" | "effectue" | null;
  litige: boolean;
  anomaly: boolean;
  /** Montants NETS (aucune commission prélevée sur un versement). */
  paid: number;
  pending: number;
  autoReleaseAt: string | null;
  /** Revue touchée par un litige clos : pas de libération automatique (2026-11-26). */
  disputedReview?: boolean;
  retention: { rate: number; amount: number; state: "retenue" | "en_cours" | "versee"; date: string | null } | null;
  /** Raisons pour lesquelles le versement n'est pas effectif (src/lib/payout-blockers.ts). */
  blockers?: PayoutBlocker[];
};

// État d'une mission côté prestataire (2026-11-26). Après l'exécution, quatre étapes de paiement
// — « Livrée — en revue client », « Validée », « Versement en cours », « Versement effectué » —
// dérivées des ordres de versement et de leur confirmation PSP, jamais de l'avancement (même
// 100 %) ni du seul statut de mission. Le litige est un indicateur à part qui gèle tout ;
// « À vérifier » signale un versement indéterminable (anomalie journalisée côté serveur).
type CardStatus =
  | "Ouverte"
  | "En cours"
  | "En revue client"
  | "Validée"
  | "Versement en cours"
  | "Versement effectué"
  | "Litige"
  | "À vérifier";

const PAYMENT_STEPS: { key: CardStatus; label: string }[] = [
  { key: "En revue client", label: "Livrée — en revue client" },
  { key: "Validée", label: "Validée" },
  { key: "Versement en cours", label: "Versement en cours" },
  { key: "Versement effectué", label: "Versement effectué" },
];

type Card = {
  id: string;
  titre: string;
  category: string;
  budget: string;
  status: CardStatus;
  client: string;
  clientId: string | null;
  clientAvatarPath: string | null;
  flag: string;
  deadline: string;
  // « 2 prestataires recherchés · 1 retenu » — annonces ouvertes seulement (2026-11-10).
  places?: string;
  progress: number;
  href: string;
  /** Espace « Gestion des livrables », seulement quand il est activé (isDeliverableManagementOpen). */
  deliverablesHref?: string;
  payout?: RawPayout & { currency: string };
};

// Chaque état a SON filtre (les libellés sont au pluriel) : toute mission est capturée par au
// moins un filtre en plus de « Toutes ».
const FILTERS_ORDER: { id: string; status: CardStatus | null }[] = [
  { id: "Toutes", status: null },
  { id: "Ouvertes", status: "Ouverte" },
  { id: "En cours", status: "En cours" },
  { id: "En revue client", status: "En revue client" },
  { id: "Validées", status: "Validée" },
  { id: "Versement en cours", status: "Versement en cours" },
  { id: "Versement effectué", status: "Versement effectué" },
  { id: "Litiges", status: "Litige" },
  { id: "À vérifier", status: "À vérifier" },
];

function statusOf(raw: { status?: string; payout?: RawPayout }, fallback: CardStatus): CardStatus {
  const p = raw.payout;
  if (p?.litige || raw.status === "mediation_ouverte") return "Litige";
  if (p?.anomaly) return "À vérifier";
  switch (p?.step) {
    case "revue": return "En revue client";
    case "validee": return "Validée";
    case "en_cours": return "Versement en cours";
    case "effectue": return "Versement effectué";
    default: return fallback;
  }
}

const STATUS_STYLE: Record<string, string> = {
  "Ouverte": "bg-[#FFF1E6] text-[#C2410C] border-[#FFD6BA]",
  "En cours": "bg-[#DBEAFE] text-[#1D4ED8] border-[#BFDBFE]",
  "En revue client": "bg-[#FEF9C3] text-[#854D0E] border-[#FDE68A]",
  "Validée": "bg-[#EDE9FE] text-[#5B21B6] border-[#DDD6FE]",
  "Versement en cours": "bg-[#FFF6E3] text-[#B45309] border-[#FDE68A]",
  "Versement effectué": "bg-[#E7F7EF] text-[#047857] border-[#BBF7D0]",
  "Litige": "bg-[#FEECEB] text-[#B42318] border-[#FECACA]",
  "À vérifier": "bg-[#F3F4F6] text-[#374151] border-[#D1D5DB]",
};

const fmtDay = (iso: string) => new Date(iso).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" });

// Frise des étapes de paiement + montants + ligne de retenue. Jamais affichée en litige (le
// badge « Litige » prime et gèle toute mention de versement).
function PayoutSteps({ status, payout }: { status: CardStatus; payout: NonNullable<Card["payout"]> }) {
  const current = PAYMENT_STEPS.findIndex((s) => s.key === status);
  const money = (v: number) => `${v.toLocaleString("fr-FR")} ${payout.currency === "XOF" ? "FCFA" : payout.currency}`;
  return (
    <div className="mt-3">
      <ol className="grid grid-cols-4 gap-1" aria-label="Étapes de paiement">
        {PAYMENT_STEPS.map((s, i) => {
          const done = i < current || (i === current && s.key === "Versement effectué");
          const active = i === current && !done;
          return (
            <li key={s.key} className="flex flex-col items-center text-center min-w-0" aria-current={active ? "step" : undefined}>
              <span
                className={`grid h-5 w-5 place-items-center rounded-full text-[10px] font-bold ${
                  done ? "bg-[#047857] text-white" : active ? "bg-[#B45309] text-white" : "bg-gray-100 text-gray-400"
                }`}
              >
                {done ? "✓" : i + 1}
              </span>
              <span className={`mt-1 text-[9.5px] leading-tight font-semibold ${active ? "text-[#191224]" : done ? "text-[#047857]" : "text-gray-400"}`}>{s.label}</span>
            </li>
          );
        })}
      </ol>
      {/* En revue : l'échéance de libération automatique (acceptation tacite). */}
      {status === "En revue client" && payout.autoReleaseAt && (
        <p className="mt-1.5 text-[11px] text-[#854D0E]">Libération automatique le {fmtDay(payout.autoReleaseAt)} si le client ne se prononce pas.</p>
      )}
      {status === "En revue client" && payout.disputedReview && (
        <p className="mt-1.5 text-[11px] text-[#854D0E]">
          Pas de libération automatique après le litige : le versement suit l&apos;issue de la médiation ou la validation du client.
        </p>
      )}
      {/* Montants nets — « en cours de versement » seulement après validation, ordre émis. */}
      {(payout.paid > 0 || (status === "Versement en cours" && payout.pending > 0)) && (
        <p className="mt-1.5 text-[11px] text-gray-500">
          {payout.paid > 0 && <><span className="font-semibold text-[#047857]">{money(payout.paid)}</span> versés</>}
          {payout.paid > 0 && status === "Versement en cours" && payout.pending > 0 && " · "}
          {status === "Versement en cours" && payout.pending > 0 && <><span className="font-semibold text-[#B45309]">{money(payout.pending)}</span> en cours de versement</>}
          <span className="text-gray-400"> (nets)</span>
        </p>
      )}
      <RetentionLine payout={payout} />
    </div>
  );
}

// Retenue de garantie : ligne DISTINCTE, sans effet sur l'étape du solde.
function RetentionLine({ payout }: { payout: NonNullable<Card["payout"]> }) {
  const r = payout.retention;
  if (!r) return null;
  const amount = `${r.amount.toLocaleString("fr-FR")} ${payout.currency === "XOF" ? "FCFA" : payout.currency}`;
  const detail =
    r.state === "versee"
      ? `versée${r.date ? ` le ${fmtDay(r.date)}` : ""}`
      : r.state === "en_cours"
        ? `libération en cours${r.date ? ` (ordre du ${fmtDay(r.date)})` : ""}`
        : "libération prévue à la clôture du dernier jalon";
  return (
    <p className={`mt-1 text-[11px] ${r.state === "versee" ? "text-[#047857]" : "text-gray-500"}`}>
      <span className="font-semibold">{amount}</span>, retenue de garantie ({Math.round(r.rate * 100)} %), {detail}
    </p>
  );
}

function deadlineFromEcheance(e?: string): string {
  if (!e) return "En cours";
  const days = Math.ceil((new Date(e).getTime() - Date.now()) / 86400000);
  if (days <= 0) return "Aujourd'hui";
  if (days === 1) return "Demain";
  return `J-${days}`;
}

function placesOf(m: RawMission): string | undefined {
  if (!m.placesRecherchees) return undefined;
  const n = m.placesRecherchees;
  const r = m.prestatairesRetenus ?? 0;
  return `${n} prestataire${n > 1 ? "s" : ""} recherché${n > 1 ? "s" : ""}${r > 0 ? ` · ${r} retenu${r > 1 ? "s" : ""}` : ""}`;
}

// Échéance d'une annonce = sa date limite de candidature (2026-11-10).
function deadlineOf(m: RawMission): string {
  if (m.dateExpiration) {
    const days = Math.ceil((new Date(m.dateExpiration).getTime() - Date.now()) / 86400000);
    if (days <= 0) return "Fermée";
    if (days === 1) return "Demain";
    return `J-${days}`;
  }
  // Sans date limite (annonce antérieure au 2026-11-10) : pas d'échéance à afficher — le délai
  // d'exécution (delaiJours) n'en est pas une.
  return "Ouverte";
}

// Métadonnées par rôle prestataire — la page s'adapte au profil (filière, garants,
// assurance effective). Clé = slug du dashboard (expert-digital, expert-btp, artisan,
// manoeuvre). Documenté dans etat-consolide-Flexwork.md §2 (A9/A13) : assurance bloquante
// sur risque élevé. L'exigence de garant, elle, n'est PLUS annoncée en dur pour la filière
// chantier : elle est désactivée par défaut et activée compte par compte par l'Admin KYC
// (User.garantRequired) — la phrase correspondante n'est ajoutée que si elle s'applique
// vraiment à CE compte (2026-09-09).
const PROVIDER_ROLE_META: Record<string, { label: string; subtitle: string }> = {
  "expert-digital": {
    // Libellés de la source unique (src/lib/provider-options.ts) — les clés restent les slugs
    // d'URL, qui n'ont pas changé.
    label: PROVIDER_ROLE_LABELS.expert_digital,
    subtitle: "Missions à distance — pas de garant ni d'assurance requis, sauf domaine exceptionnellement classé à risque.",
  },
  "expert-btp": {
    label: PROVIDER_ROLE_LABELS.expert_btp_autres,
    subtitle: "Filière chantier : assurance effective requise sur les missions à risque élevé.",
  },
  artisan: {
    label: PROVIDER_ROLE_LABELS.artisan,
    subtitle: "Filière chantier : assurance effective requise sur les missions à risque élevé.",
  },
  manoeuvre: {
    label: PROVIDER_ROLE_LABELS.manoeuvre,
    subtitle: "Filière chantier : assurance effective requise sur les missions à risque élevé.",
  },
};

// Ajoutée au sous-titre uniquement quand l'exigence est active sur le compte.
const GARANT_NOTICE = " Garant obligatoire exigé pour vos candidatures en présentiel ou hybride.";

export default function MissionsSection({ role }: { role: string }) {
  const [cards, setCards] = useState<Card[] | null>(null);
  // Missions terminées au-delà de celles listées (l'API en liste 50) — pour le total.
  const [extraCompleted, setExtraCompleted] = useState(0);
  const [search, setSearch] = useState("");
  // Recherche lancée depuis l'en-tête du tableau de bord (?q=). Lue après le montage : la lire
  // pendant le rendu ferait diverger le HTML serveur (sans URL) du rendu client.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("q");
    if (q) setSearch(q);
  }, []);
  const [activeFilter, setActiveFilter] = useState("Toutes");
  const [view, setView] = useState<"grid" | "list">("grid");
  // Identité partagée (chargée une fois au niveau racine) — porte aussi garantRequired.
  const identity = useUserIdentity();
  // La page tient compte du rôle du prestataire : titre/sous-titre adaptés à la filière.
  const baseMeta = PROVIDER_ROLE_META[role] ?? PROVIDER_ROLE_META["expert-digital"];
  // Exigence de garant propre au compte (défaut OFF) — voir user-identity.tsx / users/me.
  const meta = identity?.garantRequired
    ? { ...baseMeta, subtitle: baseMeta.subtitle + GARANT_NOTICE }
    : baseMeta;

  useEffect(() => {
    Promise.all([
      fetchDedupe("/api/missions").then((r) => (r.ok ? r.json() : { items: [] })),
      fetchDedupe("/api/dashboard/provider-summary").then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ])
      .then(([miss, sum]) => {
        const available: Card[] = (miss.items ?? [])
          .filter((m: RawMission) => m.status === "publiee")
          .map((m: RawMission) => ({
            id: m.id,
            titre: m.titre,
            category: m.domaine ?? "Mission",
            budget: formatBudget(m.budget, m.currency, m.budgetType),
            status: "Ouverte" as const,
            client: m.client
              ? personFullName(m.client) || "Client"
              : "Nouveau client",
            clientId: m.client?.id ?? null,
            clientAvatarPath: m.client?.avatarPath ?? null,
            flag: countryFlag(m.client?.country),
            deadline: deadlineOf(m),
            places: placesOf(m),
            progress: 0,
            href: `/missions/${m.id}`,
          }));
        const inProgress: Card[] = (sum?.inProgress ?? []).map((m: RawInProgress) => ({
          id: m.id,
          titre: m.titre,
          category: "Mission",
          budget: formatBudget(m.budget, m.currency, null),
          status: statusOf(m, "En cours"),
          payout: m.payout ? { ...m.payout, currency: m.currency } : undefined,
          client: m.client ?? "Client",
          // provider-summary ne renvoie pas encore l'id du client sur les missions en
          // cours (juste son nom affiché) — pas de photo possible ici tant que ce n'est
          // pas ajouté à cet endpoint, repli sur les initiales.
          clientId: null,
          clientAvatarPath: null,
          flag: countryFlag(null),
          deadline: deadlineFromEcheance(m.echeance),
          progress: m.progress ?? 0,
          // « Voir » ouvre la fiche mission ; « Gestion des livrables » (preuves, jalons,
          // soumission) n'apparaît que lorsque l'espace est activé — fonds sous séquestre, donc
          // contrat signé des deux parties (2026-11-24, src/lib/mission-status.ts).
          href: `/missions/${m.id}`,
          deliverablesHref: isDeliverableManagementOpen(m.status) ? `/missions/${m.id}/deliverable` : undefined,
        }));
        // Missions terminées (validées / clôturées) — listées, plus seulement comptées.
        // Archivage (2026-11-29, src/lib/mission-archive.ts) : une mission clôturée et payée part
        // dans les Archives. Une anomalie de versement ou un litige la gardent ici, à traiter.
        const done: Card[] = (sum?.completed ?? [])
          .filter((m: RawInProgress) => !isArchived(m.status) || !!m.payout?.anomaly || !!m.payout?.litige)
          .map((m: RawInProgress) => ({
          id: m.id,
          titre: m.titre,
          category: "Mission",
          budget: formatBudget(m.budget, m.currency, null),
          // Mission soldée côté statut : sans ordre de versement, c'est une anomalie (« À vérifier »).
          status: statusOf(m, "À vérifier"),
          payout: m.payout ? { ...m.payout, currency: m.currency } : undefined,
          client: m.client ?? "Client",
          clientId: null,
          clientAvatarPath: null,
          flag: countryFlag(null),
          deadline: "Terminée",
          progress: 100,
          href: `/missions/${m.id}`,
          // Historique des preuves et des validations, en lecture.
          deliverablesHref: `/missions/${m.id}/deliverable`,
        }));
        // Les missions terminées au-delà de la liste renvoyée sont clôturées depuis longtemps :
        // elles relèvent des Archives, plus du compteur « Toutes » (2026-11-29).
        setExtraCompleted(0);
        setCards([...inProgress, ...available, ...done]);
      })
      .catch(() => setCards([]));
  }, []);

  // Compteurs dérivés des cartes elles-mêmes : un filtre affiche exactement ce qu'il compte.
  const countOf = (st: CardStatus) => (cards ?? []).filter((c) => c.status === st).length;
  const total = (cards ?? []).length + extraCompleted;
  // « Litiges » et « À vérifier » n'apparaissent que s'ils capturent au moins une mission.
  const FILTERS = FILTERS_ORDER.map((f) => ({ id: f.id, count: f.status ? countOf(f.status) : total })).filter(
    (f) => !["Litiges", "À vérifier"].includes(f.id) || f.count > 0
  );

  const filtered = (cards ?? []).filter((c) => {
    const q = search.toLowerCase();
    const okSearch =
      c.titre.toLowerCase().includes(q) ||
      c.category.toLowerCase().includes(q) ||
      c.client.toLowerCase().includes(q);
    const wanted = FILTERS_ORDER.find((f) => f.id === activeFilter)?.status ?? null;
    const okFilter = wanted === null || c.status === wanted;
    return okSearch && okFilter;
  });

  const statCards = [
    { label: "Total", value: total, sub: "toutes missions", color: "border-gray-800", text: "" },
    { label: "En cours", value: countOf("En cours"), sub: "• actif maintenant", color: "border-[#6D28D9]", text: "text-[#6D28D9]" },
    { label: "En revue client", value: countOf("En revue client"), sub: "livrées, à valider", color: "border-[#F7C948]", text: "" },
    { label: "Versées", value: countOf("Versement effectué"), sub: "✓ solde reçu", color: "border-[#047857]", text: "text-[#047857]" },
  ];

  return (
    <div className="page-width space-y-6">
      {/* Titre + action */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-3 flex-wrap">
            <h1 className="text-[28px] font-extrabold leading-none tracking-tight text-[#191224]">Mes Missions</h1>
            <span className="rounded-full bg-[#191224] text-white text-[10px] font-bold tracking-wide px-3 py-1.5">{meta.label}</span>
          </div>
          <p className="text-[13px] text-gray-500 mt-2">{meta.subtitle}</p>
        </div>
        <button
          onClick={() => { setSearch(""); setActiveFilter("Ouvertes"); }}
          className="bg-gradient-to-r from-[#6D28D9] to-[#FF3E6C] text-white rounded-full px-5 py-[10px] text-[13px] font-bold shadow-[0_4px_14px_rgba(109,40,217,0.3)] hover:shadow-[0_6px_20px_rgba(109,40,217,0.4)] hover:translate-y-[-1px] transition-all flex items-center justify-center gap-2 shrink-0"
        >
          <Rocket className="w-4 h-4" /> Voir les missions ouvertes
          {countOf("Ouverte") > 0 && (
            <span className="h-5 min-w-5 px-1.5 rounded-full bg-white/25 text-[11px] font-bold leading-5 inline-flex items-center justify-center">{countOf("Ouverte")}</span>
          )}
        </button>
      </div>

      {/* Recherche */}
      <div className="flex items-center bg-[#F6F5FA] rounded-full px-4 py-2.5 w-full text-[13px] border border-transparent focus-within:border-violet-200 focus-within:bg-white transition">
        <Search className="w-4 h-4 text-gray-400 mr-2" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Rechercher mission, catégorie, client..."
          className="bg-transparent outline-none w-full placeholder:text-gray-400 text-[#191224]"
        />
      </div>

      {/* Stat cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {statCards.map((s) => (
          <div key={s.label} className={`bg-white rounded-[16px] p-4 border-l-4 ${s.color} shadow-[0_1px_3px_rgba(0,0,0,0.05)]`}>
            <div className="text-[11px] font-bold tracking-widest text-gray-400 uppercase">{s.label}</div>
            <div className="text-[24px] font-extrabold mt-1 text-[#191224]">{s.value}</div>
            <div className={`text-[11px] mt-1 ${s.text || "text-gray-400"}`}>{s.sub}</div>
          </div>
        ))}
      </div>

      {/* Filtres + vue */}
      <div className="flex flex-col sm:flex-row gap-3 justify-between">
        <div className="bg-white rounded-[16px] p-2 flex gap-2 overflow-x-auto border border-gray-100 shadow-sm">
          {FILTERS.map((f) => {
            const active = activeFilter === f.id;
            return (
              <button
                key={f.id}
                onClick={() => setActiveFilter(f.id)}
                className={`whitespace-nowrap rounded-full px-4 py-[7px] text-[12px] font-bold transition ${active ? "bg-[#191224] text-white shadow" : "bg-[#F6F5FA] text-gray-600 hover:bg-gray-100"}`}
              >
                {f.id} <span className={`ml-1 ${active ? "text-white/70" : "text-gray-400"}`}>{f.count}</span>
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-2 self-start sm:self-auto">
          <div className="bg-white rounded-full p-1 flex border border-gray-100 shadow-sm">
            <button onClick={() => setView("grid")} title="Grille" className={`w-8 h-8 rounded-full flex items-center justify-center text-[13px] transition ${view === "grid" ? "bg-[#191224] text-white" : "text-gray-400 hover:text-gray-700"}`}>⊞</button>
            <button onClick={() => setView("list")} title="Liste" className={`w-8 h-8 rounded-full flex items-center justify-center text-[13px] transition ${view === "list" ? "bg-[#191224] text-white" : "text-gray-400 hover:text-gray-700"}`}>☰</button>
          </div>
        </div>
      </div>

      {/* Cartes */}
      {cards === null ? (
        <div className="bg-white rounded-[20px] p-10 text-center text-[13px] text-gray-400">Chargement…</div>
      ) : (
        <>
          <div className={view === "grid" ? "grid md:grid-cols-2 lg:grid-cols-3 gap-4" : "flex flex-col gap-3"}>
            {filtered.map((c) => (
              <div
                key={c.id}
                className={`group bg-white rounded-[20px] p-5 border border-gray-100 hover:shadow-lg hover:border-violet-100 transition-all ${view === "list" ? "flex flex-col sm:flex-row sm:items-center gap-4" : ""}`}
              >
                <div className={view === "list" ? "flex-1 min-w-0" : ""}>
                  <div className="flex justify-between items-start gap-3">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`rounded-full px-3 py-1 text-[11px] font-bold border ${STATUS_STYLE[c.status] || "bg-gray-100"}`}>
                        {c.status === "Litige" ? "⚠ Litige" : c.status}
                      </span>
                      <span className="text-[10px] text-gray-400 font-mono">#{c.id.slice(-6).toUpperCase()}</span>
                    </div>
                    <span className="text-[10px] text-gray-400 font-medium whitespace-nowrap">
                      {c.deadline.startsWith("J-") || c.deadline === "Aujourd'hui" || c.deadline === "Demain" ? `⏰ ${c.deadline}` : c.deadline}
                    </span>
                  </div>
                  <h3 className="font-bold text-[14px] mt-3 leading-snug group-hover:text-[#6D28D9] transition-colors line-clamp-2">{c.titre}</h3>
                  <div className="text-[12px] text-gray-500 mt-1 flex items-center gap-2">
                    <span>{c.category}</span>
                    <span className="w-1 h-1 bg-gray-300 rounded-full" />
                    <span className="font-bold text-[#191224]">{c.budget}</span>
                  </div>
                  {c.places && <div className="text-[11.5px] text-gray-500 mt-1">👥 {c.places}</div>}
                  <div className="flex items-center gap-2 mt-4">
                    <Avatar
                      src={c.clientAvatarPath ? `/api/users/${c.clientId}/avatar` : null}
                      initials={c.client.charAt(0)}
                      size={28}
                      gradient="from-[#6D28D9] to-[#F7C948]"
                    />
                    <div className="text-[12px]">
                      <span className="font-semibold text-[#191224]">{c.client}</span> <span>{c.flag}</span>
                    </div>
                  </div>
                  {c.progress > 0 && (
                    <div className="mt-4">
                      <div className="flex justify-between text-[10px] font-bold text-gray-400 mb-1">
                        <span>Progression</span>
                        <span className="text-[#191224]">{c.progress}%</span>
                      </div>
                      <div className="h-[6px] bg-gray-100 rounded-full overflow-hidden">
                        <div className="h-full bg-gradient-to-r from-[#6D28D9] to-[#F7C948] rounded-full transition-all" style={{ width: `${c.progress}%` }} />
                      </div>
                    </div>
                  )}
                  {/* Étapes de versement (2026-11-25) : Livrée → Versement en cours → Versement effectué. */}
                  {c.payout && PAYMENT_STEPS.some((s) => s.key === c.status) && <PayoutSteps status={c.status} payout={c.payout} />}
                  {/* Raisons du versement non effectif (2026-11-29, src/lib/payout-blockers.ts) — le
                      litige a déjà son encadré ci-dessous, il n'est pas répété. */}
                  {c.status !== "Litige" && (
                    <PayoutBlockersBanner blockers={c.payout?.blockers?.filter((b) => b.code !== "litige")} className="mt-3" />
                  )}
                  {/* Litige : prime sur la frise et gèle toute mention de versement. */}
                  {c.status === "Litige" && (
                    <p className="mt-3 rounded-xl bg-[#FEECEB] border border-[#FECACA] px-3 py-2 text-[11.5px] font-semibold text-[#B42318]">
                      ⚠ Litige en cours — libération des fonds gelée jusqu&apos;à l&apos;issue de la médiation.
                    </p>
                  )}
                  {c.status === "À vérifier" && (
                    <p className="mt-3 rounded-xl bg-[#F3F4F6] border border-[#D1D5DB] px-3 py-2 text-[11.5px] text-[#374151]">
                      Aucun versement trouvé pour cette mission soldée. Contactez le support pour vérification.
                    </p>
                  )}
                  {/* La retenue reste visible en litige ou hors étapes, sur sa propre ligne. */}
                  {c.payout && !PAYMENT_STEPS.some((s) => s.key === c.status) && c.status !== "Litige" && <RetentionLine payout={c.payout} />}
                </div>
                <div className={`flex gap-2 ${view === "list" ? `${c.deliverablesHref ? "sm:w-[320px]" : "sm:w-[150px]"} shrink-0 mt-2 sm:mt-0` : "mt-4"}`}>
                  {c.status === "Ouverte" ? (
                    <Link href={c.href} className="flex-1 bg-gradient-to-r from-[#6D28D9] to-[#FF3E6C] text-white rounded-full py-2 text-[12px] font-bold transition hover:brightness-110 text-center" style={{ textDecoration: "none" }}>
                      Candidater
                    </Link>
                  ) : (
                    <>
                      <Link href={c.href} className="flex-1 bg-[#191224] hover:bg-black text-white rounded-full py-2 text-[12px] font-bold transition text-center" style={{ textDecoration: "none" }}>
                        Voir
                      </Link>
                      {c.deliverablesHref && (
                        <Link
                          href={c.deliverablesHref}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 bg-[#4C1D95] hover:bg-[#3B1578] text-white rounded-full px-3 py-2 text-[12px] font-bold transition text-center whitespace-nowrap"
                          style={{ textDecoration: "none" }}
                        >
                          <ClipboardList className="w-3.5 h-3.5" aria-hidden /> Gestion des livrables
                        </Link>
                      )}
                    </>
                  )}
                  {/* `role` ici est déjà le slug d'URL (ex. "expert-digital", voir les
                      dashboards prestataire qui le passent tel quel) — pas la valeur de
                      rôle en base, donc pas besoin de providerUrl()/ROLE_TO_SLUG. Pointe
                      vers la messagerie unifiée (Messagerie, deep-link ?missionId=) — plus
                      vers /missions/[id]/chat, page dédiée retirée (doublon). */}
                  <Link href={`/dashboard/${role}/messages?missionId=${c.id}`} className="bg-[#F6F5FA] hover:bg-gray-100 rounded-full px-3 py-2 flex items-center justify-center" style={{ textDecoration: "none" }}>
                    <MessageCircle className="w-4 h-4 text-zinc-500" />
                  </Link>
                </div>
              </div>
            ))}
          </div>

          {filtered.length === 0 && (
            <div className="bg-white rounded-[20px] p-12 text-center border border-dashed border-gray-200">
              <div className="text-[24px] mb-2">🔍</div>
              <div className="font-bold text-[14px] text-[#191224]">Aucune mission trouvée</div>
              <div className="text-[12px] text-gray-500 mt-1">Essaie un autre filtre ou mot-clé.</div>
            </div>
          )}
        </>
      )}

      <div className="flex items-center gap-2 text-[12px] text-gray-400">
        <Briefcase className="w-4 h-4" /> Ton profil est analysé automatiquement : les missions affichées correspondent à ton domaine.
      </div>
    </div>
  );
}
