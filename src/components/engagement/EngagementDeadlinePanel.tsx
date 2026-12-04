"use client";

// Échéance en cours d'un engagement, ou cause de son annulation automatique, avec la relance
// (2026-11-27, src/lib/engagement-deadlines.ts). Affiché sur la page contrat aux deux parties.
//   - En attente (contrat généré / signé) : la date limite de l'étape attendue et qui doit agir.
//   - Annulé pour défaut : pourquoi ; après un défaut de financement, le client peut proposer une
//     relance, que le prestataire accepte dans le délai.
import { useCallback, useEffect, useState } from "react";
import { Clock, RotateCcw } from "lucide-react";

type MissionDeadlines = {
  status: string;
  firstSignatureDueAt: string | null;
  counterSignatureDueAt: string | null;
  fundingDueAt: string | null;
  defaultParty: string | null;
  defaultKind: string | null;
  relaunchProposedAt: string | null;
  relaunchExpiresAt: string | null;
};

const fmt = (iso: string) =>
  new Date(iso).toLocaleString("fr-FR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });

function remaining(iso: string): string {
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return "échéance atteinte";
  const h = Math.floor(ms / 3_600_000);
  if (h >= 24) return `${Math.floor(h / 24)} j ${h % 24} h restantes`;
  if (h >= 1) return `${h} h restantes`;
  return `${Math.max(1, Math.floor(ms / 60_000))} min restantes`;
}

const CANCEL_REASON: Record<string, string> = {
  premiere_signature: "le prestataire n'a pas signé le contrat dans le délai",
  contre_signature: "le client n'a pas contre-signé le contrat dans le délai",
  financement: "les fonds n'ont pas été déposés sous séquestre dans le délai",
};

export function EngagementDeadlinePanel({
  missionId,
  isClient,
  isProvider,
  signedByProvider,
}: {
  missionId: string;
  isClient: boolean;
  isProvider: boolean;
  /** Omis : lu sur le contrat (fiche mission, espace de validation). */
  signedByProvider?: boolean;
}) {
  const [m, setM] = useState<MissionDeadlines | null>(null);
  const [providerSigned, setProviderSigned] = useState<boolean | null>(signedByProvider ?? null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    const r = await fetch(`/api/missions/${missionId}`, { cache: "no-store" });
    if (!r.ok) return;
    const data: MissionDeadlines = await r.json();
    setM(data);
    if (signedByProvider === undefined && ["contrat_genere", "contrat_signe", "annulee"].includes(data.status)) {
      const c = await fetch(`/api/missions/${missionId}/contract`, { cache: "no-store" });
      if (c.ok) setProviderSigned(!!(await c.json()).providerSignedAt);
    }
  }, [missionId, signedByProvider]);
  useEffect(() => {
    load().catch(() => {});
  }, [load]);

  async function act(path: string, okText: string) {
    setBusy(true);
    setMsg(null);
    const r = await fetch(`/api/missions/${missionId}/${path}`, { method: "POST" });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (r.ok) {
      setMsg({ ok: true, text: okText });
      await load();
      if (path === "relaunch/accept") window.location.reload();
    } else {
      setMsg({ ok: false, text: d.message ?? "L'action n'a pas abouti. Réessayez." });
    }
  }

  if (!m) return null;

  // ── En attente : échéance de l'étape en cours ─────────────────────────────────────────
  let pending: { label: string; dueAt: string; mine: boolean } | null = null;
  if (m.status === "contrat_genere" && providerSigned === false && m.firstSignatureDueAt) {
    pending = { label: "Signature du prestataire", dueAt: m.firstSignatureDueAt, mine: isProvider };
  } else if (m.status === "contrat_genere" && providerSigned === true && m.counterSignatureDueAt) {
    pending = { label: "Contre-signature du client", dueAt: m.counterSignatureDueAt, mine: isClient };
  } else if (m.status === "contrat_signe" && m.fundingDueAt) {
    pending = { label: "Dépôt des fonds sous séquestre", dueAt: m.fundingDueAt, mine: isClient };
  }
  if (pending) {
    return (
      <div role="status" className="flex items-start gap-3 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-4 text-[13px] text-[#78350F]">
        <Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        <div className="leading-relaxed">
          <strong>{pending.label} — avant le {fmt(pending.dueAt)}</strong> ({remaining(pending.dueAt)}).{" "}
          {pending.mine
            ? "Passé ce délai, la sélection est annulée automatiquement."
            : "Passé ce délai, la sélection est annulée automatiquement, sans pénalité pour vous."}
        </div>
      </div>
    );
  }

  // ── Annulé pour défaut ────────────────────────────────────────────────────────────────
  if (m.status !== "annulee" || !m.defaultKind) return null;
  const relaunchOpen = !!m.relaunchExpiresAt && new Date(m.relaunchExpiresAt).getTime() > Date.now();
  const canRelaunch = m.defaultKind === "financement";
  return (
    <div className="space-y-2.5 rounded-xl border border-[#FECACA] bg-[#FEECEB] p-4 text-[13px] text-[#991B1B]">
      <p className="leading-relaxed">
        <strong>Sélection annulée automatiquement</strong> : {CANCEL_REASON[m.defaultKind] ?? "une échéance a été dépassée"}.
        {m.defaultParty === "client" && isProvider && " Aucune pénalité pour vous : vous êtes libre de candidater ailleurs."}
        {m.defaultParty === "prestataire" && isClient && " Aucune pénalité pour vous."}
        {" "}Le contrat et sa piste d&apos;audit restent consultables.
      </p>
      {canRelaunch && isClient && (
        relaunchOpen ? (
          <p className="text-[12.5px]">Relance proposée — le prestataire peut l&apos;accepter jusqu&apos;au {fmt(m.relaunchExpiresAt!)}.</p>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={() => act("relaunch", "Relance proposée au prestataire.")}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#4C1D95] px-4 py-2 text-[12.5px] font-semibold text-white hover:bg-[#3B1578] disabled:opacity-50"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden /> Proposer une relance au prestataire
          </button>
        )
      )}
      {canRelaunch && isProvider && relaunchOpen && (
        <div className="space-y-1.5">
          <p className="text-[12.5px]">Le client propose de relancer la mission. Vous pouvez accepter jusqu&apos;au {fmt(m.relaunchExpiresAt!)} ; il aura alors un nouveau délai pour déposer les fonds.</p>
          <button
            type="button"
            disabled={busy}
            onClick={() => act("relaunch/accept", "Relance acceptée.")}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#047857] px-4 py-2 text-[12.5px] font-semibold text-white hover:bg-[#065F46] disabled:opacity-50"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden /> Accepter la relance
          </button>
        </div>
      )}
      {msg && <p className={`text-[12.5px] ${msg.ok ? "text-[#047857]" : "text-[#B42318]"}`}>{msg.text}</p>}
    </div>
  );
}
