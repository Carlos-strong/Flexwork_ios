"use client";

// Aperçu LECTURE SEULE d'un lot de preuves déjà soumis — ouvert depuis « Voir » dans
// l'historique (missions/[id]/deliverable). Refonte 2026-11-24 : modale large (galerie), en-tête
// fixe avec la date du lot et le nombre de preuves, feuille ancrée en bas sur mobile, Échap /
// clic sur le fond pour fermer, défilement de la page bloqué. Chaque preuve s'ouvre dans la
// visionneuse plein écran (ProofViewer) : images, vidéos, PDF, documents.

import { useEffect, useRef } from "react";
import { Lock, X } from "lucide-react";
import { ReadOnlyProofCategories, type HistoryAttachment } from "@/components/mission-history-table";

export function ProofBatchModal({
  attachments,
  onClose,
  title = "Preuves soumises",
  subtitle,
  emptyMessage = "Aucune preuve dans ce lot.",
}: {
  attachments: HistoryAttachment[];
  onClose: () => void;
  /** Titre de l'en-tête (2026-11-25) — « Preuves validées définitivement » côté client. */
  title?: string;
  /** Remplace la phrase sous le titre. */
  subtitle?: string;
  emptyMessage?: string;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    // Bouillonnement (pas capture) : la visionneuse, ouverte par-dessus, intercepte Échap avant.
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    const previous = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
      previous?.focus?.();
    };
  }, [onClose]);

  const first = attachments.reduce<string | null>((min, a) => (!min || a.createdAt < min ? a.createdAt : min), null);
  const submittedOn = first
    ? new Date(first).toLocaleString("fr-FR", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" })
    : null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="proof-batch-title">
      <div className="absolute inset-0 bg-[#191224]/45 backdrop-blur-sm" onClick={onClose} />
      <div className="relative flex w-full max-w-[860px] max-h-[92dvh] sm:max-h-[86vh] flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl bg-white shadow-[0_24px_70px_rgba(25,18,36,0.28)] pop">
        {/* En-tête fixe */}
        <div className="flex items-start gap-3 border-b border-[#EFEAF8] px-5 py-4 sm:px-6">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="proof-batch-title" className="font-display text-[17px] sm:text-[18px] font-bold text-[#191224]">
                {title}
              </h2>
              <span className="rounded-full bg-[#F0EAFF] px-2 py-0.5 text-[11px] font-semibold text-[#4C1D95]">
                {attachments.length} preuve{attachments.length > 1 ? "s" : ""}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-[#F6F5FA] px-2 py-0.5 text-[11px] font-medium text-[#6B6478]">
                <Lock className="h-3 w-3" aria-hidden /> Lecture seule
              </span>
            </div>
            <p className="mt-1 text-[12px] text-[#6B6478]">
              {subtitle ?? `${submittedOn ? `Lot envoyé le ${submittedOn}. ` : ""}Soumission déjà écoulée, non modifiable depuis cet aperçu.`}
            </p>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-[#6B6478] hover:bg-[#EFEAF8] hover:text-[#191224] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4C1D95]/40"
            aria-label="Fermer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Galerie */}
        <div className="flex-1 overflow-y-auto px-5 py-4 sm:px-6 sm:py-5">
          {attachments.length === 0 ? (
            <p className="text-[12.5px] text-[#9A93A8] text-center py-8">{emptyMessage}</p>
          ) : (
            <ReadOnlyProofCategories attachments={attachments} />
          )}
        </div>

        {/* Pied */}
        <div className="flex items-center justify-between gap-3 border-t border-[#EFEAF8] bg-[#FBFAFD] px-5 py-3 sm:px-6">
          <p className="hidden sm:block text-[11.5px] text-[#9A93A8]">← → pour naviguer dans la visionneuse · Échap pour fermer</p>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 w-full sm:w-auto items-center justify-center rounded-full border border-[#E7E2F0] bg-white px-5 text-[13px] font-semibold text-[#191224] hover:bg-[#F6F5FA]"
          >
            Fermer
          </button>
        </div>
      </div>
    </div>
  );
}
