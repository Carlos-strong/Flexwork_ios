"use client";

// Raisons pour lesquelles le versement n'est pas (encore) effectif (2026-11-29) — affichage
// COMMUN aux pages qui indexent un versement. Règle et formulation : src/lib/payout-blockers.ts.
// `compact` : liste courte pour une carte ou une ligne de tableau ; sinon encadré détaillé.

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Clock, Info, X } from "lucide-react";
import type { PayoutBlocker } from "@/lib/payout-blockers";
import { fetchDedupe } from "@/lib/fetch-dedupe";

// Couleur WARNING unique pour tous les bandeaux de versement non effectif (2026-11-29) : ambre,
// quelle que soit la raison. Seule l'icône distingue ce qui demande un geste (alerte) de ce qui se
// dénoue seul (horloge) ou s'informe (info).
export const PAYOUT_WARNING = {
  box: "border-[#FCD34D] bg-[#FFF6E3]",
  title: "text-[#92400E]",
  text: "text-[#92400E]",
} as const;

const tone = (b: PayoutBlocker) => ({
  box: `${PAYOUT_WARNING.box} ${PAYOUT_WARNING.text}`,
  Icon: b.yours || b.code === "litige" || b.code.endsWith("refuse") || b.code === "identite_refusee" || b.code === "psp_refus" ? AlertTriangle : b.until || b.who === null ? Clock : Info,
});

export function PayoutBlockers({ blockers, compact = false, title = "Pourquoi le versement n'est pas encore effectif" }: { blockers: PayoutBlocker[] | null | undefined; compact?: boolean; title?: string }) {
  if (!blockers || blockers.length === 0) return null;

  if (compact) {
    return (
      <ul className="mt-1 space-y-0.5" aria-label="Raisons du versement non effectif">
        {blockers.map((b) => {
          const { Icon } = tone(b);
          return (
            <li key={b.code} className={`flex items-start gap-1 text-[11.5px] leading-snug ${PAYOUT_WARNING.text} ${b.yours ? "font-bold" : "font-medium"}`} title={b.detail}>
              <Icon className="w-3 h-3 mt-[2px] shrink-0" aria-hidden />
              <span>{b.label}</span>
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <section aria-label={title} className="space-y-2">
      <h2 className="text-[13px] font-bold text-[#191224]">{title}</h2>
      <ul className="space-y-2">
        {blockers.map((b) => {
          const { box, Icon } = tone(b);
          return (
            <li key={b.code} className={`rounded-xl border px-3.5 py-3 text-[13px] leading-relaxed ${box}`}>
              <div className="flex items-start gap-2">
                <Icon className="w-4 h-4 mt-0.5 shrink-0" aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">
                    {b.label}
                    {b.yours && <span className="ml-2 rounded-full bg-white/70 px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-wide">À vous</span>}
                  </p>
                  <p className="mt-0.5">{b.detail}</p>
                </div>
                {b.action && (
                  <Link
                    href={b.action.href}
                    className="shrink-0 self-center inline-flex items-center h-8 px-3 rounded-full bg-[#191224] text-white text-[12px] font-bold hover:bg-black whitespace-nowrap"
                    style={{ textDecoration: "none" }}
                  >
                    {b.action.label}
                  </Link>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Bandeau compact « Versement — en attente » (cartes, lignes de liste), couleur warning. */
export function PayoutBlockersBanner({ blockers, className = "" }: { blockers: PayoutBlocker[] | null | undefined; className?: string }) {
  if (!blockers || blockers.length === 0) return null;
  return (
    <div role="status" className={`rounded-2xl border px-3.5 py-2.5 ${PAYOUT_WARNING.box} ${className}`}>
      <div className={`flex items-center gap-1 text-[10.5px] font-bold uppercase tracking-widest ${PAYOUT_WARNING.title}`}>
        <AlertTriangle className="w-3 h-3" aria-hidden /> Versement — en attente
      </div>
      <PayoutBlockers blockers={blockers} compact />
    </div>
  );
}

/**
 * Fenêtre « Versement en attente — pourquoi ? » d'une mission (2026-11-29) : les raisons
 * DÉTAILLÉES (qui doit agir, échéance, geste proposé), ouvertes depuis une liste compacte.
 * Échap ou clic sur le fond la ferment ; le focus va au bouton Fermer à l'ouverture et revient
 * à l'élément d'origine à la fermeture.
 */
export function PayoutBlockersModal({
  title,
  blockers,
  missionHref,
  onClose,
}: {
  title: string;
  blockers: PayoutBlocker[];
  missionHref?: string;
  onClose: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    closeRef.current?.focus();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      previous?.focus?.();
    };
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="payout-modal-title">
      <div className="absolute inset-0 bg-[#191224]/45 backdrop-blur-sm" onClick={onClose} />
      <div className="relative flex w-full max-w-[560px] max-h-[90dvh] flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl bg-white shadow-[0_24px_70px_rgba(25,18,36,0.28)]">
        <div className={`flex items-start gap-3 border-b px-5 py-4 ${PAYOUT_WARNING.box} border-x-0 border-t-0`}>
          <AlertTriangle className={`mt-0.5 h-5 w-5 shrink-0 ${PAYOUT_WARNING.title}`} aria-hidden />
          <div className="min-w-0 flex-1">
            <h2 id="payout-modal-title" className={`text-[15px] font-bold ${PAYOUT_WARNING.title}`}>
              Versement en attente — pourquoi ?
            </h2>
            <p className="mt-0.5 truncate text-[12.5px] text-[#6B6478]" title={title}>{title}</p>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white/80 text-[#6B6478] hover:bg-white"
            aria-label="Fermer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-5">
          <PayoutBlockers blockers={blockers} title={`${blockers.length} raison${blockers.length > 1 ? "s" : ""}`} />
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#EFEAF8] px-5 py-3">
          {missionHref && (
            <Link
              href={missionHref}
              className="inline-flex h-9 items-center rounded-full border border-[#E7E2F0] bg-white px-4 text-[13px] font-bold text-[#191224] hover:border-[#4C1D95]"
              style={{ textDecoration: "none" }}
            >
              Ouvrir la mission
            </Link>
          )}
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 items-center rounded-full bg-[#191224] px-4 text-[13px] font-bold text-white hover:bg-black"
          >
            Fermer
          </button>
        </div>
      </div>
    </div>
  );
}

/** Variante autonome d'une page mission : lit GET /api/missions/[id]/payout-status. */
export function MissionPayoutBlockers({ missionId, refreshKey }: { missionId: string; refreshKey?: unknown }) {
  const [blockers, setBlockers] = useState<PayoutBlocker[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetchDedupe(`/api/missions/${missionId}/payout-status`)
      .then((r) => (r.ok ? r.json() : { blockers: [] }))
      .then((d) => !cancelled && setBlockers(d.blockers ?? []))
      .catch(() => !cancelled && setBlockers([]));
    return () => {
      cancelled = true;
    };
  }, [missionId, refreshKey]);
  return <PayoutBlockers blockers={blockers} />;
}
