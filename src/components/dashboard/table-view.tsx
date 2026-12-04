"use client";

// ---------------------------------------------------------------------------
// Présentation en TABLEAU des listes du dashboard client (2026-11-25) — même rendu que le
// tableau des candidatures de /missions/[id]/proposals (src/components/devis/ProposalCards.tsx) :
// en-tête gris clair en petites capitales, lignes séparées, colonnes d'icônes rondes, défilement
// horizontal sur mobile. Utilisé par Mes Missions, Propositions et Offres (Mes commandes).
// ---------------------------------------------------------------------------

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { LayoutGrid, List, type LucideIcon } from "lucide-react";

export type ListView = "table" | "cards";

/** Présentation choisie (tableau par défaut), mémorisée dans ce navigateur sans garantie. */
export function useListView(storageKey: string): [ListView, (v: ListView) => void] {
  const [view, setView] = useState<ListView>("table");
  useEffect(() => {
    try {
      const v = localStorage.getItem(storageKey);
      if (v === "cards" || v === "table") setView(v);
    } catch {
      /* stockage indisponible : vue par défaut */
    }
  }, [storageKey]);
  const choose = (v: ListView) => {
    setView(v);
    try {
      localStorage.setItem(storageKey, v);
    } catch {
      /* ignoré */
    }
  };
  return [view, choose];
}

export function ViewToggle({ view, onChange, label }: { view: ListView; onChange: (v: ListView) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="inline-flex shrink-0 rounded-full border border-[#E7E2F0] bg-white p-1">
      {([
        { id: "table", text: "Tableau", Icon: List },
        { id: "cards", text: "Cartes", Icon: LayoutGrid },
      ] as const).map(({ id, text, Icon }) => (
        <button
          key={id}
          type="button"
          onClick={() => onChange(id)}
          aria-pressed={view === id}
          className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[13px] font-bold transition ${
            view === id ? "bg-[#191224] text-white" : "text-[#4A4258] hover:text-[#191224]"
          }`}
        >
          <Icon className="w-4 h-4" aria-hidden /> {text}
        </button>
      ))}
    </div>
  );
}

/** Conteneur du tableau : bordure, fond blanc, défilement horizontal sous `minWidth`. */
export function TableFrame({ minWidth, children, footnote }: { minWidth: number; children: ReactNode; footnote?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-[#E7E2F0] bg-white overflow-x-auto [-webkit-overflow-scrolling:touch]">
      <table className="w-full text-[13.5px]" style={{ minWidth }}>
        {children}
      </table>
      {footnote && <p className="px-4 py-2.5 border-t border-[#EFEAF8] text-[11.5px] text-[#9A93A8]">{footnote}</p>}
    </div>
  );
}

export const THEAD_ROW = "bg-[#F6F5FA] text-[11px] uppercase tracking-wide text-[#6B6478]";
export const TBODY = "divide-y divide-[#EFEAF8]";
export const TABLE_BTN =
  "inline-flex items-center gap-1.5 h-8 px-3 rounded-full border border-[#E7E2F0] bg-white text-[12.5px] font-bold text-[#191224] hover:border-[#4C1D95] whitespace-nowrap";
export const TABLE_BTN_PRIMARY =
  "inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-[#191224] text-white text-[12.5px] font-bold hover:bg-black whitespace-nowrap";

type IconType = LucideIcon;

/** Bouton-icône rond d'une colonne (Profil, Suivi, Chat…) : lien ou action. */
export function IconCell({ href, onClick, label, icon: Icon }: { href?: string; onClick?: () => void; label: string; icon: IconType }) {
  const cls =
    "inline-grid h-8 w-8 place-items-center rounded-full border border-[#E7E2F0] bg-white text-[#4C1D95] hover:border-[#4C1D95] hover:bg-[#F0EAFF] transition";
  if (href) {
    return (
      <Link href={href} aria-label={label} title={label} className={cls}>
        <Icon className="w-4 h-4" aria-hidden />
      </Link>
    );
  }
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label} className={cls}>
      <Icon className="w-4 h-4" aria-hidden />
    </button>
  );
}

/** Case vide d'une colonne d'icônes, avec la raison au survol. */
export function EmptyCell({ reason }: { reason: string }) {
  return (
    <span className="text-[#C9C2D6]" aria-label={reason} title={reason}>
      —
    </span>
  );
}
