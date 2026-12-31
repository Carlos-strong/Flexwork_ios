"use client";

// Un jalon = une ligne (2026-12-31), partagée par les pages « Validation des livrables » (client) et
// « Gestion des livrables » (prestataire) : un seul statut, un seul endroit pour agir. Les versions
// soumises sont repliées sous la flèche ; ce qui demande l'attention (`children` : motif de rejet,
// brouillon, échéance) reste visible. Sous 1024 px, la ligne devient une petite carte.
import { useId, useState, type ReactNode } from "react";
import { ChevronDown, Hourglass } from "lucide-react";

const GRID = "lg:grid lg:grid-cols-[minmax(0,1fr)_112px_120px_196px_200px_28px] lg:items-center lg:gap-x-4";

export function ScopeListHeader({ single }: { single: boolean }) {
  return (
    <div aria-hidden className={`hidden border-y border-[#E7E2F0] bg-[#F6F5FA] px-5 py-2 text-[12px] font-semibold text-[#6B6478] ${GRID}`}>
      <span>{single ? "Livrable" : "Jalon"}</span>
      <span className="text-right">Montant</span>
      <span>Avancement</span>
      <span>Statut</span>
      <span className="text-right">Action</span>
      <span />
    </div>
  );
}

/** Rien à faire pour cette personne : la ligne dit qui on attend. */
export function Waiting({ children, title }: { children: ReactNode; title?: string }) {
  return (
    <span title={title} className="inline-flex items-center gap-1.5 text-[13px] text-[#6B6478]">
      <Hourglass className="h-3.5 w-3.5 shrink-0" aria-hidden />
      {children}
    </span>
  );
}

/** Preuve refusée par le client, avec son motif : la même des deux côtés. */
export function RejectedProof({ proof, newProofLabel }: {
  proof: { category: string; fileName: string | null; note: string | null; rejectionReason?: string | null; rejectionMotif?: string | null; requestNewProof?: boolean };
  newProofLabel: string;
}) {
  return (
    <div className="rounded-lg bg-[#FEECEB] border border-[#FECACA] px-2.5 py-1.5 text-[13px] text-[#991B1B]">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className="truncate font-medium">{proof.fileName ?? proof.note ?? `Preuve ${proof.category}`}</span>
        <span className="shrink-0 font-semibold">{proof.rejectionReason ?? "Preuve non conforme"}</span>
      </div>
      {proof.rejectionMotif && <p className="mt-0.5 leading-relaxed">{proof.rejectionMotif}</p>}
      {proof.requestNewProof && <p className="mt-0.5 italic">{newProofLabel}</p>}
    </div>
  );
}

export function ScopeRow({
  ordre,
  titre,
  versions,
  montant,
  currency,
  percent,
  badge,
  action,
  children,
  details,
  modals,
}: {
  /** Absent sur une mission sans jalon. */
  ordre?: number;
  titre: string;
  /** Dernière version soumise et ses preuves ; null avant la première. */
  versions: { last: string; proofs: string } | null;
  montant: number;
  currency: string;
  percent: number;
  badge: { bg: string; text: string; dot: string; label: string } | null;
  action: ReactNode;
  children?: ReactNode;
  details: ReactNode;
  modals?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const toggle = versions && (
    <button
      type="button"
      onClick={() => setOpen((o) => !o)}
      aria-expanded={open}
      aria-controls={id}
      aria-label={`${open ? "Masquer" : "Afficher"} l'historique — ${titre}`}
      className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-[#6B6478] hover:bg-[#EFEAF8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4C1D95]/40"
    >
      <ChevronDown className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
    </button>
  );
  return (
    <li className="border-b border-[#EFEAF8] last:border-b-0">
      <div className={`space-y-2.5 px-4 py-3.5 lg:space-y-0 lg:px-5 ${GRID}`}>
        <div className="flex items-start gap-2.5 min-w-0">
          {ordre !== undefined && (
            <span className="mt-px grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-[#F0EAFF] px-1 text-[12px] font-bold text-[#4C1D95]">{ordre}</span>
          )}
          <div className="min-w-0 flex-1">
            <h2 className="text-[15px] font-semibold leading-snug text-[#191224] break-words">{titre}</h2>
            <p className="text-[13px] text-[#6B6478]">{versions ? `${versions.last} · ${versions.proofs}` : "Aucune preuve soumise"}</p>
          </div>
          <span className="lg:hidden">{toggle}</span>
        </div>
        <div className="flex items-center gap-4 lg:contents">
          <span className="shrink-0 text-[14px] font-semibold text-[#191224] whitespace-nowrap lg:text-right">{montant.toLocaleString("fr-FR")} {currency}</span>
          <span className="flex flex-1 items-center gap-2">
            <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#EFEAF8]" aria-hidden>
              <span className="block h-full rounded-full bg-[#4C1D95]" style={{ width: `${percent}%` }} />
            </span>
            <span className="shrink-0 text-[13px] font-semibold text-[#191224]">{percent} %</span>
          </span>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 lg:contents">
          <span>
            {badge && (
              <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[13px] font-medium whitespace-nowrap ${badge.bg} ${badge.text}`}>
                <span className={`h-1.5 w-1.5 rounded-full ${badge.dot}`} aria-hidden />
                {badge.label}
              </span>
            )}
          </span>
          <div className="flex flex-wrap items-center justify-end gap-1.5">{action}</div>
        </div>
        <span className="hidden lg:block">{toggle}</span>
      </div>
      <div className="space-y-2 px-4 pb-3.5 empty:hidden lg:px-5">{children}</div>
      {versions && open && <div id={id} className="border-t border-[#EFEAF8] bg-[#FBFAFD]">{details}</div>}
      {modals}
    </li>
  );
}
