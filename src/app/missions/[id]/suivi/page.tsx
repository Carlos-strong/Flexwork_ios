"use client";

// « Suivi par prestataire » (2026-11-25) — vue CLIENT d'une annonce et de ses prestataires
// retenus. Chaque prestataire (engagement, src/lib/accept-proposal.ts) est suivi À PART : sa
// phase, sa progression, son budget, son espace livrables et sa prochaine action — l'un peut
// avoir terminé pendant que les autres sont encore en cours. Ouverte au clic sur une mission
// ayant des prestataires retenus (Mes missions, tableau de bord). Données : GET /api/missions
// (liste du client), même calcul que Mes missions (src/lib/engagement-rows.ts).

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { AlertCircle, CheckCircle2, FileCheck2, FileText, Users } from "lucide-react";
import { fetchDedupe } from "@/lib/fetch-dedupe";
import { Avatar } from "@/components/avatar";
import { Badge } from "@/components/dashboard/proto-ui";
import { PHASE_LABEL, PHASE_TONE, phaseOf } from "@/lib/mission-phase";
import { engagementRow, type ClientApiMission, type EngagementRow } from "@/lib/engagement-rows";
import { initialsFromName } from "@/lib/initials";

type State =
  | { kind: "loading" }
  | { kind: "not_found" }
  | { kind: "ready"; annonce: ClientApiMission; engagements: EngagementRow[] };

const money = (v: number, currency: string) => `${Math.round(v).toLocaleString("fr-FR")} ${currency === "XOF" ? "FCFA" : currency}`;

export default function SuiviParPrestatairePage() {
  const params = useParams();
  const missionId = String(params?.id ?? "");
  const [state, setState] = useState<State>({ kind: "loading" });

  useEffect(() => {
    let cancelled = false;
    fetchDedupe("/api/missions")
      .then((r) => (r.ok ? r.json() : { items: [] }))
      .then((d: { items?: ClientApiMission[] }) => {
        if (cancelled) return;
        const items = d.items ?? [];
        const annonce = items.find((m) => m.id === missionId);
        if (!annonce) return setState({ kind: "not_found" });
        const engagements = items
          .filter((m) => m.parentMissionId === missionId && m.status !== "annulee")
          .map(engagementRow);
        setState({ kind: "ready", annonce, engagements });
      })
      .catch(() => !cancelled && setState({ kind: "not_found" }));
    return () => {
      cancelled = true;
    };
  }, [missionId]);

  if (state.kind === "loading") {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="w-8 h-8 border-[3px] border-[#6D28D9] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }
  if (state.kind === "not_found") {
    return (
      <div className="page-shell py-10 text-center text-[14px] text-[#6B6478]">
        Mission introuvable dans vos missions.{" "}
        <Link href="/client/missions" className="font-bold text-[#191224] underline">Retour à Mes missions</Link>
      </div>
    );
  }

  const { annonce, engagements } = state;
  const places = annonce.maxCandidatures && annonce.maxCandidatures > 0 ? annonce.maxCandidatures : 1;
  const done = engagements.filter((e) => e.phase === "terminee").length;
  const toAct = engagements.filter((e) => e.action).length;
  const running = engagements.length - done;
  // Retenus : TOUS les engagements non annulés, archivés compris (src/lib/mission-archive.ts) —
  // une mission clôturée a quitté la liste, sa place n'en reste pas moins pourvue.
  const retained = Math.max(annonce._count?.engagements ?? 0, engagements.length);
  const archived = retained - engagements.length;
  const annoncePhase = phaseOf(annonce.status);

  return (
    <div className="min-h-screen bg-[#F6F5FA] text-[#191224]">
      <div className="page-shell py-5 space-y-4">
        <nav className="text-xs text-[#6B6478]" aria-label="Fil d'Ariane">
          <Link href="/client/missions" style={{ textDecoration: "none" }} className="hover:text-[#191224]">Mes missions</Link> › Suivi par prestataire
        </nav>

        {/* En-tête de l'annonce */}
        <header className="rounded-2xl border border-[#E7E2F0] bg-white p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={PHASE_TONE[annoncePhase]}>{PHASE_LABEL[annoncePhase]}</Badge>
                <span className="font-mono text-[11px] text-[#9A93A8]">#{annonce.id.slice(-6).toUpperCase()}</span>
              </div>
              <h1 className="mt-1.5 text-[22px] font-extrabold leading-tight">{annonce.titre}</h1>
              <p className="mt-1 text-[13px] text-[#6B6478]">
                {[annonce.domaine, annonce.ville].filter(Boolean).join(" · ")}
                {(annonce.domaine || annonce.ville) && " · "}Budget {money(annonce.budget, annonce.currency)} par prestataire
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link href={`/missions/${annonce.id}/proposals`} className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full border border-[#E7E2F0] bg-white text-[13px] font-semibold hover:border-[#4C1D95]" style={{ textDecoration: "none" }}>
                <Users className="w-4 h-4" aria-hidden /> Candidatures ({annonce._count?.proposals ?? 0})
              </Link>
              <Link href={`/missions/${annonce.id}/publique`} className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full border border-[#E7E2F0] bg-white text-[13px] font-semibold hover:border-[#4C1D95]" style={{ textDecoration: "none" }}>
                <FileText className="w-4 h-4" aria-hidden /> Fiche de la mission
              </Link>
            </div>
          </div>

          <dl className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-2">
            {[
              { label: "Retenus", value: `${retained}/${places}` },
              { label: "En cours", value: String(running) },
              { label: "Terminés", value: String(done) },
              { label: "Actions requises", value: String(toAct) },
            ].map((s) => (
              <div key={s.label} className="rounded-xl bg-[#FBFAFE] border border-[#EFEAF8] px-3 py-2">
                <dt className="text-[10.5px] uppercase tracking-wider font-semibold text-[#6B6478]">{s.label}</dt>
                <dd className="text-[18px] font-bold tabular-nums">{s.value}</dd>
              </div>
            ))}
          </dl>
        </header>

        {archived > 0 && (
          <p className="text-[12.5px] text-[#6B6478]">
            {archived} mission{archived > 1 ? "s" : ""} clôturée{archived > 1 ? "s" : ""} (prestataire crédité) :{" "}
            <Link href="/client/archives" className="font-semibold text-[#4C1D95] underline">voir les Archives</Link>
          </p>
        )}

        {/* Un prestataire par carte */}
        {engagements.length === 0 ? (
          <p className="rounded-2xl border border-[#E7E2F0] bg-white p-6 text-center text-[14px] text-[#6B6478]">
            {archived > 0 ? "Aucune mission en cours sur cette annonce." : "Aucun prestataire retenu pour l'instant."}{" "}
            <Link href={`/missions/${annonce.id}/proposals`} className="font-bold text-[#191224] underline">Examiner les candidatures</Link>
          </p>
        ) : (
          <ul className="grid gap-3 lg:grid-cols-2" aria-label="Prestataires retenus">
            {engagements.map((e) => (
              <li key={e.id} className={`rounded-2xl border bg-white p-4 ${e.phase === "terminee" ? "border-[#BBF7D0]" : e.action ? "border-[#FDE68A]" : "border-[#E7E2F0]"}`}>
                <div className="flex items-start gap-3">
                  <Avatar src={e.provider?.avatarPath ?? undefined} initials={initialsFromName(e.providerName)} size={40} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link href={`/missions/${e.id}`} className="truncate text-[15px] font-bold text-[#191224] hover:text-[#6D28D9]" style={{ textDecoration: "none" }}>
                        {e.providerName}
                      </Link>
                      <Badge tone={PHASE_TONE[e.phase]}>{PHASE_LABEL[e.phase]}</Badge>
                    </div>
                    <div className="mt-0.5 text-[12px] text-[#6B6478]">
                      Engagement <span className="font-mono">#{e.id.slice(-6).toUpperCase()}</span> · {money(e.budget, annonce.currency)}
                    </div>
                  </div>
                </div>

                <div className="mt-3">
                  <div className="flex items-center justify-between text-[12px]">
                    <span className="font-semibold text-[#4A4258]">Avancement</span>
                    <span className="font-bold tabular-nums">{e.progress}%</span>
                  </div>
                  <div className="mt-1 h-2 rounded-full bg-[#EFEAF8] overflow-hidden" role="progressbar" aria-valuenow={e.progress} aria-valuemin={0} aria-valuemax={100} aria-label={`Avancement de ${e.providerName}`}>
                    <div className={`h-full rounded-full ${e.phase === "terminee" ? "bg-[#047857]" : "bg-gradient-to-r from-[#F7C948] to-[#6D28D9]"}`} style={{ width: `${e.progress}%` }} />
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {e.action ? (
                    <Link href={e.action.href} className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-[#FFF6E3] border border-[#FDE68A] text-[13px] font-bold text-[#B45309] hover:bg-[#FDECC8]" style={{ textDecoration: "none" }}>
                      <AlertCircle className="w-4 h-4" aria-hidden /> {e.action.label}
                    </Link>
                  ) : e.phase === "terminee" ? (
                    <span className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-[#E7F7EF] text-[13px] font-bold text-[#047857]">
                      <CheckCircle2 className="w-4 h-4" aria-hidden /> Mission terminée
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-[#F6F5FA] text-[13px] text-[#6B6478]">
                      <CheckCircle2 className="w-4 h-4 text-[#047857]" aria-hidden /> Aucune action requise
                    </span>
                  )}
                  {e.deliverablesHref && (
                    <Link href={e.deliverablesHref} className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full border border-[#E7E2F0] text-[13px] font-semibold text-[#4C1D95] hover:border-[#4C1D95]" style={{ textDecoration: "none" }}>
                      <FileCheck2 className="w-4 h-4" aria-hidden /> Livrables et preuves
                    </Link>
                  )}
                  <Link href={`/missions/${e.id}/contract`} className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full border border-[#E7E2F0] text-[13px] font-semibold text-[#4A4258] hover:border-[#4C1D95]" style={{ textDecoration: "none" }}>
                    <FileText className="w-4 h-4" aria-hidden /> Contrat
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
