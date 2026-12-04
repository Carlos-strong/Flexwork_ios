"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  BadgeCheck,
  Banknote,
  ChevronDown,
  Clock3,
  Download,
  Eye,
  FileText,
  Plus,
  Search,
  ShieldCheck,
  Undo2,
  X,
} from "lucide-react";
import { Avatar } from "@/components/avatar";
import { fetchDedupe } from "@/lib/fetch-dedupe";
import { PAYMENT_DISPLAY_LABEL, paymentDisplayStatus, type ClientPaymentStep, type PaymentDisplayStatus } from "@/lib/client-payment-step";
import PaymentHistory from "@/components/dashboard/client/PaymentHistory";

// Rubrique « Paiements » du client — page de gestion des paiements (refonte 2026-11-29, d'après
// la maquette « Espace client • Séquestre »), ADAPTÉE au modèle réel de Flexwork :
//
//   Maquette                         Ici
//   Solde disponible / retrait       — supprimés : la plateforme ne détient jamais les fonds du
//                                      client ; un reliquat lui est remboursé automatiquement.
//   « Ajouter des fonds »            « Financer une mission » : le dépôt se fait PAR contrat, sur
//                                      sa page séquestre (src/components/escrow/FundingCheckout.tsx).
//   Transactions (statut, Libérer)   une ligne par contrat en cours ; statut dérivé de l'étape
//                                      suivante (src/lib/client-payment-step.ts). « Libérer » mène
//                                      à l'espace de validation : on ne libère jamais sans preuves.
//   Retraits récents                 Remboursements récents (opérations `refund` confirmées).
//   Factures                         Reçus de versement (opérations `release` confirmées) — la
//                                      plateforme n'émet pas de facture : ce sont des reçus.
//   Méthodes de paiement             retirée (2026-11-29) : l'opérateur est choisi à chaque dépôt,
//                                      rien n'est enregistré — de même que la colonne latérale.
//
// Les missions clôturées (prestataire crédité) figurent aussi au tableau — statut « Payé »,
// étiquette « Clôturée » — en plus des Archives (2026-11-29).

type Item = {
  missionId: string;
  /** Mission clôturée (prestataire crédité) : listée ici, et aux Archives. */
  archived: boolean;
  titre: string;
  missionStatus: string;
  currency: string;
  isTimeContract: boolean;
  provider: { id: string; name: string; avatarPath: string | null };
  financialState: string;
  contractual: number;
  funded: number;
  released: number;
  refunded: number;
  held: number;
  owedToProvider: number;
  missing: number;
  fundingPending: boolean;
  payoutInFlight: number;
  awaitingRelease: number;
  signedAt: string | null;
  lastActivityAt: string | null;
  retention: { amount: number; dueAt: string | null } | null;
  step: ClientPaymentStep;
};

type Payload = {
  items: Item[];
  totals: { funded: number; released: number; refunded: number; held: number; missing: number; awaitingRelease: number };
  archived: { count: number; released: number; refunded: number; refundPending: number };
  toAct: number;
};

type Op = {
  id: string;
  type: string;
  status: "pending" | "confirmed" | "failed";
  amount: number;
  currency: string;
  reference: string | null;
  date: string;
  subject: { titre: string; href: string } | null;
  jalon: string | null;
  provider: { name: string } | null;
};

const STATUS_STYLE: Record<PaymentDisplayStatus, string> = {
  a_financer: "bg-zinc-100 text-zinc-700",
  sequestre: "bg-[#EFEAF8] text-[#4C1D95]",
  en_attente: "bg-[#FFF6E3] text-[#92400E]",
  paye: "bg-[#E7F7EF] text-[#047857]",
  litige: "bg-[#FEECEB] text-[#B42318]",
  rembourse: "bg-[#F6F5FA] text-[#6B6478]",
};
const STATUS_ORDER: PaymentDisplayStatus[] = ["en_attente", "a_financer", "sequestre", "litige", "paye", "rembourse"];

type Period = "tout" | "mois" | "trimestre";
const PERIODS: { key: Period; label: string }[] = [
  { key: "tout", label: "Toutes les périodes" },
  { key: "mois", label: "Ce mois" },
  { key: "trimestre", label: "3 derniers mois" },
];

const money = (n: number, currency = "XOF") => `${Math.round(n).toLocaleString("fr-FR")} ${currency === "XOF" ? "FCFA" : currency}`;
const shortDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("fr-FR", { day: "2-digit", month: "short", year: "numeric" }) : "—");
const initials = (name: string) => name.split(" ").map((w) => w[0]).join("").toUpperCase().slice(0, 2) || "?";

function inPeriod(iso: string | null, p: Period, now = new Date()): boolean {
  if (p === "tout") return true;
  if (!iso) return false;
  const d = new Date(iso);
  if (p === "mois") return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
  const from = new Date(now);
  from.setMonth(from.getMonth() - 3);
  return d >= from;
}

function downloadText(name: string, text: string, type = "text/plain") {
  const url = URL.createObjectURL(new Blob(["﻿" + text], { type: `${type};charset=utf-8` }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

function receiptText(o: Op): string {
  return [
    "REÇU DE VERSEMENT — FLEXWORK",
    "",
    `Référence opérateur : ${o.reference ?? "—"}`,
    `Date               : ${new Date(o.date).toLocaleString("fr-FR")}`,
    `Mission            : ${o.subject?.titre ?? "—"}`,
    ...(o.jalon ? [`Jalon              : ${o.jalon}`] : []),
    `Prestataire        : ${o.provider?.name ?? "—"}`,
    `Montant versé      : ${money(o.amount, o.currency)}`,
    "Statut             : confirmé par l'opérateur Mobile Money",
    "",
    "Versement effectué depuis le séquestre de la mission, après validation du client.",
    "Ce reçu atteste un mouvement de fonds ; il ne tient pas lieu de facture du prestataire.",
  ].join("\n");
}

function contractsCsv(items: Item[]): string {
  const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
  const head = ["Prestataire", "Mission", "Dernière activité", "Prix du contrat", "Financé", "Versé", "Au séquestre", "Remboursé", "Statut", "Étape suivante", "Devise"];
  const rows = items.map((i) =>
    [i.provider.name, i.titre, shortDate(i.lastActivityAt), String(i.contractual), String(i.funded), String(i.released), String(i.held), String(i.refunded), PAYMENT_DISPLAY_LABEL[paymentDisplayStatus(i)], i.step.label, i.currency]
      .map(esc)
      .join(";")
  );
  return [head.map(esc).join(";"), ...rows].join("\n");
}

/** Petite liste d'opérations récentes d'un type (remboursements, versements). */
function useRecentOps(kind: "remboursement" | "versement") {
  const [ops, setOps] = useState<Op[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/dashboard/client-payments/history?kind=${kind}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { items: [] }))
      .then((d: { items?: Op[] }) => !cancelled && setOps(d.items ?? []))
      .catch(() => !cancelled && setOps([]));
    return () => {
      cancelled = true;
    };
  }, [kind]);
  return ops;
}

type View = "missions" | "historique";

export default function ClientPaiementsSection() {
  const router = useRouter();
  const [data, setData] = useState<Payload | null>(null);
  const [failed, setFailed] = useState(false);
  const [view, setView] = useState<View>("missions");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<PaymentDisplayStatus | "tous">("tous");
  const [period, setPeriod] = useState<Period>("tout");
  const [detail, setDetail] = useState<Item | null>(null);
  const [chooseFunding, setChooseFunding] = useState(false);
  const refunds = useRecentOps("remboursement");
  const payouts = useRecentOps("versement");

  useEffect(() => {
    fetchDedupe("/api/dashboard/client-payments")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(setData)
      .catch(() => setFailed(true));
  }, []);

  const items = useMemo(() => data?.items ?? [], [data]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items
      .filter((i) => (status === "tous" || paymentDisplayStatus(i) === status) && inPeriod(i.lastActivityAt, period) && (!q || `${i.provider.name} ${i.titre}`.toLowerCase().includes(q)))
      .sort((a, b) => STATUS_ORDER.indexOf(paymentDisplayStatus(a)) - STATUS_ORDER.indexOf(paymentDisplayStatus(b)) || (b.lastActivityAt ?? "").localeCompare(a.lastActivityAt ?? ""));
  }, [items, query, status, period]);
  const toFund = items.filter((i) => i.step.kind === "financer" || i.step.kind === "completer");

  if (failed) {
    return <Panel className="p-8 text-center text-[13px] text-[#6B6478]">Les paiements n&apos;ont pas pu être chargés. Rechargez la page.</Panel>;
  }
  if (!data) {
    return (
      <div className="flex justify-center py-16">
        <div className="w-8 h-8 border-[3px] border-[#6D28D9] border-t-transparent rounded-full animate-spin" aria-label="Chargement" />
      </div>
    );
  }

  const { totals } = data;
  const releasedPct = totals.funded > 0 ? Math.min(100, Math.round((totals.released / totals.funded) * 100)) : 0;
  const awaitingCount = items.filter((i) => paymentDisplayStatus(i) === "en_attente").length;
  const balances: { label: string; value: number; note: ReactNode; icon: ReactNode }[] = [
    { label: "En séquestre", value: totals.held, note: `Fonds sécurisés · ${money(totals.funded)} financés`, icon: <ShieldCheck className="w-5 h-5" /> },
    {
      label: "En attente de libération",
      value: totals.awaitingRelease,
      note: awaitingCount > 0 ? `${awaitingCount} livraison${awaitingCount > 1 ? "s" : ""} à valider` : "Aucune livraison à valider",
      icon: <Clock3 className="w-5 h-5" />,
    },
    {
      label: "Versé aux prestataires",
      value: totals.released,
      note: (
        <span className="block">
          <span
            className="block h-1.5 rounded-full bg-[#F1EEF6] overflow-hidden mb-1"
            role="progressbar"
            aria-valuenow={releasedPct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Part du montant séquestré déjà versée"
          >
            <span className="block h-full bg-[#047857] rounded-full" style={{ width: `${releasedPct}%` }} />
          </span>
          {totals.funded > 0 ? `${releasedPct} % des fonds séquestrés` : "Aucun fonds séquestré"}
        </span>
      ),
      icon: <BadgeCheck className="w-5 h-5" />,
    },
    { label: "Remboursé", value: totals.refunded, note: "Revenu vers vous", icon: <Undo2 className="w-5 h-5" /> },
  ];

  return (
    <div className="space-y-5">
      {/* En-tête */}
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[12px] font-bold uppercase tracking-[0.16em] text-[#4C1D95]">Espace client • Séquestre</p>
          <h1 className="font-display font-extrabold leading-none text-[#191224] mt-1" style={{ fontSize: "clamp(28px, 5vw, 42px)" }}>
            Paiements
          </h1>
          <p className="mt-2 text-[14px] text-[#6B6478]">Vos fonds restent bloqués au séquestre jusqu&apos;à la validation de la mission.</p>
        </div>
        <div className="flex w-full gap-2 sm:w-auto">
          <button
            type="button"
            onClick={() => (toFund.length === 1 ? router.push(toFund[0].step.href) : setChooseFunding(true))}
            disabled={toFund.length === 0}
            title={toFund.length === 0 ? "Aucune mission à financer pour le moment" : "Déposer des fonds au séquestre d'une mission"}
            className="flex flex-1 items-center justify-center gap-2 rounded-full bg-[#191224] px-4 py-3 text-[14px] font-bold text-white hover:bg-black disabled:opacity-40 sm:flex-none"
          >
            <Plus className="w-[18px] h-[18px]" aria-hidden /> Financer une mission{toFund.length > 1 ? ` (${toFund.length})` : ""}
          </button>
          <button
            type="button"
            onClick={() => downloadText(`paiements-${new Date().toISOString().slice(0, 10)}.csv`, contractsCsv(filtered), "text/csv")}
            disabled={filtered.length === 0}
            className="flex flex-1 items-center justify-center gap-2 rounded-full border border-[#E7E2F0] bg-white px-4 py-3 text-[14px] font-bold text-[#191224] hover:border-[#4C1D95] disabled:opacity-40 sm:flex-none"
          >
            <Download className="w-[18px] h-[18px]" aria-hidden /> Exporter
          </button>
        </div>
      </header>

      {totals.missing > 0 && (
        <div role="status" className="flex items-start gap-2 rounded-2xl border border-[#FCD34D] bg-[#FFF6E3] px-4 py-3 text-[13px] text-[#92400E]">
          <AlertTriangle className="w-[18px] h-[18px] mt-0.5 shrink-0" aria-hidden />
          <span>
            <strong>Financement complémentaire requis : {money(totals.missing)}.</strong> Des travaux validés attendent leur versement.
          </span>
        </div>
      )}

      {/* Soldes */}
      <section aria-label="Soldes" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {balances.map((b) => (
          <article key={b.label} className="rounded-[22px] border border-[#E7E2F0] bg-white p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-bold text-[#6B6478]">{b.label}</span>
              <span className="text-[#4C1D95]" aria-hidden>
                {b.icon}
              </span>
            </div>
            <p className="font-display mt-3 font-extrabold leading-tight text-[#191224] [overflow-wrap:anywhere]" style={{ fontSize: "clamp(20px, 4vw, 28px)" }}>
              {money(b.value)}
            </p>
            <div className="mt-1 text-[12px] text-[#6B6478]">{b.note}</div>
          </article>
        ))}
      </section>

      <div className="grid gap-6">
        <div className="min-w-0 space-y-6">
          <Panel className="p-4 sm:p-5">
            {/* Vue : par mission (contrats en cours) ou historique complet des mouvements */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div role="tablist" aria-label="Vues des paiements" className="inline-flex rounded-full border border-[#E7E2F0] bg-white p-1">
                {(
                  [
                    { key: "missions", label: "Par mission" },
                    { key: "historique", label: "Historique" },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    role="tab"
                    id={`tab-${t.key}`}
                    aria-selected={view === t.key}
                    aria-controls={`panel-${t.key}`}
                    onClick={() => setView(t.key)}
                    className={`rounded-full px-4 py-1.5 text-[13px] font-bold ${view === t.key ? "bg-[#191224] text-white" : "text-[#4A4258] hover:text-[#191224]"}`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              {view === "missions" && (
                <span className="text-[12px] font-bold text-[#6B6478]">
                  {filtered.length} résultat{filtered.length > 1 ? "s" : ""}
                </span>
              )}
            </div>

            {view === "historique" ? (
              <div role="tabpanel" id="panel-historique" aria-labelledby="tab-historique" className="mt-4">
                <PaymentHistory />
              </div>
            ) : (
              <div role="tabpanel" id="panel-missions" aria-labelledby="tab-missions">
                {/* Filtres */}
                <div className="mt-4 flex flex-wrap items-center gap-3">
                  <label className="relative min-w-[220px] flex-1">
                    <span className="sr-only">Rechercher un prestataire ou une mission</span>
                    <Search className="w-[18px] h-[18px] absolute left-3 top-1/2 -translate-y-1/2 text-[#9A93A8]" aria-hidden />
                    <input
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Rechercher prestataire ou mission…"
                      className="w-full rounded-full border border-[#E7E2F0] bg-[#F6F5FA] py-2.5 pl-10 pr-3 text-[14px] outline-none focus:border-[#4C1D95]"
                    />
                  </label>
                  <Select label="Statut" value={status} onChange={(v) => setStatus(v as PaymentDisplayStatus | "tous")}>
                    <option value="tous">Tous les statuts</option>
                    {STATUS_ORDER.map((s) => (
                      <option key={s} value={s}>
                        {PAYMENT_DISPLAY_LABEL[s]}
                      </option>
                    ))}
                  </Select>
                  <Select label="Période" value={period} onChange={(v) => setPeriod(v as Period)}>
                    {PERIODS.map((p) => (
                      <option key={p.key} value={p.key}>
                        {p.label}
                      </option>
                    ))}
                  </Select>
                </div>

                {items.length === 0 ? (
                  <p className="mt-4 rounded-2xl border border-[#E7E2F0] p-8 text-center text-[13px] text-[#6B6478]">
                    Aucun contrat en cours. Dès qu&apos;un contrat est signé, son séquestre et ses versements apparaissent ici.
                  </p>
                ) : (
                  <>
                    {/* Tableau (écrans moyens et larges) */}
                    <div className="mt-4 hidden overflow-hidden rounded-2xl border border-[#E7E2F0] md:block">
                      <table className="w-full text-left text-[14px]">
                        <thead className="bg-[#F6F5FA] text-[12px] text-[#6B6478]">
                          <tr>
                            <th scope="col" className="px-4 py-3 font-semibold">Prestataire</th>
                            <th scope="col" className="px-4 py-3 font-semibold">Mission</th>
                            <th scope="col" className="px-4 py-3 font-semibold">Date</th>
                            <th scope="col" className="px-4 py-3 text-right font-semibold">Montant</th>
                            <th scope="col" className="px-4 py-3 font-semibold">Statut</th>
                            <th scope="col" className="px-4 py-3 text-right font-semibold">Action</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filtered.map((i) => (
                            <tr key={i.missionId} className="border-t border-[#E7E2F0] align-middle">
                              <td className="px-4 py-3">
                                <span className="flex items-center gap-3">
                                  <ProviderAvatar item={i} size={36} />
                                  <span className="font-bold text-[#191224] [overflow-wrap:anywhere]">{i.provider.name}</span>
                                </span>
                              </td>
                              <td className="px-4 py-3 [overflow-wrap:anywhere]">
                                <Link href={`/missions/${i.missionId}`} className="text-[#191224] hover:text-[#4C1D95]" style={{ textDecoration: "none" }}>
                                  {i.titre}
                                </Link>
                                {i.archived && <ClosedTag />}
                              </td>
                              <td className="px-4 py-3 whitespace-nowrap text-[#6B6478]">{shortDate(i.lastActivityAt)}</td>
                              <td className="px-4 py-3 text-right whitespace-nowrap">
                                <span className="font-bold text-[#191224]">{money(i.contractual, i.currency)}</span>
                                <span className="block text-[11.5px] text-[#6B6478]">{amountHint(i)}</span>
                              </td>
                              <td className="px-4 py-3">
                                <StatusPill item={i} />
                              </td>
                              <td className="px-4 py-3 text-right">
                                <RowAction item={i} onDetail={() => setDetail(i)} />
                              </td>
                            </tr>
                          ))}
                          {filtered.length === 0 && (
                            <tr>
                              <td colSpan={6} className="px-4 py-8 text-center text-[#6B6478]">
                                Aucun paiement ne correspond à votre recherche.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>

                    {/* Cartes (mobile) */}
                    <div className="mt-4 space-y-3 md:hidden">
                      {filtered.map((i) => (
                        <article key={i.missionId} className="rounded-2xl border border-[#E7E2F0] p-4">
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex min-w-0 items-center gap-3">
                              <ProviderAvatar item={i} size={40} />
                              <div className="min-w-0">
                                <p className="font-bold text-[#191224] [overflow-wrap:anywhere]">{i.provider.name}</p>
                                <p className="text-[12px] text-[#6B6478]">{shortDate(i.lastActivityAt)}</p>
                              </div>
                            </div>
                            <StatusPill item={i} />
                          </div>
                          <p className="mt-3 font-semibold text-[#191224] [overflow-wrap:anywhere]">
                            {i.titre}
                            {i.archived && <ClosedTag />}
                          </p>
                          <p className="mt-1 text-[18px] font-extrabold text-[#191224]">{money(i.contractual, i.currency)}</p>
                          <p className="text-[12px] text-[#6B6478]">{amountHint(i)}</p>
                          <div className="mt-3">
                            <RowAction item={i} onDetail={() => setDetail(i)} block />
                          </div>
                        </article>
                      ))}
                      {filtered.length === 0 && (
                        <p className="rounded-2xl border border-[#E7E2F0] p-6 text-center text-[13px] text-[#6B6478]">Aucun paiement ne correspond à votre recherche.</p>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}
          </Panel>

          {/* Remboursements récents · Reçus de versement */}
          <section className="grid gap-6 lg:grid-cols-2">
            <Panel className="p-4 sm:p-5">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-[18px] font-bold text-[#191224]">Remboursements récents</h2>
                <Undo2 className="w-[18px] h-[18px] text-[#9A93A8]" aria-hidden />
              </div>
              <OpsList
                ops={refunds}
                empty="Aucun remboursement : un solde non utilisé vous est rendu automatiquement en fin de mission."
                render={(o) => (
                  <>
                    <div className="min-w-0">
                      <p className="font-bold text-[#191224] [overflow-wrap:anywhere]">{o.subject?.titre ?? "Remboursement"}</p>
                      <p className="text-[12px] text-[#6B6478]">{shortDate(o.date)}</p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="font-extrabold text-[#047857]">+ {money(o.amount, o.currency)}</p>
                      <p className={`text-[12px] font-bold ${o.status === "confirmed" ? "text-[#047857]" : o.status === "failed" ? "text-[#B42318]" : "text-[#92400E]"}`}>
                        {o.status === "confirmed" ? "Reçu" : o.status === "failed" ? "Refusé — repris" : "En cours"}
                      </p>
                    </div>
                  </>
                )}
              />
            </Panel>
            <Panel className="p-4 sm:p-5">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-[18px] font-bold text-[#191224]">Reçus de versement</h2>
                <FileText className="w-[18px] h-[18px] text-[#9A93A8]" aria-hidden />
              </div>
              <OpsList
                ops={payouts?.filter((o) => o.status === "confirmed") ?? null}
                empty="Aucun versement confirmé pour l'instant."
                render={(o) => (
                  <>
                    <div className="min-w-0">
                      <p className="font-bold text-[#191224] truncate">{o.provider?.name ?? "Prestataire"}</p>
                      <p className="truncate text-[12px] text-[#6B6478]">
                        {o.subject?.titre ?? "—"} • {shortDate(o.date)}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="font-extrabold text-[#191224] whitespace-nowrap">{money(o.amount, o.currency)}</span>
                      <button
                        type="button"
                        onClick={() => downloadText(`recu-${(o.reference ?? o.id).slice(0, 24)}.txt`, receiptText(o))}
                        aria-label={`Télécharger le reçu du versement à ${o.provider?.name ?? "prestataire"}`}
                        title="Télécharger le reçu"
                        className="grid h-9 w-9 place-items-center rounded-full border border-[#E7E2F0] text-[#4C1D95] hover:border-[#4C1D95]"
                      >
                        <Download className="w-4 h-4" aria-hidden />
                      </button>
                    </div>
                  </>
                )}
              />
            </Panel>
          </section>
        </div>

      </div>

      {detail && (
        <Modal kicker="Détail" title={detail.titre} onClose={() => setDetail(null)}>
          <dl className="space-y-3 text-[14px]">
            <Row label="Prestataire" value={detail.provider.name} />
            <Row label="Contrat signé le" value={shortDate(detail.signedAt)} />
            <Row label="Prix du contrat" value={money(detail.contractual, detail.currency)} />
            <Row label="Financé" value={money(detail.funded, detail.currency)} />
            <Row label="Versé au prestataire" value={money(detail.released, detail.currency)} />
            <Row label="Au séquestre" value={money(detail.held, detail.currency)} />
            {detail.retention && (
              <Row
                label="dont retenue de garantie"
                value={`${money(detail.retention.amount, detail.currency)}${detail.retention.dueAt ? ` · versée le ${shortDate(detail.retention.dueAt)}` : ""}`}
              />
            )}
            {detail.refunded > 0 && <Row label="Remboursé" value={money(detail.refunded, detail.currency)} />}
            <div className="flex items-center justify-between gap-3">
              <dt className="text-[#6B6478]">Statut</dt>
              <dd>
                <StatusPill item={detail} />
              </dd>
            </div>
          </dl>
          <p className="mt-4 rounded-2xl bg-[#F6F5FA] p-4 text-[13px] text-[#4A4258]">
            <strong className="text-[#191224]">{detail.step.label}.</strong> {detail.step.detail}
          </p>
          <div className="mt-6 grid grid-cols-2 gap-2">
            <Link href={`/missions/${detail.missionId}/escrow`} className="rounded-full border border-[#E7E2F0] py-3 text-center text-[14px] font-bold text-[#191224] hover:border-[#4C1D95]" style={{ textDecoration: "none" }}>
              Séquestre
            </Link>
            <Link href={detail.step.href} className="rounded-full bg-[#4C1D95] py-3 text-center text-[14px] font-bold text-white hover:bg-[#3B1578]" style={{ textDecoration: "none" }}>
              {detail.step.yours ? detail.step.label : "Voir la mission"}
            </Link>
          </div>
        </Modal>
      )}

      {chooseFunding && (
        <Modal kicker="Financement" title="Financer une mission" onClose={() => setChooseFunding(false)}>
          <p className="text-[13px] text-[#6B6478]">Le dépôt se fait sur le séquestre de chaque mission, par Mobile Money.</p>
          <ul className="mt-4 space-y-2">
            {toFund.map((i) => (
              <li key={i.missionId}>
                <Link href={i.step.href} className="flex items-center justify-between gap-3 rounded-2xl border border-[#E7E2F0] p-3 hover:border-[#4C1D95]" style={{ textDecoration: "none" }}>
                  <span className="min-w-0">
                    <span className="block font-bold text-[#191224] truncate">{i.titre}</span>
                    <span className="block text-[12px] text-[#6B6478]">{i.provider.name}</span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block font-extrabold text-[#191224]">{money(i.step.kind === "completer" ? i.missing : i.contractual, i.currency)}</span>
                    <span className="block text-[11.5px] text-[#6B6478]">{i.step.kind === "completer" ? "complément" : "à déposer"}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Modal>
      )}
    </div>
  );
}

/** Mission clôturée : prestataire crédité, mission archivée. */
function ClosedTag() {
  return (
    <Link
      href="/client/archives"
      title="Prestataire crédité — mission archivée"
      className="ml-2 inline-flex items-center rounded-full bg-zinc-900 px-2 py-0.5 align-middle text-[10.5px] font-bold text-white hover:bg-black"
      style={{ textDecoration: "none" }}
    >
      Clôturée
    </Link>
  );
}

function amountHint(i: Item): string {
  if (i.funded <= 0) return "non financé";
  const parts = [`${money(i.released, i.currency)} versés`];
  if (i.held > 0.5) parts.push(`${money(i.held, i.currency)} au séquestre`);
  if (i.refunded > 0) parts.push(`${money(i.refunded, i.currency)} remboursés`);
  return parts.join(" · ");
}

function ProviderAvatar({ item, size }: { item: Item; size: number }) {
  return (
    <Avatar
      src={item.provider.avatarPath ? `/api/users/${item.provider.id}/avatar` : null}
      initials={initials(item.provider.name)}
      size={size}
      gradient="from-[#4C1D95] to-[#6D28D9]"
    />
  );
}

function StatusPill({ item }: { item: Item }) {
  const s = paymentDisplayStatus(item);
  return (
    <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-1 text-[12px] font-bold ${STATUS_STYLE[s]}`} title={item.step.detail}>
      {PAYMENT_DISPLAY_LABEL[s]}
    </span>
  );
}

/** « Libérer » / « Financer » quand c'est au client d'agir — jamais de libération sans preuves : le lien mène à l'espace de validation. */
function RowAction({ item, onDetail, block = false }: { item: Item; onDetail: () => void; block?: boolean }) {
  const primary = block ? "w-full justify-center py-2.5 text-[14px]" : "px-3 py-2 text-[12px]";
  if (item.step.yours) {
    const label = item.step.kind === "autoriser_paiement" ? (block ? "Libérer le paiement" : "Libérer") : item.step.kind === "completer" ? "Compléter" : "Financer";
    return (
      <Link href={item.step.href} className={`inline-flex items-center gap-1 rounded-full bg-[#4C1D95] font-bold text-white hover:bg-[#3B1578] ${primary}`} style={{ textDecoration: "none" }}>
        <Banknote className="w-4 h-4" aria-hidden /> {label}
      </Link>
    );
  }
  return (
    <button
      type="button"
      onClick={onDetail}
      className={
        block
          ? "w-full rounded-full border border-[#E7E2F0] py-2.5 text-[14px] font-bold text-[#191224]"
          : "inline-flex items-center gap-1 rounded-full px-3 py-2 text-[12px] font-bold text-[#4C1D95] hover:bg-[#F0EAFF]"
      }
    >
      {!block && <Eye className="w-[15px] h-[15px]" aria-hidden />} Voir détails
    </button>
  );
}

function OpsList({ ops, empty, render }: { ops: Op[] | null; empty: string; render: (o: Op) => ReactNode }) {
  if (ops === null) return <p className="mt-4 text-[13px] text-[#9A93A8]">Chargement…</p>;
  if (ops.length === 0) return <p className="mt-4 text-[13px] text-[#6B6478]">{empty}</p>;
  return (
    <ul className="mt-4 space-y-3">
      {ops.slice(0, 4).map((o) => (
        <li key={o.id} className="flex items-center justify-between gap-3 border-b border-[#EFEAF8] pb-3 last:border-0 last:pb-0">
          {render(o)}
        </li>
      ))}
    </ul>
  );
}

function Select({ label, value, onChange, children }: { label: string; value: string; onChange: (v: string) => void; children: ReactNode }) {
  return (
    <label className="relative">
      <span className="sr-only">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="appearance-none rounded-full border border-[#E7E2F0] bg-white py-2.5 pl-4 pr-9 text-[14px] font-semibold text-[#191224] outline-none focus:border-[#4C1D95]"
      >
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#6B6478]" aria-hidden />
    </label>
  );
}

function Panel({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-[24px] border border-[#E7E2F0] bg-white ${className}`}>{children}</section>;
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-[#6B6478]">{label}</dt>
      <dd className="text-right font-bold text-[#191224] [overflow-wrap:anywhere]">{value}</dd>
    </div>
  );
}

/** Fenêtre modale : Échap et clic sur le fond la ferment, le focus y entre puis revient au déclencheur. */
function Modal({ kicker, title, onClose, children }: { kicker: string; title: string; onClose: () => void; children: ReactNode }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => onClose(), [onClose]);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      previous?.focus?.();
    };
  }, [close]);
  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/50 p-4 backdrop-blur-[2px]" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="flex min-h-full items-center justify-center">
        <div role="dialog" aria-modal="true" aria-labelledby="paiement-modal-titre" className="w-full max-w-[480px] rounded-[26px] bg-white p-5 shadow-2xl sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[12px] font-bold uppercase tracking-widest text-[#4C1D95]">{kicker}</p>
              <h2 id="paiement-modal-titre" className="font-display mt-1 text-[22px] font-extrabold text-[#191224] [overflow-wrap:anywhere]">
                {title}
              </h2>
            </div>
            <button ref={closeRef} type="button" onClick={close} aria-label="Fermer" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#F6F5FA] hover:bg-[#EFEAF8]">
              <X className="w-[18px] h-[18px]" aria-hidden />
            </button>
          </div>
          <div className="mt-5">{children}</div>
        </div>
      </div>
    </div>
  );
}
