"use client";

// Prestataire en réserve sur une annonce close (2026-12-29) : ce que cela implique, et le bouton
// pour en sortir (POST /api/missions/[id]/reserve/decline), sans conséquence.
import { useState } from "react";

export function ReservePanel({ missionId, reserveUntil, onChanged }: { missionId: string; reserveUntil: string; onChanged: () => void }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function decline() {
    setBusy(true);
    setError(null);
    try {
      const r = await fetch(`/api/missions/${missionId}/reserve/decline`, { method: "POST" });
      if (r.ok) onChanged();
      else setError((await r.json().catch(() => ({}))).message ?? "L'action n'a pas abouti. Réessayez.");
    } catch {
      setError("Connexion perdue. Réessayez.");
    } finally {
      setBusy(false);
    }
  }

  const until = new Date(reserveUntil).toLocaleDateString("fr-FR", { day: "numeric", month: "long" });
  return (
    <div role="status" className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-4 text-[14px] text-[#78350F]">
      <p className="font-semibold">Vous êtes en réserve pour cette mission</p>
      <p className="mt-0.5 leading-relaxed">
        Si le prestataire retenu se désiste ou ne démarre pas, le client pourra vous choisir. Votre prix reste valable
        jusqu&apos;au {until} au plus tard. Vous restez libre de candidater ailleurs.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        {confirming ? (
          <>
            <span>Quitter la réserve ? Aucune pénalité, mais vous ne pourrez pas y revenir.</span>
            <button type="button" onClick={decline} disabled={busy} className="rounded-full bg-[#78350F] px-4 py-2 font-semibold text-white disabled:opacity-50">
              Quitter la réserve
            </button>
            <button type="button" onClick={() => setConfirming(false)} disabled={busy} className="font-semibold underline">
              Rester en réserve
            </button>
          </>
        ) : (
          <button type="button" onClick={() => setConfirming(true)} className="rounded-full border border-[#78350F]/40 bg-white px-4 py-2 font-semibold hover:border-[#78350F]">
            Je ne suis plus disponible
          </button>
        )}
      </div>
      {error && <p className="mt-2 text-[#B42318]">{error}</p>}
    </div>
  );
}
