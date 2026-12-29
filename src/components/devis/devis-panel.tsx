"use client";

import { normalizeDevisUnit } from "@/lib/devis-units";
import { useRouter } from "next/navigation";
import { useState } from "react";
import Link from "next/link";
import { Check, ChevronDown } from "lucide-react";
import type { DevisData } from "@/lib/devis";
import { canClientRejectDevis, canClientRequestRevision, canProviderReviseDevis, isAwaitingRevision, revisionsExhausted, revisionsLeft, revisionsUsed } from "@/lib/devis";
import { authorDisplayName, PROPOSAL_STATUS_LABEL, type DevisProposalPayload } from "./types";
import { refreshBadges } from "@/lib/badge-sync";
import { missionFlow } from "@/lib/mission-flow";
import { getFinancingMode } from "@/lib/financing-modes";
import { PaymentModelBadge } from "@/components/financing/payment-model-picker";
import { OfferJalons, filledJalonsOf, offerError, offerModeKey, type JalonRow } from "@/components/mission/JalonsEditor";
import { announceKycRequired } from "@/components/kyc/KycRequiredBanner";

// Panneau de négociation de devis : affiche l'état de la candidature, le devis courant,
// l'historique des révisions et les actions du rôle (soumettre/réviser pour le prestataire,
// valider pour le client). Langage de carte aligné sur
// Recap-Offre-Candidature-Envoyee-Vjr — composant utilisé uniquement par
// /missions/[id]/page.tsx, restylable ici sans effet ailleurs.
export function DevisPanel({
  missionId,
  maxRounds,
  proposal,
  isClient,
  canSubmit = true,
  onChanged,
  currency,
  hideTracker = false,
  hideRevisions = false,
}: {
  missionId: string;
  maxRounds: number;
  proposal: DevisProposalPayload | null;
  isClient: boolean;
  canSubmit?: boolean;
  onChanged?: () => void;
  /** Masque la carte « Ma candidature » (round + étapes) ; le statut passe alors dans l'en-tête du devis. */
  hideTracker?: boolean;
  /** Masque l'« Historique des révisions » (page mission, 2026-11-24). */
  hideRevisions?: boolean;
  /** Devise réelle de la mission (mission.currency) — jamais un symbole fixe, ce projet
      travaille en XOF, jamais en euros. */
  currency: string;
}) {
  if (!proposal) {
    if (isClient || !canSubmit) return null;
    return (
      <div className="bg-white border border-[#E7E2F0] rounded-xl p-4 lg:p-5">
        <h3 className="text-[14px] font-semibold mb-2">Candidater avec un devis</h3>
        <p className="text-[14px] text-[#6B6478] mb-3">
          Préparez votre devis (jalons, délai, message) sur la page dédiée.
        </p>
        <Link href={`/missions/${missionId}/devis`} className="inline-flex h-10 px-5 rounded-full bg-[#4C1D95] text-white text-[14px] font-semibold items-center hover:bg-[#3B1578] transition-colors" style={{ textDecoration: "none" }}>
          Soumettre un devis
        </Link>
      </div>
    );
  }

  const devis: DevisData | null = proposal.devisData;
  const isClosed =
    proposal.status === "acceptee" ||
    proposal.status === "refusee" ||
    proposal.status === "annulee_definitive" ||
    proposal.status === "devis_valide";
  const status = proposal.status as Parameters<typeof canClientRequestRevision>[0]["status"];
  const exhausted = revisionsExhausted(proposal.roundActuel, maxRounds);
  // Révision demandée, pas encore livrée : le client attend la nouvelle version (2026-12-19).
  const awaitingRevision = isAwaitingRevision({ status, revisionRequestedAt: proposal.revisionRequestedAt });
  const canResubmit =
    !isClient &&
    canSubmit &&
    !isClosed &&
    !exhausted &&
    canProviderReviseDevis({ hasDevis: !!devis, revisionRequested: !!proposal.revisionRequestedAt });
  const canValidate = isClient && proposal.status === "en_negociation" && !awaitingRevision;
  const canRequestRevision =
    isClient &&
    canClientRequestRevision({
      hasDevis: !!devis,
      status,
      revisionAlreadyRequested: !!proposal.revisionRequestedAt,
      roundActuel: proposal.roundActuel,
      maxRevisionRounds: maxRounds,
    });

  // Mini-stepper "Soumission / Contre-offre / Finalisation" — représentation générique du
  // cycle de négociation (pas le compteur de round lui-même, affiché séparément juste
  // au-dessus). Dérivé uniquement de données réelles : roundActuel > 1 signifie qu'au moins
  // une révision a eu lieu ; isClosed couvre tous les statuts de fin de négociation.
  const stepIndex = isClosed ? 2 : proposal.roundActuel > 1 ? 1 : 0;
  const STEPS = ["Soumission", "Contre-offre", "Finalisation"];
  const used = revisionsUsed(proposal.roundActuel);
  // Une fois le devis validé, la négociation est terminée : la barre affiche 100%, pas
  // roundActuel/maxRounds (round 1/3 → 33% aurait affiché une barre orange partielle à côté
  // d'un badge "Devis validé", laissant croire que la négociation continue).
  const roundPct = proposal.status === "devis_valide" ? 100 : Math.min(100, Math.round((used / Math.max(1, maxRounds)) * 100));

  return (
    <div className="space-y-4">
      {!hideTracker && (
      <div className="bg-white border border-[#E7E2F0] rounded-xl p-4 lg:p-5">
        <div className="flex items-center justify-between">
          <h3 className="text-[14px] font-semibold">Ma candidature</h3>
          <ProposalStatusBadge status={proposal.status} />
        </div>
        <div className="mt-4 flex items-center justify-between">
          <div className="text-[13px] font-medium text-[#191224]">Révisions {used}/{maxRounds}</div>
          <div className="text-[12px] text-[#6B6478]">{roundPct}%</div>
        </div>
        <div className="mt-2 h-2 w-full bg-[#EFEAF8] rounded-full overflow-hidden">
          <div className="h-full bg-[#F59E0B] rounded-full" style={{ width: `${roundPct}%` }} />
        </div>
        <div className="mt-4 flex items-center gap-3">
          {STEPS.map((_, i) => (
            <div key={i} className="flex items-center gap-3 flex-1">
              <div className={`w-7 h-7 rounded-full flex items-center justify-center text-[12px] font-semibold border shrink-0 ${i <= stepIndex ? "bg-[#191224] text-white border-[#191224]" : "bg-white text-[#9A93A8] border-[#E7E2F0]"}`}>
                {i < stepIndex ? <Check size={14} /> : i + 1}
              </div>
              {i < STEPS.length - 1 && <div className={`flex-1 h-[2px] ${i < stepIndex ? "bg-[#191224]" : "bg-[#EFEAF8]"}`} />}
            </div>
          ))}
        </div>
        <div className="mt-2 grid grid-cols-3 text-[12px] text-[#6B6478]">
          <span className={stepIndex === 0 ? "font-medium text-[#191224]" : ""}>{STEPS[0]}</span>
          <span className={`text-center ${stepIndex === 1 ? "font-medium text-[#191224]" : ""}`}>{STEPS[1]}</span>
          <span className={`text-right ${stepIndex === 2 ? "font-medium text-[#191224]" : ""}`}>{STEPS[2]}</span>
        </div>
      </div>
      )}

      {devis ? (
        <div className="bg-white border border-[#E7E2F0] rounded-xl overflow-hidden">
          <div className="p-4 lg:p-5 border-b border-[#E7E2F0] flex items-center justify-between gap-3">
            <h3 className="text-[14px] font-semibold">Devis — Round {proposal.roundActuel}</h3>
            {hideTracker ? <ProposalStatusBadge status={proposal.status} /> : <span className="text-[12px] text-[#9A93A8]">Read-only • envoyé</span>}
          </div>
          <div className="p-4 lg:p-5">
            <DevisDetails devis={devis} currency={currency} />
          </div>
        </div>
      ) : (
        <p className="text-[14px] text-[#6B6478]">Aucun devis soumis pour le moment.</p>
      )}

      <NegotiationNotice
        isClient={isClient}
        isClosed={isClosed}
        hasOffer={!!devis}
        awaitingRevision={awaitingRevision}
        exhausted={exhausted}
        revisionRequestedAt={proposal.revisionRequestedAt}
        revisionRequestMessage={proposal.revisionRequestMessage}
        nextRevision={used + 1}
        maxRounds={maxRounds}
        noun="devis"
      />

      {canResubmit && (
        <div className="bg-white border border-[#E7E2F0] rounded-xl p-4 lg:p-5">
          <h3 className="text-[14px] font-semibold mb-3">{proposal.devisData ? "Réviser le devis" : "Soumettre le devis"}</h3>
          <Link href={`/missions/${missionId}/devis`} className="inline-flex h-10 px-5 rounded-full bg-[#4C1D95] text-white text-[14px] font-semibold items-center hover:bg-[#3B1578] transition-colors" style={{ textDecoration: "none" }}>
            {proposal.devisData ? "Réviser mon devis" : "Soumettre mon devis"}
          </Link>
        </div>
      )}

      {(canValidate || canRequestRevision) && (
        <div className="flex flex-col sm:flex-row gap-3">
          {canValidate && <ValidateDevis missionId={missionId} proposalId={proposal.id} onValidated={onChanged} />}
          {canRequestRevision && <RequestRevision missionId={missionId} proposalId={proposal.id} onRequested={onChanged} />}
        </div>
      )}

      {!hideRevisions && <Revisions revisions={proposal.revisions} />}
    </div>
  );
}

export function DevisDetails({ devis, currency }: { devis: DevisData; currency: string }) {
  // Le modèle de paiement fait partie du devis (2026-10-01) : le client l'accepte avec le
  // prix, il doit donc le lire AVANT le tableau, pas le découvrir à la génération du contrat.
  const paymentMode = devis.financingModeKey ? getFinancingMode(devis.financingModeKey) : null;
  // Candidature par jalons (2026-12-28) : pas de devis, pas de TVA — la liste des jalons et leur
  // total, dans les mots de la candidature.
  if (devis.jalonsProposes) {
    return (
      <div>
        {paymentMode && (
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <span className="text-[12px] font-semibold uppercase tracking-wide text-[#6B6478]">Modèle de paiement</span>
            <PaymentModelBadge modeKey={paymentMode.key} />
          </div>
        )}
        <ol className="divide-y divide-[#EFEAF8] rounded-lg border border-[#E7E2F0]">
          {devis.lineItems.map((item, i) => (
            <li key={i} className="flex items-baseline justify-between gap-3 px-3 py-2.5 text-[14px]">
              <span className="min-w-0 text-[#191224]">
                <span className="mr-2 text-[12px] font-semibold text-[#6B6478]">Jalon {i + 1}</span>
                {item.description}
              </span>
              <span className="shrink-0 font-semibold tabular-nums">
                {item.total.toLocaleString("fr-FR")} {currency}
              </span>
            </li>
          ))}
        </ol>
        <div className="mt-3 flex items-baseline justify-between gap-3 px-3">
          <span className="text-[14px] font-semibold text-[#191224]">Prix total</span>
          <span className="text-[17px] font-bold tabular-nums text-[#047857]">
            {devis.totalTTC.toLocaleString("fr-FR")} {currency}
          </span>
        </div>
        <p className="mt-2 px-3 text-[12px] text-[#6B6478]">
          {devis.lineItems.length > 1
            ? "Chaque jalon est payé à la validation de ses preuves."
            : "Un seul jalon : paiement unique à la fin, après validation des preuves."}
        </p>
        {devis.notes && (
          <p className="mt-3 border-t border-[#EFEAF8] px-3 pt-3 text-[14px] text-[#4A4258] whitespace-pre-wrap">
            <span className="font-semibold">Message :</span> {devis.notes}
          </p>
        )}
      </div>
    );
  }
  return (
    <div>
      {paymentMode && (
        <div className="mb-3 rounded-lg border border-[#E7E2F0] bg-[#F6F5FA] p-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[12px] font-semibold uppercase tracking-wide text-[#6B6478]">Modèle de paiement</span>
            <PaymentModelBadge modeKey={paymentMode.key} />
          </div>
          <p className="text-[13px] text-[#4A4258] mt-1.5 leading-relaxed">{paymentMode.definition}</p>
        </div>
      )}
      <div className="overflow-x-auto rounded-lg border border-[#E7E2F0]">
        <table className="rt w-full text-[14px] border-collapse">
          <thead>
            <tr className="bg-[#F6F5FA] text-[12px] uppercase tracking-widest text-[#6B6478] border-b border-[#E7E2F0]">
              <th className="text-left py-2.5 px-3 font-semibold">Description</th>
              <th className="text-right py-2.5 px-3 font-semibold">Délai</th>
              <th className="text-right py-2.5 px-3 font-semibold">Unité</th>
              <th className="text-right py-2.5 px-3 font-semibold">Prix unitaire</th>
              <th className="text-right py-2.5 px-3 font-semibold">Montant</th>
            </tr>
          </thead>
          <tbody>
            {devis.lineItems.map((item, idx) => (
              <tr key={idx} className="border-b border-[#EFEAF8] last:border-0 hover:bg-[#FBFDFC] transition-colors">
                <td className="py-2.5 px-3 align-top">
                  <div className="font-medium text-[#191224]">{item.description}</div>
                </td>
                <td className="py-2.5 px-3 text-right align-top">
                  {item.echeance ? (
                    <span className="inline-flex px-2 py-0.5 rounded-full bg-white border border-[#E7E2F0] text-[12px] text-[#6B6478]">{item.echeance}</span>
                  ) : (
                    <span className="text-[#D4CCE3]">—</span>
                  )}
                </td>
                <td className="py-2.5 px-3 text-right text-[#4A4258] align-top">{item.quantity.toLocaleString("fr-FR")} {normalizeDevisUnit(item.unit)}</td>
                <td className="py-2.5 px-3 text-right text-[#4A4258] font-mono align-top">
                  {item.unitPrice.toLocaleString("fr-FR")} {currency}
                </td>
                <td className="py-2.5 px-3 text-right font-medium font-mono align-top">
                  {item.total.toLocaleString("fr-FR")} {currency}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex justify-end mt-4">
        <div className="w-full sm:w-[280px] space-y-1.5 text-[14px]">
          {devis.laborCost > 0 && (
            <div className="flex justify-between">
              <span className="text-[#6B6478]">Main d&apos;œuvre</span>
              <span className="font-mono">{devis.laborCost.toLocaleString("fr-FR")} {currency}</span>
            </div>
          )}
          <div className="flex justify-between">
            <span className="text-[#6B6478]">Total HT</span>
            <span className="font-mono">{devis.totalHT.toLocaleString("fr-FR")} {currency}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#6B6478]">TVA ({devis.tvaRate}%)</span>
            <span className="font-mono">{devis.tva.toLocaleString("fr-FR")} {currency}</span>
          </div>
          <div className="flex justify-between font-bold text-[15px] text-[#191224] border-t border-[#191224] pt-2 mt-1">
            <span>Total TTC</span>
            <span className="font-mono text-[#047857]">{devis.totalTTC.toLocaleString("fr-FR")} {currency}</span>
          </div>
        </div>
      </div>

      {(devis.delay || devis.notes) && (
        <div className="mt-4 pt-3 border-t border-[#EFEAF8] space-y-1">
          {devis.delay && <p className="text-[14px] text-[#6B6478]">Délai global : {devis.delay}</p>}
          {devis.notes && <p className="text-[14px] text-[#6B6478] whitespace-pre-wrap">Notes : {devis.notes}</p>}
        </div>
      )}
    </div>
  );
}

export function ValidateDevis({
  missionId,
  proposalId,
  onValidated,
  stayOnPage = false,
}: {
  missionId: string;
  proposalId: string;
  onValidated?: () => void;
  /** Reste sur la page (liste des candidatures, 2026-11-11) au lieu d'ouvrir l'étape contrat :
   *  le prestataire retenu y apparaît avec son bouton « Signature du contrat ». */
  stayOnPage?: boolean;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [failure, setFailure] = useState<ActionFailure | null>(null);

  async function validate() {
    setPending(true);
    setFeedback(null);
    setFailure(null);
    const res = await fetch(`/api/missions/${missionId}/proposals/${proposalId}/devis/validate`, {
      method: "POST",
    });
    setPending(false);
    if (res.ok) {
      // Passage de relais (audit workflow A-4) : l'étape suivante de la chronologie est la
      // génération du contrat, sur la page contrat — même motif que la redirection auto
      // signature 2/2 → séquestre, avec le délai de 1200 ms des autres confirmations pour
      // laisser lire le message avant le bond de page.
      // Le parcours se poursuit sur l'ENGAGEMENT créé pour ce prestataire (2026-11-10).
      const { engagementId } = (await res.json().catch(() => ({}))) as { engagementId?: string };
      if (stayOnPage) {
        onValidated?.();
        return;
      }
      setFeedback("Devis validé — ouverture de l'étape contrat…");
      onValidated?.();
      setTimeout(() => router.push(`/missions/${engagementId ?? missionId}/contract`), 1200);
    } else {
      setFailure(await failureOrBanner(res, "La validation du devis a échoué."));
    }
  }

  return (
    <div className="bg-white border border-[#E7E2F0] rounded-xl p-4 lg:p-5 flex-1">
      <button onClick={validate} disabled={pending} className="h-10 px-5 rounded-full bg-[#4C1D95] text-white text-[14px] font-semibold hover:bg-[#3B1578] transition-colors disabled:opacity-50">
        {pending ? "Validation..." : "Valider le devis"}
      </button>
      {feedback && <p className="mt-2 text-[14px] text-[#4C1D95]">{feedback}</p>}
      {failure && <ActionFailureNotice failure={failure} />}
    </div>
  );
}

// Suite du parcours une fois la candidature retenue — Offre acceptée → Signature →
// Financement séquestre → Pilotage des jalons (2026-09-09). Remplace le cul-de-sac
// « vous pouvez générer le contrat depuis le détail de la mission » : les quatre étapes sont
// visibles, l'étape courante est dérivée du statut réel de la mission (src/lib/mission-flow.ts)
// et le bouton mène exactement à la page de cette étape. Aucune décision supplémentaire n'est
// demandée au client : c'est un fil conducteur, pas un formulaire.
export function MissionFlowSteps({ missionId, missionStatus }: { missionId: string; missionStatus: string | null | undefined }) {
  const flow = missionFlow(missionId, missionStatus);

  return (
    <div className="w-full space-y-3">
      <ol className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {flow.steps.map((step, i) => (
          <li key={step.id} className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[13px] font-semibold border ${
                step.current
                  ? "bg-[#191224] text-white border-[#191224]"
                  : step.done
                    ? "bg-[#F0EAFF] text-[#4C1D95] border-[#A7F3D0]"
                    : "bg-white text-[#9A93A8] border-[#E7E2F0]"
              }`}
            >
              <span className={`w-4 h-4 rounded-full flex items-center justify-center text-[11px] ${step.done ? "bg-[#047857] text-white" : step.current ? "bg-white text-[#191224]" : "bg-[#EFEAF8] text-[#9A93A8]"}`}>
                {step.done ? "✓" : i + 1}
              </span>
              {step.label}
            </span>
            {i < flow.steps.length - 1 && <span className="text-[#D4CCE3] text-[12px]">→</span>}
          </li>
        ))}
      </ol>

      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <p className="flex-1 text-[14px] text-[#6B6478] leading-relaxed">{flow.hint}</p>
        {flow.cta && (
          <Link
            href={flow.cta.href}
            className="h-10 px-5 rounded-full bg-[#4C1D95] text-white text-[14px] font-semibold hover:bg-[#3B1578] transition-colors flex items-center justify-center shrink-0"
            style={{ textDecoration: "none" }}
          >
            {flow.cta.label} →
          </Link>
        )}
      </div>
    </div>
  );
}

// Seule action qui fait réapparaître "Réviser le devis" côté prestataire — voir
// canProviderReviseDevis (src/lib/devis.ts) et la garde serveur équivalente dans
// POST /api/missions/[id]/devis.
export function RequestRevision({
  missionId,
  proposalId,
  onRequested,
}: {
  missionId: string;
  proposalId: string;
  onRequested?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  async function requestRevision() {
    setPending(true);
    setFeedback(null);
    const res = await fetch(`/api/missions/${missionId}/proposals/${proposalId}/devis/request-revision`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: message.trim() || undefined }),
    });
    setPending(false);
    if (res.ok) {
      setFeedback("Demande de révision envoyée au prestataire.");
      setOpen(false);
      onRequested?.();
      // Le devis passe en "négociation" — resynchronise le compteur du bloc "Documents
      // Contractuels" du sidebar (useDevisContratsBadges) tout de suite.
      refreshBadges();
    } else {
      setFeedback("Échec de la demande de révision.");
    }
  }

  return (
    <div className="bg-white border border-[#E7E2F0] rounded-xl p-4 lg:p-5 flex-1">
      {open ? (
        <>
          <label className="text-[13px] font-medium text-[#4A4258]">Que faut-il changer ? (optionnel)</label>
          <textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Ex. Revoir le délai, détailler la ligne peinture..."
            className="mt-1 w-full rounded-lg border border-[#E7E2F0] px-3 py-2 text-[14px]"
            rows={3}
          />
          <div className="mt-2 flex gap-2">
            <button onClick={requestRevision} disabled={pending} className="h-9 px-4 rounded-lg border border-[#E7E2F0] bg-white text-[14px] font-medium hover:bg-[#F6F5FA]">
              {pending ? "Envoi..." : "Envoyer la demande"}
            </button>
            <button onClick={() => setOpen(false)} disabled={pending} className="h-9 px-4 rounded-lg border border-[#E7E2F0] bg-white text-[14px] font-medium hover:bg-[#F6F5FA]">
              Annuler
            </button>
          </div>
        </>
      ) : (
        <button onClick={() => setOpen(true)} className="h-10 px-5 rounded-lg border border-[#E7E2F0] bg-white text-[14px] font-medium hover:bg-[#F6F5FA]">
          Demander une révision
        </button>
      )}
      {feedback && <p className="mt-2 text-[14px] text-[#4C1D95]">{feedback}</p>}
    </div>
  );
}

// Rejet explicite d'UNE candidature, distinct du passage à "refusee" en effet de bord de
// l'acceptation d'une autre proposition (voir POST .../devis/reject). Motif obligatoire —
// contrairement à RequestRevision, le rejet met fin à la négociation, pas de champ optionnel.
export function RejectDevis({
  missionId,
  proposalId,
  onRejected,
}: {
  missionId: string;
  proposalId: string;
  onRejected?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  async function reject() {
    if (!reason.trim()) {
      setFeedback("Le motif du rejet est obligatoire.");
      return;
    }
    setPending(true);
    setFeedback(null);
    const res = await fetch(`/api/missions/${missionId}/proposals/${proposalId}/devis/reject`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason: reason.trim() }),
    });
    setPending(false);
    if (res.ok) {
      setOpen(false);
      onRejected?.();
      // Le devis passe en "rejeté" — resynchronise le compteur du bloc "Documents
      // Contractuels" du sidebar (useDevisContratsBadges) tout de suite.
      refreshBadges();
    } else {
      setFeedback((await readActionFailure(res, "Échec du rejet.")).message);
    }
  }

  return (
    <div className="bg-white border border-[#E7E2F0] rounded-xl p-4 lg:p-5 flex-1">
      {open ? (
        <>
          <label className="text-[13px] font-medium text-[#4A4258]">
            Motif du rejet <span className="text-red-600">*</span> <span className="font-normal text-[#9A93A8]">obligatoire</span>
          </label>
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Ex. Devis trop élevé, délai incompatible, profil ne correspond pas..."
            className="mt-1 w-full rounded-lg border border-[#E7E2F0] px-3 py-2 text-[14px]"
            rows={3}
          />
          <div className="mt-2 flex gap-2">
            <button onClick={reject} disabled={pending} className="h-9 px-4 rounded-lg bg-[#B42318] text-white text-[14px] font-medium hover:bg-[#B42318] disabled:opacity-50">
              {pending ? "Envoi..." : "Confirmer le rejet"}
            </button>
            <button onClick={() => setOpen(false)} disabled={pending} className="h-9 px-4 rounded-lg border border-[#E7E2F0] bg-white text-[14px] font-medium hover:bg-[#F6F5FA]">
              Annuler
            </button>
          </div>
        </>
      ) : (
        <button onClick={() => setOpen(true)} className="h-10 px-5 rounded-lg border border-[#E7E2F0] bg-white text-[14px] font-medium hover:bg-[#F6F5FA]">
          Rejeter
        </button>
      )}
      {feedback && <p className="mt-2 text-[14px] text-red-600">{feedback}</p>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Négociation prix fixe/taux (2026-08-29) — même modèle que DevisPanel ci-dessus (round
// tracker, DevisDetails, RequestRevision, historique des révisions), réutilisé tel quel
// plutôt que dupliqué. Deux différences structurelles, propres à ce mode :
//   - Pas de page dédiée pour la 1ʳᵉ soumission (missions/[id]/page.tsx garde son propre
//     petit formulaire montant + message) : ce panneau n'est monté qu'une fois `proposal`
//     déjà non-null, contrairement à DevisPanel qui gère aussi le cas "pas encore candidaté".
//   - L'acceptation finale passe par POST .../accept (AcceptFixedPrice ci-dessous), PAS par
//     .../devis/validate qui pose le statut "devis_valide" : de nombreux endroits de l'app
//     (génération de contrat exceptée, qui accepte déjà les deux) ne reconnaissent que
//     "acceptee" comme candidature gagnante — messages, avis, stats prestataire, page
//     contrat. Réutiliser "devis_valide" ici casserait silencieusement tout ça pour les
//     missions à prix fixe/taux.
export function FixedPricePanel({
  missionId,
  maxRounds,
  proposal,
  isClient,
  onChanged,
  currency,
  hideTracker = false,
  hideRevisions = false,
  timeMission = false,
  imposedModeKey = null,
}: {
  missionId: string;
  maxRounds: number;
  proposal: DevisProposalPayload;
  isClient: boolean;
  onChanged?: () => void;
  currency: string;
  /** Mission au temps (budgetType RATE) : la révision porte un prix, pas des jalons. */
  timeMission?: boolean;
  /** Modèle de paiement imposé par le client à la publication, s'il est connu. */
  imposedModeKey?: string | null;
  /** Masque la carte « Ma candidature » (round + étapes) ; le statut passe alors dans l'en-tête du prix. */
  hideTracker?: boolean;
  /** Masque l'« Historique des révisions » (page mission, 2026-11-24). */
  hideRevisions?: boolean;
}) {
  const devis: DevisData | null = proposal.devisData;
  const isClosed = proposal.status === "acceptee" || proposal.status === "refusee" || proposal.status === "annulee_definitive";
  const status = proposal.status as Parameters<typeof canClientRequestRevision>[0]["status"];
  const exhausted = revisionsExhausted(proposal.roundActuel, maxRounds);
  const awaitingRevision = isAwaitingRevision({ status, revisionRequestedAt: proposal.revisionRequestedAt });
  const canResubmit =
    !isClient &&
    !isClosed &&
    !exhausted &&
    canProviderReviseDevis({ hasDevis: !!devis, revisionRequested: !!proposal.revisionRequestedAt });
  // Révision demandée (2026-12-19) : le client attend le nouveau prix avant de pouvoir accepter.
  const canAccept = isClient && !isClosed && !awaitingRevision;
  const canRequestRevision =
    isClient &&
    canClientRequestRevision({
      hasDevis: !!devis,
      status,
      revisionAlreadyRequested: !!proposal.revisionRequestedAt,
      roundActuel: proposal.roundActuel,
      maxRevisionRounds: maxRounds,
    });

  return (
    <div className="space-y-4">
      {!hideTracker && <NegotiationTracker status={proposal.status} roundActuel={proposal.roundActuel} maxRounds={maxRounds} />}

      {devis ? (
        <div className="bg-white border border-[#E7E2F0] rounded-xl overflow-hidden">
          <div className="p-4 lg:p-5 border-b border-[#E7E2F0] flex items-center justify-between gap-3">
            <h3 className="text-[14px] font-semibold">
              Prix proposé — Round {proposal.roundActuel}
              {devis.jalonsProposes && (
                <span className="font-normal text-[#6B6478]"> · {devis.lineItems.length} jalon{devis.lineItems.length > 1 ? "s" : ""}</span>
              )}
            </h3>
            {hideTracker ? <ProposalStatusBadge status={proposal.status} /> : <span className="text-[12px] text-[#9A93A8]">Read-only • envoyé</span>}
          </div>
          <div className="p-4 lg:p-5">
            <DevisDetails devis={devis} currency={currency} />
            <div className="mt-3">
              {proposal.delaiPropose ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#F6F5FA] border border-[#E7E2F0] text-[13px] text-[#4A4258]">
                  ⏱ Délai proposé : <strong>{proposal.delaiPropose} jours</strong>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#F6F5FA] border border-[#E7E2F0] text-[13px] text-[#9A93A8]">
                  Délai non précisé — celui de la mission s&apos;applique
                </span>
              )}
            </div>
          </div>
        </div>
      ) : (
        <p className="text-[14px] text-[#6B6478]">Aucun prix soumis pour le moment.</p>
      )}

      <NegotiationNotice
        isClient={isClient}
        isClosed={isClosed}
        hasOffer={!!devis}
        awaitingRevision={awaitingRevision}
        exhausted={exhausted}
        revisionRequestedAt={proposal.revisionRequestedAt}
        revisionRequestMessage={proposal.revisionRequestMessage}
        nextRevision={revisionsUsed(proposal.roundActuel) + 1}
        maxRounds={maxRounds}
        noun="prix"
      />

      {canResubmit && (
        <ResubmitPrice
          missionId={missionId}
          suggestedAmount={proposal.montant}
          devis={devis}
          timeMission={timeMission}
          imposedModeKey={imposedModeKey}
          currency={currency}
          onSubmitted={onChanged}
        />
      )}

      {(canAccept || canRequestRevision) && (
        <div className="flex flex-col sm:flex-row gap-3">
          {canAccept && <AcceptFixedPrice missionId={missionId} proposalId={proposal.id} onAccepted={onChanged} />}
          {canRequestRevision && <RequestRevision missionId={missionId} proposalId={proposal.id} onRequested={onChanged} />}
        </div>
      )}

      {!hideRevisions && <Revisions revisions={proposal.revisions} />}
    </div>
  );
}

// Actions du CLIENT sur une candidature en négociation (tiroir de /missions/[id]/proposals,
// 2026-12-19) — mêmes règles pour le devis (QUOTE) et le prix fixe :
//   - révision demandée et pas encore livrée : le client ATTEND, aucune action (ni retenir un
//     devis qui va être remplacé, ni redemander, ni écarter) ;
//   - négociation engagée et rounds restants : pas de rejet, on ne change pas de prestataire en
//     cours de route (canClientRejectDevis) ;
//   - rounds épuisés : plus de révision, le prestataire reste choisissable (ou peut être écarté).
export function ClientNegotiationFooter({
  missionId,
  proposal,
  maxRounds,
  isQuote,
  onChanged,
  onRetained,
}: {
  missionId: string;
  proposal: DevisProposalPayload;
  maxRounds: number;
  isQuote: boolean;
  onChanged: () => void;
  onRetained: () => void;
}) {
  const status = proposal.status as Parameters<typeof canClientRequestRevision>[0]["status"];
  const awaiting = isAwaitingRevision({ status, revisionRequestedAt: proposal.revisionRequestedAt });
  const exhausted = revisionsExhausted(proposal.roundActuel, maxRounds);
  const used = revisionsUsed(proposal.roundActuel);
  const canReject = !awaiting && canClientRejectDevis({ status, roundActuel: proposal.roundActuel, maxRevisionRounds: maxRounds });
  const canRevise = canClientRequestRevision({
    hasDevis: !!proposal.devisData,
    status,
    revisionAlreadyRequested: !!proposal.revisionRequestedAt,
    roundActuel: proposal.roundActuel,
    maxRevisionRounds: maxRounds,
  });

  return (
    <div className="space-y-2">
      <NegotiationNotice
        isClient
        isClosed={false}
        hasOffer={!!proposal.devisData}
        awaitingRevision={awaiting}
        exhausted={exhausted}
        revisionRequestedAt={proposal.revisionRequestedAt}
        revisionRequestMessage={proposal.revisionRequestMessage}
        nextRevision={used + 1}
        maxRounds={maxRounds}
        noun={isQuote ? "devis" : "prix"}
      />
      {!awaiting && (
        <div className="flex flex-col sm:flex-row gap-2">
          {canReject && <RejectDevis missionId={missionId} proposalId={proposal.id} onRejected={onChanged} />}
          {canRevise && <RequestRevision missionId={missionId} proposalId={proposal.id} onRequested={onChanged} />}
          {isQuote ? (
            <ValidateDevis missionId={missionId} proposalId={proposal.id} stayOnPage onValidated={onRetained} />
          ) : (
            <AcceptFixedPrice missionId={missionId} proposalId={proposal.id} stayOnPage onAccepted={onRetained} />
          )}
        </div>
      )}
      {!awaiting && !canReject && status === "en_negociation" && (
        <p className="text-[13px] text-[#6B6478]">
          Négociation en cours : vous ne pourrez écarter ce prestataire qu&apos;une fois les rounds de révision épuisés
          ({revisionsLeft(proposal.roundActuel, maxRounds)} restant{revisionsLeft(proposal.roundActuel, maxRounds) > 1 ? "s" : ""}).
        </p>
      )}
    </div>
  );
}

// État de la négociation, du point de vue de chaque partie (2026-12-19) — partagé par le mode
// devis et le mode prix fixe. Une seule information à la fois, dans l'ordre :
//   1. révision demandée : le client ATTEND, le prestataire doit répondre ;
//   2. rounds de révision épuisés : plus de révision possible, le prestataire reste choisissable ;
//   3. sinon, côté prestataire : en attente de la décision du client.
export function NegotiationNotice({
  isClient,
  isClosed,
  hasOffer,
  awaitingRevision,
  exhausted,
  revisionRequestedAt,
  revisionRequestMessage,
  nextRevision,
  maxRounds,
  noun,
}: {
  isClient: boolean;
  isClosed: boolean;
  hasOffer: boolean;
  awaitingRevision: boolean;
  exhausted: boolean;
  revisionRequestedAt: string | null | undefined;
  revisionRequestMessage: string | null | undefined;
  nextRevision: number;
  maxRounds: number;
  noun: "devis" | "prix";
}) {
  if (isClosed || !hasOffer) return null;
  const asked = revisionRequestedAt ? new Date(revisionRequestedAt).toLocaleDateString("fr-FR") : null;
  const quote = revisionRequestMessage ? <> — « {revisionRequestMessage} »</> : null;
  const version = noun === "devis" ? "nouveau devis" : "nouveau prix";

  if (awaitingRevision) {
    return isClient ? (
      <div role="status" className="rounded-xl border border-[#BFDBFE] bg-[#EAF1FF] p-3 text-[14px] text-[#1D4ED8]">
        <strong>⏳ En attente de la révision du prestataire</strong> (révision {nextRevision}/{maxRounds}, demandée le {asked}){quote}.
        <span className="block mt-1 text-[13px]">Vous pourrez retenir ce prestataire ou demander une autre révision dès qu&apos;il aura envoyé son {version}.</span>
      </div>
    ) : (
      <div role="status" className="rounded-xl border border-[#BFDBFE] bg-[#EAF1FF] p-3 text-[14px] text-[#1D4ED8]">
        <strong>Le client a demandé une révision</strong> (révision {nextRevision}/{maxRounds}, le {asked}){quote}.
        <span className="block mt-1 text-[13px]">Le client attend votre {version} : soumettez-le ci-dessous.</span>
      </div>
    );
  }

  if (exhausted) {
    return (
      <div className="rounded-xl border border-[#FDE68A] bg-[#FFF6E3] p-3 text-[14px] text-[#92400E]">
        {isClient
          ? `Rounds de révision épuisés (${maxRounds}/${maxRounds}) : vous ne pouvez plus demander de révision. Ce prestataire reste parmi vos candidats : vous pouvez encore le retenir sur ce ${noun}.`
          : `Rounds de révision épuisés (${maxRounds}/${maxRounds}) : plus de révision possible. Votre candidature reste en lice : le client peut encore retenir ce ${noun}.`}
      </div>
    );
  }

  if (!isClient) {
    return (
      <div className="rounded-xl border border-[#E7E2F0] bg-[#F6F5FA] p-3 text-[14px] text-[#4A4258]">
        En attente de la décision du client : il peut retenir votre {noun} ou demander une révision.
      </div>
    );
  }
  return null;
}

// Pastille de statut de la candidature — partagée par la carte « Ma candidature » et, quand
// celle-ci est masquée (hideTracker), par l'en-tête du devis / du prix proposé.
function ProposalStatusBadge({ status }: { status: string }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FFF6E3] text-[#D97706] text-[12px] font-semibold border border-[#FDE68A]">
      <span className="w-1.5 h-1.5 rounded-full bg-[#D97706]" /> {PROPOSAL_STATUS_LABEL[status] ?? status}
    </span>
  );
}

// Stepper "Soumission / Contre-offre / Finalisation" — factorisé hors de DevisPanel pour être
// réutilisé tel quel par FixedPricePanel (même représentation générique du cycle de
// négociation pour les deux modes, dérivée uniquement de données réelles : roundActuel > 1
// signifie qu'au moins une révision a eu lieu, isClosed couvre tous les statuts de fin).
function NegotiationTracker({ status, roundActuel, maxRounds }: { status: string; roundActuel: number; maxRounds: number }) {
  const isClosed = status === "acceptee" || status === "refusee" || status === "annulee_definitive" || status === "devis_valide";
  const stepIndex = isClosed ? 2 : roundActuel > 1 ? 1 : 0;
  const STEPS = ["Soumission", "Contre-offre", "Finalisation"];
  // Même correctif que le tracker inline de DevisPanel ci-dessus : une fois la candidature
  // ACCEPTÉE, 100% — pas roundActuel/maxRounds (qui resterait bloqué sous 100%, ex. round
  // 1/3 → 33%, alors que le badge affiche déjà "Acceptée"). Restreint à "acceptee"/
  // "devis_valide" et non à isClosed en entier : une candidature refusée/annulée ne doit PAS
  // afficher 100%, ce serait un signal positif trompeur sur une négociation qui a échoué.
  const isAccepted = status === "acceptee" || status === "devis_valide";
  const used = revisionsUsed(roundActuel);
  const roundPct = isAccepted ? 100 : Math.min(100, Math.round((used / Math.max(1, maxRounds)) * 100));

  return (
    <div className="bg-white border border-[#E7E2F0] rounded-xl p-4 lg:p-5">
      <div className="flex items-center justify-between">
        <h3 className="text-[14px] font-semibold">Ma candidature</h3>
        <ProposalStatusBadge status={status} />
      </div>
      <div className="mt-4 flex items-center justify-between">
        <div className="text-[13px] font-medium text-[#191224]">Révisions {used}/{maxRounds}</div>
        <div className="text-[12px] text-[#6B6478]">{roundPct}%</div>
      </div>
      <div className="mt-2 h-2 w-full bg-[#EFEAF8] rounded-full overflow-hidden">
        <div className="h-full bg-[#F59E0B] rounded-full" style={{ width: `${roundPct}%` }} />
      </div>
      <div className="mt-4 flex items-center gap-3">
        {STEPS.map((_, i) => (
          <div key={i} className="flex items-center gap-3 flex-1">
            <div className={`w-7 h-7 rounded-full flex items-center justify-center text-[12px] font-semibold border shrink-0 ${i <= stepIndex ? "bg-[#191224] text-white border-[#191224]" : "bg-white text-[#9A93A8] border-[#E7E2F0]"}`}>
              {i < stepIndex ? <Check size={14} /> : i + 1}
            </div>
            {i < STEPS.length - 1 && <div className={`flex-1 h-[2px] ${i < stepIndex ? "bg-[#191224]" : "bg-[#EFEAF8]"}`} />}
          </div>
        ))}
      </div>
      <div className="mt-2 grid grid-cols-3 text-[12px] text-[#6B6478]">
        <span className={stepIndex === 0 ? "font-medium text-[#191224]" : ""}>{STEPS[0]}</span>
        <span className={`text-center ${stepIndex === 1 ? "font-medium text-[#191224]" : ""}`}>{STEPS[1]}</span>
        <span className={`text-right ${stepIndex === 2 ? "font-medium text-[#191224]" : ""}`}>{STEPS[2]}</span>
      </div>
    </div>
  );
}

// Acceptation finale d'une négociation prix fixe/taux — POST .../accept (PAS
// .../devis/validate, voir le commentaire au-dessus de FixedPricePanel). Même composant
// utilisé par la carte "Ma candidature" (missions/[id]/page.tsx, côté client) et le tiroir
// de /missions/[id]/proposals (voir aussi acceptProposal, cette dernière page a sa propre
// action déjà câblée pour le bouton "Accepter" du tableau — celle-ci est pour ce panneau).
export function AcceptFixedPrice({
  missionId,
  proposalId,
  onAccepted,
  stayOnPage = false,
}: {
  missionId: string;
  proposalId: string;
  onAccepted?: () => void;
  /** Reste sur la page (liste des candidatures, 2026-11-11) au lieu d'ouvrir l'étape contrat :
   *  le prestataire retenu y apparaît avec son bouton « Signature du contrat ». */
  stayOnPage?: boolean;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [failure, setFailure] = useState<ActionFailure | null>(null);

  async function accept() {
    setPending(true);
    setFeedback(null);
    setFailure(null);
    const res = await fetch(`/api/missions/${missionId}/proposals/${proposalId}/accept`, { method: "POST" });
    setPending(false);
    if (res.ok) {
      // Passage de relais (A-4) : même chose que ValidateDevis ci-dessus — l'acceptation
      // était le seul maillon de la chronologie sans orientation vers l'étape suivante.
      // Le parcours se poursuit sur l'ENGAGEMENT créé pour ce prestataire (2026-11-10).
      const { engagementId } = (await res.json().catch(() => ({}))) as { engagementId?: string };
      if (stayOnPage) {
        onAccepted?.();
        return;
      }
      setFeedback("Prestataire retenu — contrat généré, en attente de sa signature…");
      onAccepted?.();
      setTimeout(() => router.push(`/missions/${engagementId ?? missionId}/contract`), 1200);
    } else {
      setFailure(await failureOrBanner(res, "L'acceptation a échoué. Réessayez."));
    }
  }

  return (
    <div className="bg-white border border-[#E7E2F0] rounded-xl p-4 lg:p-5 flex-1">
      <button onClick={accept} disabled={pending} className="h-10 px-5 rounded-full bg-[#4C1D95] text-white text-[14px] font-semibold hover:bg-[#3B1578] transition-colors disabled:opacity-50">
        {pending ? "Acceptation..." : "Accepter le prix"}
      </button>
      {feedback && <p className="mt-2 text-[14px] text-[#4C1D95]">{feedback}</p>}
      {failure && <ActionFailureNotice failure={failure} />}
    </div>
  );
}

// Resoumission d'un prix par le prestataire après une demande de révision du client — pendant
// pour ce mode du lien "Réviser mon devis" de DevisPanel, en formulaire inline (un prix fixe
// n'a pas besoin d'une page dédiée à jalons comme /missions/[id]/devis). Passe par la même
// route que la 1ʳᵉ soumission (POST /api/missions/[id]/proposals, upsert) — voir ce fichier
// pour la logique de round côté serveur.
// Révision demandée par le client (2026-12-28). Mission à prix fixe : le prestataire révise son
// OFFRE PAR JALONS — jalons du round précédent repris et modifiables, un jalon = prix fixe, deux
// ou plus = variante de jalons (OfferJalons) ; le nouveau prix en est la somme. Le serveur refuse
// une révision qui omettrait des jalons existants (`jalons_required`). Mission au temps : un
// nouveau prix, comme avant.
function ResubmitPrice({
  missionId,
  suggestedAmount,
  devis,
  timeMission,
  imposedModeKey,
  currency,
  onSubmitted,
}: {
  missionId: string;
  suggestedAmount: number;
  /** Offre du round précédent. */
  devis: DevisData | null;
  timeMission: boolean;
  imposedModeKey?: string | null;
  currency: string;
  onSubmitted?: () => void;
}) {
  const offerMode = !timeMission;
  const previousKey = devis?.financingModeKey ?? null;
  const [jalonRows, setJalonRows] = useState<JalonRow[]>(() =>
    devis?.jalonsProposes && devis.lineItems.length
      ? devis.lineItems.map((l) => ({ titre: l.description, montant: String(l.total) }))
      : // Offre antérieure aux jalons : son prix devient l'unique jalon.
        [{ titre: devis?.lineItems[0]?.description ?? "", montant: suggestedAmount > 0 ? String(suggestedAmount) : "" }]
  );
  const [jalonVariant, setJalonVariant] = useState<string | null>(
    previousKey && getFinancingMode(previousKey)?.family === "jalon" ? previousKey : null
  );
  const filledJalons = filledJalonsOf(jalonRows);
  const modeKey = offerModeKey(filledJalons.length, jalonVariant, imposedModeKey);
  const [amount, setAmount] = useState(String(suggestedAmount));
  const [delay, setDelay] = useState("");
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  async function submit() {
    const montant = offerMode ? filledJalons.reduce((sum, j) => sum + j.montant, 0) : Number(amount);
    if (offerMode) {
      const err = offerError(filledJalons, modeKey, imposedModeKey);
      if (err) {
        setFeedback(err);
        return;
      }
    } else if (!amount || !(montant > 0)) {
      setFeedback("Indiquez un montant valide.");
      return;
    }
    setPending(true);
    setFeedback(null);
    const delaiPropose = delay.trim() ? Number(delay) : undefined;
    const res = await fetch(`/api/missions/${missionId}/proposals`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        montant,
        delaiPropose,
        message: message.trim() || undefined,
        ...(offerMode ? { financingModeKey: modeKey, jalons: filledJalons } : {}),
      }),
    });
    setPending(false);
    if (res.ok) {
      setMessage("");
      onSubmitted?.();
    } else {
      const d = await res.json().catch(() => ({}));
      setFeedback(d.message ?? "Échec de l'envoi de votre révision.");
    }
  }

  const field =
    "w-full h-10 px-3 rounded-lg border border-[#E7E2F0] text-[14px] focus:outline-none focus:ring-2 focus:ring-[#4C1D95]/20 focus:border-[#4C1D95]";
  return (
    <div className="bg-white border border-[#E7E2F0] rounded-xl p-4 lg:p-5 space-y-3">
      <h3 className="text-[14px] font-semibold">{offerMode ? "Réviser votre offre" : "Proposer un nouveau prix"}</h3>
      {offerMode ? (
        <OfferJalons
          rows={jalonRows}
          onRowsChange={setJalonRows}
          variant={jalonVariant}
          onVariantChange={setJalonVariant}
          imposedKey={imposedModeKey ?? null}
          currency={currency}
          cap={null}
        />
      ) : (
        <div>
          <label className="block text-[13px] font-medium text-[#4A4258] mb-1">Nouveau prix *</label>
          <input type="number" min={1} step={500} value={amount} onChange={(e) => setAmount(e.target.value)} className={field} />
        </div>
      )}
      <div>
        <label className="block text-[13px] font-medium text-[#4A4258] mb-1">Nouveau délai (jours) — optionnel</label>
        <input type="number" min={1} value={delay} onChange={(e) => setDelay(e.target.value)} className={field} />
      </div>
      <div>
        <label className="block text-[13px] font-medium text-[#4A4258] mb-1">Message (optionnel)</label>
        <textarea
          value={message}
          onChange={(e) => setMessage(e.target.value.slice(0, 2000))}
          rows={2}
          placeholder="Précisez ce qui a changé..."
          className="w-full px-3 py-2 rounded-lg border border-[#E7E2F0] text-[14px] resize-y focus:outline-none focus:ring-2 focus:ring-[#4C1D95]/20 focus:border-[#4C1D95]"
        />
      </div>
      {feedback && <p className="text-[13px] text-red-600">{feedback}</p>}
      <button onClick={submit} disabled={pending} className="h-10 px-5 rounded-full bg-[#4C1D95] text-white text-[14px] font-semibold hover:bg-[#3B1578] transition-colors disabled:opacity-50">
        {pending ? "Envoi..." : offerMode ? "Envoyer mon offre révisée" : "Envoyer le nouveau prix"}
      </button>
    </div>
  );
}

export function Revisions({ revisions }: { revisions: DevisProposalPayload["revisions"] }) {
  if (!revisions?.length) return null;
  // Repliable (2026-11-24) : l'historique est secondaire, il se déplie à la demande. <details>
  // natif — clavier et lecteurs d'écran gérés par le navigateur, sans état React.
  return (
    <details className="group bg-white border border-[#E7E2F0] rounded-xl overflow-hidden">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-4 lg:p-5 hover:bg-[#F6F5FA] transition-colors [&::-webkit-details-marker]:hidden">
        <span className="flex items-center gap-2">
          <h3 className="text-[14px] font-semibold">Historique des révisions</h3>
          <span className="rounded-full bg-[#EFEAF8] px-2 py-0.5 text-[12px] font-semibold text-[#4C1D95]">{revisions.length}</span>
        </span>
        <ChevronDown aria-hidden className="h-4 w-4 shrink-0 text-[#6B6478] transition-transform group-open:rotate-180" />
      </summary>
      <div className="border-t border-[#E7E2F0] p-4 lg:p-5">
      <div className="relative pl-6 border-l border-[#E7E2F0] space-y-5">
        {revisions.map((rev) => (
          <div key={rev.id} className="relative">
            <div className="absolute -left-[29px] top-1 w-2.5 h-2.5 rounded-full bg-[#4C1D95] border-2 border-white shadow" />
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
              <span className="text-[14px] font-semibold">Round {rev.roundNumber} — {authorDisplayName(rev.author)}</span>
              <span className="text-[12px] text-[#9A93A8]">{new Date(rev.createdAt).toLocaleDateString("fr-FR")}</span>
            </div>
            {rev.comment && <p className="mt-1 text-[13px] text-[#4A4258]">{rev.comment}</p>}
            {/* Offre par jalons : chaque round garde son découpage, pour comparer les versions. */}
            {rev.devisData.jalonsProposes && (
              <ol className="mt-2 space-y-1 text-[13px] text-[#4A4258]">
                {rev.devisData.lineItems.map((item, i) => (
                  <li key={i} className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0">
                      <span className="mr-2 text-[12px] font-semibold text-[#6B6478]">Jalon {i + 1}</span>
                      {item.description}
                    </span>
                    <span className="shrink-0 tabular-nums">{item.total.toLocaleString("fr-FR")}</span>
                  </li>
                ))}
              </ol>
            )}
            <div className="mt-2 inline-flex px-2.5 py-1 rounded-full bg-[#F6F5FA] border border-[#E7E2F0] text-[12px] font-medium">
              {rev.devisData.jalonsProposes ? "Prix total" : "Total TTC"} {rev.devisData.totalTTC.toLocaleString("fr-FR")}
            </div>
          </div>
        ))}
      </div>
      </div>
    </details>
  );
}

// Refus d'une action client (accepter, valider un devis), 2026-11-10. L'écran affichait
// « Échec de l'acceptation. » en VERT et sans raison — notamment le 403 KYC, que le client ne
// pouvait ni comprendre ni lever. On lit désormais le message du serveur et, pour un KYC
// manquant, on mène à la vérification d'identité (`actionUrl`, src/lib/kyc-policy.ts).
export type ActionFailure = { message: string; kyc: { status: string | null; url: string } | null };

const ACTION_ERRORS: Record<string, string> = {
  mission_not_open: "La période de candidature de cette mission est terminée.",
  proposal_not_acceptable: "Cette candidature n'est plus ouverte : elle a déjà été retenue ou refusée.",
  places_full: "Vous avez déjà retenu le nombre de prestataires recherchés pour cette mission.",
  not_in_negotiation: "Ce devis n'est plus en négociation.",
  no_devis: "Aucun devis n'a encore été soumis.",
  self_dealing_forbidden: "Vous ne pouvez pas retenir votre propre candidature.",
  revision_pending: "Vous avez demandé une révision : attendez la nouvelle version du prestataire.",
  cannot_request_revision: "Une révision est déjà en attente, ou les rounds de révision sont épuisés.",
  cannot_reject: "Vous ne pouvez pas écarter ce prestataire tant que la négociation est en cours et que des rounds de révision restent.",
};

export async function readActionFailure(res: Response, fallback: string): Promise<ActionFailure> {
  const d = (await res.json().catch(() => ({}))) as { error?: string; message?: string; kycStatus?: string | null; actionUrl?: string };
  const kyc = d.error === "kyc_not_verified" ? { status: d.kycStatus ?? null, url: d.actionUrl ?? "/kyc" } : null;
  return { message: d.message ?? ACTION_ERRORS[d.error ?? ""] ?? fallback, kyc };
}

// Refus KYC : si la page affiche le bandeau d'identité (KycRequiredBanner), c'est lui qui le
// présente, en tête de page — rien n'est répété sous le bouton.
async function failureOrBanner(res: Response, fallback: string): Promise<ActionFailure | null> {
  const failure = await readActionFailure(res, fallback);
  return failure.kyc && announceKycRequired() ? null : failure;
}

export function ActionFailureNotice({ failure }: { failure: ActionFailure }) {
  return (
    <div role="alert" className="mt-3 rounded-lg border border-[#FECACA] bg-[#FEECEB] p-3 text-[14px] text-[#B42318]">
      <p>{failure.message}</p>
      {failure.kyc && (
        <>
          {failure.kyc.status === "en_attente" && (
            <p className="mt-1 text-[13px] text-[#7F1D1D]">
              Vos documents sont peut-être déjà en cours d&apos;examen.
            </p>
          )}
          <Link
            href={failure.kyc.url}
            className="mt-2 inline-flex h-9 items-center rounded-full bg-[#191224] px-3 text-[13px] font-semibold text-white"
            style={{ textDecoration: "none" }}
          >
            {failure.kyc.status === "rejete" ? "Renvoyer mes justificatifs" : "Vérifier mon identité"}
          </Link>
        </>
      )}
    </div>
  );
}
