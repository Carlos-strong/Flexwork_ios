"use client";

import { useCallback, useEffect, useState } from "react";
import { RefreshCw, Undo2 } from "lucide-react";
import { useCanActIn } from "@/components/admin/admin-role-context";
import {
  AdminCard,
  AdminEmpty,
  AdminNotice,
  AdminPageHeader,
  KpiStrip,
  btnPrimary,
  btnSecondary,
  fetchJson,
  tableCell,
  tableHead,
  IconAction,
} from "@/components/admin/admin-ui";

type AbandonItem = {
  id: string;
  titre: string;
  defaultKind: "contre_signature" | "financement";
  defaultPspIncident: boolean;
  annuleeAt: string;
  abandonVoidedAt: string | null;
  abandonVoidReason: string | null;
  counted: boolean;
  client: { email: string; firstname: string | null; lastname: string | null } | null;
  clientStanding: { count: number; prefundingRequired: boolean; suspendedUntil: string | null };
};

const KIND_LABEL: Record<AbandonItem["defaultKind"], string> = {
  contre_signature: "Contre-signature non faite",
  financement: "Fonds non déposés",
};

/**
 * Abandons clients (2026-11-27, consigne « garantie de signature et de financement », étape 4) :
 * sélections annulées faute de contre-signature ou de financement dans le délai. Le support
 * examine les comptes suspendus et peut retirer un abandon contesté — l'engagement reste annulé,
 * seul le compteur change. Geste motivé, journalisé, client prévenu.
 */
export default function AbandonsPage() {
  const canAct = useCanActIn("signalements", "signalements-abandons");
  const [items, setItems] = useState<AbandonItem[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [voiding, setVoiding] = useState<AbandonItem | null>(null);
  const [note, setNote] = useState("");
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetchJson<{ items: AbandonItem[] }>("/api/admin/abandons");
    if (res.ok) setItems(res.data.items);
    setLoading(false);
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  async function voidAbandon() {
    if (!voiding || note.trim().length < 10) return;
    const res = await fetch(`/api/admin/abandons/${voiding.id}/void`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ justification: note.trim() }),
    });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      setFeedback({ ok: false, text: d.error === "already_voided" ? "Cet abandon a déjà été retiré." : "Le retrait n’a pas pu être enregistré." });
      return;
    }
    setFeedback({ ok: true, text: "Abandon retiré du compteur. Le client a été prévenu." });
    setVoiding(null);
    setNote("");
    load();
  }

  const counted = items?.filter((i) => i.counted).length ?? 0;
  const suspended = new Set(items?.filter((i) => i.clientStanding.suspendedUntil).map((i) => i.client?.email)).size;

  return (
    <div className="space-y-5">
      <AdminPageHeader
        icon="⏱️"
        title="Abandons clients"
        subtitle="Sélections annulées automatiquement faute de contre-signature ou de financement, sur 12 mois. Retirer un abandon ne réactive pas l’engagement."
        readOnly={!canAct}
        actions={
          <button onClick={load} className={btnSecondary}>
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
            {loading ? "Actualisation…" : "Actualiser"}
          </button>
        }
      />
      <KpiStrip
        items={[
          { icon: "📉", label: "Abandons comptés", value: counted, hint: "sur 12 mois" },
          { icon: "⛔", label: "Comptes suspendus", value: suspended, hint: "à examiner", tone: suspended > 0 ? "amber" : "neutral" },
        ]}
      />
      {feedback && <AdminNotice tone={feedback.ok ? "green" : "red"}>{feedback.text}</AdminNotice>}

      <AdminCard padded={false}>
        {items === null ? (
          <div className="p-5 text-[14px] text-[#9A93A8]">Chargement…</div>
        ) : items.length === 0 ? (
          <div className="p-5">
            <AdminEmpty>Aucun abandon sur les 12 derniers mois.</AdminEmpty>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="rt w-full">
              <thead className="border-b border-[#E7E2F0] bg-[#F6F5FA]">
                <tr>
                  <th className={tableHead}>Date</th>
                  <th className={tableHead}>Client</th>
                  <th className={tableHead}>Mission</th>
                  <th className={tableHead}>Situation du client</th>
                  <th className={`${tableHead} text-right`}>{canAct ? "Contestation" : ""}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7E2F0]">
                {items.map((i) => (
                  <tr key={i.id} className="align-top">
                    <td className={`${tableCell} whitespace-nowrap`}>{new Date(i.annuleeAt).toLocaleDateString("fr-FR")}</td>
                    <td className={tableCell}>
                      {[i.client?.firstname, i.client?.lastname].filter(Boolean).join(" ") || "—"}
                      <div className="text-[12px] text-[#9A93A8]">{i.client?.email}</div>
                    </td>
                    <td className={`${tableCell} max-w-[320px]`}>
                      {i.titre}
                      <div className="text-[13px] text-[#6B6478]">{KIND_LABEL[i.defaultKind]}</div>
                      {i.defaultPspIncident && <div className="text-[13px] text-[#1D4ED8]">Incident PSP : non compté</div>}
                      {i.abandonVoidedAt && (
                        <p className="mt-1 rounded-lg bg-[#F6F5FA] px-2.5 py-1.5 text-[13px] text-[#6B6478]">
                          Retiré le {new Date(i.abandonVoidedAt).toLocaleDateString("fr-FR")} : {i.abandonVoidReason}
                        </p>
                      )}
                    </td>
                    <td className={tableCell}>
                      {i.clientStanding.count} compté{i.clientStanding.count > 1 ? "s" : ""}
                      {i.clientStanding.suspendedUntil ? (
                        <div className="text-[13px] font-semibold text-[#B42318]">
                          Publication suspendue jusqu’au {new Date(i.clientStanding.suspendedUntil).toLocaleDateString("fr-FR")}
                        </div>
                      ) : i.clientStanding.prefundingRequired ? (
                        <div className="text-[13px] text-[#B45309]">Financement immédiat exigé (délai réduit)</div>
                      ) : null}
                    </td>
                    <td className={`${tableCell} text-right`}>
                      {canAct && i.counted && (
                        <IconAction label="Retirer l’abandon" onClick={() => setVoiding(i)}>
                          <Undo2 size={16} />
                        </IconAction>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </AdminCard>

      {voiding && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 p-4" onClick={() => setVoiding(null)}>
          <div className="w-full max-w-md rounded-[16px] border border-[#E7E2F0] bg-white p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-[16px] font-semibold">Retirer cet abandon</h2>
            <p className="mt-1 text-[14px] text-[#6B6478]">
              « {voiding.titre} » cessera de compter pour ce client. L’engagement reste annulé.
            </p>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={4}
              placeholder="Motif de la contestation acceptée (10 caractères au moins) — il figure au journal d’audit."
              className="mt-3 w-full rounded-lg border border-[#E7E2F0] p-3 text-[14px] outline-none focus:border-[#4C1D95]"
            />
            <div className="mt-3 flex justify-end gap-2">
              <button onClick={() => setVoiding(null)} className={btnSecondary}>
                Annuler
              </button>
              <button onClick={voidAbandon} disabled={note.trim().length < 10} className={btnPrimary}>
                Retirer
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
