"use client";

// File d'alerte rouge du démarrage (2026-12-29, src/lib/start-alerts.ts) : signalements de
// non-démarrage à trancher, puis missions en retard que personne n'a encore signalées.
import { useCallback, useEffect, useState } from "react";
import { btnDanger, btnSecondary, fetchJson, formatXof } from "@/components/admin/admin-ui";

type Person = { name: string; tel: string | null };
type PartyFile = { text: string; pieces: { name: string; url: string }[] } | null;
type Report = {
  id: string;
  mission: { id: string; titre: string; urgent: boolean };
  client: Person;
  provider: Person;
  reportedAt: string;
  startDueAt: string | null;
  responseDueAt: string | null;
  response: "nouvelle_date" | "desistement" | "contestation" | null;
  proposedStartAt: string | null;
  dateDeclined: boolean;
  clientFile: PartyFile;
  providerFile: PartyFile;
  held: number;
  reserve: number;
  toDecide: boolean;
  blocker: string | null;
};
type Late = { id: string; titre: string; urgent: boolean; startDueAt: string; client: Person; provider: Person; reserve: number };
type Data = { reports: Report[]; late: Late[]; lateTotal: number };

const fmt = (iso: string) => new Date(iso).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
function gap(iso: string): string {
  const min = Math.round(Math.abs(new Date(iso).getTime() - Date.now()) / 60_000);
  return min < 60 ? `${min} min` : min < 48 * 60 ? `${Math.floor(min / 60)} h` : `${Math.floor(min / 1440)} j`;
}
function situation(r: Report): string {
  if (r.dateDeclined) return "Nouvelle date refusée par le client";
  if (r.response === "contestation") return "Le prestataire s'est expliqué";
  const past = !!r.responseDueAt && new Date(r.responseDueAt).getTime() <= Date.now();
  if (r.response === "nouvelle_date") return `Date proposée : ${r.proposedStartAt ? fmt(r.proposedStartAt) : "—"}, ${past ? "sans réponse du client" : "le client doit répondre"}`;
  if (!r.responseDueAt) return "En attente du prestataire";
  return past ? `Sans réponse, délai dépassé de ${gap(r.responseDueAt)}` : `Réponse attendue dans ${gap(r.responseDueAt)}`;
}
const Tel = ({ p }: { p: Person }) => <>{p.name}{p.tel && <> · <a href={`tel:${p.tel}`} className="text-[#4C1D95] underline">{p.tel}</a></>}</>;
const Reserve = ({ n }: { n: number }) => <>{n === 0 ? "réserve vide" : `${n} en réserve`}</>;

function PartyBlock({ title, file }: { title: string; file: PartyFile }) {
  return (
    <div className="min-w-0 rounded-lg bg-[#F6F5FA] p-3">
      <p className="text-[13px] font-semibold">{title}</p>
      <p className="mt-0.5 whitespace-pre-line break-words text-[#4A4258]">{file?.text ?? "Aucune explication."}</p>
      {file?.pieces.map((p) => (
        <a key={p.url} href={p.url} target="_blank" rel="noreferrer" className="mt-1 block truncate text-[#4C1D95] underline">{p.name}</a>
      ))}
    </div>
  );
}

function ReportCard({ r, canAct, onDone }: { r: Report; canAct: boolean; onDone: (text: string) => void }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reasonOk = reason.trim().length >= 20;

  async function decide(established: boolean) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/mediations/${r.id}/non-start`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ established, reason }) });
      if (res.ok) onDone(established ? "Non-démarrage constaté : contrat résilié, remboursement lancé." : "Signalement écarté : la mission reprend.");
      else setError((await res.json().catch(() => ({}))).message ?? "La décision n'a pas été enregistrée.");
    } catch {
      setError("Connexion perdue. Réessayez.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="space-y-3 px-4 py-4 text-[14px] lg:px-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold">{r.mission.titre}{r.mission.urgent && <span className="ml-2 text-[13px] text-[#B42318]">Urgent</span>}</h3>
          <p className="text-[13px] text-[#6B6478]">Signalé le {fmt(r.reportedAt)}{r.startDueAt && ` · démarrage attendu le ${fmt(r.startDueAt)}`} · {formatXof(r.held)} gelés · <Reserve n={r.reserve} /></p>
        </div>
        <span className={`rounded-full px-2.5 py-1 text-[13px] font-semibold ${r.toDecide ? "bg-[#FEECEB] text-[#B42318]" : "bg-[#FFF6E3] text-[#92400E]"}`}>{r.toDecide ? "À trancher" : "En attente"}</span>
      </div>
      <p>{situation(r)}</p>
      <p className="text-[13px] text-[#6B6478]">Client : <Tel p={r.client} /><br />Prestataire : <Tel p={r.provider} /></p>
      <div className="grid gap-3 sm:grid-cols-2">
        <PartyBlock title="Le client" file={r.clientFile} />
        <PartyBlock title="Le prestataire" file={r.providerFile} />
      </div>
      {canAct && (
        <div className="space-y-2">
          <label className="block text-[13px] font-medium text-[#4A4258]">
            Motif, transmis aux deux parties
            <textarea rows={2} maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} className="mt-1 w-full rounded-lg border border-[#E7E2F0] px-3 py-2 text-[14px] focus:border-[#4C1D95] focus:outline-none focus:ring-2 focus:ring-[#4C1D95]/20" />
          </label>
          {r.blocker && <p className="text-[13px] text-[#92400E]">Résiliation indisponible. {r.blocker}</p>}
          {error && <p role="alert" className="text-[#B42318]">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy || !reasonOk || !!r.blocker} onClick={() => decide(true)} className={btnDanger}>Constater, résilier et rembourser</button>
            <button type="button" disabled={busy || !reasonOk} onClick={() => decide(false)} className={btnSecondary}>Écarter le signalement</button>
          </div>
        </div>
      )}
    </article>
  );
}

export function StartAlerts({ canAct, refreshKey, onChanged }: { canAct: boolean; refreshKey: number; onChanged: () => void }) {
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const load = useCallback(async () => {
    const res = await fetchJson<Data>("/api/admin/start-alerts");
    setFailed(!res.ok);
    if (res.ok) setData(res.data);
  }, []);
  useEffect(() => {
    load().catch(() => setFailed(true));
  }, [load, refreshKey]);

  const count = data ? data.reports.length + data.lateTotal : 0;
  return (
    <section aria-labelledby="start-alerts" className={`overflow-hidden rounded-xl border bg-white ${count > 0 ? "border-[#FECACA]" : "border-[#E7E2F0]"}`}>
      <div className={`flex items-center justify-between gap-2 border-b px-4 py-3 lg:px-5 ${count > 0 ? "border-[#FECACA] bg-[#FEECEB]" : "border-[#EFEAF8]"}`}>
        <h2 id="start-alerts" className="text-[14px] font-semibold">Alertes de démarrage</h2>
        {data && <span className="text-[13px] text-[#6B6478]">{data.reports.filter((r) => r.toDecide).length} à trancher · {data.lateTotal} en retard</span>}
      </div>
      {done && <p role="status" className="border-b border-[#EFEAF8] bg-[#EAF1FF] px-4 py-2.5 text-[14px] text-[#1D4ED8] lg:px-5">{done}</p>}
      {failed && <p className="px-5 py-6 text-center text-[14px] text-[#B42318]">Les alertes n&apos;ont pas pu être chargées.</p>}
      {!failed && data && count === 0 && <p className="px-5 py-6 text-center text-[14px] text-[#6B6478]">Aucun retard de démarrage.</p>}
      {data && data.reports.length > 0 && (
        <div className="divide-y divide-[#EFEAF8]">
          {data.reports.map((r) => (
            <ReportCard key={r.id} r={r} canAct={canAct} onDone={(t) => { setDone(t); void load(); onChanged(); }} />
          ))}
        </div>
      )}
      {data && data.late.length > 0 && (
        <div className="border-t border-[#EFEAF8] px-4 py-4 text-[14px] lg:px-5">
          <h3 className="font-semibold">En retard, pas encore signalées</h3>
          <ul className="mt-2 divide-y divide-[#EFEAF8]">
            {data.late.map((m) => (
              <li key={m.id} className="py-2">
                <span className="font-medium">{m.titre}</span>{m.urgent && <span className="ml-2 text-[13px] text-[#B42318]">Urgent</span>}
                <span className="block text-[13px] text-[#6B6478]">Retard : {gap(m.startDueAt)} · <Reserve n={m.reserve} /> · Prestataire : <Tel p={m.provider} /> · Client : <Tel p={m.client} /></span>
              </li>
            ))}
          </ul>
          {data.lateTotal > data.late.length && <p className="mt-2 text-[13px] text-[#6B6478]">Les {data.late.length} plus anciennes sur {data.lateTotal}.</p>}
        </div>
      )}
    </section>
  );
}
