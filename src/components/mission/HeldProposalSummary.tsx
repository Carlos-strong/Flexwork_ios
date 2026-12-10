import Link from "next/link";
import { Pencil } from "lucide-react";
import { getFinancingMode } from "@/lib/financing-modes";
import { candidatureEditHref } from "@/components/dashboard/nav";
import { timeTermsOf, type ApplyFormMission } from "@/components/mission/ProposalApplyForm";

/** Brouillon serveur d'une candidature (GET /api/proposal-drafts). */
export type HeldProposalDraft = {
  payload: Record<string, unknown>;
  updatedAt: string;
};

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

/**
 * Résumé d'une candidature retenue faute de KYC vérifié, sur la fiche mission (2026-12-10).
 *
 * Une seule candidature par mission : la fiche n'affiche plus le formulaire complet pré-rempli
 * (qui laissait croire qu'on pouvait candidater une seconde fois), mais ce résumé, l'état
 * d'attente, et un lien vers la page de mise à jour.
 */
export function HeldProposalSummary({ mission, draft }: { mission: ApplyFormMission; draft: HeldProposalDraft }) {
  const p = draft.payload;
  const timeTerms = timeTermsOf(mission);
  const unitRate = num(p.unitRate);
  const montant = num(p.montant);
  const delai = num(p.delaiPropose);
  const message = typeof p.message === "string" ? p.message.trim() : "";
  const mode = typeof p.financingModeKey === "string" ? getFinancingMode(p.financingModeKey) : null;
  const fmt = (n: number) => `${n.toLocaleString("fr-FR")} ${mission.currency}`;

  const rows: { label: string; value: string }[] = [];
  if (timeTerms && unitRate !== undefined) {
    rows.push({ label: `Tarif par ${timeTerms.unit.one}`, value: fmt(unitRate) });
    rows.push({ label: "Plafond du contrat", value: fmt(Math.round(unitRate * timeTerms.maxQuantity)) });
  } else if (montant !== undefined) {
    rows.push({ label: "Prix proposé", value: fmt(montant) });
  }
  if (mode && !timeTerms) rows.push({ label: "Modèle de paiement", value: mode.label });
  rows.push({ label: "Délai", value: delai ? `${delai} jour${delai > 1 ? "s" : ""}` : `${mission.delaiJours} jours (délai de la mission)` });
  rows.push({ label: "Enregistrée le", value: new Date(draft.updatedAt).toLocaleDateString("fr-FR") });

  return (
    <>
      <h3 className="text-[13px] font-semibold mb-3">Ma candidature</h3>

      <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900 space-y-2 mb-4">
        <p className="font-semibold">Candidature enregistrée — en attente de la vérification de votre identité.</p>
        <p>
          Elle sera envoyée automatiquement au client dès que votre identité sera vérifiée : vous n&apos;aurez rien à
          refaire.
        </p>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-1">
          <Link
            href={candidatureEditHref(mission.id)}
            className="inline-flex items-center gap-1.5 font-semibold text-emerald-900 underline"
          >
            <Pencil aria-hidden className="w-3.5 h-3.5" /> Mettre à jour ma candidature
          </Link>
          <Link href="/kyc" className="font-semibold underline">Vérifier mon identité</Link>
        </div>
      </div>

      <dl className="divide-y divide-[#F0ECF6] rounded-lg border border-[#E7E2F0] text-[13px]">
        {rows.map((r) => (
          <div key={r.label} className="flex items-center justify-between gap-3 px-3 py-2">
            <dt className="text-[#6B6478]">{r.label}</dt>
            <dd className="font-semibold text-[#191224] tabular-nums text-right">{r.value}</dd>
          </div>
        ))}
        {message && (
          <div className="px-3 py-2">
            <dt className="text-[#6B6478] mb-1">Message</dt>
            <dd className="text-[#4A4258] whitespace-pre-line leading-relaxed">{message}</dd>
          </div>
        )}
      </dl>
    </>
  );
}
