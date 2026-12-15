import { deadlineConfig } from "@/lib/engagement-deadlines";

// Délais affichés sur les pages publiques (audit 2026-12-15 : « aucune durée chiffrée »).
// Les heures viennent de deadlineConfig(), c'est-à-dire des valeurs réellement appliquées
// (variables ENGAGEMENT_*), pour que la page ne puisse pas promettre autre chose que le code.
// Les 7 jours sont la valeur par défaut de PrestationContract.acceptanceDeadlineDays.
const VALIDATION_JOURS = 7;

export function Delais() {
  const d = deadlineConfig();
  const lignes = [
    { t: "Signature du prestataire", d: `${d.firstSignatureHours} h après avoir été choisi` },
    { t: "Signature du client", d: `${d.counterSignatureHours} h après le prestataire` },
    { t: "Dépôt de l'argent", d: `${d.fundingHours} h après les deux signatures` },
    { t: "Validation du travail", d: `${VALIDATION_JOURS} jours. Sans réponse, le prestataire est payé` },
    { t: "Contestation", d: `Pendant ces ${VALIDATION_JOURS} jours. L'argent reste bloqué` },
  ];
  return (
    <div className="bg-white border border-[#E7E2F0] rounded-2xl p-6">
      <h2 className="font-bold text-[#191224] mb-4">Les délais</h2>
      <dl className="divide-y divide-[#E7E2F0]">
        {lignes.map((l) => (
          <div key={l.t} className="flex flex-col sm:flex-row sm:justify-between gap-1 py-2.5 text-sm">
            <dt className="font-semibold text-[#191224]">{l.t}</dt>
            <dd className="text-[#6B6478] sm:text-right">{l.d}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
