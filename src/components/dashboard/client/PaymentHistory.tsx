"use client";

import { useCallback, useEffect, useState } from "react";
import { TableFrame, TBODY, THEAD_ROW } from "@/components/dashboard/table-view";
import Link from "next/link";
import { ArrowDownLeft, ArrowUpRight, Download, Lock, Search, Send } from "lucide-react";

// Historique des paiements du client (2026-11-29) — chaque mouvement du séquestre, missions
// archivées et commandes d'offres comprises. Données : GET /api/dashboard/client-payments/history.

type Op = {
  id: string;
  type: "hold" | "release" | "retention_release" | "refund" | "freeze" | "unfreeze";
  status: "pending" | "confirmed" | "failed";
  amount: number;
  currency: string;
  reference: string | null;
  date: string;
  sentAt: string;
  subject: { kind: "mission" | "offre"; href: string; titre: string; archived: boolean } | null;
  jalon: string | null;
  provider: { id: string; name: string } | null;
};

type Kind = "" | "depot" | "versement" | "remboursement" | "gel";
const KIND_FILTERS: { key: Kind; label: string }[] = [
  { key: "", label: "Tout" },
  { key: "depot", label: "Dépôts" },
  { key: "versement", label: "Versements" },
  { key: "remboursement", label: "Remboursements" },
  { key: "gel", label: "Gels (litige)" },
];

// Sens de l'argent, du point de vue du client.
const TYPE_META: Record<Op["type"], { label: string; flow: string; sign: "-" | "+" | ""; icon: typeof Send; cls: string }> = {
  hold: { label: "Dépôt au séquestre", flow: "Vous → séquestre", sign: "-", icon: ArrowUpRight, cls: "bg-[#EFEAF8] text-[#4C1D95]" },
  release: { label: "Versement au prestataire", flow: "Séquestre → prestataire", sign: "", icon: Send, cls: "bg-[#E7F7EF] text-[#047857]" },
  retention_release: { label: "Retenue de garantie versée", flow: "Séquestre → prestataire", sign: "", icon: Send, cls: "bg-[#E7F7EF] text-[#047857]" },
  refund: { label: "Remboursement", flow: "Séquestre → vous", sign: "+", icon: ArrowDownLeft, cls: "bg-blue-50 text-blue-700" },
  freeze: { label: "Fonds gelés (litige)", flow: "Bloqués au séquestre", sign: "", icon: Lock, cls: "border border-[#FCD34D] bg-[#FFF6E3] text-[#92400E]" },
  unfreeze: { label: "Fonds dégelés", flow: "Libres au séquestre", sign: "", icon: Lock, cls: "bg-zinc-100 text-zinc-600" },
};

const STATUS_META: Record<Op["status"], { label: string; cls: string }> = {
  confirmed: { label: "Confirmé", cls: "text-[#047857]" },
  pending: { label: "En attente de l'opérateur", cls: "text-[#92400E]" },
  failed: { label: "Refusé par l'opérateur", cls: "text-[#B42318]" },
};

const money = (n: number, currency: string) => `${Math.round(n).toLocaleString("fr-FR")} ${currency === "XOF" ? "FCFA" : currency}`;
const dateTime = (iso: string) => new Date(iso).toLocaleString("fr-FR", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

function toCsv(ops: Op[]): string {
  const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
  const head = ["Date", "Opération", "Sens", "Mission / offre", "Jalon", "Prestataire", "Montant", "Devise", "Statut", "Référence"];
  const lines = ops.map((o) =>
    [
      new Date(o.date).toISOString(),
      TYPE_META[o.type].label,
      TYPE_META[o.type].flow,
      o.subject?.titre ?? "",
      o.jalon ?? "",
      o.provider?.name ?? "",
      String(o.amount),
      o.currency,
      STATUS_META[o.status].label,
      o.reference ?? "",
    ]
      .map(esc)
      .join(";")
  );
  return [head.map(esc).join(";"), ...lines].join("\n");
}

export default function PaymentHistory() {
  const [kind, setKind] = useState<Kind>("");
  const [items, setItems] = useState<Op[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [failed, setFailed] = useState(false);
  // Recherche sur les lignes chargées (mission, prestataire, référence).
  const [search, setSearch] = useState("");

  const load = useCallback(async (k: Kind, after: string | null) => {
    const qs = new URLSearchParams();
    if (k) qs.set("kind", k);
    if (after) qs.set("cursor", after);
    const r = await fetch(`/api/dashboard/client-payments/history?${qs}`, { cache: "no-store" });
    if (!r.ok) throw new Error(String(r.status));
    return (await r.json()) as { items: Op[]; nextCursor: string | null };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setItems(null);
    setFailed(false);
    load(kind, null)
      .then((d) => {
        if (cancelled) return;
        setItems(d.items);
        setCursor(d.nextCursor);
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [kind, load]);

  const more = async () => {
    if (!cursor) return;
    setLoadingMore(true);
    try {
      const d = await load(kind, cursor);
      setItems((prev) => [...(prev ?? []), ...d.items]);
      setCursor(d.nextCursor);
    } catch {
      setFailed(true);
    } finally {
      setLoadingMore(false);
    }
  };

  const exportCsv = () => {
    if (!items?.length) return;
    // BOM : Excel lit l'UTF-8 (accents) correctement.
    const blob = new Blob(["﻿" + toCsv(items)], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `historique-paiements-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const q = search.trim().toLowerCase();
  const shown = (items ?? []).filter(
    (o) => !q || [o.subject?.titre ?? "", o.provider?.name ?? "", o.reference ?? "", o.jalon ?? "", TYPE_META[o.type].label].join(" ").toLowerCase().includes(q)
  );

  return (
    <section aria-label="Historique des transactions" className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center bg-white rounded-full px-4 h-9 border border-[#E7E2F0] text-[13px] w-full sm:w-[280px] focus-within:border-[#4C1D95]">
          <Search className="w-4 h-4 mr-2 text-[#9A93A8]" aria-hidden />
          <span className="sr-only">Rechercher une transaction</span>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Mission, prestataire, référence…"
            className="bg-transparent outline-none w-full p-0 placeholder:text-[#9A93A8]"
          />
        </label>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Type d'opération">
          {KIND_FILTERS.map((f) => (
            <button
              key={f.key || "tout"}
              type="button"
              aria-pressed={kind === f.key}
              onClick={() => setKind(f.key)}
              className={`h-9 px-3.5 rounded-full text-[12.5px] font-semibold border ${
                kind === f.key ? "bg-[#191224] text-white border-[#191224]" : "bg-white text-[#3F3850] border-[#E7E2F0] hover:border-[#4C1D95]"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={exportCsv}
          disabled={!items?.length}
          className="sm:ml-auto inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full border border-[#E7E2F0] bg-white text-[12.5px] font-semibold text-[#3F3850] hover:border-[#4C1D95] disabled:opacity-40"
          title={cursor ? "Exporte les lignes chargées — chargez la suite pour tout exporter" : "Exporter les transactions (CSV)"}
        >
          <Download className="w-3.5 h-3.5" aria-hidden /> Exporter (CSV)
        </button>
      </div>

      {failed ? (
        <p className="rounded-2xl border border-[#E7E2F0] bg-white p-6 text-center text-[13px] text-[#6B6478]">L&apos;historique n&apos;a pas pu être chargé. Rechargez la page.</p>
      ) : items === null ? (
        <div className="flex justify-center py-10">
          <div className="w-7 h-7 border-[3px] border-[#6D28D9] border-t-transparent rounded-full animate-spin" aria-label="Chargement" />
        </div>
      ) : shown.length === 0 ? (
        <p className="rounded-2xl border border-[#E7E2F0] bg-white p-6 text-center text-[13px] text-[#6B6478]">
          {q ? "Aucune transaction ne correspond à cette recherche." : kind ? "Aucune opération de ce type." : "Aucun mouvement pour l'instant : votre premier dépôt au séquestre apparaîtra ici."}
        </p>
      ) : (
        <>
          <TableFrame minWidth={980} footnote="Tous les mouvements du séquestre, missions archivées et offres comprises. Montant barré : refusé par l'opérateur.">
            <thead>
              <tr className={THEAD_ROW}>
                <th scope="col" className="text-left font-semibold py-3 px-4">Date</th>
                <th scope="col" className="text-left font-semibold py-3 px-3">Opération</th>
                <th scope="col" className="text-left font-semibold py-3 px-3">Mission / offre</th>
                <th scope="col" className="text-left font-semibold py-3 px-3">Prestataire</th>
                <th scope="col" className="text-right font-semibold py-3 px-3">Montant</th>
                <th scope="col" className="text-left font-semibold py-3 px-3">Statut</th>
                <th scope="col" className="text-left font-semibold py-3 px-4">Référence</th>
              </tr>
            </thead>
            <tbody className={TBODY}>
              {shown.map((o) => {
                const t = TYPE_META[o.type];
                const st = STATUS_META[o.status];
                const Icon = t.icon;
                return (
                  <tr key={o.id} className="align-middle">
                    <td className="py-3 px-4 whitespace-nowrap tabular-nums text-[12.5px] text-[#3F3850]">{dateTime(o.date)}</td>
                    <td className="py-3 px-3">
                      <div className="flex items-center gap-2">
                        <span className={`w-7 h-7 shrink-0 rounded-full flex items-center justify-center ${t.cls}`} aria-hidden>
                          <Icon className="w-3.5 h-3.5" />
                        </span>
                        <div className="min-w-0">
                          <div className="font-semibold text-[#191224] whitespace-nowrap">{t.label}</div>
                          <div className="text-[11px] text-[#9A93A8] whitespace-nowrap">{t.flow}</div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-3">
                      {o.subject ? (
                        <Link href={o.subject.href} className="block truncate max-w-[240px] font-medium text-[#191224] hover:text-[#4C1D95]" style={{ textDecoration: "none" }}>
                          {o.subject.kind === "offre" ? "Offre · " : ""}
                          {o.subject.titre}
                        </Link>
                      ) : (
                        "—"
                      )}
                      <div className="text-[11px] text-[#9A93A8] truncate max-w-[240px]">
                        {[o.jalon, o.subject?.archived ? "archivée" : null].filter(Boolean).join(" · ")}
                      </div>
                    </td>
                    <td className="py-3 px-3 truncate max-w-[180px]">{o.provider?.name ?? "—"}</td>
                    <td className={`py-3 px-3 text-right font-bold tabular-nums whitespace-nowrap ${o.status === "failed" ? "text-zinc-400 line-through" : o.type === "refund" ? "text-[#047857]" : "text-[#191224]"}`}>
                      {t.sign}
                      {money(o.amount, o.currency)}
                    </td>
                    <td className={`py-3 px-3 text-[12px] font-semibold whitespace-nowrap ${st.cls}`}>{st.label}</td>
                    <td className="py-3 px-4">
                      {o.reference ? (
                        <span className="block font-mono text-[11px] text-[#9A93A8] truncate max-w-[180px]" title={o.reference}>
                          {o.reference}
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </TableFrame>
          {cursor && (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={more}
                disabled={loadingMore}
                className="h-9 px-5 rounded-full border border-[#E7E2F0] bg-white text-[13px] font-semibold text-[#3F3850] hover:border-[#4C1D95] disabled:opacity-50"
              >
                {loadingMore ? "Chargement…" : "Afficher plus"}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
