// Republication pré-remplie d'une annonce (2026-11-27, consigne « garantie de signature et de
// financement », 2.4) : quand une annonce échue reste sans prestataire après une annulation pour
// défaut, le client peut la republier sans tout ressaisir. Le tunnel de publication s'ouvre
// pré-rempli avec les conditions de l'annonce d'origine (/missions/new?republier=<id>) ; rien
// n'est créé tant que le client n'a pas relu et publié.
//
// Volontairement NON repris : les dates (début, expiration — celles d'origine sont passées), le
// responsable de chantier désigné (à re-désigner), et les pièces jointes (à redéposer).
import type { MissionDraft } from "@/lib/mission-draft";
import { clientJalonsOf } from "@/lib/client-payment-model";

export type RepublishSource = {
  titre: string;
  description: string;
  cahierDesCharges: string | null;
  categorieId: string | null;
  categorie: { libelle: string; secteur: string | null; allowsOprVerification: boolean } | null;
  metierId: string | null;
  metier: { libelle: string } | null;
  tags: string[];
  professionalType: string | null;
  requiredLevel: string | null;
  maxCandidatures: number | null;
  urgent: boolean;
  pays: string | null;
  ville: string | null;
  quartier: string | null;
  mode: string;
  delaiJours: number;
  materiel: string | null;
  budgetType: string | null;
  financingModeKey: string | null;
  // Modèle imposé et jalons du client (2026-12-18) — optionnels pour les sources plus anciennes.
  imposedFinancingModeKey?: string | null;
  clientJalons?: unknown;
  budget: number;
  budgetMin: number | null;
  budgetMax: number | null;
  timeRate: number | null;
  timeMaxQuantity: number | null;
  attendanceValidation: string | null;
  validationMode: string | null;
  maxRevisionRounds: number;
  dureePublicationJours: number | null;
  currency: string;
};

export type RepublishPrefill = Omit<MissionDraft, "savedAt" | "step" | "draftId"> & { sourceTitre: string };

/** Statuts d'annonce qui peuvent être republiées : échues. */
export const REPUBLISHABLE_STATUSES = ["annonce_close", "expiree_sans_attribution"] as const;

const str = (v: number | null | undefined) => (v === null || v === undefined ? "" : String(v));

/** Brouillon du tunnel de publication pré-rempli depuis une annonce. Règle pure. */
export function republishPrefill(m: RepublishSource): RepublishPrefill {
  return {
    sourceTitre: m.titre,
    titre: m.titre,
    description: m.description,
    cahierDesCharges: m.cahierDesCharges ?? "",
    categorieId: m.categorieId ?? "",
    categorieLabel: m.categorie?.libelle ?? "",
    metierId: m.metierId ?? "",
    metierLabel: m.metier?.libelle ?? "",
    competences: m.tags ?? [],
    secteur: m.categorie?.secteur ?? null,
    secteurLabel: "",
    allowsOprVerification: m.categorie?.allowsOprVerification ?? false,
    professionalType: m.professionalType ?? "",
    level: m.requiredLevel ?? "",
    maxCandidatures: str(m.maxCandidatures),
    urgent: m.urgent,
    pays: m.pays ?? "",
    ville: m.ville ?? "",
    quartier: m.quartier ?? "",
    mode: m.mode,
    dateDebut: "",
    delaiJours: str(m.delaiJours),
    materiel: m.materiel ?? "",
    budgetType: m.budgetType ?? "",
    financingModeKey: m.financingModeKey ?? "",
    // Mission au temps : le mode est dérivé, pas de modèle à choisir. Sinon, sans modèle imposé,
    // le prestataire proposait : c'est ce que l'annonce d'origine disait.
    paymentModel: m.budgetType === "RATE" ? "" : m.imposedFinancingModeKey ?? "PROVIDER",
    jalonsBy: clientJalonsOf(m)?.length ? "client" : "provider",
    clientJalons: clientJalonsOf(m) ?? [],
    amount: m.budgetType === "FIXED" ? str(m.budget) : "",
    budgetMin: str(m.budgetMin),
    budgetMax: str(m.budgetMax),
    timeRate: str(m.timeRate),
    timeMaxQuantity: str(m.timeMaxQuantity),
    attendanceValidation: m.attendanceValidation === "totale" || m.attendanceValidation === "partielle" ? m.attendanceValidation : "",
    validationMode: m.validationMode === "client" || m.validationMode === "opr" ? m.validationMode : "",
    siteManagerIdentifier: "",
    maxRevisionRounds: str(m.maxRevisionRounds),
    dateExpiration: "",
    dureePublicationJours: str(m.dureePublicationJours),
    currency: m.currency,
  };
}
