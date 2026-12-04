"use client";

import { useEffect, useMemo, useState, type ComponentType } from "react";
import Link from "next/link";
import {
  Archive,
  CalendarDays,
  CircleCheck,
  CircleX,
  FileCheck2,
  FilePen,
  Flag,
  Hammer,
  Hourglass,
  Inbox,
  MessagesSquare,
  PackageCheck,
  RotateCcw,
  Scale,
  Send,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import { fetchDedupe } from "@/lib/fetch-dedupe";
import {
  finishedMissionHref,
  PROPOSAL_BADGE_STYLE,
  summarizeProposals,
  trackProposal,
  type ProposalBadge,
  type ProposalViewer,
  type TrackableProposal,
} from "@/lib/proposal-tracking";
import { personFullName } from "@/lib/person-name";
import { PayoutBlockersBanner } from "@/components/payout/PayoutBlockers";
import type { PayoutBlocker } from "@/lib/payout-blockers";
import { FilterChips } from "@/components/dashboard/proto-ui";

// État et suivi des candidatures, au TABLEAU DE BORD (2026-11-09).
//
// Refonte 2026-11-24 (maquette « Les candidatures en cours ») : filtres en pilules
// (Toutes / Action requise / Retenues) et une carte par candidature — icône d'étape, badge,
// titre de la mission, contrepartie et date, puis un encadré « Action requise » (à l'utilisateur
// d'agir, mis en avant) ou « Prochaine étape » (il attend l'autre partie).
// Mêmes données et mêmes badges que les rubriques « Mes candidatures » / « Propositions »
// (src/lib/proposal-tracking.ts).

type Item = TrackableProposal & {
  id: string;
  createdAt: string;
  mission: {
    id: string;
    titre: string;
    status: string;
    /** Travail validé à 100 % (src/lib/mission-completion.ts) : badge « Terminé ». */
    workValidated?: boolean;
    /** Raisons du versement non effectif (src/lib/payout-blockers.ts), candidatures retenues. */
    payoutBlockers?: PayoutBlocker[];
    client?: { firstname: string | null; lastname: string | null } | null;
  };
  provider?: { firstname: string | null; lastname: string | null } | null;
};

const SOURCE: Record<ProposalViewer, string> = {
  provider: "/api/dashboard/my-proposals",
  client: "/api/dashboard/client-proposals",
};

const MAX_CARDS = 4;

const BADGE_ICON: Record<ProposalBadge, ComponentType<{ className?: string }>> = {
  "Envoyée": Send,
  "Reçue": Inbox,
  "En négociation": MessagesSquare,
  "Révision demandée": RotateCcw,
  "Acceptée": CircleCheck,
  "Refusée": CircleX,
  "Contrat généré": FilePen,
  "Contrat signé": FileCheck2,
  "Fonds séquestrés": ShieldCheck,
  "Travail en cours": Hammer,
  "Livrable soumis": PackageCheck,
  "Paiement libéré": Wallet,
  "Médiation en cours": Scale,
  "Terminé": Flag,
  "Clôturée": Archive,
};

const FILTER_ALL = "Toutes";
const FILTER_ACTION = "Action requise";
const FILTER_RETAINED = "Retenues";
const FILTERS = [FILTER_ALL, FILTER_ACTION, FILTER_RETAINED];

export function ApplicationsTrackingCard({
  viewer,
  seeAllHref,
  cardHref,
}: {
  viewer: ProposalViewer;
  seeAllHref: string;
  /** Destination d'une carte ; par défaut, la page de la candidature sur la mission. */
  cardHref?: string;
}) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [failed, setFailed] = useState(false);
  // Total des retenues renvoyé par l'API client (archivées comprises) — voir le compteur.
  const [retainedCount, setRetainedCount] = useState<number | null>(null);
  const [filter, setFilter] = useState(FILTER_ALL);

  useEffect(() => {
    let cancelled = false;
    fetchDedupe(SOURCE[viewer])
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: { items?: Item[]; retainedCount?: number }) => {
        if (cancelled) return;
        setItems(d.items ?? []);
        setRetainedCount(typeof d.retainedCount === "number" ? d.retainedCount : null);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [viewer]);

  const summary = useMemo(() => summarizeProposals(items ?? [], viewer), [items, viewer]);

  // Les plus utiles d'abord : celles qui attendent une action de l'utilisateur, puis les
  // candidatures encore en cours, puis les closes — chacune par date (l'API trie déjà par
  // date décroissante, et le tri est stable).
  // Une raison de non-versement qui revient à l'utilisateur (2026-11-29, src/lib/payout-blockers.ts)
  // compte comme une action requise : tri, filtre et compteur l'incluent, comme la mise en avant.
  const tracked = useMemo(() => {
    const list = (items ?? []).map((i) => {
      const t = trackProposal(i, viewer);
      // Prestataire seulement : c'est lui qui encaisse (le client ne voit pas ces raisons).
      const payoutAction = viewer === "provider" && (i.mission.payoutBlockers ?? []).some((b) => b.yours && b.code !== "litige");
      return { item: i, t, needsAction: t.actionRequired || payoutAction };
    });
    const rank = ({ t, needsAction }: (typeof list)[number]) => (needsAction ? 0 : t.group === "close" ? 2 : 1);
    return list.sort((a, b) => rank(a) - rank(b));
  }, [items, viewer]);

  const filtered = useMemo(
    () =>
      tracked.filter(({ t, needsAction }) =>
        filter === FILTER_ACTION ? needsAction : filter === FILTER_RETAINED ? t.group === "retenue" : true,
      ),
    [tracked, filter],
  );
  const cards = filtered.slice(0, MAX_CARDS);

  const title = viewer === "provider" ? "Suivi de mes candidatures" : "Candidatures reçues";
  const actionCount = tracked.filter((x) => x.needsAction).length;
  // « Retenues » (2026-11-30) : côté client, le nombre de prestataires retenus reste acquis même
  // quand la mission est clôturée ou que le prestataire est archivé (retainedCount de l'API).
  const counts = { [FILTER_ALL]: summary.total, [FILTER_ACTION]: actionCount, [FILTER_RETAINED]: retainedCount ?? summary.retenue };

  return (
    <section aria-labelledby="applications-tracking-title" className="mb-6">
      <div className="flex flex-wrap items-end justify-between gap-3 mb-3">
        <div className="flex items-baseline gap-3 min-w-0">
          <h2 id="applications-tracking-title" className="font-display font-bold text-[20px] sm:text-[22px] text-[#191224] leading-tight">
            {title}
          </h2>
          <Link href={seeAllHref} className="shrink-0 text-[13px] font-bold text-[#4C1D95] hover:underline">
            Voir tout →
          </Link>
        </div>
        {items && items.length > 0 && (
          <FilterChips options={FILTERS} value={filter} onChange={setFilter} counts={counts} />
        )}
      </div>

      {failed ? (
        <div role="alert" className="rounded-3xl border border-[#E7E2F0] bg-white px-5 py-8 text-center text-[13px] text-[#6B6478]">
          Le suivi des candidatures n&apos;a pas pu être chargé.
        </div>
      ) : !items ? (
        <div className="rounded-3xl border border-[#E7E2F0] bg-white px-5 py-8 text-center text-[13px] text-[#9A93A8]">Chargement…</div>
      ) : items.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-[#D4CCE3] bg-white px-5 py-8 text-center text-[13px] text-[#6B6478]">
          {viewer === "provider"
            ? "Vous n'avez encore envoyé aucune candidature."
            : "Aucune candidature reçue pour le moment."}
        </div>
      ) : (
        <>
          {actionCount > 0 && (
            <p role="status" className="sr-only">
              {actionCount === 1 ? "1 candidature attend votre action." : `${actionCount} candidatures attendent votre action.`}
            </p>
          )}

          {cards.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-[#D4CCE3] bg-white px-5 py-8 text-center text-[13px] text-[#6B6478]">
              Aucune candidature dans ce filtre.
            </div>
          ) : (
            <ul className="grid sm:grid-cols-2 gap-3 sm:gap-4">
              {cards.map(({ item: i, t, needsAction }) => {
                const Icon = BADGE_ICON[t.badge];
                const counterpart =
                  viewer === "provider"
                    ? personFullName(i.mission.client) || "Client"
                    : personFullName(i.provider) || "Prestataire";
                // Versement non effectif (2026-11-29) : le litige a déjà son badge ; une raison qui
                // revient à l'utilisateur (compte de versement, validation…) met la carte en avant.
                const blockers = viewer === "provider" ? (i.mission.payoutBlockers ?? []).filter((b) => b.code !== "litige") : [];
                const urgent = needsAction;
                const closed = t.group === "close";
                return (
                  <li key={i.id} className="min-w-0">
                    <Link
                      href={finishedMissionHref(i, viewer) ?? cardHref ?? `/missions/${i.mission.id}/proposals`}
                      className={`group flex h-full flex-col rounded-3xl bg-white p-5 transition hover:shadow-[0_8px_24px_rgba(25,18,36,0.08)] ${
                        urgent ? "border-[1.5px] border-[#C2410C]/70" : "border border-[#E7E2F0] hover:border-[#4C1D95]/40"
                      } ${closed ? "opacity-75" : ""}`}
                      style={{ textDecoration: "none", color: "inherit" }}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <span
                          aria-hidden
                          className={`grid h-11 w-11 shrink-0 place-items-center rounded-full ${
                            urgent ? "bg-[#FFF1EA] text-[#C2410C]" : closed ? "bg-[#EFEAF8] text-[#6B6478]" : "bg-[#F0EAFF] text-[#4C1D95]"
                          }`}
                        >
                          <Icon className="h-5 w-5" />
                        </span>
                        <span className={`shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-bold ${PROPOSAL_BADGE_STYLE[t.badge]}`}>
                          {t.badge}
                        </span>
                      </div>

                      <h3 className="mt-4 font-display font-bold text-[18px] sm:text-[20px] leading-snug text-[#191224] line-clamp-2 group-hover:text-[#4C1D95]">
                        {i.mission.titre}
                      </h3>
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-[#6B6478]">
                        <span className="min-w-0 truncate">
                          {viewer === "provider" ? "Par " : "De "}
                          <span className="font-semibold text-[#191224]">{counterpart}</span>
                        </span>
                        <span aria-hidden>·</span>
                        <span className="inline-flex items-center gap-1">
                          <CalendarDays className="h-3.5 w-3.5" aria-hidden />
                          {new Date(i.createdAt).toLocaleDateString("fr-FR", { day: "numeric", month: "short" })}
                        </span>
                      </div>

                      <div
                        className="mt-auto pt-5"
                      >
                        <div
                          className={`flex items-start gap-3 rounded-2xl border p-3.5 ${
                            urgent ? "border-[#F5B8A0] bg-[#FFF1EA]" : "border-[#E7E2F0] bg-[#F7F5FB]"
                          }`}
                        >
                          <span
                            aria-hidden
                            className={`grid h-9 w-9 shrink-0 place-items-center rounded-full ${
                              urgent ? "bg-[#C2410C] text-white" : "bg-[#E7F7EF] text-[#047857]"
                            }`}
                          >
                            {urgent ? <Icon className="h-4 w-4" /> : closed ? <CircleX className="h-4 w-4" /> : <Hourglass className="h-4 w-4" />}
                          </span>
                          <div className="min-w-0">
                            <div className={`text-[10.5px] font-bold uppercase tracking-widest ${urgent ? "text-[#C2410C]" : "text-[#9A93A8]"}`}>
                              {urgent ? "Action requise" : closed ? "Statut" : "Prochaine étape"}
                            </div>
                            <div className="mt-0.5 text-[14.5px] font-bold text-[#191224]">{t.action}</div>
                            <p className="mt-0.5 text-[12.5px] text-[#6B6478]">{t.next}</p>
                          </div>
                        </div>
                        {blockers.length > 0 && <PayoutBlockersBanner blockers={blockers} className="mt-2" />}
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}

          {filtered.length > MAX_CARDS && (
            <div className="mt-3 text-[12.5px] text-[#6B6478]">
              {filtered.length - MAX_CARDS} autre{filtered.length - MAX_CARDS > 1 ? "s" : ""} —{" "}
              <Link href={seeAllHref} className="font-bold text-[#4C1D95] hover:underline">
                voir toutes les candidatures
              </Link>
            </div>
          )}
        </>
      )}
    </section>
  );
}
