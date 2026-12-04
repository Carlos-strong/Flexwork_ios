"use client";

import { Fragment, useEffect, useState } from "react";
import Link from "next/link";
import { Activity, AlertCircle, Archive, CheckCircle2, ChevronDown, Clock, FileCheck2, FileText, Plus, Search, Users } from "lucide-react";
import { fetchDedupe } from "@/lib/fetch-dedupe";
import { Badge, FilterChips, MissionCard, PageHero, StatTile } from "@/components/dashboard/proto-ui";
import { groupProgress } from "@/components/dashboard/MissionGroupCard";
import { nextAction, PHASE_LABEL, PHASE_TONE, type MissionAction, type Phase } from "@/lib/mission-phase";
import { displayPhase, engagementRow, progressForPhase, type ClientApiMission, type EngagementRow } from "@/lib/engagement-rows";
import { groupAnnonces, type MissionGroup } from "@/lib/annonce-groups";
import { isDeliverableManagementOpen } from "@/lib/mission-status";
import { EmptyCell, IconCell, TableFrame, TBODY, THEAD_ROW, useListView, ViewToggle } from "@/components/dashboard/table-view";
import { isClosedAnnonceStatus } from "@/lib/mission-expiry";
import { isArchived, isGroupArchived } from "@/lib/mission-archive";

type ApiMission = ClientApiMission;

// Même logique de délai que MissionsSection (prestataire) : J-X depuis dateExpiration,
// sinon delaiJours.
function deadlineOf(m: ApiMission): string {
  // Annonce (2026-11-10) : seule sa date limite de candidature fait foi — son délai
  // d'exécution (delaiJours) n'est pas une échéance de l'annonce.
  if (!m.parentMissionId && (m.status === "publiee" || isClosedAnnonceStatus(m.status)) && !m.dateExpiration) return "";
  if (m.status === "expiree_sans_attribution") return "Sans attribution";
  if (m.status === "annonce_close") return "Close";
  if (m.dateExpiration) {
    const days = Math.ceil((new Date(m.dateExpiration).getTime() - Date.now()) / 86400000);
    if (days <= 0) return "Fermée";
    if (days === 1) return "Demain";
    return `J-${days}`;
  }
  if (m.delaiJours) return `J-${m.delaiJours}`;
  return "";
}

// ── Suivi et monitoring (2026-11-11) ────────────────────────────────────────────────────────
// Mes Missions est LA page de suivi des missions du client. Chaque mission publiée (une annonce
// et ses engagements, src/lib/annonce-groups.ts) y montre sa phase (src/lib/mission-phase.ts),
// celle de chaque prestataire retenu, et la prochaine action attendue du client, avec son lien.

const FILTERS = ["Toutes", "Actions requises", "Recrutement", "Contrat à signer", "À financer", "En cours", "À valider", "Litige", "Terminées"] as const;
type Filter = (typeof FILTERS)[number];
const FILTER_PHASES: Partial<Record<Filter, Phase[]>> = {
  "Recrutement": ["recrutement"],
  "Contrat à signer": ["contrat"],
  "À financer": ["financement"],
  "En cours": ["en_cours", "garantie"],
  "À valider": ["a_valider"],
  "Litige": ["litige"],
  "Terminées": ["terminee"],
};

type Row = {
  id: string;
  titre: string;
  domaine: string;
  budget: number;
  currency: string;
  phase: Phase;
  engagementPhases: Phase[];
  isAnnonce: boolean;
  places: number;
  candidatures: number;
  progress: number;
  deadline: string;
  action: MissionAction | null;
  /** Espace de validation des livrables — mission SANS engagement uniquement : sur une annonce,
   *  chaque prestataire retenu a le sien (`engagements`). */
  deliverablesHref: string | null;
  engagements: EngagementRow[];
  search: string;
};

function engagementMatches(e: EngagementRow, filter: Filter): boolean {
  if (filter === "Toutes") return true;
  if (filter === "Actions requises") return e.action !== null;
  return (FILTER_PHASES[filter] ?? []).includes(e.phase);
}

function matchesFilter(row: Row, filter: Filter): boolean {
  if (filter === "Toutes") return true;
  if (filter === "Actions requises") return row.action !== null || row.engagements.some((e) => e.action !== null);
  const phases = FILTER_PHASES[filter] ?? [];
  return phases.includes(row.phase) || row.engagements.some((e) => engagementMatches(e, filter));
}

// Prestataires retenus affichés sous l'annonce : tous, sauf filtre de phase / d'action, auquel
// cas seuls ceux qui y correspondent (l'annonce reste visible si elle-même correspond).
function visibleEngagements(row: Row, filter: Filter): EngagementRow[] {
  return row.engagements.filter((e) => engagementMatches(e, filter));
}

// Budget total alloué aux prestataires retenus (somme de leurs engagements).
function totalAllocated(r: Row): number {
  return r.engagements.reduce((sum, e) => sum + e.budget, 0);
}

// Bouton du menu déroulant « Suivi par prestataire » d'une annonce.
function SuiviToggle({ count, expanded, onClick, pending }: { count: number; expanded: boolean; onClick: () => void; pending: number }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={expanded}
      className="mt-1 inline-flex items-center gap-1 rounded-full border border-[#E7E2F0] bg-white px-2.5 py-0.5 text-[11.5px] font-semibold text-[#4C1D95] hover:border-[#4C1D95]"
    >
      Suivi par prestataire ({count})
      {pending > 0 && <span className="rounded-full bg-[#B45309] px-1.5 text-[10px] font-bold text-white">{pending}</span>}
      <ChevronDown className={`h-3.5 w-3.5 transition-transform ${expanded ? "rotate-180" : ""}`} aria-hidden />
    </button>
  );
}

// Clic sur une mission : le suivi par prestataire dès qu'au moins un prestataire est retenu
// (2026-11-25), sinon la fiche de la mission.
function missionHref(r: Row): string {
  return r.engagements.length > 0 ? `/missions/${r.id}/suivi` : `/missions/${r.id}/publique`;
}

function toRow(group: MissionGroup<ApiMission>): Row {
  const m = group.mission;
  const phase = displayPhase(m);
  // Une exécution terminée (ou en retenue de garantie) est à 100 %, même sans jalon renseigné.
  const engagements: EngagementRow[] = group.engagements.map(engagementRow);
  const isAnnonce = !m.parentMissionId && (m.status === "publiee" || isClosedAnnonceStatus(m.status) || engagements.length > 0);
  return {
    id: m.id,
    titre: m.titre,
    domaine: m.domaine ?? "",
    budget: m.budget,
    currency: m.currency,
    phase,
    engagementPhases: engagements.map((e) => e.phase),
    isAnnonce,
    places: m.maxCandidatures && m.maxCandidatures > 0 ? m.maxCandidatures : 1,
    candidatures: [m, ...group.engagements].reduce((s, x) => s + (x._count?.proposals ?? 0), 0),
    progress: groupProgress(progressForPhase(m, phase), engagements),
    // Échéance affichée seulement pendant le recrutement (date limite de candidature) : ailleurs,
    // le délai publié n'est pas une échéance réelle et induisait en erreur.
    deadline: phase === "recrutement" ? deadlineOf(m) : "",
    // Action de l'ANNONCE seule (recrutement) : celles des prestataires retenus figurent sur
    // leur propre ligne (2026-11-25) — avant, la plus urgente d'entre eux masquait les autres.
    action: nextAction({ id: m.id, phase, pendingCandidatures: m.openCandidatures ?? 0 }, []),
    // Livrables de la mission elle-même (mission sans engagement) ; sur une annonce, chaque
    // prestataire retenu a son propre lien — avant, seul le premier était atteignable.
    deliverablesHref: isDeliverableManagementOpen(m.status) ? `/missions/${m.id}` : null,
    engagements,
    search: [m.titre, m.domaine ?? "", m.id].join(" ").toLowerCase(),
  };
}

export default function MesMissions() {
  const [filter, setFilter] = useState<Filter>("Toutes");
  const [search, setSearch] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  // Tableau par défaut (2026-11-25), comme les candidatures de /missions/[id]/proposals.
  const [view, setView] = useListView("fw:client-missions-view");
  // Suivi par prestataire repliable (2026-11-25) : fermé par défaut ; ouvert d'office quand un
  // filtre est actif (on cherche alors un prestataire précis), sauf choix explicite.
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const isExpanded = (id: string) => toggled[id] ?? filter !== "Toutes";
  const toggle = (id: string) => setToggled((prev) => ({ ...prev, [id]: !isExpanded(id) }));

  useEffect(() => {
    let cancelled = false;
    fetchDedupe("/api/missions")
      .then((r) => (r.ok ? r.json() : { items: [] }))
      .then((d) => {
        if (cancelled) return;
        // Archivage (2026-11-29, src/lib/mission-archive.ts) : une mission clôturée — paiement
        // confirmé — quitte le suivi pour la rubrique Archives. Une annonce encore active garde
        // sa ligne, sans ses retenus archivés.
        setRows(
          groupAnnonces((d.items ?? []) as ApiMission[])
            .filter((g) => !isGroupArchived(g))
            .map((g) => ({ ...g, engagements: g.engagements.filter((e) => !isArchived(e.status)) }))
            .map(toRow),
        );
        setLoading(false);
      })
      .catch(() => setLoading(false));
    return () => { cancelled = true; };
  }, []);

  const q = search.trim().toLowerCase();
  const filtered = rows.filter((r) => (!q || r.search.includes(q)) && matchesFilter(r, filter));
  const counts: Record<string, number> = Object.fromEntries(FILTERS.map((f) => [f, rows.filter((r) => matchesFilter(r, f)).length]));

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="w-8 h-8 border-[3px] border-[#6D28D9] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="page-width space-y-5">
      <PageHero
        kicker="Espace client · Suivi"
        title="Mes Missions"
        subtitle="Suivez toutes vos missions : recrutement, contrats, séquestre, livrables et litiges — avec, pour chacune, la prochaine action qui vous attend."
        actions={
          <div className="flex flex-wrap items-center gap-2">
          {/* Missions clôturées (paiement confirmé) : historique dans les Archives. */}
          <Link
            href="/client/archives"
            className="px-4 py-3 rounded-full border border-[#E7E2F0] bg-white text-[#191224] font-bold flex items-center gap-2 hover:border-[#4C1D95] transition"
            style={{ textDecoration: "none" }}
          >
            <Archive className="w-5 h-5" aria-hidden /> Archives
          </Link>
          <Link
            href="/missions/new"
            className="px-4 py-3 rounded-full text-white font-bold flex items-center gap-2 bg-[#4C1D95] hover:bg-[#3B1578] transition"
            style={{ textDecoration: "none" }}
          >
            <Plus className="w-5 h-5" aria-hidden /> Nouvelle mission
          </Link>
          </div>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-3">
        <StatTile icon={<FileText />} value={counts["Toutes"]} label="Missions" sub="publiées" />
        <StatTile icon={<AlertCircle />} value={counts["Actions requises"]} label="Actions requises" sub="vous êtes attendu" onClick={() => setFilter("Actions requises")} />
        <StatTile icon={<Clock />} value={counts["En cours"]} label="En cours" sub="travail sous séquestre" onClick={() => setFilter("En cours")} />
        <StatTile icon={<CheckCircle2 />} value={counts["Terminées"]} label="Terminées" sub="paiement à autoriser" onClick={() => setFilter("Terminées")} />
      </div>

      <div className="flex flex-col lg:flex-row lg:items-center gap-3">
        <div className="flex-1 min-w-0">
          <FilterChips options={[...FILTERS]} value={filter} onChange={(v) => setFilter(v as Filter)} counts={counts} />
        </div>
        <label className="flex items-center bg-white rounded-full px-4 py-2.5 border border-[#E7E2F0] text-[13px] lg:w-[280px] mb-0 focus-within:border-[#4C1D95]">
          <Search className="w-4 h-4 mr-2 text-[#9A93A8]" aria-hidden />
          <span className="sr-only">Rechercher une mission</span>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher mission..."
            className="bg-transparent outline-none w-full p-0 placeholder:text-[#9A93A8]"
          />
        </label>
        <ViewToggle view={view} onChange={setView} label="Présentation des missions" />
      </div>

      {view === "table" && filtered.length > 0 && (
        <TableFrame minWidth={1040}>
          <thead>
            <tr className={THEAD_ROW}>
              <th scope="col" className="text-left font-semibold py-3 px-4">Mission</th>
              <th scope="col" className="text-left font-semibold py-3 px-3">Phase</th>
              <th scope="col" className="text-right font-semibold py-3 px-3">Budget</th>
              <th scope="col" className="text-center font-semibold py-3 px-3">Retenus</th>
              <th scope="col" className="text-left font-semibold py-3 px-3">Progression</th>
              <th scope="col" className="text-center font-semibold py-3 px-3">Candidatures</th>
              <th scope="col" className="text-center font-semibold py-3 px-3">Livrables</th>
              <th scope="col" className="text-center font-semibold py-3 px-3">Suivi</th>
              <th scope="col" className="text-right font-semibold py-3 px-4">Action</th>
            </tr>
          </thead>
          <tbody className={TBODY}>
            {filtered.map((r) => {
              const retenus = r.engagements.length;
              const engs = visibleEngagements(r, filter);
              const expanded = isExpanded(r.id);
              const pending = r.engagements.filter((e) => e.action).length;
              return (
                <Fragment key={r.id}>
                <tr className="align-middle">
                  <td className="py-3 px-4">
                    {/* Mission avec prestataires retenus → suivi par prestataire (2026-11-25). */}
                    <Link href={missionHref(r)} className="font-bold text-[#191224] hover:text-[#6D28D9] line-clamp-2 max-w-[260px]" style={{ textDecoration: "none" }}>
                      {r.titre}
                    </Link>
                    <div className="mt-0.5 text-[12px] text-[#6B6478] flex items-center gap-1.5">
                      {r.domaine && <span className="truncate max-w-[160px]">{r.domaine}</span>}
                      <span className="font-mono text-[10.5px] text-[#9A93A8]">#{r.id.slice(-6).toUpperCase()}</span>
                      {r.deadline && <span className="font-semibold text-[#B45309]">· {r.deadline}</span>}
                    </div>
                  </td>
                  <td className="py-3 px-3">
                    <Badge tone={PHASE_TONE[r.phase]}>{PHASE_LABEL[r.phase]}</Badge>

                  </td>
                  {/* Budget : le TOTAL alloué à tous les prestataires retenus (2026-11-25) ; sans
                      prestataire retenu, le budget de la mission. */}
                  <td
                    className="py-3 px-3 text-right font-bold text-[#047857] whitespace-nowrap"
                    title={r.engagements.length > 0 ? `Total des ${r.engagements.length} prestataire${r.engagements.length > 1 ? "s" : ""} retenu${r.engagements.length > 1 ? "s" : ""}` : undefined}
                  >
                    {(r.engagements.length > 0 ? totalAllocated(r) : r.budget).toLocaleString("fr-FR")} {r.currency === "XOF" ? "FCFA" : r.currency}
                  </td>
                  <td className="py-3 px-3 text-center whitespace-nowrap">
                    {r.isAnnonce ? (
                      <span className={retenus >= r.places ? "font-bold text-[#047857]" : "font-semibold text-[#191224]"}>
                        {retenus}/{r.places}
                      </span>
                    ) : (
                      <EmptyCell reason="Mission sans annonce" />
                    )}
                  </td>
                  <td className="py-3 px-3">
                    <div className="flex items-center gap-2 min-w-[110px]">
                      <div className="h-1.5 flex-1 rounded-full bg-[#EFEAF8] overflow-hidden" role="progressbar" aria-valuenow={r.progress} aria-valuemin={0} aria-valuemax={100} aria-label="Progression">
                        <div className="h-full rounded-full bg-[#4C1D95]" style={{ width: `${r.progress}%` }} />
                      </div>
                      <span className="text-[12px] font-semibold text-[#4A4258] w-9 text-right">{r.progress}%</span>
                    </div>
                  </td>
                  <td className="py-3 px-3 text-center">
                    {r.isAnnonce ? (
                      <span className="inline-flex items-center gap-1.5">
                        <IconCell href={`/missions/${r.id}/proposals`} label={`Candidatures reçues (${r.candidatures})`} icon={Users} />
                        <span className="text-[12px] font-semibold text-[#4A4258]">{r.candidatures}</span>
                      </span>
                    ) : (
                      <EmptyCell reason="Pas de candidatures sur cette mission" />
                    )}
                  </td>
                  <td className="py-3 px-3 text-center">
                    {r.deliverablesHref ? (
                      <IconCell href={r.deliverablesHref} label="Livrables" icon={FileCheck2} />
                    ) : (
                      <EmptyCell reason={retenus > 0 ? "Livrables propres à chaque prestataire — voir « Suivi par prestataire »" : "Livrables disponibles une fois les fonds sous séquestre"} />
                    )}
                  </td>
                  <td className="py-3 px-3 text-center">
                    <IconCell href={`/missions/${r.id}/publique`} label={`Suivi de la mission ${r.titre}`} icon={Activity} />
                  </td>
                  <td className="py-3 px-4 text-right">
                    <div className="flex flex-col items-end gap-1">
                      {r.action ? (
                        <Link
                          href={r.action.href}
                          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-[#FFF6E3] border border-[#FDE68A] text-[12.5px] font-bold text-[#B45309] hover:bg-[#FDECC8] whitespace-nowrap"
                          style={{ textDecoration: "none" }}
                        >
                          <AlertCircle className="w-3.5 h-3.5" aria-hidden /> {r.action.label}
                        </Link>
                      ) : retenus === 0 ? (
                        <span className="inline-flex items-center gap-1 text-[12px] text-[#6B6478] whitespace-nowrap">
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#047857]" aria-hidden /> Aucune action
                        </span>
                      ) : null}
                      {/* Menu déroulant du suivi par prestataire (2026-11-25) — colonne Action. */}
                      {retenus > 0 && <SuiviToggle count={retenus} expanded={expanded} pending={pending} onClick={() => toggle(r.id)} />}
                    </div>
                  </td>
                </tr>
                {/* Un prestataire retenu par ligne (2026-11-25) : chacun avance, termine ou
                    attend une action de son côté, indépendamment des autres. */}
                {expanded && engs.map((e) => (
                  <tr key={e.id} className="align-middle bg-[#FBFAFE]">
                    <td className="py-2.5 pl-9 pr-4">
                      <Link href={`/missions/${e.id}`} className="inline-flex items-center gap-1.5 font-semibold text-[13px] text-[#191224] hover:text-[#6D28D9]" style={{ textDecoration: "none" }}>
                        <span aria-hidden className="text-[#9A93A8]">↳</span> {e.providerName}
                      </Link>
                      <div className="text-[11px] font-mono text-[#9A93A8] pl-4">#{e.id.slice(-6).toUpperCase()}</div>
                    </td>
                    <td className="py-2.5 px-3">
                      <Badge tone={PHASE_TONE[e.phase]}>{PHASE_LABEL[e.phase]}</Badge>
                    </td>
                    <td className="py-2.5 px-3 text-right text-[12.5px] font-semibold text-[#4A4258] whitespace-nowrap">
                      {e.budget.toLocaleString("fr-FR")} {r.currency === "XOF" ? "FCFA" : r.currency}
                    </td>
                    <td className="py-2.5 px-3 text-center"><EmptyCell reason="Prestataire retenu" /></td>
                    <td className="py-2.5 px-3">
                      <div className="flex items-center gap-2 min-w-[110px]">
                        <div className="h-1.5 flex-1 rounded-full bg-[#EFEAF8] overflow-hidden" role="progressbar" aria-valuenow={e.progress} aria-valuemin={0} aria-valuemax={100} aria-label={`Progression de ${e.providerName}`}>
                          <div className={`h-full rounded-full ${e.phase === "terminee" ? "bg-[#047857]" : "bg-[#4C1D95]"}`} style={{ width: `${e.progress}%` }} />
                        </div>
                        <span className="text-[12px] font-semibold text-[#4A4258] w-9 text-right">{e.progress}%</span>
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-center"><EmptyCell reason="Candidatures gérées sur l'annonce" /></td>
                    <td className="py-2.5 px-3 text-center">
                      {e.deliverablesHref ? (
                        <IconCell href={e.deliverablesHref} label={`Livrables de ${e.providerName}`} icon={FileCheck2} />
                      ) : (
                        <EmptyCell reason="Livrables disponibles une fois les fonds sous séquestre" />
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-center">
                      <IconCell href={`/missions/${e.id}`} label={`Suivi de ${e.providerName}`} icon={Activity} />
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      {e.action ? (
                        <Link
                          href={e.action.href}
                          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-[#FFF6E3] border border-[#FDE68A] text-[12.5px] font-bold text-[#B45309] hover:bg-[#FDECC8] whitespace-nowrap"
                          style={{ textDecoration: "none" }}
                        >
                          <AlertCircle className="w-3.5 h-3.5" aria-hidden /> {e.action.label}
                        </Link>
                      ) : e.phase === "terminee" ? (
                        <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#047857] whitespace-nowrap">
                          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden /> Terminé
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[12px] text-[#6B6478] whitespace-nowrap">
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#047857]" aria-hidden /> Aucune action
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
                </Fragment>
              );
            })}
          </tbody>
        </TableFrame>
      )}

      {view === "cards" && (
      <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-3">
        {filtered.map((r) => {
          const retenus = r.engagements.length;
          const engs = visibleEngagements(r, filter);
          const expanded = isExpanded(r.id);
          const pending = r.engagements.filter((e) => e.action).length;
          return (
            <MissionCard
              key={r.id}
              href={missionHref(r)}
              title={r.titre}
              category={r.domaine}
              deadline={r.deadline || null}
              badges={
                <>
                  <Badge tone={PHASE_TONE[r.phase]}>{PHASE_LABEL[r.phase]}</Badge>
                  {r.isAnnonce && (
                    <Badge tone={retenus >= r.places ? "success" : "info"}>
                      {retenus}/{r.places} retenu{retenus > 1 ? "s" : ""}
                    </Badge>
                  )}
                  <span className="text-[10px] text-[#9A93A8] font-mono self-center">#{r.id.slice(-6).toUpperCase()}</span>
                </>
              }
              amount={`${(retenus > 0 ? totalAllocated(r) : r.budget).toLocaleString("fr-FR")} ${r.currency === "XOF" ? "FCFA" : r.currency}`}
              meta={`${r.candidatures} candidature${r.candidatures > 1 ? "s" : ""}`}
              progress={r.progress}
              footer={
                <div className="space-y-2">
                  {/* Un prestataire retenu par ligne (2026-11-25), géré à part des autres —
                      dans un menu déroulant. */}
                  {retenus > 0 && <SuiviToggle count={retenus} expanded={expanded} pending={pending} onClick={() => toggle(r.id)} />}
                  {expanded && engs.length > 0 && (
                    <ul className="divide-y divide-[#F1EEF7] rounded-xl border border-[#EFEAF8]" aria-label="Suivi des prestataires retenus">
                      {engs.map((e) => (
                        <li key={e.id} className="flex items-center gap-2 px-2.5 py-2">
                          <div className="min-w-0 flex-1">
                            <Link href={`/missions/${e.id}`} className="block truncate text-[12.5px] font-semibold text-[#191224] hover:text-[#6D28D9]" style={{ textDecoration: "none" }}>
                              {e.providerName}
                            </Link>
                            <div className="mt-0.5 flex items-center gap-1.5">
                              <Badge tone={PHASE_TONE[e.phase]}>{PHASE_LABEL[e.phase]}</Badge>
                              <span className="text-[11px] font-semibold text-[#4A4258]">{e.progress}%</span>
                            </div>
                          </div>
                          {e.action ? (
                            <Link href={e.action.href} className="shrink-0 rounded-full bg-[#FFF6E3] border border-[#FDE68A] px-2.5 py-1 text-[11.5px] font-bold text-[#B45309] hover:bg-[#FDECC8]" style={{ textDecoration: "none" }}>
                              {e.action.label}
                            </Link>
                          ) : e.deliverablesHref ? (
                            <Link href={e.deliverablesHref} className="shrink-0 text-[11.5px] font-semibold text-[#4C1D95] hover:underline" style={{ textDecoration: "none" }}>
                              Livrables →
                            </Link>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  )}
                  {r.action ? (
                    <Link
                      href={r.action.href}
                      className="flex items-center justify-between gap-2 rounded-xl bg-[#FFF6E3] px-3 py-2 text-[13px] font-bold text-[#B45309] hover:bg-[#FDECC8]"
                      style={{ textDecoration: "none" }}
                    >
                      <span className="flex items-center gap-1.5"><AlertCircle className="w-4 h-4" aria-hidden /> {r.action.label}</span>
                      <span aria-hidden>→</span>
                    </Link>
                  ) : retenus === 0 ? (
                    <p className="flex items-center gap-1.5 rounded-xl bg-[#F6F5FA] px-3 py-2 text-[13px] text-[#6B6478]">
                      <CheckCircle2 className="w-4 h-4 text-[#047857]" aria-hidden /> Aucune action requise
                    </p>
                  ) : null}
                </div>
              }
              secondary={r.isAnnonce ? { href: `/missions/${r.id}/proposals`, label: "Candidatures" } : null}
              deliverables={r.deliverablesHref ? { href: r.deliverablesHref, label: "Livrables" } : null}
            />
          );
        })}
      </div>
      )}

      {filtered.length === 0 && (
        <p className="p-5 rounded-2xl border border-[#E7E2F0] bg-white text-center text-[14px] text-[#6B6478]">
          {rows.length === 0 ? "Aucune mission publiée pour l'instant." : "Aucune mission dans ce filtre."}{" "}
          {(filter !== "Toutes" || search) && (
            <button type="button" className="font-bold underline text-[#191224]" onClick={() => { setFilter("Toutes"); setSearch(""); }}>
              Tout afficher
            </button>
          )}
        </p>
      )}
    </div>
  );
}
