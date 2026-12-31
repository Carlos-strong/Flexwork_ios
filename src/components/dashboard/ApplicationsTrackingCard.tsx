"use client";

import { useEffect, useMemo, useState, type ComponentType } from "react";
import Link from "next/link";
import {
  Archive,
  CalendarDays,
  CircleCheck,
  CircleX,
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
  ShieldAlert,
  ShieldCheck,
  Star,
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
import { trackPendingApplication, type PendingApplicationsState } from "@/lib/pending-application-tracking";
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
//
// Côté prestataire, les candidatures PAS ENCORE ENVOYÉES (retenues faute de KYC vérifié, ou
// envoi automatique refusé — GET /api/proposal-drafts) font partie du suivi (2026-12-10) : elles
// avaient jusqu'ici leur propre carte en haut du tableau de bord. Même règle que le tableau
// « Mes candidatures » (src/lib/pending-application-tracking.ts).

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
  "En réserve": Star,
  "Acceptée": CircleCheck,
  "Refusée": CircleX,
  "Contrat généré": FilePen,
  "En attente de financement": Wallet,
  "Fonds séquestrés": ShieldCheck,
  "Travail en cours": Hammer,
  "Livrable soumis": PackageCheck,
  "Paiement libéré": Wallet,
  "Médiation en cours": Scale,
  "Terminé": Flag,
  "Clôturée": Archive,
};

const PENDING_BADGE_STYLE = {
  "En attente d'envoi": "bg-[#FFF6E3] text-[#92400E] border-[#FCD34D]",
  "Mission fermée": "bg-[#F3F4F6] text-[#4B5563] border-[#E5E7EB]",
} as const;

const FILTER_ALL = "Toutes";
const FILTER_ACTION = "Action requise";
const FILTER_RETAINED = "Retenues";
const FILTERS = [FILTER_ALL, FILTER_ACTION, FILTER_RETAINED];

/** Une carte du suivi : candidature envoyée, ou en attente d'envoi. */
type Entry = {
  key: string;
  titre: string;
  counterpart: string;
  date: string;
  badge: string;
  badgeClass: string;
  Icon: ComponentType<{ className?: string }>;
  action: string;
  next: string;
  needsAction: boolean;
  closed: boolean;
  retained: boolean;
  href: string;
  blockers: PayoutBlocker[];
};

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
  // Candidatures pas encore envoyées (prestataire seulement) ; null = pas encore chargées.
  const [pending, setPending] = useState<PendingApplicationsState | null>(viewer === "provider" ? null : { kycVerified: true, kycStatus: null, items: [] });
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
    if (viewer === "provider") {
      fetch("/api/proposal-drafts")
        .then((r) => (r.ok ? r.json() : null))
        .then((d: PendingApplicationsState | null) => {
          if (!cancelled) setPending(d ?? { kycVerified: false, kycStatus: null, items: [] });
        })
        .catch(() => {
          if (!cancelled) setPending({ kycVerified: false, kycStatus: null, items: [] });
        });
    }
    return () => {
      cancelled = true;
    };
  }, [viewer]);

  const summary = useMemo(() => summarizeProposals(items ?? [], viewer), [items, viewer]);

  // Les plus utiles d'abord : celles qui attendent une action de l'utilisateur, puis les
  // candidatures encore en cours (en attente d'envoi comprises), puis les closes — chacune par
  // date (les API trient déjà par date décroissante, et le tri est stable).
  // Une raison de non-versement qui revient à l'utilisateur (2026-11-29, src/lib/payout-blockers.ts)
  // compte comme une action requise : tri, filtre et compteur l'incluent, comme la mise en avant.
  const entries = useMemo(() => {
    const list: Entry[] = [];
    for (const d of pending?.items ?? []) {
      const t = trackPendingApplication(d, pending!);
      list.push({
        key: `d-${d.id}`,
        titre: d.mission.titre,
        counterpart: personFullName(d.mission.client) || "Client",
        date: d.updatedAt,
        badge: t.status,
        badgeClass: PENDING_BADGE_STYLE[t.status],
        Icon: t.actionRequired ? ShieldAlert : t.open ? Hourglass : CircleX,
        action: t.action,
        next: t.next,
        needsAction: t.actionRequired,
        closed: !t.open,
        retained: false,
        // Gérée (envoyer, modifier, supprimer) dans la rubrique « Mes candidatures ».
        href: seeAllHref,
        blockers: [],
      });
    }
    for (const i of items ?? []) {
      const t = trackProposal(i, viewer);
      // Prestataire seulement : c'est lui qui encaisse (le client ne voit pas ces raisons).
      const blockers = viewer === "provider" ? (i.mission.payoutBlockers ?? []).filter((b) => b.code !== "litige") : [];
      const payoutAction = viewer === "provider" && (i.mission.payoutBlockers ?? []).some((b) => b.yours && b.code !== "litige");
      list.push({
        key: `p-${i.id}`,
        titre: i.mission.titre,
        counterpart: viewer === "provider" ? personFullName(i.mission.client) || "Client" : personFullName(i.provider) || "Prestataire",
        date: i.createdAt,
        badge: t.badge,
        badgeClass: PROPOSAL_BADGE_STYLE[t.badge],
        Icon: BADGE_ICON[t.badge],
        action: t.action,
        next: t.next,
        needsAction: t.actionRequired || payoutAction,
        closed: t.group === "close",
        retained: t.group === "retenue",
        href: finishedMissionHref(i, viewer) ?? cardHref ?? `/missions/${i.mission.id}/proposals`,
        blockers,
      });
    }
    const rank = (e: Entry) => (e.needsAction ? 0 : e.closed ? 2 : 1);
    return list.sort((a, b) => rank(a) - rank(b));
  }, [items, pending, viewer, cardHref, seeAllHref]);

  const filtered = useMemo(
    () => entries.filter((e) => (filter === FILTER_ACTION ? e.needsAction : filter === FILTER_RETAINED ? e.retained : true)),
    [entries, filter],
  );
  const cards = filtered.slice(0, MAX_CARDS);

  const title = viewer === "provider" ? "Suivi de mes candidatures" : "Candidatures reçues";
  const actionCount = entries.filter((e) => e.needsAction).length;
  // « Retenues » (2026-11-30) : côté client, le nombre de prestataires retenus reste acquis même
  // quand la mission est clôturée ou que le prestataire est archivé (retainedCount de l'API).
  const counts = { [FILTER_ALL]: entries.length, [FILTER_ACTION]: actionCount, [FILTER_RETAINED]: retainedCount ?? summary.retenue };
  const loaded = items !== null && pending !== null;

  return (
    <section aria-labelledby="applications-tracking-title" className="mb-6">
      <div className="flex flex-wrap items-end justify-between gap-3 mb-3">
        <div className="flex items-baseline gap-3 min-w-0">
          <h2 id="applications-tracking-title" className="font-display font-bold text-[20px] sm:text-[22px] text-[#191224] leading-tight">
            {title}
          </h2>
          <Link href={seeAllHref} className="shrink-0 text-[14px] font-bold text-[#4C1D95] hover:underline">
            Voir tout →
          </Link>
        </div>
        {loaded && entries.length > 0 && (
          <FilterChips options={FILTERS} value={filter} onChange={setFilter} counts={counts} />
        )}
      </div>

      {failed ? (
        <div role="alert" className="rounded-3xl border border-[#E7E2F0] bg-white px-5 py-8 text-center text-[14px] text-[#6B6478]">
          Le suivi des candidatures n&apos;a pas pu être chargé.
        </div>
      ) : !loaded ? (
        <div className="rounded-3xl border border-[#E7E2F0] bg-white px-5 py-8 text-center text-[14px] text-[#9A93A8]">Chargement…</div>
      ) : entries.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-[#D4CCE3] bg-white px-5 py-8 text-center text-[14px] text-[#6B6478]">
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
            <div className="rounded-3xl border border-dashed border-[#D4CCE3] bg-white px-5 py-8 text-center text-[14px] text-[#6B6478]">
              Aucune candidature dans ce filtre.
            </div>
          ) : (
            <ul className="grid sm:grid-cols-2 gap-3 sm:gap-4">
              {cards.map((e) => {
                const { Icon } = e;
                const urgent = e.needsAction;
                const closed = e.closed;
                return (
                  <li key={e.key} className="min-w-0">
                    <Link
                      href={e.href}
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
                        <span className={`shrink-0 rounded-full border px-2.5 py-1 text-[12px] font-bold ${e.badgeClass}`}>{e.badge}</span>
                      </div>

                      <h3 className="mt-4 font-display font-bold text-[18px] sm:text-[20px] leading-snug text-[#191224] line-clamp-2 group-hover:text-[#4C1D95]">
                        {e.titre}
                      </h3>
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[14px] text-[#6B6478]">
                        <span className="min-w-0 truncate">
                          {viewer === "provider" ? "Par " : "De "}
                          <span className="font-semibold text-[#191224]">{e.counterpart}</span>
                        </span>
                        <span aria-hidden>·</span>
                        <span className="inline-flex items-center gap-1">
                          <CalendarDays className="h-3.5 w-3.5" aria-hidden />
                          {new Date(e.date).toLocaleDateString("fr-FR", { day: "numeric", month: "short" })}
                        </span>
                      </div>

                      <div className="mt-auto pt-5">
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
                            <div className={`text-[12px] font-bold uppercase tracking-widest ${urgent ? "text-[#C2410C]" : "text-[#9A93A8]"}`}>
                              {urgent ? "Action requise" : closed ? "Statut" : "Prochaine étape"}
                            </div>
                            <div className="mt-0.5 text-[14.5px] font-bold text-[#191224]">{e.action}</div>
                            <p className="mt-0.5 text-[14px] text-[#6B6478]">{e.next}</p>
                          </div>
                        </div>
                        {e.blockers.length > 0 && <PayoutBlockersBanner blockers={e.blockers} className="mt-2" />}
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}

          {filtered.length > MAX_CARDS && (
            <div className="mt-3 text-[14px] text-[#6B6478]">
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
