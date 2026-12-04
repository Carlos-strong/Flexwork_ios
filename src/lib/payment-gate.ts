// Qui doit agir pour que le prestataire soit payé ? (2026-11-29) — règle UNIQUE, partagée par la
// page « Candidatures reçues » du client (bouton d'action de chaque prestataire retenu) et le
// tableau de bord du responsable de chantier. Logique pure, sans Prisma.
//
// Une « portée » à payer est un livrable SOUMIS : un jalon `livrable_soumis`, ou la mission
// entière (contrat sans jalon) `livrable_soumis`.
//
//   - Mode « Moi-même » : le client vérifie et valide lui-même → c'est au CLIENT.
//   - Mode OPR : le responsable de chantier vérifie puis TRANSMET (`verifiedAt`) ; seul le client
//     prononce ensuite la validation définitive (src/lib/validation-mode.ts canClientFinalize).
//       · une portée soumise pas encore transmise → c'est au RESPONSABLE ;
//       · toutes les portées soumises transmises   → c'est au CLIENT (« Autoriser le paiement »).
//
// Ça va dans les deux sens : le client voit « En attente du responsable de chantier », le
// responsable voit « En attente du client » une fois sa transmission faite.

export type PaymentAwaiting = "site_manager" | "client" | null;

type Scope = { status: string; verifiedAt?: Date | string | null };

export type PaymentGateInput = {
  validationMode: "client" | "opr";
  mission: Scope;
  jalons: Scope[];
};

/** Portées dont le livrable est soumis et attend une décision. */
function submittedScopes(c: PaymentGateInput): Scope[] {
  if (c.jalons.length > 0) return c.jalons.filter((j) => j.status === "livrable_soumis");
  return c.mission.status === "livrable_soumis" ? [c.mission] : [];
}

export function paymentAwaiting(c: PaymentGateInput): PaymentAwaiting {
  const submitted = submittedScopes(c);
  if (submitted.length === 0) return null;
  if (c.validationMode === "opr" && submitted.some((s) => !s.verifiedAt)) return "site_manager";
  return "client";
}
