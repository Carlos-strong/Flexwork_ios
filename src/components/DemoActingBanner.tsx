"use client";

import { useState } from "react";

/**
 * Bandeau du pilotage d'un compte de démonstration (2026-12-28, src/lib/demo-accounts.ts) :
 * affiché sur toutes les pages tant que le superviseur agit au nom d'un compte démo.
 */
export function DemoActingBanner({ name }: { name: string }) {
  const [busy, setBusy] = useState(false);
  async function stop() {
    setBusy(true);
    await fetch("/api/demo/stop", { method: "POST" }).catch(() => null);
    window.location.href = "/admin/comptes-demo";
  }
  return (
    <div className="sticky top-0 z-[60] flex flex-wrap items-center justify-center gap-x-3 gap-y-1 bg-[#4C1D95] px-4 py-2 text-center text-[13px] font-medium text-white">
      <span>🎭 Mode démo : vous agissez en tant que <strong>{name}</strong>.</span>
      <button
        onClick={stop}
        disabled={busy}
        className="rounded-md bg-white/15 px-2.5 py-1 font-semibold transition hover:bg-white/25 disabled:opacity-60"
      >
        {busy ? "Retour…" : "Revenir à l'administration"}
      </button>
    </div>
  );
}
