"use client";
import { useEffect, useMemo, useState } from "react";
import { fetchDedupe } from "@/lib/fetch-dedupe";
import { PenLine, ShoppingCart } from "lucide-react";
import { TableFrame, TABLE_BTN, TBODY, THEAD_ROW, useListView, ViewToggle } from "@/components/dashboard/table-view";
import { Avatar } from "@/components/avatar";
import { timeAgo } from "@/lib/time-ago";

// ---------------------------------------------------------------------------
// Liste des commandes Gig — servie aux DEUX rubriques « Offres » du sidebar :
//   - `as="provider"` : commandes reçues sur ses Gigs (dashboard prestataire).
//   - `as="client"`   : commandes qu'il a passées (dashboard client).
// Un seul composant plutôt que deux quasi identiques : seuls le filtre serveur
// (GET /api/gigs/orders?as=…), les libellés et l'interlocuteur affiché changent.
// Le détail (signatures + QR) s'ouvre en place via `onOpenOrder` — il n'y a plus de page
// /gigs/commandes/[orderId], tout reste dans la rubrique.
// ---------------------------------------------------------------------------

type GigOrderItem = {
  id: string;
  gigId: string;
  titre: string;
  domaine: string;
  montant: number;
  currency: string;
  status: string;
  createdAt: string;
  clientSignedAt: string | null;
  providerSignedAt: string | null;
  refundedAt: string | null;
  counterpart: { id: string; name: string; avatarUrl: string | null };
};

// Le libellé d'un même statut diffère selon le côté : « à vous de signer » ne s'adresse au
// prestataire qu'en `client_signed`, et au client qu'en `created`.
const STATUS_LABEL: Record<"provider" | "client", Record<string, string>> = {
  provider: {
    created: "En attente de signature client",
    client_signed: "Client signé — à vous de signer (24h)",
    active: "Engagée",
    completed: "Terminée",
    cancelled: "Annulée",
    refunded: "Remboursée",
  },
  client: {
    created: "À signer — votre signature engage le séquestre",
    client_signed: "Signée — en attente du prestataire (24h)",
    active: "Engagée",
    completed: "Terminée",
    cancelled: "Annulée",
    refunded: "Remboursée — délai dépassé",
  },
};

const ORDER_STATUS_STYLE: Record<string, string> = {
  created: "bg-[#DBEAFE] text-[#1D4ED8] border-[#BFDBFE]",
  client_signed: "bg-[#FEF9C3] text-[#854D0E] border-[#FDE68A]",
  active: "bg-[#E7F7EF] text-[#047857] border-[#BBF7D0]",
  completed: "bg-[#191224] text-white border-[#191224]",
  cancelled: "bg-[#FEECEB] text-[#B42318] border-[#FECACA]",
  refunded: "bg-[#EFEAF8] text-[#4A4258] border-[#E7E2F0]",
};

export default function GigOrdersPanel({
  as = "provider",
  onOpenOrder,
}: {
  as?: "provider" | "client";
  onOpenOrder: (orderId: string) => void;
}) {
  const isClient = as === "client";
  const [orders, setOrders] = useState<GigOrderItem[] | null>(null);
  // Côté client, tableau par défaut (2026-11-25) comme /missions/[id]/proposals ; le
  // prestataire garde sa liste de cartes.
  const [clientView, setView] = useListView("fw:client-orders-view");
  const view = isClient ? clientView : "cards";

  useEffect(() => {
    fetchDedupe(`/api/gigs/orders${isClient ? "?as=client" : ""}`)
      .then((r) => (r.ok ? r.json() : { items: [] }))
      .then((d) => setOrders(d.items ?? []))
      .catch(() => setOrders([]));
  }, [isClient]);

  const stats = useMemo(
    () => ({
      total: orders?.length ?? 0,
      // Côté client, « à signer » = commandes créées non encore signées par lui (1/2).
      // Côté prestataire, « à signer » = commandes déjà signées par le client (2/2, 24h).
      aSigner: orders?.filter((o) => (isClient ? o.status === "created" : o.status === "client_signed")).length ?? 0,
      actives: orders?.filter((o) => o.status === "active").length ?? 0,
      terminees: orders?.filter((o) => o.status === "completed").length ?? 0,
      // Montant brut des commandes ENGAGÉES ou terminées. Ce n'est jamais un solde interne :
      // le séquestre est une instruction au PSP (GigOrderEscrowOperation).
      ca: orders?.filter((o) => o.status === "active" || o.status === "completed").reduce((s, o) => s + o.montant, 0) ?? 0,
    }),
    [orders, isClient]
  );

  const statCards = [
    { label: "Commandes", value: stats.total, sub: "au total", color: "border-gray-800", text: "" },
    { label: "À signer", value: stats.aSigner, sub: isClient ? "en attente de vous" : "sous 24h", color: "border-[#6D28D9]", text: "text-[#6D28D9]" },
    { label: "Engagées", value: stats.actives, sub: "livraison en cours", color: "border-[#4C1D95]", text: "text-[#4C1D95]" },
    { label: "Terminées", value: stats.terminees, sub: "livrées", color: "border-[#191224]", text: "" },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 flex-1">
        <h2 className="text-[18px] font-extrabold text-[#191224]">{isClient ? "Mes commandes" : "Commandes reçues"}</h2>
        <p className="text-[13px] text-gray-500 mt-1">
          {isClient
            ? "Les Gigs que vous avez achetés. Vous signez en premier — les fonds passent alors sous séquestre — puis le prestataire accepte sous 24h, sinon vous êtes remboursé automatiquement."
            : "Les achats de tes Gigs. Le client signe en premier ; tu contre-signes sous 24h, sinon remboursement automatique."}
        </p>
      </div>
      {isClient && <ViewToggle view={view} onChange={setView} label="Présentation des commandes" />}
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {statCards.map((s) => (
          <div key={s.label} className={`bg-white rounded-[16px] p-4 border-l-4 ${s.color} shadow-[0_1px_3px_rgba(0,0,0,0.05)]`}>
            <div className="text-[11px] font-bold tracking-widest text-gray-400 uppercase">{s.label}</div>
            <div className="text-[24px] font-extrabold mt-1 text-[#191224]">{s.value}</div>
            <div className={`text-[11px] mt-1 ${s.text || "text-gray-400"}`}>{s.sub}</div>
          </div>
        ))}
      </div>

      {stats.ca > 0 && (
        <div className="bg-[#F0EAFF] border border-[#4C1D95]/20 rounded-[16px] px-4 py-3 text-[13px] text-[#065f46]">
          💰 <strong>{stats.ca.toLocaleString("fr-FR")} FCFA</strong> {isClient ? "de commandes engagées ou terminées." : "de commandes engagées ou terminées."}
        </div>
      )}

      {orders === null ? (
        <div className="bg-white rounded-[20px] p-10 text-center text-[13px] text-gray-400">Chargement…</div>
      ) : orders.length === 0 ? (
        <div className="bg-white rounded-[20px] border border-gray-100 p-12 text-center">
          <div className="text-4xl mb-3">🛒</div>
          <p className="text-[14px] text-zinc-500 font-medium">Aucune commande pour l&apos;instant.</p>
          <p className="text-[12px] text-zinc-400 mt-1">
            {isClient
              ? "Parcourez le catalogue pour commander un Gig."
              : "Une commande apparaîtra ici dès qu'un client achète un de tes Gigs."}
          </p>
        </div>
      ) : view === "table" ? (
        <TableFrame minWidth={860}>
          <thead>
            <tr className={THEAD_ROW}>
              <th scope="col" className="text-left font-semibold py-3 px-4">Service</th>
              <th scope="col" className="text-left font-semibold py-3 px-3">Prestataire</th>
              <th scope="col" className="text-left font-semibold py-3 px-3">Statut</th>
              <th scope="col" className="text-right font-semibold py-3 px-3">Montant</th>
              <th scope="col" className="text-right font-semibold py-3 px-3">Commandée</th>
              <th scope="col" className="text-right font-semibold py-3 px-4">Actions</th>
            </tr>
          </thead>
          <tbody className={TBODY}>
            {orders.map((o) => {
              // Signature 1/2 attendue du client : l'action est mise en avant.
              const toSign = o.status === "created";
              return (
                <tr key={o.id} className={`align-middle ${o.status === "cancelled" || o.status === "refunded" ? "opacity-60" : ""}`}>
                  <td className="py-3 px-4">
                    <div className="font-bold text-[#191224] line-clamp-2 max-w-[260px]">{o.titre}</div>
                    <div className="mt-0.5 text-[12px] text-[#6B6478] flex items-center gap-1.5">
                      <span className="truncate max-w-[160px]">{o.domaine}</span>
                      <span className="font-mono text-[10.5px] text-[#9A93A8]">#{o.id.slice(-6).toUpperCase()}</span>
                    </div>
                  </td>
                  <td className="py-3 px-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Avatar src={o.counterpart.avatarUrl} initials={o.counterpart.name.charAt(0)} size={32} gradient="from-[#6D28D9] to-[#B42318]" />
                      <span className="font-semibold text-[#191224] truncate max-w-[160px]">{o.counterpart.name}</span>
                    </div>
                  </td>
                  <td className="py-3 px-3">
                    <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-bold border max-w-[240px] ${ORDER_STATUS_STYLE[o.status] ?? "bg-gray-100"}`}>
                      {STATUS_LABEL[as][o.status] ?? o.status}
                    </span>
                  </td>
                  <td className="py-3 px-3 text-right font-bold text-[#047857] whitespace-nowrap">
                    {o.montant.toLocaleString("fr-FR")} {o.currency === "XOF" ? "FCFA" : o.currency}
                  </td>
                  <td className="py-3 px-3 text-right text-[12.5px] text-[#6B6478] whitespace-nowrap">{timeAgo(o.createdAt)}</td>
                  <td className="py-3 px-4 text-right">
                    {toSign ? (
                      <button
                        type="button"
                        onClick={() => onOpenOrder(o.id)}
                        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-[#4C1D95] text-white text-[12.5px] font-bold hover:bg-[#3B1578] whitespace-nowrap"
                      >
                        <PenLine className="w-3.5 h-3.5" aria-hidden /> Signer
                      </button>
                    ) : (
                      <button type="button" onClick={() => onOpenOrder(o.id)} className={TABLE_BTN}>
                        Voir la commande
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </TableFrame>
      ) : (
        <div className="flex flex-col gap-3">
          {orders.map((o) => (
            <div key={o.id} className="group bg-white rounded-[20px] p-5 border border-gray-100 hover:shadow-lg hover:border-violet-100 transition-all flex flex-col sm:flex-row sm:items-center gap-4">
              <div className="flex-1 min-w-0">
                <div className="flex justify-between items-start gap-3">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className={`rounded-full px-3 py-1 text-[11px] font-bold border ${ORDER_STATUS_STYLE[o.status] ?? "bg-gray-100"}`}>
                      {STATUS_LABEL[as][o.status] ?? o.status}
                    </span>
                    <span className="text-[10px] text-gray-400 font-mono">#{o.id.slice(-6).toUpperCase()}</span>
                  </div>
                  <span className="text-[10px] text-gray-400 font-medium whitespace-nowrap">{timeAgo(o.createdAt)}</span>
                </div>
                <h3 className="font-bold text-[14px] mt-3 leading-snug group-hover:text-[#6D28D9] transition-colors line-clamp-2">{o.titre}</h3>
                <div className="text-[12px] text-gray-500 mt-1 flex items-center gap-2">
                  <span className="truncate">{o.domaine}</span>
                  <span className="w-1 h-1 bg-gray-300 rounded-full shrink-0" />
                  <span className="font-bold text-[#191224] shrink-0">{o.montant.toLocaleString("fr-FR")} {o.currency}</span>
                </div>
                <div className="flex items-center gap-2 mt-4">
                  <Avatar src={o.counterpart.avatarUrl} initials={o.counterpart.name.charAt(0)} size={28} gradient="from-[#6D28D9] to-[#B42318]" />
                  <div className="text-[12px]">
                    <span className="font-semibold text-[#191224]">{o.counterpart.name}</span>{" "}
                    <span className="text-gray-400">· {isClient ? "prestataire" : "commande"}</span>
                  </div>
                </div>
              </div>
              <div className="sm:w-[150px] shrink-0">
                <button
                  onClick={() => onOpenOrder(o.id)}
                  className="w-full bg-[#191224] hover:bg-black text-white rounded-full py-2 text-[12px] font-bold transition text-center"
                >
                  Voir la commande
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="flex items-center gap-2 text-[12px] text-gray-400">
        <ShoppingCart className="w-4 h-4" /> Signature inversée : client 1/2, prestataire 2/2 sous 24h — sinon remboursement automatique.
      </div>
    </div>
  );
}
