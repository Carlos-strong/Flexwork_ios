"use client";

// ---------------------------------------------------------------------------
// Section « Propositions » du dashboard CLIENT (/client/propositions) — applique le modèle
// d'affichage de la section prestataire CandidaturesSection.tsx (mes candidatures) : même
// architecture de vue (recherche, tuiles de stats, filtres + bascule grille/liste, cartes),
// transposée aux propositions REÇUES par le client sur ses missions. Alimentée par
// /api/dashboard/client-proposals (miroir client de /api/dashboard/my-proposals).
//
// Écart UI assumé (règle R03) : duplique volontairement la structure de CandidaturesSection
// — les deux vues restent proches mais les sémantiques/actions diffèrent (côté client :
// « Reçue » au lieu d'« Envoyée », action « Voir » → /missions/[id]/proposals, message →
// messagerie client). Une factorisation en composant générique serait possible si une 3ᵉ vue
// de ce type apparaissait.
// ---------------------------------------------------------------------------

import { useEffect, useMemo, useState } from "react";
import { fetchDedupe } from "@/lib/fetch-dedupe";
import Link from "next/link";
import { Archive, Eye, FileText, Search, MessageCircle } from "lucide-react";
import { IconCell, TableFrame, TABLE_BTN, TABLE_BTN_PRIMARY, TBODY, THEAD_ROW, useListView, ViewToggle } from "@/components/dashboard/table-view";
import { Avatar } from "@/components/avatar";
import { PROPOSAL_BADGE_STYLE, proposalBadge, proposalBaseStatus, type ProposalBadge } from "@/lib/proposal-tracking";
import { timeAgo } from "@/lib/time-ago";
import { countryFlag } from "@/lib/country-flag";
import { formatProposalAmount } from "@/lib/budget-format";
import { personFullName } from "@/lib/person-name";

type Proposal = {
  id: string;
  montant: number;
  status: string;
  createdAt: string;
  // Champs de négociation/révision (2026-09-09) — exposés par /api/dashboard/client-proposals
  // (MissionProposal complet) : roundActuel (≥ 1 = déjà révisé) et revisionRequestedAt
  // (non nul = le client attend la nouvelle version du devis/de la proposition).
  roundActuel?: number;
  revisionRequestedAt?: string | null;
  /** Prestataire retenu sur une mission clôturée : le client peut l'archiver (2026-11-30). */
  archivable?: boolean;
  provider?: {
    id: string;
    firstname: string | null;
    lastname: string | null;
    country: string | null;
    avatarPath: string | null;
  } | null;
  mission: {
    id: string;
    titre: string;
    domaine?: string | null;
    budget: number;
    currency: string;
    budgetType: string | null;
    status: string;
    /** Travail validé à 100 % (src/lib/mission-completion.ts) : badge « Terminé ». */
    workValidated?: boolean;
  };
};

// Badge affiché sur la carte : pour une proposition RETENUE, il suit l'avancement RÉEL de la
// mission (MissionStatus) au lieu de rester figé sur « Acceptée » — même synchronisation que
// CandidaturesSection.
type CardStatus = ProposalBadge;

type Card = {
  id: string;
  titre: string;
  category: string;
  budget: string;
  baseStatus: CardStatus;
  status: CardStatus;
  // Round de négociation en cours (0 = première soumission) — affiché sur la carte.
  round: number;
  provider: string;
  providerId: string | null;
  providerAvatarPath: string | null;
  flag: string;
  time: string;
  href: string;
  missionId: string;
  archivable: boolean;
};

type Stats = { total: number; enNegociation: number; acceptees: number; refusees: number };

// Badge, statut de base et couleurs : règle commune à toutes les vues d'une candidature
// (src/lib/proposal-tracking.ts).


/** `favorites` : rubrique « Favoris » (2026-12-31) — mêmes lignes, sans indicateurs ni filtres de statut. */
export default function PropositionsSection({ favorites = false }: { favorites?: boolean } = {}) {
  const [proposals, setProposals] = useState<Proposal[] | null>(null);
  const [search, setSearch] = useState("");
  const [activeFilter, setActiveFilter] = useState("Toutes");
  // Tableau par défaut (2026-11-25), comme les candidatures de /missions/[id]/proposals.
  const [view, setView] = useListView("fw:client-propositions-view");
  const [archiving, setArchiving] = useState<string | null>(null);
  const [archiveError, setArchiveError] = useState<string | null>(null);

  // Archivage manuel (2026-11-30) : le prestataire d'une mission clôturée quitte la liste au
  // choix du client — la mission reste consultable dans les Archives.
  async function archive(c: Card) {
    if (archiving) return;
    if (!window.confirm(`Archiver ${c.provider} pour la mission « ${c.titre} » ? Il quittera cette liste ; la mission reste consultable dans les Archives.`)) return;
    setArchiving(c.id);
    setArchiveError(null);
    try {
      const r = await fetch(`/api/dashboard/client-proposals/${c.id}/archive`, { method: "POST" });
      if (!r.ok) {
        const d = await r.json().catch(() => null);
        setArchiveError(d?.message ?? "L'archivage a échoué. Réessaie dans un instant.");
        return;
      }
      setProposals((prev) => (prev ?? []).filter((p) => p.id !== c.id));
    } catch {
      setArchiveError("L'archivage a échoué. Réessaie dans un instant.");
    } finally {
      setArchiving(null);
    }
  }

  useEffect(() => {
    fetchDedupe(`/api/dashboard/client-proposals${favorites ? "?favoris=1" : ""}`)
      .then((r) => (r.ok ? r.json() : { items: [] }))
      .then((d) => setProposals(d.items ?? []))
      .catch(() => setProposals([]));
  }, [favorites]);

  const cards: Card[] = useMemo(
    () =>
      (proposals ?? []).map((p) => {
        const providerName = p.provider
          ? personFullName(p.provider) || "Prestataire"
          : "Prestataire";
        return {
          id: p.id,
          titre: p.mission.titre,
          category: p.mission.domaine ?? "Mission",
          budget: formatProposalAmount(p),
          baseStatus: proposalBaseStatus(p, "client"),
          status: proposalBadge(p, "client"),
          round: p.roundActuel ?? 0,
          provider: providerName,
          providerId: p.provider?.id ?? null,
          providerAvatarPath: p.provider?.avatarPath ?? null,
          flag: countryFlag(p.provider?.country),
          time: timeAgo(p.createdAt),
          href: `/missions/${p.mission.id}/proposals${favorites ? "?filtre=favoris" : ""}`,
          missionId: p.mission.id,
          archivable: p.archivable === true,
        };
      }),
    [proposals, favorites]
  );

  const stats: Stats = useMemo(
    () => ({
      total: cards.length,
      enNegociation: cards.filter((c) => c.baseStatus === "En négociation" || c.baseStatus === "Reçue").length,
      acceptees: cards.filter((c) => c.baseStatus === "Acceptée").length,
      refusees: cards.filter((c) => c.baseStatus === "Refusée").length,
    }),
    [cards]
  );

  const FILTERS = [
    { id: "Toutes", count: cards.length },
    { id: "Reçue", count: cards.filter((c) => c.baseStatus === "Reçue").length },
    { id: "En négociation", count: cards.filter((c) => c.baseStatus === "En négociation").length },
    { id: "Acceptée", count: stats.acceptees },
    { id: "Refusée", count: stats.refusees },
  ];

  const filtered = cards.filter((c) => {
    const q = search.toLowerCase();
    const okSearch = c.titre.toLowerCase().includes(q) || c.category.toLowerCase().includes(q) || c.provider.toLowerCase().includes(q);
    const okFilter = activeFilter === "Toutes" || c.baseStatus === activeFilter;
    return okSearch && okFilter;
  });

  const statCards = [
    { label: "Total", value: stats.total, sub: "propositions reçues", color: "border-gray-800", text: "" },
    { label: "À traiter", value: stats.enNegociation, sub: "nouvelles ou en négociation", color: "border-[#6D28D9]", text: "text-[#6D28D9]" },
    { label: "Acceptées", value: stats.acceptees, sub: "→ contrat sécurisé", color: "border-[#4C1D95]", text: "text-[#4C1D95]" },
    { label: "Refusées", value: stats.refusees, sub: "ou annulées", color: "border-[#EF4444]", text: "text-[#EF4444]" },
  ];

  return (
    <div className="page-width space-y-6">
      {/* Titre */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-extrabold leading-none tracking-tight text-[#191224]">{favorites ? "Favoris" : "Propositions reçues"}</h1>
          <p className="text-[14px] text-gray-500 mt-2">{favorites ? "Les candidats que tu peux encore choisir si une place se libère, jusqu'au démarrage de la mission." : "Suis les offres reçues sur tes missions et fais avancer la négociation."}</p>
        </div>
        <Link
          href="/missions/new"
          className="bg-gradient-to-r from-[#6D28D9] to-[#FF3E6C] text-white rounded-full px-5 py-[10px] text-[14px] font-bold shadow-[0_4px_14px_rgba(109,40,217,0.3)] hover:shadow-[0_6px_20px_rgba(109,40,217,0.4)] hover:translate-y-[-1px] transition-all flex items-center justify-center gap-2 shrink-0"
          style={{ textDecoration: "none" }}
        >
          + Publier une mission
        </Link>
      </div>

      {/* Recherche */}
      <div id="propositions-liste" className="scroll-mt-20 flex items-center bg-[#F6F5FA] rounded-full px-4 py-2.5 w-full text-[14px] border border-transparent focus-within:border-violet-200 focus-within:bg-white transition">
        <Search className="w-4 h-4 text-gray-400 mr-2" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Rechercher mission, domaine, prestataire..."
          className="bg-transparent outline-none w-full placeholder:text-gray-400 text-[#191224]"
        />
      </div>

      {/* Stat cards */}
      {!favorites && <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {statCards.map((s) => (
          <div key={s.label} className={`bg-white rounded-[16px] p-4 border-l-4 ${s.color} shadow-[0_1px_3px_rgba(0,0,0,0.05)]`}>
            <div className="text-[12px] font-bold tracking-widest text-gray-400 uppercase">{s.label}</div>
            <div className="text-[24px] font-extrabold mt-1 text-[#191224]">{s.value}</div>
            <div className={`text-[12px] mt-1 ${s.text || "text-gray-400"}`}>{s.sub}</div>
          </div>
        ))}
      </div>}

      {/* Filtres + vue */}
      <div className="flex flex-col sm:flex-row gap-3 justify-between">
        {!favorites && <div className="bg-white rounded-[16px] p-2 flex gap-2 overflow-x-auto border border-gray-100 shadow-sm">
          {FILTERS.map((f) => {
            const active = activeFilter === f.id;
            return (
              <button
                key={f.id}
                onClick={() => setActiveFilter(f.id)}
                className={`whitespace-nowrap rounded-full px-4 py-[7px] text-[13px] font-bold transition ${active ? "bg-[#191224] text-white shadow" : "bg-[#F6F5FA] text-gray-600 hover:bg-gray-100"}`}
              >
                {f.id} <span className={`ml-1 ${active ? "text-white/70" : "text-gray-400"}`}>{f.count}</span>
              </button>
            );
          })}
        </div>}
        <div className="self-start sm:self-auto">
          <ViewToggle view={view} onChange={setView} label="Présentation des propositions" />
        </div>
      </div>

      {archiveError && (
        <div role="alert" className="rounded-[14px] border border-red-200 bg-red-50 px-4 py-3 text-[14px] text-red-700">{archiveError}</div>
      )}

      {/* Cartes */}
      {proposals === null ? (
        <div className="bg-white rounded-[20px] p-10 text-center text-[14px] text-gray-400">Chargement…</div>
      ) : cards.length === 0 ? (
        <div className="bg-white rounded-[20px] border border-gray-100 p-12 text-center">
          <div className="text-4xl mb-3">📨</div>
          <p className="text-[14px] text-zinc-500 font-medium">{favorites ? "Aucun favori pour l'instant. Les candidats non retenus s'ajoutent ici dès que toutes les places sont pourvues." : "Aucune proposition reçue pour l'instant."}</p>
          <Link href="/missions/new" className="mt-4 inline-flex h-9 px-5 rounded-full bg-[#6D28D9] text-white text-[13px] font-semibold items-center" style={{ textDecoration: "none" }}>
            + Publier une mission
          </Link>
        </div>
      ) : (
        <>
          {view === "table" && filtered.length > 0 && (
            <TableFrame minWidth={920}>
              <thead>
                <tr className={THEAD_ROW}>
                  <th scope="col" className="text-left font-semibold py-3 px-4">Prestataire</th>
                  <th scope="col" className="text-left font-semibold py-3 px-3">Mission</th>
                  <th scope="col" className="text-left font-semibold py-3 px-3">Statut</th>
                  <th scope="col" className="text-right font-semibold py-3 px-3">Montant</th>
                  <th scope="col" className="text-right font-semibold py-3 px-3">Reçue</th>
                  <th scope="col" className="text-center font-semibold py-3 px-3">Profil</th>
                  <th scope="col" className="text-center font-semibold py-3 px-3">Messages</th>
                  <th scope="col" className="text-right font-semibold py-3 px-4">Actions</th>
                </tr>
              </thead>
              <tbody className={TBODY}>
                {filtered.map((c) => (
                  <tr key={c.id} className="align-middle">
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-3 min-w-0">
                        <Avatar
                          src={c.providerAvatarPath ? `/api/users/${c.providerId}/avatar` : null}
                          initials={c.provider.charAt(0)}
                          size={36}
                          gradient="from-[#8B5CF6] to-[#6D28D9]"
                        />
                        <span className="font-bold text-[#191224] truncate max-w-[180px]">
                          {c.provider} <span aria-hidden>{c.flag}</span>
                        </span>
                      </div>
                    </td>
                    <td className="py-3 px-3">
                      <div className="font-semibold text-[#191224] line-clamp-2 max-w-[240px]">{c.titre}</div>
                      <div className="mt-0.5 text-[13px] text-[#6B6478] flex items-center gap-1.5">
                        <span className="truncate max-w-[150px]">{c.category}</span>
                        <span className="font-mono text-[12px] text-[#9A93A8]">#{c.id.slice(-6).toUpperCase()}</span>
                      </div>
                    </td>
                    <td className="py-3 px-3">
                      <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[12px] font-bold border whitespace-nowrap ${PROPOSAL_BADGE_STYLE[c.status]}`}>{c.status}</span>
                      {c.round > 1 && <span className="block mt-1 text-[13px] text-[#6B6478]">Round {c.round}</span>}
                    </td>
                    <td className="py-3 px-3 text-right font-bold text-[#047857] whitespace-nowrap">{c.budget}</td>
                    <td className="py-3 px-3 text-right text-[14px] text-[#6B6478] whitespace-nowrap">{c.time}</td>
                    <td className="py-3 px-3 text-center">
                      {c.providerId ? (
                        <IconCell href={`/profil/${c.providerId}?missionId=${c.missionId}`} label={`Voir le profil de ${c.provider}`} icon={Eye} />
                      ) : (
                        <span className="text-[#C9C2D6]">—</span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-center">
                      {/* Messagerie client unifiée (deep-link ?missionId=). */}
                      <IconCell href={`/client/messages?missionId=${c.missionId}`} label={`Messages de la mission ${c.titre}`} icon={MessageCircle} />
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center justify-end gap-2">
                        <Link href={c.href} className={TABLE_BTN_PRIMARY} style={{ textDecoration: "none" }}>
                          Voir
                        </Link>
                        {c.archivable && (
                          <button type="button" onClick={() => archive(c)} disabled={archiving === c.id} className={TABLE_BTN} aria-label={`Archiver ${c.provider}`}>
                            <Archive className="w-3.5 h-3.5" aria-hidden />
                            {archiving === c.id ? "Archivage…" : "Archiver"}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </TableFrame>
          )}

          {view === "cards" && (
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filtered.map((c) => (
              <div
                key={c.id}
                className="group bg-white rounded-[20px] p-5 border border-gray-100 hover:shadow-lg hover:border-violet-100 transition-all"
              >
                <div>
                  <div className="flex justify-between items-start gap-3">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`rounded-full px-3 py-1 text-[12px] font-bold border ${PROPOSAL_BADGE_STYLE[c.status]}`}>{c.status}</span>
                      <span className="text-[11px] text-gray-400 font-mono">#{c.id.slice(-6).toUpperCase()}</span>
                      {c.round > 1 && (
                        <span className="rounded-full px-2 py-0.5 text-[11px] font-bold bg-[#EFEAF8] text-[#6B6478] border border-[#E7E2F0]">Round {c.round}</span>
                      )}
                    </div>
                    <span className="text-[11px] text-gray-400 font-medium whitespace-nowrap">{c.time}</span>
                  </div>
                  <h3 className="font-bold text-[14px] mt-3 leading-snug group-hover:text-[#6D28D9] transition-colors line-clamp-2">{c.titre}</h3>
                  <div className="text-[13px] text-gray-500 mt-1 flex items-center gap-2">
                    <span>{c.category}</span>
                    <span className="w-1 h-1 bg-gray-300 rounded-full" />
                    <span className="font-bold text-[#191224]">{c.budget}</span>
                  </div>
                  <div className="flex items-center gap-2 mt-4">
                    <Avatar
                      src={c.providerAvatarPath ? `/api/users/${c.providerId}/avatar` : null}
                      initials={c.provider.charAt(0)}
                      size={28}
                      gradient="from-[#8B5CF6] to-[#6D28D9]"
                    />
                    <div className="text-[13px]">
                      <span className="font-semibold text-[#191224]">{c.provider}</span> <span>{c.flag}</span>
                    </div>
                  </div>
                </div>
                <div className="flex gap-2 mt-4">
                  <Link href={c.href} className="flex-1 bg-[#191224] hover:bg-black text-white rounded-full py-2 text-[13px] font-bold transition text-center" style={{ textDecoration: "none" }}>
                    Voir
                  </Link>
                  {/* Messagerie client unifiée (deep-link ?missionId=). */}
                  <Link href={`/client/messages?missionId=${c.missionId}`} className="bg-[#F6F5FA] hover:bg-gray-100 rounded-full px-3 py-2 flex items-center justify-center" style={{ textDecoration: "none" }}>
                    <MessageCircle className="w-4 h-4 text-zinc-500" />
                  </Link>
                  {c.archivable && (
                    <button
                      type="button"
                      onClick={() => archive(c)}
                      disabled={archiving === c.id}
                      aria-label={`Archiver ${c.provider}`}
                      title="Archiver"
                      className="bg-[#F6F5FA] hover:bg-gray-100 disabled:opacity-50 rounded-full px-3 py-2 flex items-center justify-center"
                    >
                      <Archive className="w-4 h-4 text-zinc-500" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
          )}

          {filtered.length === 0 && (
            <div className="bg-white rounded-[20px] p-12 text-center border border-dashed border-gray-200">
              <div className="text-[24px] mb-2">🔍</div>
              <div className="font-bold text-[14px] text-[#191224]">Aucune proposition trouvée</div>
              <div className="text-[13px] text-gray-500 mt-1">Essaie un autre filtre ou mot-clé.</div>
            </div>
          )}
        </>
      )}

      <div className="flex items-center gap-2 text-[13px] text-gray-400">
        <FileText className="w-4 h-4" /> Une proposition acceptée lance automatiquement le contrat sécurisé.
      </div>
    </div>
  );
}
