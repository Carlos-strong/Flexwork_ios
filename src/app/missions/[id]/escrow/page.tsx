"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { fetchDedupe } from "@/lib/fetch-dedupe";
import { EscrowAccountPanel } from "@/components/escrow/escrow-account-panel";
import { FundingCheckout } from "@/components/escrow/FundingCheckout";
import { AttendancePanel } from "@/components/spot-time/attendance-panel";
import { SiteManagerCard } from "@/components/validation-client/SiteManagerCard";
import { totalRetentionAmount } from "@/lib/jalons";
import { isMissionFundingClosed } from "@/lib/mission-status";
import { EngagementDeadlinePanel } from "@/components/engagement/EngagementDeadlinePanel";

type Mission = { id: string; titre: string; budget: number; currency: string; status: string; isOwner: boolean; contractPrice: number | null; escrowHoldStatus: string | null; escrowHoldReference: string | null };
type Jalon = { id: string; ordre: number; titre: string; montant: number; status: string };

type SplitRow = { titre: string; montant: string };

// Reprend public/flexwork-ui/payment-escrow.html — instruction HOLD au PSP (US-501), puis
// RELEASE une fois le livrable soumis (US-504). La plateforme ne détient jamais les fonds :
// c'est une instruction transmise, jamais un mouvement de solde interne.
// Paiement fractionné (2026-08-06) : si le contrat a des jalons, cette page pilote chaque
// jalon indépendamment (financer / scinder). La décision sur un livrable déjà soumis
// (vérifier/valider/rejeter les preuves) ne se prend PAS ici : elle vit dans l'espace de
// validation de la mission (ValidationClientView, via /missions/[id]). La vue plein écran « Validation Client » est désormais /missions/[id]
// pour le client propriétaire (missions/[id]/validation-client redirige vers elle).

export default function EscrowPage({ params }: { params: { id: string } }) {
  const { id: missionId } = params;
  const [mission, setMission] = useState<Mission | null>(null);
  const [jalons, setJalons] = useState<Jalon[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<string | null>(null);
  const [splittingId, setSplittingId] = useState<string | null>(null);
  const [splitRows, setSplitRows] = useState<SplitRow[]>([{ titre: "", montant: "" }, { titre: "", montant: "" }]);

  // Retenue de garantie figée au contrat (mode J4, 0 partout ailleurs). La page annonçait le
  // montant nominal de chaque jalon sans jamais dire qu'une part en resterait au séquestre :
  // le client finançait 600 000 en croyant que 600 000 seraient libérés à la validation.
  const [retentionRate, setRetentionRate] = useState(0);
  // Résultat du paiement sur cette page (écran de paiement) — reste affiché après le rechargement.
  const [funded, setFunded] = useState<{ amount: number; confirmed: boolean } | null>(null);

  function reload() {
    fetchDedupe(`/api/missions/${missionId}`).then((r) => (r.ok ? r.json() : null)).then(setMission);
    fetchDedupe(`/api/missions/${missionId}/jalons`).then((r) => (r.ok ? r.json() : { items: [] })).then((d) => setJalons(d.items ?? []));
    fetchDedupe(`/api/missions/${missionId}/contract`)
      .then((r) => (r.ok ? r.json() : null))
      .then((c) => { if (typeof c?.retentionRate === "number") setRetentionRate(c.retentionRate); })
      .catch(() => {});
  }

  useEffect(reload, [missionId]);

  function openSplit(jalonId: string) {
    setSplittingId(jalonId);
    setSplitRows([{ titre: "", montant: "" }, { titre: "", montant: "" }]);
  }

  async function submitSplit(jalon: Jalon) {
    setError(null);
    const parts = splitRows
      .filter((r) => r.titre.trim() && Number(r.montant) > 0)
      .map((r) => ({ titre: r.titre.trim(), montant: Number(r.montant) }));
    setSubmitting(jalon.id);
    const res = await fetch(`/api/missions/${missionId}/jalons/${jalon.id}/split`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ parts }),
    });
    setSubmitting(null);
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(
        data.error === "jalons_sum_mismatch"
          ? `La somme des parts doit être exactement égale au montant du jalon (${jalon.montant.toLocaleString("fr-FR")}).`
          : "Échec de la scission du jalon."
      );
      return;
    }
    setSplittingId(null);
    reload();
  }

  if (!mission || jalons === null) return <div className="min-h-screen bg-[#F6F5FA] flex items-center justify-center text-[13px] text-[#6B6478]">Chargement...</div>;

  const usesJalons = jalons.length > 0;
  const splitTotal = splitRows.reduce((sum, r) => sum + (Number(r.montant) || 0), 0);
  const splittingJalon = jalons.find((j) => j.id === splittingId) ?? null;
  const splitValid = splittingJalon && splitRows.filter((r) => r.titre.trim() && Number(r.montant) > 0).length >= 2 && Math.abs(splitTotal - splittingJalon.montant) < 0.01;

  return (
    <div className="min-h-screen bg-[#F6F5FA] text-[#191224]">
      <div className="fluid-doc [--fw:860px] mx-auto px-4 lg:px-0 py-5 space-y-4">
        <div className="flex items-center gap-1.5 text-[12px] text-[#6B6478] flex-wrap">
          <Link href={`/missions/${missionId}`} className="hover:text-[#191224]" style={{ textDecoration: "none" }}>Mission</Link>
          <span>›</span>
          <span className="text-[#191224] font-medium">Séquestre</span>
        </div>

        {/* Vérification OPR : le responsable doit être désigné AVANT de financer — la carte est
            donc placée au-dessus des gestes de financement. Rien en mode « Moi-même ». */}
        <SiteManagerCard missionId={missionId} />

        <div className="bg-white border border-[#E7E2F0] rounded-xl p-4 lg:p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h1 className="text-[13px] font-semibold">Paiement sous séquestre</h1>
            <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-[#EFEAF8] text-[#6B6478] text-[11px] font-semibold">Phase 5{usesJalons ? " — paiement par jalons" : ""}</span>
          </div>

          <div className="rounded-xl border border-[#BFDBFE] bg-[#EAF1FF] p-3 text-[12.5px] text-[#1D4ED8] leading-relaxed">
            <strong>Flexwork ne détient jamais les fonds.</strong> Votre paiement est séquestré chez notre prestataire
            de paiement agréé. Les fonds ne seront libérés au prestataire que sur validation de la livraison{usesJalons ? ", jalon par jalon" : " ou acceptation tacite après 7 jours"}.
          </div>

          <div className="rounded-xl bg-[#F6F5FA] border border-[#E7E2F0] p-4 space-y-2">
            <div className="flex items-center justify-between text-[13px]">
              <span className="text-[#6B6478]">Mission</span><strong className="text-[#191224]">{mission.titre}</strong>
            </div>
            <div className="flex items-center justify-between text-[15px]">
              <span className="text-[#6B6478]">Total</span><strong className="text-[#047857]">{(mission.contractPrice ?? mission.budget).toLocaleString("fr-FR")} {mission.currency}</strong>
            </div>
          </div>

          {error && <div className="rounded-xl border border-[#FECACA] bg-[#FEECEB] p-3 text-[13px] text-[#B42318]">{error}</div>}

          {!mission.isOwner && <p className="text-[13px] text-[#6B6478]">Seul le client peut déclencher les mouvements d&apos;escrow.</p>}
        </div>

        {/* Financement par jalon (Financer/Scinder) — section distincte : la décision sur un
            livrable déjà soumis (table Validation Client ci-dessous) ne couvre pas le
            financement. */}
        {usesJalons && totalRetentionAmount(jalons, retentionRate) > 0 && (
          <div className="rounded-xl border border-[#FDE68A] bg-[#FFF6E3] p-3.5 text-[12.5px] text-[#92400E] leading-relaxed">
            <strong>Retenue de garantie — {Math.round(retentionRate * 100)} % par jalon.</strong>{" "}
            À la validation de chaque jalon, {Math.round(retentionRate * 100)} % de son montant restent au séquestre.
            La retenue cumulée, soit {totalRetentionAmount(jalons, retentionRate).toLocaleString("fr-FR")} {mission.currency},
            est versée au prestataire en une seule fois une fois tous les jalons validés.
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
            <p className={`mt-0.5 text-[12.5px] ${funded.confirmed ? "text-[#065F46]" : "text-[#92400E]"}`}>
              {funded.confirmed
                ? "Le prestataire est prévenu et peut démarrer la mission. Les fonds lui seront libérés à votre validation."
                : "Vous serez prévenu dès la confirmation. Il ne sera pas débité une seconde fois."}
            </p>
            {funded.confirmed && (
              <Link href={`/missions/${missionId}`} className="mt-3 inline-flex px-5 py-2.5 rounded-full bg-[#4C1D95] text-white text-[13px] font-bold hover:bg-[#3B1578]" style={{ textDecoration: "none" }}>
                Suivre la mission →
              </Link>
            )}
          </div>
        )}

        {/* Engagement annulé ou mission close : plus de formulaire de paiement, même avec des jalons
            encore « en attente » (le serveur refuserait le dépôt, mission_closed). */}
        {mission.isOwner && !funded && !isMissionFundingClosed(mission.status) && (usesJalons
          ? jalons.some((j) => j.status === "en_attente")
          : mission.status === "contrat_signe" && mission.escrowHoldStatus !== "confirmed" && (mission.escrowHoldStatus !== "pending" || !!mission.escrowHoldReference)) && (
          <FundingCheckout
            missionId={missionId}
            titre={mission.titre}
            currency={mission.currency}
            contractTotal={mission.contractPrice ?? mission.budget}
            jalons={usesJalons ? jalons.filter((j) => j.status === "en_attente") : []}
            pendingHoldReference={mission.escrowHoldStatus === "pending" ? mission.escrowHoldReference : null}
            retentionRate={retentionRate}
            onSplit={usesJalons ? openSplit : undefined}
            onFunded={(r) => { setFunded(r); reload(); }}
          />
        )}

        {/* Production : HOLD créé à la contre-signature, confirmé par le PSP agréé (webhook). */}
        {!usesJalons && mission.isOwner && !funded && mission.escrowHoldStatus === "pending" && !mission.escrowHoldReference && (
          <div className="rounded-xl border border-[#FDE68A] bg-[#FFF6E3] p-3 text-[12.5px] text-[#92400E]">
            <strong>Paiement en cours d&apos;autorisation.</strong> Confirmez-le auprès de votre moyen de paiement ; il ne sera pas débité une seconde fois.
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

        <Link href={`/missions/${missionId}`} className="inline-block text-[#6B6478] text-[13px]" style={{ textDecoration: "none" }}>
          ← Retour au détail de la mission
        </Link>
      </div>

      {splittingJalon && (
        <div className="fixed inset-0 z-40 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => setSplittingId(null)} />
          <div className="relative w-full max-w-[480px] bg-white border border-[#E7E2F0] rounded-xl p-4 lg:p-5">
            <h3 className="text-[13px] font-semibold mb-2">Scinder le jalon « {splittingJalon.titre} »</h3>
            <p className="text-[12.5px] text-[#6B6478] mb-3 leading-relaxed">
              Répartissez le montant de <strong className="text-[#191224]">{splittingJalon.montant.toLocaleString("fr-FR")} {mission.currency}</strong> entre
              au moins 2 sous-jalons. La somme doit rester exactement égale (le total du contrat signé ne change jamais).
            </p>
            <div className="space-y-2">
              {splitRows.map((row, i) => (
                <div key={i} className="flex gap-2">
                  <input
                    type="text" placeholder={`Sous-jalon ${i + 1} — titre`} value={row.titre}
                    onChange={(e) => setSplitRows((rows) => rows.map((r, j) => (j === i ? { ...r, titre: e.target.value } : r)))}
                    className="flex-[2] h-9 px-2.5 rounded-lg border border-[#E7E2F0] text-[13px] focus:outline-none focus:ring-2 focus:ring-[#4C1D95]/20 focus:border-[#4C1D95]"
                  />
                  <input
                    type="number" placeholder="Montant" value={row.montant}
                    onChange={(e) => setSplitRows((rows) => rows.map((r, j) => (j === i ? { ...r, montant: e.target.value } : r)))}
                    className="flex-1 h-9 px-2.5 rounded-lg border border-[#E7E2F0] text-[13px] focus:outline-none focus:ring-2 focus:ring-[#4C1D95]/20 focus:border-[#4C1D95]"
                  />
                  {splitRows.length > 2 && (
                    <button type="button" onClick={() => setSplitRows((rows) => rows.filter((_, j) => j !== i))} className="h-9 px-3 rounded-lg border border-[#E7E2F0] bg-white text-[13px] hover:bg-[#F6F5FA]">×</button>
                  )}
                </div>
              ))}
            </div>
            <button type="button" onClick={() => setSplitRows((rows) => [...rows, { titre: "", montant: "" }])} className="mt-2 h-8 px-3 rounded-md border border-[#E7E2F0] bg-white text-[11px] font-medium hover:bg-[#EFEAF8]">
              + Ajouter une part
            </button>
            <p className={`text-[12.5px] mt-2 ${Math.abs(splitTotal - splittingJalon.montant) < 0.01 ? "text-[#047857]" : "text-[#B42318]"}`}>
              Total réparti : <span>{splitTotal.toLocaleString("fr-FR")}</span> / <span>{splittingJalon.montant.toLocaleString("fr-FR")}</span>
            </p>
            <div className="flex gap-2 mt-3">
              <button onClick={() => setSplittingId(null)} className="flex-1 h-10 rounded-lg border border-[#E7E2F0] bg-white text-[13px] font-medium hover:bg-[#F6F5FA]">Annuler</button>
              <button disabled={!splitValid || submitting === splittingJalon.id} onClick={() => submitSplit(splittingJalon)} className="flex-1 h-10 rounded-lg bg-[#4C1D95] text-white text-[13px] font-semibold hover:bg-[#3B1578] transition-colors disabled:opacity-50">
                {submitting === splittingJalon.id ? "Envoi..." : "Confirmer la scission"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
