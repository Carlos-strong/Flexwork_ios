"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { fetchDedupe } from "@/lib/fetch-dedupe";
import { EscrowAccountPanel } from "@/components/escrow/escrow-account-panel";
import { FundingCheckout, type FundingTerms } from "@/components/escrow/FundingCheckout";
import { AttendancePanel } from "@/components/spot-time/attendance-panel";
import { SiteManagerCard } from "@/components/validation-client/SiteManagerCard";
import { totalRetentionAmount } from "@/lib/jalons";
import { isMissionFundingClosed } from "@/lib/mission-status";
import { EngagementDeadlinePanel } from "@/components/engagement/EngagementDeadlinePanel";

type Mission = { id: string; titre: string; budget: number; currency: string; status: string; isOwner: boolean; contractPrice: number | null; escrowHoldStatus: string | null; escrowHoldReference: string | null };
type Jalon = { id: string; ordre: number; titre: string; montant: number; status: string };

// Reprend public/flexwork-ui/payment-escrow.html — instruction HOLD au PSP (US-501), puis
// RELEASE une fois le livrable soumis (US-504). La plateforme ne détient jamais les fonds :
// c'est une instruction transmise, jamais un mouvement de solde interne.
// Paiement fractionné (2026-08-06) : si le contrat a des jalons, cette page pilote chaque
// jalon : un par un ou tous en une fois, selon le contrat (2026-12-30). Un jalon ne s'y scinde
// plus : le découpage se fixe dans l'offre. La décision sur un livrable déjà soumis
// (vérifier/valider/rejeter les preuves) ne se prend PAS ici : elle vit dans l'espace de
// validation de la mission (ValidationClientView, via /missions/[id]). La vue plein écran « Validation Client » est désormais /missions/[id]
// pour le client propriétaire (missions/[id]/validation-client redirige vers elle).

export default function EscrowPage({ params, searchParams }: { params: { id: string }; searchParams?: { jalon?: string } }) {
  const { id: missionId } = params;
  const [mission, setMission] = useState<Mission | null>(null);
  const [jalons, setJalons] = useState<Jalon[] | null>(null);

  // Retenue de garantie figée au contrat (mode J4, 0 partout ailleurs). La page annonçait le
  // montant nominal de chaque jalon sans jamais dire qu'une part en resterait au séquestre :
  // le client finançait 600 000 en croyant que 600 000 seraient libérés à la validation.
  const [retentionRate, setRetentionRate] = useState(0);
  // Choix de financement écrit au contrat : `once` (séquestre unique), `ordered` (jalon après jalon)
  // ou `free` (un jalon, ou tous d'un coup).
  const [funding, setFunding] = useState<FundingTerms | null>(null);
  // Résultat du paiement sur cette page (écran de paiement) — reste affiché après le rechargement.
  const [funded, setFunded] = useState<{ amount: number; confirmed: boolean } | null>(null);

  function reload() {
    fetchDedupe(`/api/missions/${missionId}`).then((r) => (r.ok ? r.json() : null)).then(setMission);
    fetchDedupe(`/api/missions/${missionId}/jalons`).then((r) => (r.ok ? r.json() : { items: [] })).then((d) => setJalons(d.items ?? []));
    fetchDedupe(`/api/missions/${missionId}/contract`)
      .then((r) => (r.ok ? r.json() : null))
      .then((c) => {
        if (typeof c?.retentionRate === "number") setRetentionRate(c.retentionRate);
        if (c) setFunding(c.fundingGranularity === "upfront" ? "once" : c.jalonsSequential ? "ordered" : "free");
      })
      .catch(() => {});
  }

  useEffect(reload, [missionId]);

  if (!mission || jalons === null) return <div className="min-h-screen bg-[#F6F5FA] flex items-center justify-center text-[14px] text-[#6B6478]">Chargement...</div>;

  const usesJalons = jalons.length > 0;

  return (
    <div className="min-h-screen bg-[#F6F5FA] text-[#191224]">
      <div className="fluid-doc [--fw:860px] mx-auto px-4 lg:px-0 py-5 space-y-4">
        <div className="flex items-center gap-1.5 text-[13px] text-[#6B6478] flex-wrap">
          <Link href={`/missions/${missionId}`} className="hover:text-[#191224]" style={{ textDecoration: "none" }}>Mission</Link>
          <span>›</span>
          <span className="text-[#191224] font-medium">Séquestre</span>
        </div>

        {/* Vérification OPR : le responsable doit être désigné AVANT de financer — la carte est
            donc placée au-dessus des gestes de financement. Rien en mode « Moi-même ». */}
        <SiteManagerCard missionId={missionId} />

        <div className="bg-white border border-[#E7E2F0] rounded-xl p-4 lg:p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h1 className="text-[14px] font-semibold">Paiement sous séquestre</h1>
            <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-[#EFEAF8] text-[#6B6478] text-[12px] font-semibold">Phase 5{usesJalons ? " — paiement par jalons" : ""}</span>
          </div>

          <div className="rounded-xl border border-[#BFDBFE] bg-[#EAF1FF] p-3 text-[14px] text-[#1D4ED8] leading-relaxed">
            <strong>Votre argent est bloqué chez un opérateur agréé.</strong> Le prestataire est payé après validation{usesJalons ? ", jalon par jalon" : " (ou sans réponse de votre part sous 7 jours)"}.
          </div>

          <div className="rounded-xl bg-[#F6F5FA] border border-[#E7E2F0] p-4 space-y-2">
            <div className="flex items-center justify-between text-[14px]">
              <span className="text-[#6B6478]">Mission</span><strong className="text-[#191224]">{mission.titre}</strong>
            </div>
            <div className="flex items-center justify-between text-[15px]">
              <span className="text-[#6B6478]">Total</span><strong className="text-[#047857]">{(mission.contractPrice ?? mission.budget).toLocaleString("fr-FR")} {mission.currency}</strong>
            </div>
          </div>

          {!mission.isOwner && <p className="text-[14px] text-[#6B6478]">Seul le client gère le paiement.</p>}
        </div>

        {/* Financement par jalon — section distincte : la décision sur un
            livrable déjà soumis (table Validation Client ci-dessous) ne couvre pas le
            financement. */}
        {usesJalons && totalRetentionAmount(jalons, retentionRate) > 0 && (
          <div className="rounded-xl border border-[#FDE68A] bg-[#FFF6E3] p-3.5 text-[14px] text-[#92400E] leading-relaxed">
            <strong>Retenue de garantie — {Math.round(retentionRate * 100)} % par jalon.</strong>{" "}
            Ce montant est gardé à chaque étape. Le total, soit {totalRetentionAmount(jalons, retentionRate).toLocaleString("fr-FR")} {mission.currency},
            est versé à la fin.
          </div>
        )}

        {/* Écran de paiement (2026-11-24) : montant dû prérempli et verrouillé (contrat ou jalon),
            choix carte bancaire / Mobile Money, puis « Payer » → fonds sous séquestre. Remplace
            « Payer et séquestrer les fonds » et les boutons « Financer ce jalon ». */}
        {/* Échéance de financement, ou annulation pour défaut et relance (2026-11-27). */}
        {!funded && <EngagementDeadlinePanel missionId={missionId} isClient={mission.isOwner} isProvider={!mission.isOwner} />}

        {funded && (
          <div role="status" className={`rounded-2xl border p-4 ${funded.confirmed ? "border-[#BBF7D0] bg-[#E7F7EF]" : "border-[#FDE68A] bg-[#FFF6E3]"}`}>
            <p className={`text-[14px] font-bold ${funded.confirmed ? "text-[#065F46]" : "text-[#92400E]"}`}>
              {funded.confirmed
                ? `✓ Financement effectif — ${funded.amount.toLocaleString("fr-FR")} ${mission.currency} sous séquestre`
                : "Paiement transmis — en attente de confirmation du prestataire de paiement"}
            </p>
            <p className={`mt-0.5 text-[14px] ${funded.confirmed ? "text-[#065F46]" : "text-[#92400E]"}`}>
              {funded.confirmed
                ? "Le prestataire est prévenu et peut démarrer la mission. Les fonds lui seront libérés à votre validation."
                : "Vous serez prévenu dès la confirmation. Il ne sera pas débité une seconde fois."}
            </p>
            {funded.confirmed && (
              <Link href={`/missions/${missionId}`} className="mt-3 inline-flex px-5 py-2.5 rounded-full bg-[#4C1D95] text-white text-[14px] font-bold hover:bg-[#3B1578]" style={{ textDecoration: "none" }}>
                Suivre la mission →
              </Link>
            )}
          </div>
        )}

        {/* Engagement annulé ou mission close : plus de formulaire de paiement, même avec des jalons
            encore « en attente » (le serveur refuserait le dépôt, mission_closed). */}
        {mission.isOwner && !funded && !isMissionFundingClosed(mission.status) && (usesJalons
          ? !!funding && jalons.some((j) => j.status === "en_attente")
          : mission.status === "contrat_signe" && mission.escrowHoldStatus !== "confirmed" && (mission.escrowHoldStatus !== "pending" || !!mission.escrowHoldReference)) && (
          <FundingCheckout
            missionId={missionId}
            titre={mission.titre}
            currency={mission.currency}
            contractTotal={mission.contractPrice ?? mission.budget}
            jalons={usesJalons ? jalons.filter((j) => j.status === "en_attente") : []}
            pendingHoldReference={mission.escrowHoldStatus === "pending" ? mission.escrowHoldReference : null}
            retentionRate={retentionRate}
            funding={funding ?? "ordered"}
            initialJalonId={searchParams?.jalon}
            onFunded={(r) => { setFunded(r); reload(); }}
          />
        )}

        {/* Production : HOLD créé à la contre-signature, confirmé par le PSP agréé (webhook). */}
        {!usesJalons && mission.isOwner && !funded && mission.escrowHoldStatus === "pending" && !mission.escrowHoldReference && (
          <div className="rounded-xl border border-[#FDE68A] bg-[#FFF6E3] p-3 text-[14px] text-[#92400E]">
            <strong>Paiement en cours d&apos;autorisation.</strong> Confirmez-le sur votre téléphone. Vous ne serez pas débité deux fois.
          </div>
        )}

        {/* Compte financier du séquestre (2026-09-14) — placé APRÈS les gestes de financement et
            AVANT la validation : il répond à « où en est mon argent ? », question qui se pose
            entre le moment où l'on finance et celui où l'on valide. C'est aussi là que le client
            voit qu'un complément est requis, et peut le verser. */}
        <EscrowAccountPanel missionId={missionId} />

        {/* Constat des présences — c'est ici, à côté du compte du séquestre, que le client doit
            le faire : chaque validation y prélève directement. */}
        <AttendancePanel missionId={missionId} />

        {/* Étapes de la mission (preuves, versions, appréciation) retirées de la page Séquestre
            (2026-11-29) : elle suit les FONDS. Le suivi du travail et la décision de payer vivent
            dans l'espace de validation de la mission (/missions/[id]). */}

        <Link href={`/missions/${missionId}`} className="inline-block text-[#6B6478] text-[14px]" style={{ textDecoration: "none" }}>
          ← Retour au détail de la mission
        </Link>
      </div>
    </div>
  );
}
