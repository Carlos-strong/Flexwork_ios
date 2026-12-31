"use client";

// En-tête unique d'une mission sous contrat (2026-12-31) — pages « Validation des livrables » (client)
// et « Gestion des livrables » (prestataire). Une fois pour toute la mission : ce que c'est, avec
// qui, où, pour quand, où en sont le travail et l'argent. Les jalons suivent, une ligne chacun
// (src/components/mission/ScopeRow.tsx).
import { useEffect, useState } from "react";
import Link from "next/link";
import { FileText, MapPin, Scale, Star, UserPlus } from "lucide-react";
import { fetchDedupe } from "@/lib/fetch-dedupe";
import { canOpenMediation, canOpenMediationAtStatus } from "@/lib/mediation-rules";
import { completionBadge } from "@/lib/mission-completion";
import { MISSION_STATUS_STYLE, type MissionStatusValue } from "@/lib/mission-status";
import { personFullName } from "@/lib/person-name";
import { canReviewAtStatus } from "@/lib/review-rules";

type Party = { firstname: string | null; lastname: string | null };
type Mission = {
  id: string;
  titre: string;
  status: string;
  currency: string;
  budget: number;
  contractPrice: number | null;
  contractDelaiJours: number | null;
  startedAt: string | null;
  ville: string | null;
  quartier: string | null;
  parentMissionId?: string | null;
  isOwner: boolean;
  isContractProvider: boolean;
  workValidated?: boolean;
  clientValidatedAt: string | null;
  funds?: { held: number; paid: number };
};
type Contract = { cancellationReason?: string | null; clientSignedAt: string | null; providerSignedAt: string | null; client?: Party | null; provider?: Party | null };

const DAY_MS = 24 * 60 * 60 * 1000;
const AMBER = { bg: "bg-amber-50", text: "text-amber-700", dot: "bg-amber-400" };

function statusBadge(m: Mission, c: Contract | null) {
  if (m.status === "contrat_genere" && c) return { ...AMBER, label: "Signature en attente" };
  if (m.status === "livrable_soumis") {
    // Décision prise, versement pas encore confirmé (2026-12-02) : plus rien n'est attendu du client.
    if (m.clientValidatedAt) return { ...completionBadge(m.status), label: "Validée — versement en cours" };
    return { ...AMBER, label: m.isOwner ? "À valider" : "En attente de validation" };
  }
  if (m.workValidated && m.status !== "mediation_ouverte") return completionBadge(m.status);
  return MISSION_STATUS_STYLE[m.status as MissionStatusValue] ?? MISSION_STATUS_STYLE.en_cours;
}

/** Fin prévue une fois le travail démarré ; avant, seul le délai convenu est certain. */
function deadline(m: Mission): string | null {
  if (!m.contractDelaiJours || ["validee", "cloturee", "remboursee", "annulee"].includes(m.status) || m.workValidated) return null;
  if (!m.startedAt) return `Délai : ${m.contractDelaiJours} jour${m.contractDelaiJours > 1 ? "s" : ""} après le démarrage`;
  const end = new Date(new Date(m.startedAt).getTime() + m.contractDelaiJours * DAY_MS);
  return `Fin prévue le ${end.toLocaleDateString("fr-FR", { day: "numeric", month: "long" })}`;
}

export default function MissionSummaryHeader({ missionId, progress, refreshKey }: { missionId: string; progress: number; refreshKey?: string }) {
  const [mission, setMission] = useState<Mission | null>(null);
  const [contract, setContract] = useState<Contract | null>(null);

  useEffect(() => {
    // Les deux ensemble : l'en-tête s'affiche complet, sans se remplir par morceaux.
    const get = (url: string) => fetchDedupe(url).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    Promise.all([get(`/api/missions/${missionId}`), get(`/api/missions/${missionId}/contract`)]).then(([m, c]) => {
      if (c) setContract(c);
      if (m) setMission(m);
    });
  }, [missionId, refreshKey]);

  // Place réservée : le tableau ne saute pas quand l'en-tête arrive.
  if (!mission) return <div className="min-h-[212px] lg:min-h-[158px]" aria-busy="true" />;

  const badge = statusBadge(mission, contract);
  const money = (n: number) => `${n.toLocaleString("fr-FR")} ${mission.currency}`;
  const other = mission.isContractProvider ? contract?.client : contract?.provider;
  const place = [mission.quartier, mission.ville].filter(Boolean).join(", ");
  const due = deadline(mission);

  // Accès aux pages de la mission : mêmes règles de statut que leurs routes. Un prestataire garde la
  // médiation sur sa fiche mission (2026-11-24), sauf quand elle est ouverte.
  const link = "inline-flex items-center gap-1.5 hover:underline underline-offset-2";
  const mediation = `/missions/${mission.id}/mediation`;
  const isParty = !!contract && (mission.isOwner || mission.isContractProvider);
  const dispute = mission.isOwner && canOpenMediation(mission.status, mission.workValidated);
  const amend = mission.isOwner && !dispute && mission.workValidated && canOpenMediationAtStatus(mission.status);

  return (
    <header className="p-4 lg:p-5 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-[260px]">
          <h1 className="font-display text-[18px] lg:text-[20px] font-extrabold leading-snug text-[#191224] break-words">
            <Link href={`/missions/${mission.id}/publique`} className="hover:text-[#4C1D95]" style={{ textDecoration: "none" }} title="Voir la fiche de la mission">
              {mission.titre}
            </Link>
          </h1>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[14px] text-[#4A4258]">
            {other && <span className="font-semibold">{personFullName(other) || (mission.isContractProvider ? "Client" : "Prestataire")}</span>}
            {place && (
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5 text-[#9A93A8]" aria-hidden /> {place}
              </span>
            )}
            {due && <span>{due}</span>}
          </p>
        </div>
        <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[13px] font-semibold whitespace-nowrap ${badge.bg} ${badge.text}`}>
          <span className={`h-1.5 w-1.5 rounded-full ${badge.dot}`} aria-hidden />
          {badge.label}
        </span>
      </div>

      <div className="flex items-center gap-3">
        <div
          role="progressbar"
          aria-label="Avancement validé de la mission"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress}
          className="h-2 flex-1 overflow-hidden rounded-full bg-[#EFEAF8]"
        >
          <div className="h-full rounded-full bg-[#4C1D95]" style={{ width: `${progress}%` }} />
        </div>
        <span className="shrink-0 text-[14px] font-bold text-[#191224]">{progress} % validé</span>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-[14px] text-[#6B6478]">
        <p className="flex flex-wrap gap-x-5 gap-y-0.5">
          <span>Total <strong className="text-[#191224]">{money(mission.contractPrice ?? mission.budget)}</strong></span>
          {mission.funds && (
            <>
              <span>Séquestre <strong className="text-[#191224]">{money(mission.funds.held)}</strong></span>
              <span>Versé <strong className="text-[#047857]">{money(mission.funds.paid)}</strong></span>
            </>
          )}
        </p>
        {isParty && (
          <nav aria-label="Pages de la mission" className="flex flex-wrap items-center gap-x-4 gap-y-1 font-semibold">
            <Link href={`/missions/${mission.id}/contract`} className={`${link} text-[#4C1D95]`} style={{ textDecoration: "none" }}>
              <FileText className="h-3.5 w-3.5" aria-hidden /> Contrat
            </Link>
            {/* Non-démarrage : son encart porte déjà ce bouton (NonStartReport). */}
            {mission.isOwner && mission.parentMissionId && contract.cancellationReason !== "non_demarrage" && ["annulee", "remboursee"].includes(mission.status) && (
              <Link href={`/client/favoris?mission=${mission.parentMissionId}`} className={`${link} text-[#4C1D95]`} style={{ textDecoration: "none" }}>
                <UserPlus className="h-3.5 w-3.5" aria-hidden /> Choisir un remplaçant
              </Link>
            )}
            {canReviewAtStatus(mission.status) && (
              <Link href={`/missions/${mission.id}/reviews`} className={`${link} text-[#4C1D95]`} style={{ textDecoration: "none" }}>
                <Star className="h-3.5 w-3.5" aria-hidden /> Donner un avis
              </Link>
            )}
            {(mission.status === "mediation_ouverte" || dispute || amend) && (
              <Link href={amend ? `${mediation}#jalons-valides` : mediation} className={`${link} ${amend ? "text-[#4C1D95]" : "text-[#B42318]"}`} style={{ textDecoration: "none" }}>
                <Scale className="h-3.5 w-3.5" aria-hidden />
                {mission.status === "mediation_ouverte" ? "Voir la médiation" : amend ? "Corrections ou avenant" : "Signaler un désaccord"}
              </Link>
            )}
          </nav>
        )}
      </div>
    </header>
  );
}
