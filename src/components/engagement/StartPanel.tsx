"use client";

// Démarrage d'une mission financée (2026-12-29, src/lib/mission-start-rules.ts). Le prestataire
// signale qu'il a commencé, le client le confirme. Rien ne s'affiche une fois le démarrage acquis.
import { useCallback, useEffect, useState } from "react";
import { Flag } from "lucide-react";
import { NonStartCard, NonStartForm, type NonStartReportView } from "@/components/engagement/NonStartReport";

type StartState = {
  role: "client" | "provider";
  status: string;
  startDueAt: string | null;
  startedAt: string | null;
  startConfirmedAt: string | null;
  tacitAt: string | null;
  secured: boolean;
  canReport: boolean;
  report: NonStartReportView | null;
};

const fmt = (iso: string) =>
  new Date(iso).toLocaleString("fr-FR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });

const BTN = "inline-flex items-center rounded-full bg-[#4C1D95] px-4 py-2 text-[14px] font-semibold text-white hover:bg-[#3B1578] disabled:opacity-50";

export function StartPanel({ missionId, refreshKey, onChanged }: { missionId: string; refreshKey?: string; onChanged?: () => void }) {
  const [s, setS] = useState<StartState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reporting, setReporting] = useState(false);

  const load = useCallback(async () => {
    const r = await fetch(`/api/missions/${missionId}/start`, { cache: "no-store" });
    setS(r.ok ? await r.json() : null);
  }, [missionId]);
  useEffect(() => {
    load().catch(() => {});
  }, [load, refreshKey]);

  async function act() {
    setBusy(true);
    setError(null);
    try {
      const r = await fetch(`/api/missions/${missionId}/start`, { method: "POST" });
      if (!r.ok) {
        const d = await r.json().catch(() => ({}));
        setError(d.message ?? "L'action n'a pas abouti. Réessayez.");
      }
      await load();
      if (r.ok) onChanged?.();
    } catch {
      setError("Connexion perdue. Réessayez.");
    } finally {
      setBusy(false);
    }
  }

  // Signalement ouvert, ou contrat résilié à son issue (2026-12-29, src/lib/non-start.ts).
  if (s?.report && (s.report.open || s.status === "remboursee")) {
    return (
      <NonStartCard
        missionId={missionId}
        role={s.role}
        report={s.report}
        onDone={async () => {
          await load();
          onChanged?.();
        }}
      />
    );
  }
  if (!s || s.secured || !["fonds_sous_sequestre", "en_cours", "livrable_soumis"].includes(s.status)) return null;
  const provider = s.role === "provider";
  const waiting = !s.startedAt;
  // Une mission déjà avancée sans démarrage enregistré n'a rien à proposer ici.
  if (waiting && s.status !== "fonds_sous_sequestre") return null;
  const late = waiting && !!s.startDueAt && new Date(s.startDueAt).getTime() <= Date.now();

  const title = waiting
    ? late
      ? "Démarrage en retard"
      : s.startDueAt
        ? `Démarrage attendu avant le ${fmt(s.startDueAt)}`
        : "Démarrage attendu"
    : provider
      ? "Démarrage signalé"
      : "Le prestataire a démarré";
  const detail = waiting
    ? provider
      ? "Les fonds sont sous séquestre. Signalez votre démarrage dès que vous commencez."
      : late
        ? `Le prestataire devait démarrer avant le ${fmt(s.startDueAt!)}. Il a été relancé. Sans nouvelles de sa part, signalez-le : les fonds seront gelés et il devra répondre.`
        : "Vous serez prévenu dès que le prestataire commence."
    : provider
      ? `Le client doit le confirmer. Sans réponse, il est confirmé automatiquement dès que vous soumettez une preuve, et au plus tard le ${fmt(s.tacitAt!)}.`
      : `Confirmez-le. Sans réponse de votre part, il est confirmé automatiquement dès qu'une preuve vous est soumise, et au plus tard le ${fmt(s.tacitAt!)}. Si personne n'a commencé, signalez-le.`;
  const action = provider ? (waiting ? "J'ai démarré" : null) : waiting ? null : "Confirmer le démarrage";

  return (
    <div
      role="status"
      className={`rounded-xl border p-4 text-[14px] ${late ? "border-[#FECACA] bg-[#FEECEB] text-[#991B1B]" : "border-[#4C1D95]/25 bg-[#4C1D95]/5 text-[#3F3850]"}`}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <Flag className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <div>
            <p className="font-semibold">{title}</p>
            <p className="mt-0.5 leading-relaxed">{detail}</p>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-3">
          {s.canReport && !reporting && (
            <button type="button" onClick={() => setReporting(true)} className="font-semibold underline">
              Signaler le non-démarrage
            </button>
          )}
          {action && (
            <button type="button" onClick={act} disabled={busy} className={BTN}>
              {action}
            </button>
          )}
        </div>
      </div>
      {error && <p className="mt-2 text-[#B42318]">{error}</p>}
      {reporting && (
        <NonStartForm
          missionId={missionId}
          onCancel={() => setReporting(false)}
          onDone={async () => {
            setReporting(false);
            await load();
            onChanged?.();
          }}
        />
      )}
    </div>
  );
}
