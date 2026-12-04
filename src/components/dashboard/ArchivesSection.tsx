"use client";

// Rubrique « Archives » (2026-11-29) — historique en LECTURE SEULE des missions définitivement
// clôturées (paiement confirmé, src/lib/mission-archive.ts), côté client (/client/archives) comme
// côté prestataire (/dashboard/{rôle}/archives). Données : GET /api/missions/archives. Une mission
// archivée ne se rouvre pas : seuls le contrat et la fiche restent consultables.

import { useEffect, useState } from "react";
import Link from "next/link";
import { Archive, Eye, FileText, Search, Star, Undo2 } from "lucide-react";
import { Avatar } from "@/components/avatar";
import { PageHero, StatTile } from "@/components/dashboard/proto-ui";
import { TableFrame, TBODY, THEAD_ROW, TABLE_BTN } from "@/components/dashboard/table-view";
import { fetchDedupe } from "@/lib/fetch-dedupe";

type ArchivedMission = {
  id: string;
  titre: string;
  annonceId: string | null;
  domaine: string;
  budget: number;
  currency: string;
  role: "client" | "prestataire";
  counterpart: { id: string; name: string; avatarPath: string | null } | null;
  /** Versé au prestataire (confirmé par le PSP, retenue comprise). */
  paid: number;
  /** Remboursé au client (confirmé). */
  refunded: number;
  /** Reliquat encore au séquestre, en cours de remboursement au client. */
  refundPending: number;
  /** L'utilisateur connecté a-t-il déjà donné son avis ? */
  reviewed: boolean;
  startedAt: string;
  closedAt: string;
};

const fmtMoney = (n: number, currency: string) => `${n.toLocaleString("fr-FR")} ${currency === "XOF" ? "FCFA" : currency}`;
const fmtDate = (iso: string) => new Date(iso).toLocaleDateString("fr-FR", { day: "2-digit", month: "short", year: "numeric" });
const initials = (name: string) => name.split(" ").map((w) => w[0]).join("").toUpperCase().slice(0, 2) || "?";

export default function ArchivesSection({ viewer }: { viewer: "client" | "prestataire" }) {
  const [items, setItems] = useState<ArchivedMission[] | null>(null);
  const [search, setSearch] = useState("");

  useEffect(() => {
    let cancelled = false;
    fetchDedupe("/api/missions/archives")
      .then((r) => (r.ok ? r.json() : { items: [] }))
      .then((d) => {
        if (!cancelled) setItems(((d.items ?? []) as ArchivedMission[]).filter((m) => m.role === viewer));
      })
      .catch(() => !cancelled && setItems([]));
    return () => {
      cancelled = true;
    };
  }, [viewer]);

  const q = search.trim().toLowerCase();
  const shown = (items ?? []).filter((m) => !q || [m.titre, m.domaine, m.counterpart?.name ?? ""].join(" ").toLowerCase().includes(q));
  const sumBy = (pick: (m: ArchivedMission) => number) =>
    Object.entries(
      (items ?? []).reduce<Record<string, number>>((acc, m) => (pick(m) > 0 ? { ...acc, [m.currency]: (acc[m.currency] ?? 0) + pick(m) } : acc), {})
    )
      .map(([c, n]) => fmtMoney(n, c))
      .join(" · ") || "—";
  const total = sumBy((m) => m.paid);
  const refundedTotal = sumBy((m) => m.refunded + m.refundPending);
  const toReview = (items ?? []).filter((m) => !m.reviewed).length;
  const counterpartLabel = viewer === "client" ? "Prestataire" : "Client";

  return (
    <div className="space-y-5">
      <PageHero
        kicker="Historique"
        title="Archives"
        subtitle={
          viewer === "client"
            ? "Missions définitivement clôturées : paiement autorisé et confirmé. Elles ne figurent plus dans vos missions ni dans les candidatures."
            : "Missions définitivement clôturées : versement confirmé. Elles ne figurent plus dans vos missions en cours."
        }
      />

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3 max-w-[1040px]">
        <StatTile icon={<Archive />} value={items?.length ?? "…"} label="Missions" sub="clôturées" />
        <StatTile icon={<FileText />} value={total} label={viewer === "client" ? "Versé aux prestataires" : "Montant perçu"} sub="confirmé" />
        {viewer === "client" && <StatTile icon={<Undo2 />} value={refundedTotal} label="Remboursé" sub="solde du séquestre" />}
        <StatTile icon={<Star />} value={items ? toReview : "…"} label="Avis à donner" sub={viewer === "client" ? "sur vos prestataires" : "sur vos clients"} />
      </div>

      <label className="flex items-center bg-white rounded-full px-4 py-2.5 border border-[#E7E2F0] text-[13px] sm:w-[320px] mb-0 focus-within:border-[#4C1D95]">
        <Search className="w-4 h-4 mr-2 text-[#9A93A8]" aria-hidden />
        <span className="sr-only">Rechercher dans les archives</span>
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Rechercher une mission archivée..."
          className="bg-transparent outline-none w-full p-0 placeholder:text-[#9A93A8]"
        />
      </label>

      {items === null ? (
        <div className="flex justify-center py-12">
          <div className="w-8 h-8 border-[3px] border-[#6D28D9] border-t-transparent rounded-full animate-spin" aria-label="Chargement" />
        </div>
      ) : shown.length === 0 ? (
        <p className="rounded-2xl border border-[#E7E2F0] bg-white p-6 text-center text-[14px] text-[#6B6478]">
          {items.length === 0 ? "Aucune mission clôturée pour le moment." : "Aucune mission archivée ne correspond à cette recherche."}
        </p>
      ) : (
        <TableFrame minWidth={760} footnote="Archives en lecture seule : une mission clôturée ne peut pas être rouverte.">
          <thead>
            <tr className={THEAD_ROW}>
              <th scope="col" className="text-left font-semibold py-3 px-4">Mission</th>
              <th scope="col" className="text-left font-semibold py-3 px-3">{counterpartLabel}</th>
              <th scope="col" className="text-right font-semibold py-3 px-3">Montant</th>
              <th scope="col" className="text-left font-semibold py-3 px-3">Clôturée le</th>
              <th scope="col" className="text-right font-semibold py-3 px-4">Consulter</th>
            </tr>
          </thead>
          <tbody className={TBODY}>
            {shown.map((m) => (
              <tr key={m.id} className="align-middle">
                <td className="py-3 px-4">
                  <div className="font-bold text-[#191224] truncate max-w-[280px]">{m.titre}</div>
                  <div className="text-[12px] text-[#6B6478]">{m.domaine}</div>
                </td>
                <td className="py-3 px-3">
                  {m.counterpart ? (
                    <div className="flex items-center gap-2 min-w-0">
                      <Avatar
                        src={m.counterpart.avatarPath ? `/api/users/${m.counterpart.id}/avatar` : null}
                        initials={initials(m.counterpart.name)}
                        size={28}
                        gradient="from-[#4C1D95] to-[#4C1D95]"
                      />
                      <span className="truncate max-w-[180px]">{m.counterpart.name}</span>
                    </div>
                  ) : (
                    "—"
                  )}
                </td>
                <td className="py-3 px-3 text-right whitespace-nowrap">
                  <span className="font-bold text-[#047857]">{fmtMoney(m.paid, m.currency)}</span>
                  <span className="block text-[11.5px] text-[#6B6478]">{viewer === "client" ? "versé" : "perçu"}</span>
                  {viewer === "client" && m.refunded > 0 && <span className="block text-[11.5px] text-[#6B6478]">{fmtMoney(m.refunded, m.currency)} remboursés</span>}
                  {viewer === "client" && m.refundPending > 0 && (
                    <span className="block text-[11.5px] font-semibold text-[#92400E]">{fmtMoney(m.refundPending, m.currency)} en cours de remboursement</span>
                  )}
                </td>
                <td className="py-3 px-3 whitespace-nowrap">
                  <span className="inline-flex text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[#F3F4F6] text-[#374151]">Clôturée</span>
                  <span className="block mt-1 text-[12px] text-[#6B6478]">{fmtDate(m.closedAt)}</span>
                </td>
                <td className="py-3 px-4">
                  <div className="flex flex-wrap items-center justify-end gap-1.5">
                    {!m.reviewed && (
                      <Link href={`/missions/${m.id}/reviews`} className={`${TABLE_BTN} border-[#4C1D95] text-[#4C1D95]`} style={{ textDecoration: "none" }}>
                        <Star className="w-3.5 h-3.5" aria-hidden /> Donner un avis
                      </Link>
                    )}
                    <Link href={`/missions/${m.id}/contract`} className={TABLE_BTN} style={{ textDecoration: "none" }}>
                      <FileText className="w-3.5 h-3.5" aria-hidden /> Contrat
                    </Link>
                    <Link href={`/missions/${m.id}`} className={TABLE_BTN} style={{ textDecoration: "none" }}>
                      <Eye className="w-3.5 h-3.5" aria-hidden /> Fiche
                    </Link>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </TableFrame>
      )}
    </div>
  );
}
