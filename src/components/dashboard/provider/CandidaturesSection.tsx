"use client";
import { useEffect, useMemo, useState } from "react";
import { fetchDedupe } from "@/lib/fetch-dedupe";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { FileText, Search, MessageCircle, Check, X } from "lucide-react";
import { missionsHrefForRole } from "@/lib/role-dashboard";
import { providerUrl } from "@/lib/provider-urls";
import { trackCandidature, type ProposalTracking } from "@/lib/proposal-tracking";
import { isRevisionPending } from "@/lib/proposal-status";
import { Avatar } from "@/components/avatar";
import { countryFlag } from "@/lib/country-flag";
import { formatProposalAmount } from "@/lib/budget-format";
import { personFullName } from "@/lib/person-name";
import { PendingApplicationsCard } from "@/components/dashboard/PendingApplicationsCard";

// ---------------------------------------------------------------------------
// « Mes candidatures » (/dashboard/<role>/candidatures) — tableau de gestion des candidatures
// (2026-12-10). Il suit l'ÉTAT DE CHAQUE CANDIDATURE, pas celui des missions : statut détaillé,
// étape (Envoyée → En discussion → Acceptée), prochaine étape ou action à faire, et accès à la
// candidature. Une candidature acceptée est devenue une mission : le tableau s'arrête là et
// renvoie à la mission (« Mes missions » : contrat, séquestre, livrables).
// Données : /api/dashboard/my-proposals ; règle de suivi : trackCandidature
// (src/lib/proposal-tracking.ts).
// ---------------------------------------------------------------------------

type Proposal = {
  id: string;
  montant: number;
  status: string;
  createdAt: string;
  updatedAt?: string;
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
    client?: { id: string; firstname: string | null; lastname: string | null; country: string | null; avatarPath: string | null } | null;
  };
};

// Statut DÉTAILLÉ de la candidature, tel que le prestataire doit le lire.
type CandidatureStatus =
  | "Envoyée"
  | "Présélectionnée"
  | "En négociation"
  | "Révision demandée"
  | "Acceptée"
  | "Refusée"
  | "Négociation close";

const STATUS_STYLE: Record<CandidatureStatus, string> = {
  "Envoyée": "bg-[#DBEAFE] text-[#1D4ED8] border-[#BFDBFE]",
  "Présélectionnée": "bg-[#EDE9FE] text-[#6D28D9] border-[#DDD6FE]",
  "En négociation": "bg-[#FEF9C3] text-[#854D0E] border-[#FDE68A]",
  "Révision demandée": "bg-[#FFF1EA] text-[#C2410C] border-[#F5B8A0]",
  "Acceptée": "bg-[#E7F7EF] text-[#047857] border-[#BBF7D0]",
  "Refusée": "bg-[#FEECEB] text-[#B42318] border-[#FECACA]",
  "Négociation close": "bg-[#F3F4F6] text-[#4B5563] border-[#E5E7EB]",
};

function candidatureStatus(p: Proposal): CandidatureStatus {
  if (p.status === "refusee") return "Refusée";
  if (p.status === "annulee_definitive") return "Négociation close";
  if (isRevisionPending(p)) return "Révision demandée";
  if (p.status === "acceptee" || p.status === "devis_valide") return "Acceptée";
  if (p.status === "preselectionnee") return "Présélectionnée";
  if (p.status === "en_negociation") return "En négociation";
  return "Envoyée";
}

// Étapes d'une candidature — la suite (contrat, séquestre, livrables) appartient à la mission.
const STEPS = ["Envoyée", "En discussion", "Acceptée"] as const;

type Row = {
  id: string;
  ref: string;
  titre: string;
  category: string;
  montant: string;
  status: CandidatureStatus;
  track: ProposalTracking;
  version: number;
  client: string;
  clientId: string | null;
  clientAvatarPath: string | null;
  flag: string;
  sentAt: string;
  sentAtMs: number;
  missionId: string;
};

const FILTER_ALL = "Toutes";
const FILTER_ACTION = "Action requise";
const FILTERS: { id: string; group?: ProposalTracking["group"] }[] = [
  { id: FILTER_ALL },
  { id: FILTER_ACTION },
  { id: "En attente", group: "en_attente" },
  { id: "En discussion", group: "en_discussion" },
  { id: "Acceptées", group: "retenue" },
  { id: "Closes", group: "close" },
];

// Ordre de traitement : à faire d'abord, puis en cours, puis acceptées, puis closes ; les plus
// récentes d'abord dans chaque groupe.
const GROUP_RANK: Record<ProposalTracking["group"], number> = { en_discussion: 1, en_attente: 2, retenue: 3, close: 4 };

function StepTrail({ step }: { step: number }) {
  if (step < 0) {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#9A93A8]">
        <X className="w-3.5 h-3.5" aria-hidden /> Sans suite
      </span>
    );
  }
  const current = Math.min(step, STEPS.length - 1);
  return (
    <ol className="flex items-center gap-1" aria-label={`Étape : ${STEPS[current]}`}>
      {STEPS.map((label, i) => {
        const done = i < current || (i === current && i === STEPS.length - 1);
        const active = i === current;
        return (
          <li key={label} className="flex items-center gap-1" title={label}>
            <span
              className={`grid h-5 w-5 place-items-center rounded-full text-[10px] font-bold ${
                done ? "bg-[#047857] text-white" : active ? "bg-[#4C1D95] text-white" : "bg-[#EFEAF8] text-[#9A93A8]"
              }`}
            >
              {done ? <Check className="w-3 h-3" aria-hidden /> : i + 1}
            </span>
            {i < STEPS.length - 1 && <span className={`h-[2px] w-4 rounded ${i < current ? "bg-[#047857]" : "bg-[#E7E2F0]"}`} />}
          </li>
        );
      })}
      <span className="ml-1.5 text-[11px] font-semibold text-[#4A4258] whitespace-nowrap">{STEPS[current]}</span>
    </ol>
  );
}

export default function CandidaturesSection() {
  const { data: session } = useSession();
  const role = (session?.user as { role?: string } | undefined)?.role;
  const missionsHref = missionsHrefForRole(role as Parameters<typeof missionsHrefForRole>[0]);
  const myMissionsHref = providerUrl(role ?? "", "missions");
  const messagesHref = providerUrl(role ?? "", "messages");
  const [proposals, setProposals] = useState<Proposal[] | null>(null);
  const [search, setSearch] = useState("");
  const [activeFilter, setActiveFilter] = useState(FILTER_ALL);

  useEffect(() => {
    fetchDedupe("/api/dashboard/my-proposals")
      .then((r) => (r.ok ? r.json() : { items: [] }))
      .then((d) => setProposals(d.items ?? []))
      .catch(() => setProposals([]));
  }, []);

  const rows: Row[] = useMemo(
    () =>
      (proposals ?? [])
        .map((p) => ({
          id: p.id,
          ref: p.id.slice(-6).toUpperCase(),
          titre: p.mission.titre,
          category: p.mission.domaine ?? "Mission",
          montant: formatProposalAmount(p),
          status: candidatureStatus(p),
          track: trackCandidature(p, "provider"),
          version: (p.roundActuel ?? 0) + 1,
          client: p.mission.client ? personFullName(p.mission.client) || "Client" : "Client",
          clientId: p.mission.client?.id ?? null,
          clientAvatarPath: p.mission.client?.avatarPath ?? null,
          flag: countryFlag(p.mission.client?.country),
          sentAt: new Date(p.createdAt).toLocaleDateString("fr-FR", { day: "2-digit", month: "short", year: "numeric" }),
          sentAtMs: new Date(p.createdAt).getTime(),
          missionId: p.mission.id,
        }))
        .sort((a, b) => {
          const ra = a.track.actionRequired ? 0 : GROUP_RANK[a.track.group];
          const rb = b.track.actionRequired ? 0 : GROUP_RANK[b.track.group];
          return ra - rb || b.sentAtMs - a.sentAtMs;
        }),
    [proposals]
  );

  const count = (f: (typeof FILTERS)[number]) =>
    f.id === FILTER_ALL ? rows.length : f.id === FILTER_ACTION ? rows.filter((r) => r.track.actionRequired).length : rows.filter((r) => r.track.group === f.group).length;

  const statCards = [
    { label: "Total", value: rows.length, sub: "candidatures envoyées", color: "border-gray-800", text: "" },
    { label: "Action requise", value: count(FILTERS[1]), sub: "à traiter de ton côté", color: "border-[#C2410C]", text: "text-[#C2410C]" },
    { label: "En cours", value: count(FILTERS[2]) + count(FILTERS[3]), sub: "en attente ou en discussion", color: "border-[#6D28D9]", text: "text-[#6D28D9]" },
    { label: "Acceptées", value: count(FILTERS[4]), sub: "→ suivies dans Mes missions", color: "border-[#047857]", text: "text-[#047857]" },
  ];

  const filter = FILTERS.find((f) => f.id === activeFilter) ?? FILTERS[0];
  const q = search.trim().toLowerCase();
  const filtered = rows.filter((r) => {
    const okSearch = !q || r.titre.toLowerCase().includes(q) || r.category.toLowerCase().includes(q) || r.client.toLowerCase().includes(q) || r.ref.toLowerCase().includes(q);
    const okFilter =
      filter.id === FILTER_ALL ? true : filter.id === FILTER_ACTION ? r.track.actionRequired : r.track.group === filter.group;
    return okSearch && okFilter;
  });

  return (
    <div className="page-width space-y-6">
      {/* Titre */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-extrabold leading-none tracking-tight text-[#191224]">Mes candidatures</h1>
          <p className="text-[13px] text-gray-500 mt-2">Suis l&apos;état de tes candidatures : envoi, négociation et réponse du client.</p>
        </div>
        <Link
          href={missionsHref}
          className="bg-gradient-to-r from-[#6D28D9] to-[#FF3E6C] text-white rounded-full px-5 py-[10px] text-[13px] font-bold shadow-[0_4px_14px_rgba(109,40,217,0.3)] hover:shadow-[0_6px_20px_rgba(109,40,217,0.4)] hover:translate-y-[-1px] transition-all flex items-center justify-center gap-2 shrink-0"
          style={{ textDecoration: "none" }}
        >
          Parcourir les missions
        </Link>
      </div>

      {/* Candidatures enregistrées faute de KYC vérifié, pas encore envoyées (src/lib/proposal-drafts.ts). */}
      <PendingApplicationsCard />

      {/* Indicateurs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {statCards.map((s) => (
          <div key={s.label} className={`bg-white rounded-[16px] p-4 border-l-4 ${s.color} shadow-[0_1px_3px_rgba(0,0,0,0.05)]`}>
            <div className="text-[11px] font-bold tracking-widest text-gray-400 uppercase">{s.label}</div>
            <div className="text-[24px] font-extrabold mt-1 text-[#191224]">{s.value}</div>
            <div className={`text-[11px] mt-1 ${s.text || "text-gray-400"}`}>{s.sub}</div>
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
                className={`whitespace-nowrap rounded-full px-4 py-[7px] text-[12px] font-bold transition ${
                  active ? (isAction ? "bg-[#C2410C] text-white shadow" : "bg-[#191224] text-white shadow") : "bg-[#F6F5FA] text-gray-600 hover:bg-gray-100"
                }`}
              >
                {f.id} <span className={`ml-1 ${active ? "text-white/70" : "text-gray-400"}`}>{count(f)}</span>
              </button>
            );
          })}
        </div>
        <div className="flex items-center bg-white rounded-full px-4 py-2.5 lg:w-[320px] text-[13px] border border-gray-100 shadow-sm focus-within:border-violet-200 transition">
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

      {/* Tableau de gestion */}
      {proposals === null ? (
        <div className="bg-white rounded-[20px] p-10 text-center text-[13px] text-gray-400">Chargement…</div>
      ) : rows.length === 0 ? (
        <div className="bg-white rounded-[20px] border border-gray-100 p-12 text-center">
          <div className="text-4xl mb-3">📋</div>
          <p className="text-[14px] text-zinc-500 font-medium">Aucune candidature pour l&apos;instant.</p>
          <Link href={missionsHref} className="mt-4 inline-flex h-9 px-5 rounded-full bg-[#6D28D9] text-white text-[12px] font-semibold items-center" style={{ textDecoration: "none" }}>
            Parcourir les missions
          </Link>
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-[20px] p-12 text-center border border-dashed border-gray-200">
          <div className="text-[24px] mb-2">🔍</div>
          <div className="font-bold text-[14px] text-[#191224]">Aucune candidature trouvée</div>
          <div className="text-[12px] text-gray-500 mt-1">Essaie un autre filtre ou mot-clé.</div>
        </div>
      ) : (
        <div className="bg-white rounded-[20px] border border-gray-100 shadow-sm overflow-x-auto">
          <table className="w-full min-w-[980px] text-left text-[13px]">
            <thead>
              <tr className="border-b border-gray-100 text-[11px] font-bold uppercase tracking-widest text-gray-400">
                <th scope="col" className="px-4 py-3">Mission</th>
                <th scope="col" className="px-4 py-3">Client</th>
                <th scope="col" className="px-4 py-3 text-right">Montant</th>
                <th scope="col" className="px-4 py-3">Envoyée le</th>
                <th scope="col" className="px-4 py-3">Statut</th>
                <th scope="col" className="px-4 py-3">Étape</th>
                <th scope="col" className="px-4 py-3">Prochaine étape</th>
                <th scope="col" className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((r) => {
                const urgent = r.track.actionRequired;
                const accepted = r.track.group === "retenue";
                const closed = r.track.group === "close";
                return (
                  <tr key={r.id} className={`border-b border-gray-50 last:border-0 align-top ${urgent ? "bg-[#FFF8F4]" : closed ? "opacity-70" : ""} hover:bg-[#FAF9FD]`}>
                    <td className="px-4 py-3 max-w-[260px]">
                      <Link href={`/missions/${r.missionId}/proposals`} className="font-bold text-[#191224] hover:text-[#6D28D9] line-clamp-2" style={{ textDecoration: "none" }}>
                        {r.titre}
                      </Link>
                      <div className="mt-0.5 text-[11px] text-gray-400">
                        {r.category} · <span className="font-mono">#{r.ref}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <Avatar
                          src={r.clientAvatarPath ? `/api/users/${r.clientId}/avatar` : null}
                          initials={r.client.charAt(0)}
                          size={26}
                          gradient="from-[#8B5CF6] to-[#6D28D9]"
                        />
                        <span className="font-semibold text-[#191224] whitespace-nowrap">{r.client}</span>
                        <span>{r.flag}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-bold text-[#191224] tabular-nums whitespace-nowrap">{r.montant}</td>
                    <td className="px-4 py-3 text-gray-500 whitespace-nowrap">{r.sentAt}</td>
                    <td className="px-4 py-3">
                      <span className={`inline-block whitespace-nowrap rounded-full border px-2.5 py-1 text-[11px] font-bold ${STATUS_STYLE[r.status]}`}>{r.status}</span>
                      {r.version > 1 && !accepted && !closed && <div className="mt-1 text-[10px] font-semibold text-gray-400">Version {r.version}</div>}
                    </td>
                    <td className="px-4 py-3">
                      <StepTrail step={r.track.step} />
                    </td>
                    <td className="px-4 py-3 max-w-[260px]">
                      {urgent && <div className="text-[10px] font-bold uppercase tracking-widest text-[#C2410C]">Action requise</div>}
                      <div className={`font-semibold ${urgent ? "text-[#C2410C]" : "text-[#191224]"}`}>{r.track.action}</div>
                      <div className="text-[11.5px] text-gray-500 mt-0.5">{r.track.next}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-2">
                        <Link
                          href={`/missions/${r.missionId}/proposals`}
                          className={`rounded-full px-3.5 py-1.5 text-[12px] font-bold whitespace-nowrap transition ${urgent ? "bg-[#C2410C] hover:bg-[#9A3412] text-white" : "bg-[#191224] hover:bg-black text-white"}`}
                          style={{ textDecoration: "none" }}
                        >
                          {urgent ? "Traiter" : "Voir"}
                        </Link>
                        {accepted && (
                          <Link href={`/missions/${r.missionId}`} className="rounded-full px-3.5 py-1.5 text-[12px] font-bold whitespace-nowrap bg-[#E7F7EF] hover:bg-[#D1F0E0] text-[#047857]" style={{ textDecoration: "none" }}>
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
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex items-center gap-2 text-[12px] text-gray-400">
        <FileText className="w-4 h-4 shrink-0" />
        <span>
          Une candidature acceptée devient une mission : son contrat, son séquestre et ses livrables se suivent dans{" "}
          <Link href={myMissionsHref} className="font-semibold text-[#6D28D9] underline">Mes missions</Link>.
        </span>
      </div>
    </div>
  );
}
