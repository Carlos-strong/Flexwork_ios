"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { allowedProfessionalTypes, isProfessionalTypeAllowed } from "@/lib/secteur";
import { isModeAllowedForProfessionalType, isOnSiteOnlyProfessionalType } from "@/lib/on-site-only";
import { ATTENDANCE_VALIDATION_LABEL, type AttendanceValidation, type RateUnit } from "@/lib/spot-time";
import { COUNTRIES } from "@/lib/countries";
import { citiesFor } from "@/lib/cities";
import { CURRENCIES, DEFAULT_CURRENCY } from "@/lib/currencies";
import { DEFAULT_PUBLICATION_DURATION, PUBLICATION_DURATIONS, isPublicationDuration } from "@/lib/mission-expiry";
import {
  MISSION_CAHIER_MAX,
  MISSION_DELAI_MAX,
  MISSION_DELAI_MIN,
  MISSION_DESCRIPTION_MAX,
  MISSION_DESCRIPTION_MIN,
  MISSION_DESCRIPTION_SAISIE_MIN,
  MISSION_MAX_CANDIDATURES_MAX,
  MISSION_TITRE_MAX,
  MISSION_TITRE_MIN,
  MISSION_TITRE_SAISIE_MIN,
} from "@/lib/mission-limits";
import { TaxonomyCascade, useCatalogLabels, type TaxonomySelection } from "@/components/mission/TaxonomyCascade";
import { loadMissionDraft, saveMissionDraft, clearMissionDraft, type MissionDraft } from "@/lib/mission-draft";
import type { RepublishPrefill } from "@/lib/mission-republish";
import { DraftAttachments } from "@/components/mission/DraftAttachments";
import { VALIDATION_MODE_LABEL, oprAllowedForMissionMode, type ValidationMode } from "@/lib/validation-mode";
import { uuid } from "@/lib/uuid";
import {
  ClientPaymentModelPicker,
  PROVIDER_PROPOSES,
  clientPaymentError,
  clientPaymentPayload,
  isClientModelKey,
  type ClientPaymentModelValue,
} from "@/components/financing/ClientPaymentModelPicker";
import { getFinancingMode } from "@/lib/financing-modes";
import { useLocale, useTranslations } from "next-intl";
import { intlLocale } from "@/i18n/config";

// Tunnel de création de mission en quatre étapes (M2 → M6), 2026-09-23.
//
// Remplace le formulaire d'une seule page. La maquette dont il est issu portait trois erreurs
// que le code contredit, et qui ne sont donc PAS reprises ici :
//
//  1. « Taux → F2/J1/J3/J4, Devis → QUOTE, Fixe → FIXED ». `QUOTE` et `FIXED` ne sont pas des
//     modes de financement mais des valeurs de `budgetType`, et F2 est de famille `fixe`,
//     J1/J3/J4 de famille `jalon` : la table désigne toutes les familles SAUF celle du temps.
//     La dérivation réelle est l'inverse et n'est totale que pour le taux — voir
//     `derivedTimeMode` plus bas.
//  2. « Taux hebdomadaire ». Ajouté depuis (2026-09-23) : `RateUnit` porte `week` et le
//     catalogue un mode S2W. La semaine est ISO — du lundi au dimanche, indépendamment de la
//     date de début du contrat — pour qu'un relevé soit identifiable sans connaître le
//     contrat (voir `weekPeriod`).
//  3. « Supervision → nom + téléphone ». `SpotTimeTerms.siteManagerId` est une clé étrangère
//     vers un compte utilisateur, portée par le CONTRAT et non par la mission. Deux champs
//     texte ne peuvent pas la renseigner : le bloc est absent tant que ce rôle n'est pas
//     branché.

type FinancingModeOption = {
  key: string;
  label: string;
  badge: string;
  definition: string;
  available: boolean;
  usesJalons: boolean;
  fundingGranularity: "per_jalon" | "upfront";
  family: string;
  rateUnit: RateUnit | null;
};

// Formulation du geste de paiement, du point de vue du CLIENT qui va payer. Dérivée des
// primitives, jamais écrite mode par mode : un mode ajouté au catalogue hérite de la bonne
// phrase, et aucun texte ne peut se désynchroniser du comportement réel.
// Renvoie la clé du catalogue (missionWizard.cadence.*), traduite par l'écran.
function paymentCadence(m: FinancingModeOption): "time" | "single" | "upfront" | "perMilestone" {
  if (m.family === "temps") return "time";
  if (!m.usesJalons) return "single";
  return m.fundingGranularity === "upfront" ? "upfront" : "perMilestone";
}

// Libellés : catalogue labels.professionalType.* (mêmes mots que PROFESSIONAL_TYPE_LABELS).
const PROFESSIONAL_TYPES = ["EXPERT_DIGITAL", "EXPERT_BTP", "ARTISAN", "MANOEUVRE"] as const;
type ProfessionalTypeKey = (typeof PROFESSIONAL_TYPES)[number];
const isProfessionalTypeKey = (v: string): v is ProfessionalTypeKey => (PROFESSIONAL_TYPES as readonly string[]).includes(v);

// Le niveau requis n'a de sens que pour une personne ciblée : ni pour une entreprise, ni pour
// un ciblage « Indifférent » (2026-10-06) — le champ est alors masqué et sa valeur effacée.
function levelApplies(professionalType: string): boolean {
  return professionalType !== "" && professionalType !== "EXPERT_BTP";
}

// Valeurs ENREGISTRÉES (en français, comme avant) ; seul l'affichage passe par labels.level.*.
const LEVELS = ["Débutant", "Junior", "Intermédiaire", "Senior", "Expert"] as const;
type LevelKey = (typeof LEVELS)[number];
const isLevelKey = (v: string): v is LevelKey => (LEVELS as readonly string[]).includes(v);

// Libellés : labels.missionMode.<valeur>.label / .hint
const MISSION_MODES = ["presentiel", "distance", "hybride"] as const;
type MissionModeKey = (typeof MISSION_MODES)[number];
const isMissionModeKey = (v: string): v is MissionModeKey => (MISSION_MODES as readonly string[]).includes(v);

const MATERIELS = ["client", "prestataire", "mixte"] as const;
type MaterielKey = (typeof MATERIELS)[number];
const isMaterielKey = (v: string): v is MaterielKey => (MATERIELS as readonly string[]).includes(v);

// Modèle de contrat (2026-09-28) — les trois modèles du parcours, dans l'ordre où le client se
// les représente. Aucun n'est présélectionné : chacun ouvre ses propres champs (montant, taux
// et plafond, fourchette de devis) ET son propre choix de financement, qui n'ont de sens
// qu'une fois le modèle connu.
// Libellés : labels.budgetType.<valeur>.label / .hint
const BUDGET_TYPES = ["FIXED", "RATE", "QUOTE"] as const;
type BudgetTypeKey = (typeof BUDGET_TYPES)[number];
const isBudgetTypeKey = (v: string): v is BudgetTypeKey => (BUDGET_TYPES as readonly string[]).includes(v);

type CurrencyKey = "XOF" | "NGN" | "EUR" | "USD";
const CURRENCY_KEYS: readonly string[] = ["XOF", "NGN", "EUR", "USD"];
const isCurrencyKey = (v: string): v is CurrencyKey => CURRENCY_KEYS.includes(v);
type CountryKey = "BJ" | "TG" | "SN" | "CI" | "BF" | "NE" | "NG";
const COUNTRY_KEYS: readonly string[] = ["BJ", "TG", "SN", "CI", "BF", "NE", "NG"];
const isCountryKey = (v: string): v is CountryKey => COUNTRY_KEYS.includes(v);
type SecteurKey = "digital" | "btp" | "services";
const isSecteurKey = (v: string | null | undefined): v is SecteurKey => v === "digital" || v === "btp" || v === "services";
// Modes au temps, seuls posés à la publication : libellé traduit (labels.financingMode.*),
// repli sur celui du catalogue (src/lib/financing-modes.ts) pour tout autre mode.
type TimeModeKey = "S2H" | "S2J" | "S2W" | "S2M";
const isTimeModeKey = (v: string): v is TimeModeKey => v === "S2H" || v === "S2J" || v === "S2W" || v === "S2M";

// Seules unités que le schéma connaît (`enum RateUnit`), et chacune a son mode au catalogue.
const RATE_UNITS: { value: RateUnit; modeKey: string }[] = [
  { value: "hour", modeKey: "S2H" },
  { value: "day", modeKey: "S2J" },
  { value: "week", modeKey: "S2W" },
  { value: "month", modeKey: "S2M" },
];

// `CURRENCIES` et `DEFAULT_CURRENCY` viennent de `@/lib/currencies` (2026-09-23) : la liste
// était recopiée à l'identique ici, dans le profil client et dans le profil prestataire. Une
// devise ajoutée au catalogue doit apparaître partout sans être retapée trois fois.

// Titres d'étape : missionWizard.steps.<clé>.
const STEPS = ["describe", "place", "pay", "recap"] as const;

// Motifs de refus de POST /api/missions traduits à l'écran (missionWizard.saveErrors.*).
// `invalid_payload` (400 du schéma) : dire CE QUI manque plutôt que « échec de
// l'enregistrement » — sans cette entrée, un refus explicite du serveur devenait générique.
const SAVE_ERRORS = [
  "kyc_not_verified",
  "self_invitation",
  "professional_type_incompatible",
  "budget_required_to_publish",
  "time_terms_required_to_publish",
  "budget_range_inverted",
  "domaine_required",
  "opr_not_allowed_for_remote_mission",
  "site_manager_user_not_found",
  "site_manager_not_a_site_manager",
  "site_manager_invalid_site_manager",
  "metier_not_found",
  "metier_categorie_mismatch",
  "invalid_payload",
] as const;
type SaveError = (typeof SAVE_ERRORS)[number];
const isSaveError = (v: unknown): v is SaveError => (SAVE_ERRORS as readonly unknown[]).includes(v);

const emptyState = {
  titre: "",
  description: "",
  cahierDesCharges: "",
  professionalType: "",
  level: "",
  maxCandidatures: "",
  urgent: false,
  pays: "BJ",
  ville: "",
  quartier: "",
  mode: "presentiel",
  dateDebut: "",
  delaiJours: "",
  materiel: "",
  // Vérification / validation (2026-10-01) — il décide qui constate le travail avant tout
  // paiement. Affiché pour toute mission (2026-12-16), « Moi-même » présélectionné.
  validationMode: "client" as "" | ValidationMode,
  siteManagerIdentifier: "",
  budgetType: "",
  // Modèle de paiement choisi par le client (2026-12-18) : imposé au prestataire, ou laissé à
  // sa proposition (PROVIDER). Rien de présélectionné : le choix engage le paiement.
  paymentModel: "",
  jalonsBy: "provider" as "client" | "provider",
  clientJalons: [] as { description: string; echeance?: string }[],
  amount: "",
  budgetMin: "",
  budgetMax: "",
  timeRate: "",
  timeMaxQuantity: "",
  rateUnit: "day" as RateUnit,
  // Mode de pointage (2026-10-01) — choisi explicitement par le client, pas de défaut affiché :
  // il décide si un relevé peut être validé en partie, ce qui touche directement au paiement.
  attendanceValidation: "" as "" | "totale" | "partielle",
  maxRevisionRounds: "3",
  dateExpiration: "",
  // Durée de publication (2026-11-10) : période de candidature à compter de la publication.
  dureePublicationJours: String(DEFAULT_PUBLICATION_DURATION),
  currency: DEFAULT_CURRENCY,
};

// Aperçu d'un texte long dans le récapitulatif : assez pour reconnaître ce qu'on a écrit,
// pas assez pour noyer la page.
const preview = (text: string, max = 120) =>
  text.trim().length > max ? `${text.trim().slice(0, max)}…` : text.trim();

export function MissionWizard({ prefill }: { prefill?: RepublishPrefill } = {}) {
  const t = useTranslations("missionWizard");
  const tl = useTranslations("labels");
  const tc = useTranslations("countries");
  const locale = useLocale();
  const xof = (n: number) => new Intl.NumberFormat(intlLocale(locale)).format(n);
  const modeLabel = (key: string, fallback?: string) => (isTimeModeKey(key) ? tl(`financingMode.${key}`) : fallback ?? key);
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [form, setForm] = useState(emptyState);
  const [taxonomy, setTaxonomy] = useState<TaxonomySelection>({ categorieId: "", categorieLabel: "", metierId: "", metierLabel: "", competences: [] });
  // Référentiel affiché dans la langue de l'interface ; la sélection, elle, garde le français.
  const catalog = useCatalogLabels(taxonomy.metierId || undefined);
  const [financingModes, setFinancingModes] = useState<FinancingModeOption[]>([]);
  // Seul un mode au TEMPS se pose à la publication, dérivé de l'unité de taux. Fixe ou par
  // jalons, c'est le devis du prestataire qui le propose (2026-10-01).
  const [financingModeKey, setFinancingModeKey] = useState("");
  const [kycVerified, setKycVerified] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [published, setPublished] = useState<{ id: string; status: string } | null>(null);
  const [restored, setRestored] = useState(false);
  const [attachmentCount, setAttachmentCount] = useState(0);
  // Identifiant de brouillon, stable pour toute la durée du tunnel : il rattache les pièces
  // jointes déposées à l'étape 1 à la mission créée à l'étape 4. Restauré avec le brouillon
  // pour qu'un retour après fermeture d'onglet retrouve ses fichiers.
  const [draftId] = useState(() => (prefill ? uuid() : loadMissionDraft()?.draftId || uuid()));
  const hydrated = useRef(false);
  // Mission lancée depuis le profil public d'un prestataire (2026-11-08) :
  // /missions/new?metierId=…&pour=<id>&nom=… — le métier du prestataire est pré-rempli et, à
  // la publication, ce prestataire est invité à candidater. Le serveur revérifie tout.
  const [invitation, setInvitation] = useState<{ providerId: string; name: string | null; metierId: string; metierLabel: string } | null>(null);

  const set = useCallback(<K extends keyof typeof emptyState>(key: K, value: (typeof emptyState)[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
  }, []);

  // Changer de catégorie peut changer de secteur : un professionnel ciblé que le nouveau
  // secteur n'admet pas (artisan ou manœuvre pour une mission Digital) est remis à
  // « Indifférent » au lieu de rester sélectionné en silence. Callback stable : la cascade est
  // mémoïsée et ne doit pas se re-rendre à chaque frappe (voir TaxonomyCascade).
  const handleTaxonomy = useCallback((next: TaxonomySelection) => {
    setTaxonomy(next);
    setForm((f) => (isProfessionalTypeAllowed(next.secteur, f.professionalType) ? f : { ...f, professionalType: "", level: "" }));
  }, []);

  // Secteur choisi dans la cascade (2026-10-06). Le type de professionnel se saisit désormais
  // ENTRE le secteur et la catégorie : il doit donc être filtré par le secteur dès son choix,
  // sans attendre la catégorie — qui, une fois choisie, fait foi (`taxonomy.secteur`).
  const [secteurChoice, setSecteurChoice] = useState<string | null>(null);
  const handleSecteur = useCallback((secteur: string | null) => {
    setSecteurChoice(secteur);
    setForm((f) => (isProfessionalTypeAllowed(secteur, f.professionalType) ? f : { ...f, professionalType: "", level: "" }));
  }, []);

  // ── Chargements ────────────────────────────────────────────────────────────────────────
  useEffect(() => {
    fetch("/api/kyc/status")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setKycVerified(d?.kycStatus === "verifie"))
      .catch(() => {});

    // Pays et ville viennent du compte : les redemander serait une saisie en double.
    fetch("/api/profile/client")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d?.user) return;
        setForm((f) => ({
          ...f,
          pays: f.pays === "BJ" && d.user.country ? d.user.country : f.pays,
          ville: f.ville || d.user.city || "",
          // Devise par défaut = celle du profil client, comme le veut le principe. Elle
          // reste modifiable ici : une mission peut se régler dans une autre devise que
          // celle habituelle du donneur d'ordre.
          currency: d.profile?.currency ?? f.currency,
        }));
      })
      .catch(() => {});

    fetch("/api/financing-modes")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d) return;
        setFinancingModes(d.modes);
      })
      .catch(() => {});
  }, []);


  // Republication (2026-11-27) : l'annonce d'origine pré-remplit le tunnel et remplace un
  // éventuel brouillon local — c'est l'intention du moment.
  const [republishedFrom] = useState<string | null>(prefill?.sourceTitre ?? null);
  // Compteur d'abandons (2026-11-27, étape 4) : bandeau à partir du 2e abandon, suspension au 5e.
  const [abandons, setAbandons] = useState<{ count: number; banner: boolean; prefundingRequired: boolean; suspendedUntil: string | null; fundingHours?: number } | null>(null);
  useEffect(() => {
    fetch("/api/users/me/abandons")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setAbandons(d))
      .catch(() => {});
  }, []);
  useEffect(() => {
    const draft: MissionDraft | null = prefill
      ? { ...prefill, step: 0, draftId, savedAt: new Date().toISOString() }
      : loadMissionDraft();
    hydrated.current = true;
    if (!draft) return;
    setForm((f) => ({
      ...f,
      titre: draft.titre,
      description: draft.description,
      cahierDesCharges: draft.cahierDesCharges,
      professionalType: draft.professionalType,
      level: draft.level,
      maxCandidatures: draft.maxCandidatures,
      urgent: draft.urgent,
      pays: draft.pays || f.pays,
      ville: draft.ville || f.ville,
      quartier: draft.quartier,
      mode: isOnSiteOnlyProfessionalType(draft.professionalType) ? "presentiel" : draft.mode || f.mode,
      dateDebut: draft.dateDebut,
      delaiJours: draft.delaiJours,
      materiel: draft.materiel,
      validationMode: draft.validationMode || "client",
      siteManagerIdentifier: draft.siteManagerIdentifier ?? "",
      budgetType: draft.budgetType || f.budgetType,
      paymentModel: draft.paymentModel ?? "",
      jalonsBy: draft.jalonsBy === "client" ? "client" : "provider",
      clientJalons: Array.isArray(draft.clientJalons) ? draft.clientJalons : [],
      amount: draft.amount,
      budgetMin: draft.budgetMin,
      budgetMax: draft.budgetMax,
      timeRate: draft.timeRate,
      timeMaxQuantity: draft.timeMaxQuantity,
      attendanceValidation: draft.attendanceValidation ?? "",
      maxRevisionRounds: draft.maxRevisionRounds || "3",
      dateExpiration: draft.dateExpiration,
      dureePublicationJours: draft.dureePublicationJours || f.dureePublicationJours,
      currency: draft.currency || f.currency,
    }));
    setTaxonomy({
      categorieId: draft.categorieId,
      categorieLabel: draft.categorieLabel ?? "",
      metierId: draft.metierId,
      metierLabel: draft.metierLabel ?? "",
      competences: draft.competences ?? [],
      secteurLabel: draft.secteurLabel ?? "",
      secteur: draft.secteur ?? null,
      allowsOprVerification: draft.allowsOprVerification ?? false,
    });
    setStep(Math.min(Math.max(draft.step ?? 0, 0), STEPS.length - 1));
    if (!prefill) setRestored(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- restauration unique, au montage
  }, []);

  // Mission lancée depuis le profil d'un prestataire : le métier de l'URL l'emporte sur celui
  // d'un éventuel brouillon (c'est l'intention du moment). Déclaré APRÈS la restauration du
  // brouillon : les effets s'exécutent dans l'ordre, ce pré-remplissage passe donc en dernier.
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const metierId = sp.get("metierId");
    const providerId = sp.get("pour");
    if (!metierId) return;
    let alive = true;
    fetch("/api/taxonomy")
      .then((r) => (r.ok ? r.json() : null))
      .then((t: { categories?: { id: string; libelle: string; secteur: string | null; allowsOprVerification?: boolean; metiers: { id: string; libelle: string }[] }[] } | null) => {
        if (!alive || !t?.categories) return;
        for (const c of t.categories) {
          const m = c.metiers.find((x) => x.id === metierId);
          if (!m) continue;
          handleTaxonomy({
            categorieId: c.id,
            categorieLabel: c.libelle,
            metierId: m.id,
            metierLabel: m.libelle,
            competences: [],
            secteur: c.secteur,
            secteurLabel: "",
            allowsOprVerification: c.allowsOprVerification ?? false,
          });
          if (providerId && /^[A-Za-z0-9_-]{1,64}$/.test(providerId)) {
            setInvitation({ providerId, name: sp.get("nom")?.slice(0, 80) || null, metierId: m.id, metierLabel: m.libelle });
          }
          return;
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [handleTaxonomy]);

  // Sauvegarde continue, DIFFÉRÉE de 600 ms. `localStorage.setItem` est synchrone et
  // sérialise tout l'état : l'écrire à chaque frappe bloquait le fil principal une trentaine
  // de fois pendant la seule saisie d'un titre. Le délai se réarme à chaque modification, si
  // bien qu'une rafale de frappes ne produit qu'une écriture, à la pause.
  //
  // `hydrated` empêche par ailleurs d'écraser le brouillon avec l'état vide du premier rendu,
  // avant que la restauration ait eu lieu.
  useEffect(() => {
    if (!hydrated.current || published) return;
    const timer = setTimeout(() => {
      saveMissionDraft({
        step,
        draftId,
        ...form,
        categorieId: taxonomy.categorieId,
        categorieLabel: taxonomy.categorieLabel,
        metierId: taxonomy.metierId,
        metierLabel: taxonomy.metierLabel,
        competences: taxonomy.competences,
        secteurLabel: taxonomy.secteurLabel,
        secteur: taxonomy.secteur,
        allowsOprVerification: taxonomy.allowsOprVerification,
        financingModeKey,
      });
    }, 600);
    return () => clearTimeout(timer);
  }, [step, form, taxonomy, financingModeKey, published, draftId]);

  // ── Dérivations ────────────────────────────────────────────────────────────────────────
  const selectedMode = useMemo(
    () => financingModes.find((m) => m.key === financingModeKey) ?? null,
    [financingModes, financingModeKey],
  );
  const isTimeMode = form.budgetType === "RATE";
  const isQuote = form.budgetType === "QUOTE";
  const paymentValue: ClientPaymentModelValue = useMemo(
    () => ({ model: form.paymentModel, jalonsBy: form.jalonsBy, jalons: form.clientJalons }),
    [form.paymentModel, form.jalonsBy, form.clientJalons],
  );
  const setPaymentValue = useCallback((v: ClientPaymentModelValue) => {
    setForm((f) => ({ ...f, paymentModel: v.model, jalonsBy: v.jalonsBy, clientJalons: v.jalons }));
  }, []);
  const unitLabel = { one: tl(`rateUnit.${form.rateUnit}.one`), many: tl(`rateUnit.${form.rateUnit}.many`) };
  const timeCeiling =
    Number(form.timeRate) > 0 && Number(form.timeMaxQuantity) > 0
      ? Math.round(Number(form.timeRate) * Number(form.timeMaxQuantity))
      : null;

  // Dérivation EXACTE et totale, la seule que le catalogue autorise : l'unité de taux
  // choisie désigne un et un seul mode de la famille `temps`.
  const derivedTimeMode = useMemo(
    () => RATE_UNITS.find((u) => u.value === form.rateUnit)?.modeKey ?? "S2J",
    [form.rateUnit],
  );

  // Hors taux, aucun mode n'est choisi ici : un montant fixe ou un devis peut être payé d'un
  // bloc (F2) ou par jalons (J1, J3, J4, S1), et c'est le prestataire qui le propose dans son
  // devis — le client l'accepte avec le prix (2026-10-01).
  useEffect(() => {
    setFinancingModeKey(isTimeMode ? derivedTimeMode : "");
  }, [isTimeMode, derivedTimeMode]);

  const villes = useMemo(() => citiesFor(form.pays), [form.pays]);
  // Vérification « OPR » proposée pour toute mission sur site ou hybride (2026-12-16 — elle
  // dépendait d'un réglage de catégorie jamais activé, le choix n'apparaissait donc nulle part).
  // Passer en « À distance » ramène un choix OPR devenu sans objet à « Moi-même ».
  const oprAutorise = oprAllowedForMissionMode(form.mode);
  useEffect(() => {
    if (!oprAutorise && form.validationMode === "opr") set("validationMode", "client");
  }, [oprAutorise, form.validationMode, set]);
  const needsPlace = form.mode !== "distance";

  // ── Validation par étape ───────────────────────────────────────────────────────────────
  // Bloquer au passage d'étape plutôt qu'à la soumission : découvrir à l'étape 4 qu'il
  // manque un titre imposerait de remonter tout le tunnel.
  const stepErrors = useMemo(() => {
    const e: string[] = [];
    if (step === 0) {
      // Mêmes bornes que la route, lues depuis la même source : l'écran et le serveur ne
      // peuvent plus diverger sur ce qu'est une mission publiable.
      if (form.titre.trim().length < MISSION_TITRE_MIN) e.push(t("stepErrors.titleMin", { min: MISSION_TITRE_MIN }));
      if (form.description.trim().length < MISSION_DESCRIPTION_MIN) e.push(t("stepErrors.descriptionMin", { min: MISSION_DESCRIPTION_MIN }));
      if (!taxonomy.categorieId || !taxonomy.metierId) e.push(t("stepErrors.domain"));
      // Obligatoires au même titre que la catégorie et le métier : ce sont elles qui
      // alimentent `tags`, que `Profile.tags` compare par `hasSome` — une mission sans
      // compétence perd le rapprochement le plus fin.
      if (taxonomy.metierId && taxonomy.competences.length === 0) {
        e.push(t("stepErrors.competence"));
      }
      // Cas d'un brouillon repris après un reclassement de la catégorie : le choix enregistré
      // peut ne plus être admis par son secteur.
      if (!isProfessionalTypeAllowed(taxonomy.secteur, form.professionalType)) {
        e.push(t("stepErrors.professionalType"));
      }
      // Saisie libre (entier naturel) : vide = 1 prestataire ; sinon mêmes bornes que la route.
      if (form.maxCandidatures) {
        const n = Number(form.maxCandidatures);
        if (!Number.isInteger(n) || n < 1 || n > MISSION_MAX_CANDIDATURES_MAX) {
          e.push(t("stepErrors.maxCandidatures", { max: MISSION_MAX_CANDIDATURES_MAX }));
        }
      }
      if (!isPublicationDuration(Number(form.dureePublicationJours))) {
        e.push(t("stepErrors.duration"));
      }
    }
    if (step === 1) {
      if (!isModeAllowedForProfessionalType(form.professionalType, form.mode)) e.push(t("stepErrors.onSiteOnly"));
      if (needsPlace && !form.ville.trim()) e.push(t("stepErrors.city"));
      // Exigé uniquement quand le lieu a un sens : une mission à distance n'a pas de
      // quartier, et le réclamer bloquerait sa publication.
      if (needsPlace && !form.quartier.trim()) e.push(t("stepErrors.district"));
      if (!form.delaiJours || Number(form.delaiJours) < MISSION_DELAI_MIN) e.push(t("stepErrors.delay"));
      else if (Number(form.delaiJours) > MISSION_DELAI_MAX) e.push(t("stepErrors.delayMax", { max: MISSION_DELAI_MAX }));
    }
    if (step === 2) {
      if (!form.budgetType) e.push(t("stepErrors.budgetType"));
      if (isTimeMode && !timeCeiling) e.push(t("stepErrors.timeTerms", { unit: unitLabel.one }));
      if (isTimeMode && !form.attendanceValidation) e.push(t("stepErrors.attendance"));
      if (!isTimeMode && form.budgetType === "FIXED" && !form.amount) e.push(t("stepErrors.amount"));
      if (isQuote && form.budgetMin && form.budgetMax && Number(form.budgetMin) > Number(form.budgetMax)) {
        e.push(t("stepErrors.budgetInverted"));
      }
      if (isTimeMode && !financingModeKey) e.push(t("stepErrors.financing"));
      if (form.budgetType && !isTimeMode) {
        const payErr = clientPaymentError(paymentValue, isQuote);
        if (payErr) e.push(t(`stepErrors.${payErr}`));
      }
      if (!form.validationMode) e.push(t("stepErrors.validation"));
    }
    return e;
  }, [step, form, taxonomy, needsPlace, isTimeMode, isQuote, timeCeiling, unitLabel.one, financingModeKey, paymentValue, t]);

  const canContinue = stepErrors.length === 0;

  // ── Le brouillon a sa PROPRE barre, plus basse ────────────────────────────────────
  //
  // Le bouton n'était désactivé que si le titre était vide : il restait donc cliquable dans
  // un état où l'enregistrement ÉCHOUAIT à coup sûr, puisque `missionSchema` exige une
  // description (≥ 10) et un métier (ou un domaine). L'utilisateur recevait « Échec de
  // l'enregistrement de la mission » pendant que l'écran lui listait les manques de la
  // PUBLICATION (50 caractères, catégorie ET métier) — deux barres différentes, et c'est la
  // plus stricte qui était montrée. Constaté en parcours réel (2026-09-23).
  //
  // On active donc sur ce que le SCHÉMA accepte réellement, jamais sur `canContinue` : un
  // brouillon est inachevé par nature, et le refuser serait le seul moyen de perdre le travail
  // que le client venait de commencer.
  const canSaveDraft =
    form.titre.trim().length >= MISSION_TITRE_SAISIE_MIN &&
    form.description.trim().length >= MISSION_DESCRIPTION_SAISIE_MIN &&
    Boolean(taxonomy.metierId);

  // ── Soumission ─────────────────────────────────────────────────────────────────────────
  async function submit(publish: boolean) {
    setError(null);
    setSubmitting(true);

    const res = await fetch("/api/missions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        titre: form.titre,
        description: form.description,
        cahierDesCharges: form.cahierDesCharges || undefined,
        draftId,
        categorieId: taxonomy.categorieId || undefined,
        metierId: taxonomy.metierId || undefined,
        // Invitation retenue seulement si le métier choisi est resté celui du prestataire.
        invitedProviderId:
          invitation && taxonomy.metierId === invitation.metierId ? invitation.providerId : undefined,
        tags: taxonomy.competences,
        professionalType: form.professionalType || undefined,
        level: (levelApplies(form.professionalType) && form.level) || undefined,
        maxCandidatures: form.maxCandidatures ? Number(form.maxCandidatures) : null,
        urgent: form.urgent,
        mode: form.mode,
        pays: needsPlace ? form.pays : undefined,
        ville: needsPlace ? form.ville || undefined : undefined,
        quartier: needsPlace ? form.quartier || undefined : undefined,
        dateDebut: form.dateDebut ? new Date(form.dateDebut).toISOString() : undefined,
        delaiJours: Math.max(1, Number(form.delaiJours) || 1),
        materiel: form.materiel || undefined,
        // Mission à distance : pas de responsable chantier, la mission est en « Moi-même ».
        validationMode: oprAutorise ? form.validationMode || "client" : "client",
        siteManagerIdentifier:
          oprAutorise && form.validationMode === "opr" && form.siteManagerIdentifier.trim()
            ? form.siteManagerIdentifier.trim()
            : undefined,
        budgetType: form.budgetType,
        financingModeKey: isTimeMode && financingModeKey ? financingModeKey : undefined,
        // Modèle imposé et jalons du client — sans objet au temps (mode dérivé du taux).
        ...(isTimeMode ? {} : clientPaymentPayload(paymentValue, isQuote)),
        // Seuls les champs du modèle CHOISI partent (2026-09-28). Les champs des autres modèles
        // sont masqués mais gardent leur saisie — utile si le client revient en arrière, faux
        // si on les envoyait : un montant tapé en « Prix fixe » partait avec une mission
        // passée ensuite en « Devis ».
        budget: form.budgetType === "FIXED" && form.amount ? Number(form.amount) : undefined,
        budgetMin: isQuote && form.budgetMin ? Number(form.budgetMin) : undefined,
        budgetMax: isQuote && form.budgetMax ? Number(form.budgetMax) : undefined,
        timeRate: isTimeMode && Number(form.timeRate) > 0 ? Math.round(Number(form.timeRate)) : undefined,
        timeMaxQuantity: isTimeMode && Number(form.timeMaxQuantity) > 0 ? Number(form.timeMaxQuantity) : undefined,
        attendanceValidation: isTimeMode && form.attendanceValidation ? form.attendanceValidation : undefined,
        maxRevisionRounds: isQuote ? Number(form.maxRevisionRounds || 3) : undefined,
        // La date limite de candidature est calculée par le serveur À LA PUBLICATION.
        dureePublicationJours: Number(form.dureePublicationJours) || DEFAULT_PUBLICATION_DURATION,
        // La devise était choisie à l'écran, pré-remplie depuis le profil, affichée au
        // récapitulatif… et jamais envoyée : la route retombait donc sur « XOF ». Un client
        // réglant en NGN voyait le récapitulatif annoncer NGN et la mission partir en XOF.
        currency: form.currency,
        status: publish ? "publiee" : "brouillon",
      }),
    });

    if (!res.ok) {
      setSubmitting(false);
      const data = await res.json().catch(() => ({}));
      const code: unknown = data.error;
      setError(
        data.error === "financing_mode_unavailable" || data.error === "publication_suspended"
          ? (data.reason ?? t("saveErrors.financingUnavailable"))
          : isSaveError(code)
            ? t(`saveErrors.${code}`)
            : t("saveErrors.failed"),
      );
      return;
    }

    const mission = await res.json();
    clearMissionDraft();
    // Publication (2026-10-06) :
    //  - publiée → page des missions publiées, avec la confirmation ;
    //  - publication retenue par les contrôles d'identité (KYC rejeté, plafond de missions non
    //    vérifiées) → la route a ENREGISTRÉ la mission en brouillon marqué « publication
    //    demandée » : retour au tableau de bord, qui explique le blocage et proposera
    //    « Publier maintenant » une fois débloquée.
    // Le bouton reste désactivé pendant la navigation (pas de double envoi).
    if (publish && mission.status === "publiee") {
      router.push(`/client/missions?publiee=${encodeURIComponent(mission.id)}`);
      return;
    }
    if (publish && mission.publicationPending === "kyc") {
      router.push("/client/dashboard?publication=kyc");
      return;
    }
    setSubmitting(false);
    setPublished({ id: mission.id, status: mission.status });
  }

  // ── Styles partagés ────────────────────────────────────────────────────────────────────
  const inputClass =
    "w-full h-10 px-3 rounded-xl border border-zinc-200 text-[14px] focus:outline-none focus:ring-2 focus:ring-[#4C1D95]/20 focus:border-[#4C1D95] transition";
  const areaClass =
    "w-full px-3 py-2.5 rounded-xl border border-zinc-200 text-[14px] resize-y focus:outline-none focus:ring-2 focus:ring-[#4C1D95]/20 focus:border-[#4C1D95] transition";
  const labelClass = "block text-[14px] font-semibold text-zinc-700 mb-1.5";
  // Type de professionnel, intercalé dans la cascade juste après le secteur. Mémoïsé : la
  // cascade l'est aussi, et un nœud recréé à chaque frappe dans le titre la ferait se re-rendre.
  const effectiveSecteur = taxonomy.secteur ?? secteurChoice;
  const professionalTypeField = useMemo(
    () => (
      <div>
        <label htmlFor="professionalType" className={labelClass}>{t("describe.professionalType")}</label>
        <select
          id="professionalType"
          value={form.professionalType}
          // Passer à « Entreprise » ou « Indifférent » masque le niveau requis : on l'efface
          // pour qu'une valeur invisible ne parte pas avec la mission.
          onChange={(e) => {
            const value = e.target.value;
            // Artisan / manœuvre : présentiel uniquement (2026-12-20, src/lib/on-site-only.ts).
            setForm((f) => ({
              ...f,
              professionalType: value,
              level: levelApplies(value) ? f.level : "",
              mode: isOnSiteOnlyProfessionalType(value) ? "presentiel" : f.mode,
            }));
          }}
          className={inputClass}
        >
          <option value="">{t("describe.indifferent")}</option>
          {PROFESSIONAL_TYPES.filter((p) => allowedProfessionalTypes(effectiveSecteur).includes(p)).map((p) => (
            <option key={p} value={p}>{tl(`professionalType.${p}`)}</option>
          ))}
        </select>
        {/* Préférence, pas barrière (A16) : la filière dit QUI exerce, le secteur QUEL
            travail — les deux ne se déduisent pas l'un de l'autre. */}
        <p className="text-[12px] text-zinc-400 mt-1">
          {effectiveSecteur === "digital"
            ? t("describe.professionalTypeHintDigital")
            : t("describe.professionalTypeHint")}
        </p>
      </div>
    ),
    [form.professionalType, effectiveSecteur, inputClass, labelClass, t, tl],
  );

  const card = "bg-white rounded-2xl border border-zinc-200 shadow-sm p-6";
  const btnPrimary =
    "h-10 px-6 rounded-full bg-[#4C1D95] text-white text-[14px] font-semibold hover:bg-[#3B1578] disabled:opacity-50 disabled:cursor-not-allowed transition";
  const btnSecondary =
    "h-10 px-5 rounded-full border border-zinc-200 text-[14px] font-medium hover:bg-zinc-100 disabled:opacity-50 transition";

  // ── M6 — Confirmation ──────────────────────────────────────────────────────────────────
  if (published) {
    const isPublished = published.status === "publiee";
    return (
      <div className="min-h-screen bg-zinc-50 py-16 px-4">
        <div className="mx-auto max-w-[560px] text-center">
          <div className="text-5xl mb-4">{isPublished ? "✅" : "📝"}</div>
          <h1 className="text-[24px] font-bold text-[#191224]">
            {isPublished ? t("done.publishedTitle") : t("done.draftTitle")}
          </h1>
          <p className="text-[14px] text-zinc-500 mt-2">
            {isPublished
              ? t("done.publishedBody")
              : t("done.draftBody")}
          </p>
          {isPublished && (
            <p className="text-[14px] text-zinc-700 font-medium mt-1">
              {t("done.openFor", {
                days: form.dureePublicationJours,
                places: t("done.places", { count: Number(form.maxCandidatures) || 1 }),
              })}
            </p>
          )}

          {isPublished && (
            <div className={`${card} mt-8 text-left`}>
              <h2 className="text-[14px] font-bold text-zinc-900 mb-3">{t("done.nextTitle")}</h2>
              <ul className="space-y-2 text-[14px] text-zinc-600">
                <li>• {t("done.next1")}</li>
                <li>• {t("done.next2")}</li>
                <li>• {t("done.next3")}</li>
              </ul>
            </div>
          )}

          <div className="flex flex-wrap gap-3 justify-center mt-8">
            {/* Destination : la page de la MISSION, et non `/contract`.
                Une mission vient d'être créée — aucun prestataire n'a été choisi, donc aucun
                contrat n'existe, et `/missions/[id]/contract` n'a rien à afficher. C'est aussi
                la convention du reste de l'app : la liste « Mes Missions » (MesMissions.tsx)
                pointe vers `/missions/[id]`, page qui décide elle-même quoi montrer selon le
                statut et le rôle. La page contrat reste réservée aux écrans où un contrat
                existe réellement (onglet « Contrats signés », DevisContratsSection.tsx). */}
            <Link href={`/missions/${published.id}`} className={btnPrimary + " inline-flex items-center"} style={{ textDecoration: "none" }}>
              {t("done.viewMission")}
            </Link>
            <Link href="/client/dashboard" className={btnSecondary + " inline-flex items-center"} style={{ textDecoration: "none" }}>
              {t("done.backDashboard")}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-zinc-50 py-10 px-4">
      <div className="mx-auto fluid-form [--fw:760px] space-y-5">
        {/* Progression */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <button
              type="button"
              onClick={() => (step === 0 ? router.push("/client/dashboard") : setStep(step - 1))}
              className="min-h-6 text-[14px] text-zinc-500 hover:text-zinc-800"
            >
              ← {step === 0 ? t("dashboard") : t(`steps.${STEPS[step - 1]}`)}
            </button>
            <span className="text-[13px] font-semibold text-zinc-500">
              {t("stepOf", { n: step + 1, total: STEPS.length })}
            </span>
          </div>
          <div className="h-2 rounded-full bg-zinc-200 overflow-hidden">
            <div
              className="h-full rounded-full bg-[#4C1D95] transition-all"
              style={{ width: `${((step + 1) / STEPS.length) * 100}%` }}
            />
          </div>
          <h1 className="text-[22px] font-bold text-[#191224] mt-4">{t(`steps.${STEPS[step]}`)}</h1>
        </div>

        {abandons?.banner && (
          <div
            role="status"
            className={`px-4 py-3 rounded-xl border text-[14px] leading-relaxed ${
              abandons.suspendedUntil ? "bg-[#FEECEB] border-[#FECACA] text-[#991B1B]" : "bg-[#FFFBEB] border-[#FDE68A] text-[#78350F]"
            }`}
          >
            {abandons.suspendedUntil ? (
              t.rich("abandons.suspended", {
                date: new Date(abandons.suspendedUntil).toLocaleDateString(intlLocale(locale), { day: "numeric", month: "long" }),
                b: (c) => <strong>{c}</strong>,
              })
            ) : abandons.prefundingRequired ? (
              t.rich("abandons.prefunding", { hours: abandons.fundingHours ?? 2, b: (c) => <strong>{c}</strong> })
            ) : (
              t.rich("abandons.failed", { b: (c) => <strong>{c}</strong> })
            )}
          </div>
        )}
        {republishedFrom && step === 0 && (
          <div className="px-4 py-3 rounded-xl bg-[#F0EAFF] border border-[#4C1D95]/20 text-[14px] text-zinc-700">
            {t("republish", { title: republishedFrom })}
          </div>
        )}
        {restored && step === 0 && (
          <div className="px-4 py-3 rounded-xl bg-[#F0EAFF] border border-[#4C1D95]/20 text-[14px] text-zinc-700 flex items-center justify-between gap-3">
            <span>{t("restored")}</span>
            <button
              type="button"
              onClick={() => {
                clearMissionDraft();
                setForm(emptyState);
                setTaxonomy({ categorieId: "", categorieLabel: "", metierId: "", metierLabel: "", competences: [] });
                setRestored(false);
                setStep(0);
              }}
              className="text-[13px] font-semibold text-[#4C1D95] hover:underline shrink-0"
            >
              {t("restart")}
            </button>
          </div>
        )}

        {invitation && step === 0 && (
          <div role="status" className="px-4 py-3 rounded-xl bg-[#F0EAFF] border border-[#4C1D95]/20 text-[14px] text-zinc-700">
            {taxonomy.metierId === invitation.metierId
              ? invitation.name
                ? t.rich("invitation.named", { trade: catalog.metier(invitation.metierId, invitation.metierLabel), name: invitation.name, b: (c) => <strong>{c}</strong> })
                : t.rich("invitation.anonymous", { trade: catalog.metier(invitation.metierId, invitation.metierLabel), b: (c) => <strong>{c}</strong> })
              : invitation.name
                ? t("invitation.changedNamed", { name: invitation.name })
                : t("invitation.changed")}
          </div>
        )}

        {kycVerified === false && (
          <div className="px-4 py-3 rounded-xl bg-amber-50 border border-amber-200 text-[14px] text-amber-900">
            {t("kycNotice")}
          </div>
        )}

        {error && (
          <div role="alert" className="px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-[14px] text-red-700 font-medium">
            {error}
          </div>
        )}

        {/* ── M2 — Décrire et catégoriser ──────────────────────────────────────────── */}
        {step === 0 && (
          // Ordre de saisie (2026-10-06) : Secteur → Type de professionnel → Catégorie → Métier
          // → Compétences → Niveau requis → Titre → Description → Cahier des charges → Plans
          // et documents → Candidatures souhaitées → Urgence. On cible d'abord QUI et QUOI,
          // puis on décrit le besoin.
          <div className={`${card} space-y-5`}>
            <TaxonomyCascade
              value={taxonomy}
              onChange={handleTaxonomy}
              onSecteurChange={handleSecteur}
              inputClass={inputClass}
              labelClass={labelClass}
              afterSecteur={professionalTypeField}
            />

            {/* Niveau requis : sans objet pour une entreprise ou un ciblage « Indifférent ». */}
            {levelApplies(form.professionalType) && (
              <div className="md:w-1/2 md:pr-2">
                <label htmlFor="level" className={labelClass}>{t("describe.level")}</label>
                <select id="level" value={form.level} onChange={(e) => set("level", e.target.value)} className={inputClass}>
                  <option value="">{t("describe.indifferent")}</option>
                  {LEVELS.map((l) => <option key={l} value={l}>{tl(`level.${l}`)}</option>)}
                </select>
              </div>
            )}

            <div>
              <label htmlFor="titre" className={labelClass}>
                {t("describe.title")} <span className="text-[#B42318]">*</span>
              </label>
              <input
                id="titre"
                value={form.titre}
                onChange={(e) => set("titre", e.target.value)}
                maxLength={MISSION_TITRE_MAX}
                placeholder={t("describe.titlePlaceholder")}
                className={inputClass}
              />
            </div>

            <div>
              <label htmlFor="description" className={labelClass}>
                {t("describe.description")} <span className="text-[#B42318]">*</span>
              </label>
              <textarea
                id="description"
                value={form.description}
                onChange={(e) => set("description", e.target.value)}
                rows={5}
                maxLength={MISSION_DESCRIPTION_MAX}
                placeholder={t("describe.descriptionPlaceholder", { min: MISSION_DESCRIPTION_MIN })}
                className={areaClass}
              />
              <p className="text-[12px] text-zinc-400 mt-1">{form.description.trim().length} / {MISSION_DESCRIPTION_MAX}</p>
            </div>

            <div>
              <label htmlFor="cahierDesCharges" className={labelClass}>
                {t("describe.spec")}
              </label>
              <textarea
                id="cahierDesCharges"
                value={form.cahierDesCharges}
                onChange={(e) => set("cahierDesCharges", e.target.value)}
                rows={4}
                maxLength={MISSION_CAHIER_MAX}
                placeholder={t("describe.specPlaceholder")}
                className={areaClass}
              />
              {/* Honnêteté sur ce que la plateforme sait faire : l'endpoint de pièces jointes
                  existant exige une mission déjà acceptée (règle anti-travail-test gratuit
                  US-1302), il ne peut pas recevoir un cahier des charges avant création. */}
              <p className="text-[12px] text-zinc-400 mt-1">{t("describe.optional")}</p>
            </div>

            <DraftAttachments draftId={draftId} labelClass={labelClass} onCountChange={setAttachmentCount} />

            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <label htmlFor="maxCandidatures" className={labelClass}>{t("describe.maxCandidatures")}</label>
                <input
                  id="maxCandidatures"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  value={form.maxCandidatures}
                  // Entier naturel saisi à la main : tout ce qui n'est pas un chiffre est ignoré.
                  onChange={(e) => set("maxCandidatures", e.target.value.replace(/\D/g, "").replace(/^0+/, "").slice(0, 3))}
                  placeholder="1"
                  className={inputClass}
                />
                {/* Nombre de prestataires que le client RETIENDRA (2026-11-10), chacun avec son
                    propre contrat. Ne limite plus les candidatures reçues. */}
                <p className="text-[12px] text-zinc-400 mt-1">
                  {t("describe.maxCandidaturesHint", { max: MISSION_MAX_CANDIDATURES_MAX })}
                </p>
              </div>
              <div>
                <label htmlFor="dureePublicationJours" className={labelClass}>
                  {t("describe.duration")} <span className="text-[#B42318]">*</span>
                </label>
                <select
                  id="dureePublicationJours"
                  value={form.dureePublicationJours}
                  onChange={(e) => set("dureePublicationJours", e.target.value)}
                  className={inputClass}
                >
                  {PUBLICATION_DURATIONS.map((d) => (
                    <option key={d} value={String(d)}>
                      {t("describe.durationOption", { days: d })}
                    </option>
                  ))}
                </select>
                <p className="text-[12px] text-zinc-400 mt-1">
                  {t("describe.durationHint")}
                </p>
              </div>
              <div>
                <span id="mw-urgence" className={labelClass}>{t("describe.urgency")}</span>
                <div role="group" aria-labelledby="mw-urgence" className="flex gap-2">
                  {[
                    { value: false, label: t("describe.normal") },
                    { value: true, label: t("describe.urgent") },
                  ].map((o) => (
                    <button
                      key={String(o.value)}
                      type="button"
                      onClick={() => set("urgent", o.value)}
                      aria-pressed={form.urgent === o.value}
                      className={`h-10 px-5 rounded-full text-[14px] font-medium border transition ${
                        form.urgent === o.value
                          ? "bg-[#6D28D9] border-[#6D28D9] text-white"
                          : "bg-white border-zinc-200 text-zinc-600 hover:bg-zinc-50"
                      }`}
                    >
                      {o.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ── M3 — Lieu, type et dates ─────────────────────────────────────────────── */}
        {step === 1 && (
          <div className={`${card} space-y-5`}>
            <div>
              <span id="mw-mode" className={labelClass}>{t("place.missionType")} <span className="text-[#B42318]">*</span></span>
              <div role="group" aria-labelledby="mw-mode" className="grid sm:grid-cols-3 gap-3">
                {MISSION_MODES.map((m) => {
                  const blocked = !isModeAllowedForProfessionalType(form.professionalType, m);
                  return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => set("mode", m)}
                    disabled={blocked}
                    aria-pressed={form.mode === m}
                    className={`p-3 rounded-xl border text-left transition ${
                      form.mode === m ? "border-[#4C1D95] bg-[#4C1D95]/[0.04]" : "border-zinc-200 hover:border-zinc-300"
                    } ${blocked ? "opacity-40 cursor-not-allowed hover:border-zinc-200" : ""}`}
                  >
                    <span className="block text-[14px] font-semibold text-zinc-800">{tl(`missionMode.${m}.label`)}</span>
                    <span className="block text-[12px] text-zinc-400 mt-0.5">{tl(`missionMode.${m}.hint`)}</span>
                  </button>
                  );
                })}
              </div>
              <p className="text-[12px] text-zinc-400 mt-1">
                {isOnSiteOnlyProfessionalType(form.professionalType) ? t("place.onSiteOnly") : t("place.missionTypeHint")}
              </p>
            </div>

            {/* Le lieu disparaît pour une mission à distance : réclamer un quartier n'aurait
                pas de sens et bloquerait la publication. */}
            {needsPlace && (
              <div className="grid md:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="pays" className={labelClass}>{t("place.country")}</label>
                  <select
                    id="pays"
                    value={form.pays}
                    onChange={(e) => {
                      set("pays", e.target.value);
                      // Changer de pays invalide la ville : « Cotonou, Sénégal » n'existe pas.
                      set("ville", "");
                    }}
                    className={inputClass}
                  >
                    {COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.flag} {isCountryKey(c.code) ? tc(c.code) : c.name}</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor="ville" className={labelClass}>{t("place.city")} <span className="text-[#B42318]">*</span></label>
                  {/* Liste + saisie libre : le référentiel couvre les villes principales, pas
                      toutes. Une mission à Ouidah doit rester publiable. */}
                  <input
                    id="ville"
                    list="villes"
                    value={form.ville}
                    onChange={(e) => set("ville", e.target.value)}
                    placeholder="Cotonou"
                    className={inputClass}
                  />
                  <datalist id="villes">
                    {villes.map((v) => <option key={v} value={v} />)}
                  </datalist>
                </div>
                <div>
                  <label htmlFor="quartier" className={labelClass}>{t("place.district")} <span className="text-[#B42318]">*</span></label>
                  <input id="quartier" value={form.quartier} onChange={(e) => set("quartier", e.target.value)} placeholder="Fidjrossè" className={inputClass} />
                </div>
              </div>
            )}

            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <label htmlFor="dateDebut" className={labelClass}>{t("place.startDate")}</label>
                <input id="dateDebut" type="date" value={form.dateDebut} onChange={(e) => set("dateDebut", e.target.value)} className={inputClass} />
              </div>
              <div>
                <label htmlFor="delaiJours" className={labelClass}>{t("place.duration")} <span className="text-[#B42318]">*</span></label>
                <input id="delaiJours" type="number" min={MISSION_DELAI_MIN} max={MISSION_DELAI_MAX} value={form.delaiJours} onChange={(e) => set("delaiJours", e.target.value)} placeholder="5" className={inputClass} />
              </div>
            </div>

            <div>
              <label htmlFor="materiel" className={labelClass}>{t("place.equipment")}</label>
              <select id="materiel" value={form.materiel} onChange={(e) => set("materiel", e.target.value)} className={inputClass}>
                <option value="">{t("place.notSpecified")}</option>
                {MATERIELS.map((m) => <option key={m} value={m}>{tl(`materiel.${m}`)}</option>)}
              </select>
            </div>

          </div>
        )}

        {/* ── M4 — Rémunération ────────────────────────────────────────────────────── */}
        {step === 2 && (
          <div className={`${card} space-y-5`}>
            <div>
              <span id="mw-modele" className={labelClass}>{t("pay.contractModel")} <span className="text-[#B42318]">*</span></span>
              <div role="group" aria-labelledby="mw-modele" className="grid sm:grid-cols-3 gap-3">
                {BUDGET_TYPES.map((b) => (
                  <button
                    key={b}
                    type="button"
                    onClick={() => set("budgetType", b)}
                    aria-pressed={form.budgetType === b}
                    className={`p-3 rounded-xl border text-left transition ${
                      form.budgetType === b ? "border-[#047857] bg-[#047857]/[0.04]" : "border-zinc-200 hover:border-zinc-300"
                    }`}
                  >
                    <span className="block text-[14px] font-semibold text-zinc-800">{tl(`budgetType.${b}.label`)}</span>
                    <span className="block text-[12px] text-zinc-400 mt-0.5">{tl(`budgetType.${b}.hint`)}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Sous-formulaire A — Taux */}
            {isTimeMode && (
              <div className="space-y-4 p-4 rounded-xl bg-zinc-50 border border-zinc-100">
                <div>
                  <span id="mw-taux" className={labelClass}>{t("pay.rateType")}</span>
                  <div role="group" aria-labelledby="mw-taux" className="flex flex-wrap gap-2">
                    {RATE_UNITS.map((u) => (
                      <button
                        key={u.value}
                        type="button"
                        onClick={() => set("rateUnit", u.value)}
                        aria-pressed={form.rateUnit === u.value}
                        className={`h-9 px-4 rounded-full text-[14px] font-medium border transition ${
                          form.rateUnit === u.value
                            ? "bg-[#4C1D95] border-[#4C1D95] text-white"
                            : "bg-white border-zinc-200 text-zinc-600 hover:bg-zinc-50"
                        }`}
                      >
                        {t("pay.perUnit", { unit: tl(`rateUnit.${u.value}.one`) })}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="grid md:grid-cols-3 gap-4">
                  <div>
                    <label htmlFor="timeRate" className={labelClass}>{t("pay.rate", { unit: unitLabel.one })}</label>
                    <input id="timeRate" type="number" min={1} value={form.timeRate} onChange={(e) => set("timeRate", e.target.value)} placeholder="5000" className={inputClass} />
                  </div>
                  <div>
                    <label htmlFor="timeMaxQuantity" className={labelClass}>{t("pay.maxQuantity", { units: unitLabel.many })}</label>
                    <input id="timeMaxQuantity" type="number" min={0.5} step={0.5} value={form.timeMaxQuantity} onChange={(e) => set("timeMaxQuantity", e.target.value)} placeholder="40" className={inputClass} />
                  </div>
                  <div>
                    <span className={labelClass}>{t("pay.ceiling")}</span>
                    <div className="h-10 px-3 rounded-xl border border-zinc-200 bg-white flex items-center text-[14px] font-semibold tabular-nums">
                      {timeCeiling ? `${xof(timeCeiling)} XOF` : "—"}
                    </div>
                  </div>
                </div>
                <p className="text-[12px] text-zinc-500">
                  {t("pay.ceilingHint")}
                </p>

                {/* Mode de pointage — comment les relevés de présence seront validés. Posé ici
                    parce que le prestataire doit le connaître AVANT de candidater, comme le tarif.
                    L'outil de pointage horodaté (A12) reste à part : facultatif, après contrat,
                    avec le consentement des deux parties. */}
                <div>
                  <span id="mw-pointage" className={labelClass}>{t("pay.attendance")} <span className="text-[#B42318]">*</span></span>
                  <div role="group" aria-labelledby="mw-pointage" className="grid md:grid-cols-2 gap-2">
                    {(Object.keys(ATTENDANCE_VALIDATION_LABEL) as AttendanceValidation[]).map((rule) => (
                      <button
                        key={rule}
                        type="button"
                        onClick={() => set("attendanceValidation", rule)}
                        aria-pressed={form.attendanceValidation === rule}
                        className={`p-3 rounded-xl border text-left transition bg-white ${
                          form.attendanceValidation === rule ? "border-[#4C1D95] bg-[#4C1D95]/[0.04]" : "border-zinc-200 hover:border-zinc-300"
                        }`}
                      >
                        <span className="block text-[14px] font-semibold text-zinc-800">{tl(`attendance.${rule}.label`)}</span>
                        <span className="block text-[12px] text-zinc-500 mt-0.5">{tl(`attendance.${rule}.definition`)}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Sous-formulaire B — Demande de devis */}
            {form.budgetType === "QUOTE" && (
              <div className="space-y-4 p-4 rounded-xl bg-zinc-50 border border-zinc-100">
                <div className="grid md:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="budgetMin" className={labelClass}>{t("pay.budgetMin")}</label>
                    <input id="budgetMin" type="number" min={500} step={500} value={form.budgetMin} onChange={(e) => set("budgetMin", e.target.value)} placeholder="400000" className={inputClass} />
                  </div>
                  <div>
                    <label htmlFor="budgetMax" className={labelClass}>{t("pay.budgetMax")}</label>
                    <input id="budgetMax" type="number" min={500} step={500} value={form.budgetMax} onChange={(e) => set("budgetMax", e.target.value)} placeholder="900000" className={inputClass} />
                  </div>
                </div>
                <div className="grid md:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="maxRevisionRounds" className={labelClass}>{t("pay.rounds")}</label>
                    <input id="maxRevisionRounds" type="number" min={1} max={20} value={form.maxRevisionRounds} onChange={(e) => set("maxRevisionRounds", e.target.value)} className={inputClass} />
                  </div>
                </div>
                <p className="text-[12px] text-zinc-500">
                  {t("pay.indicative")}
                </p>
              </div>
            )}

            {/* Sous-formulaire C — Montant fixe */}
            {form.budgetType === "FIXED" && (
              <div className="p-4 rounded-xl bg-zinc-50 border border-zinc-100">
                <label htmlFor="amount" className={labelClass}>{t("pay.amount")} <span className="text-[#B42318]">*</span></label>
                {/* `min` aligné sur `step` : un minimum qui n'est pas un multiple du pas rend
                    la valeur inatteignable pour la validation native du navigateur, et la
                    soumission échouait silencieusement. */}
                <input id="amount" type="number" min={500} step={500} value={form.amount} onChange={(e) => set("amount", e.target.value)} placeholder="450000" className={inputClass} />
              </div>
            )}

            {/* Rien d'autre tant que le modèle n'est pas choisi : la devise et le financement
                dépendent de lui (un contrat au temps n'a qu'un mode possible). */}
            {!form.budgetType ? (
              <p className="text-[13px] text-zinc-400 px-3 py-2.5 rounded-xl border border-dashed border-zinc-200">
                {t("pay.chooseModel")}
              </p>
            ) : (
            <>
            <div className="md:w-1/2">
              <label htmlFor="currency" className={labelClass}>{t("pay.currency")}</label>
              <select id="currency" value={form.currency} onChange={(e) => set("currency", e.target.value)} className={inputClass}>
                {CURRENCIES.map((c) => <option key={c.value} value={c.value}>{isCurrencyKey(c.value) ? tl(`currency.${c.value}`) : c.label}</option>)}
              </select>
              <p className="text-[12px] text-zinc-400 mt-1">{t("pay.currencyHint")}</p>
            </div>

            {/* Financement — dérivé pour le taux ; sinon choisi par le client (2026-12-18) :
                imposé au prestataire, ou laissé à sa proposition. */}
            {isTimeMode ? (
            <div>
              <span className={labelClass}>{t("pay.financing")} <span className="text-[#B42318]">*</span></span>
                <div className="p-4 rounded-xl border border-[#4C1D95] bg-[#4C1D95]/[0.04]">
                  <div className="flex items-center gap-2 mb-1">
                    <span className="text-[14px] font-bold text-zinc-900">{modeLabel(selectedMode?.key ?? derivedTimeMode, selectedMode?.label)}</span>
                    <span className="text-[11px] px-2 py-0.5 rounded-full bg-[#047857] text-white font-semibold">{t("pay.determined")}</span>
                  </div>
                  <p className="text-[13px] text-zinc-600">
                    {t("pay.rateDetermines", { unit: unitLabel.one })}
                    {selectedMode && ` ${t(`cadence.${paymentCadence(selectedMode)}`)}`}
                  </p>
                </div>
            </div>
            ) : (
              <ClientPaymentModelPicker value={paymentValue} onChange={setPaymentValue} quoteMode={isQuote} />
            )}

            {/* Vérification / validation (2026-10-01, affiché pour toute mission depuis le
                2026-12-16, à l'étape Paiement depuis le 2026-12-18 : elle conditionne chaque
                paiement). L'option OPR n'est proposée que sur site ou en hybride.
                Boutons radio : les deux modes s'excluent, une mission n'a qu'un circuit. */}
            <fieldset>
              <legend className={labelClass}>{t("pay.verification")} <span className="text-[#B42318]">*</span></legend>
              <div className="grid md:grid-cols-2 gap-2" role="radiogroup">
                {(Object.keys(VALIDATION_MODE_LABEL) as ValidationMode[]).filter((mode) => mode !== "opr" || oprAutorise).map((mode) => {
                  const coche = form.validationMode === mode;
                  return (
                    <label
                      key={mode}
                      className={`flex gap-3 p-3 rounded-xl border cursor-pointer transition ${
                        coche ? "border-[#4C1D95] bg-[#4C1D95]/[0.04]" : "border-zinc-200 hover:border-zinc-300"
                      }`}
                    >
                      <input
                        type="radio"
                        name="validationMode"
                        value={mode}
                        checked={coche}
                        onChange={() => set("validationMode", mode)}
                        className="mt-0.5 w-4 h-4 accent-[#4C1D95]"
                      />
                      <span>
                        <span className="block text-[14px] font-semibold text-zinc-800">{tl(`validationMode.${mode}.label`)}</span>
                        <span className="block text-[13px] text-zinc-500 mt-0.5">{tl(`validationMode.${mode}.definition`)}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
              {form.validationMode === "opr" && (
                <div className="mt-3 p-3 rounded-xl bg-zinc-50 border border-zinc-100">
                  <label htmlFor="siteManagerIdentifier" className={labelClass}>
                    {t("place.siteManager")}
                  </label>
                  <input
                    id="siteManagerIdentifier"
                    type="text"
                    value={form.siteManagerIdentifier}
                    onChange={(e) => set("siteManagerIdentifier", e.target.value)}
                    placeholder={t("place.siteManagerPlaceholder")}
                    className={inputClass}
                  />
                  <p className="text-[12px] text-zinc-500 mt-1">
                    {t.rich("place.siteManagerHint", { b: (c) => <strong>{c}</strong> })}
                  </p>
                </div>
              )}
              {!oprAutorise && (
                <p className="text-[12px] text-zinc-500 mt-1">
                  {t("place.remoteValidation")}
                </p>
              )}
            </fieldset>
            </>
            )}
          </div>
        )}

        {/* ── M5 — Récapitulatif ───────────────────────────────────────────────────── */}
        {step === 3 && (
          <div className={`${card} space-y-5`}>
            <Recap title={t("recap.need")}>
              <Line label={t("recap.title")} value={form.titre} />
              <Line label={t("recap.description")} value={preview(form.description)} />
              <Line
                label={t("recap.spec")}
                value={[
                  form.cahierDesCharges ? preview(form.cahierDesCharges) : null,
                  attachmentCount > 0 ? t("recap.files", { count: attachmentCount }) : null,
                ].filter(Boolean).join(" · ") || "—"}
              />
              {/* La catégorisation est ce que le client vient de choisir en cascade : elle
                  doit être relisible avant publication, sinon le récapitulatif ne permet pas
                  de vérifier la décision la plus structurante de l'étape 1. */}
              {/* Le secteur se lit à travers la catégorie (A16) : « Non classé » tant que
                  l'administrateur ne l'a pas rangée — jamais un secteur deviné. */}
            <Line
                label={t("recap.sector")}
                value={
                  taxonomy.categorieId
                    ? isSecteurKey(taxonomy.secteur)
                      ? tl(`secteur.${taxonomy.secteur}`)
                      : t("recap.unclassified")
                    : "—"
                }
              />
              <Line label={t("recap.category")} value={catalog.categorie(taxonomy.categorieId, taxonomy.categorieLabel)} />
              <Line label={t("recap.trade")} value={catalog.metier(taxonomy.metierId, taxonomy.metierLabel)} />
              <Line label={t("recap.skills")} value={taxonomy.competences.map(catalog.competence).join(", ") || "—"} />
              <Line
                label={t("recap.professional")}
                value={
                  [
                    form.professionalType
                      ? isProfessionalTypeKey(form.professionalType)
                        ? tl(`professionalType.${form.professionalType}`)
                        : form.professionalType
                      : null,
                    form.level ? (isLevelKey(form.level) ? tl(`level.${form.level}`) : form.level) : null,
                  ]
                    .filter(Boolean)
                    .join(" — ") || t("describe.indifferent")
                }
              />
              <Line label={t("recap.urgency")} value={form.urgent ? t("describe.urgent") : t("describe.normal")} />
              <Line label={t("recap.providers")} value={form.maxCandidatures || "1"} />
              <Line label={t("recap.applications")} value={t("recap.applicationsValue", { days: form.dureePublicationJours })} />
            </Recap>

            <Recap title={t("recap.placeAndDates")}>
              <Line label={t("recap.type")} value={isMissionModeKey(form.mode) ? tl(`missionMode.${form.mode}.label`) : form.mode} />
              {needsPlace && (
                <Line
                  label={t("recap.place")}
                  value={[
                    isCountryKey(form.pays) ? tc(form.pays) : COUNTRIES.find((c) => c.code === form.pays)?.name,
                    form.ville,
                    form.quartier,
                  ]
                    .filter(Boolean)
                    .join(" — ")}
                />
              )}
              <Line
                label={t("recap.start")}
                value={form.dateDebut ? new Date(`${form.dateDebut}T00:00:00`).toLocaleDateString(intlLocale(locale)) : t("recap.asap")}
              />
              <Line label={t("recap.duration")} value={t("recap.durationValue", { days: Number(form.delaiJours) || 0 })} />
              <Line
                label={t("recap.equipment")}
                value={form.materiel ? (isMaterielKey(form.materiel) ? tl(`materiel.${form.materiel}`) : form.materiel) : t("place.notSpecified")}
              />
            </Recap>

            <Recap title={t("recap.payTitle")}>
              <Line label={t("recap.contractModel")} value={isBudgetTypeKey(form.budgetType) ? tl(`budgetType.${form.budgetType}.label`) : "—"} />
              {isTimeMode && <Line label={t("recap.rate")} value={`${xof(Number(form.timeRate) || 0)} ${form.currency} / ${unitLabel.one}`} />}
              {isTimeMode && <Line label={t("recap.ceiling")} value={timeCeiling ? `${xof(timeCeiling)} ${form.currency}` : "—"} />}
              {isTimeMode && (
                <Line
                  label={t("recap.attendance")}
                  value={form.attendanceValidation ? tl(`attendance.${form.attendanceValidation}.label`) : "—"}
                />
              )}
              {form.budgetType === "FIXED" && <Line label={t("recap.amount")} value={`${xof(Number(form.amount) || 0)} ${form.currency}`} />}
              {form.budgetType === "QUOTE" && (
                <Line
                  label={t("recap.indicativeBudget")}
                  value={form.budgetMin || form.budgetMax ? `${xof(Number(form.budgetMin) || 0)} — ${xof(Number(form.budgetMax) || 0)} ${form.currency}` : t("place.notSpecified")}
                />
              )}
              {isTimeMode ? (
                <Line label={t("recap.financing")} value={selectedMode ? modeLabel(selectedMode.key, selectedMode.label) : "—"} />
              ) : (
                <Line
                  label={t("recap.paymentModel")}
                  value={
                    form.paymentModel === PROVIDER_PROPOSES
                      ? t("recap.providerProposes")
                      : isClientModelKey(form.paymentModel)
                      ? t(`pay.models.${form.paymentModel}.label`)
                      : "—"
                  }
                />
              )}
              {!isTimeMode && getFinancingMode(form.paymentModel)?.family === "jalon" && (
                <Line
                  label={t("recap.jalons")}
                  value={
                    isQuote && form.jalonsBy === "client"
                      ? form.clientJalons.map((j, i) => `${i + 1}. ${j.description.trim()}`).join(" · ")
                      : t("recap.jalonsByProvider")
                  }
                />
              )}
              <Line
                label={t("recap.verification")}
                value={
                  !oprAutorise
                    ? tl("validationMode.client.label")
                    : form.validationMode
                    ? form.validationMode === "opr" && form.siteManagerIdentifier.trim()
                      ? `${tl("validationMode.opr.label")} — ${form.siteManagerIdentifier.trim()}`
                      : tl(`validationMode.${form.validationMode}.label`)
                    : "—"
                }
              />
              <Line
                label={t("recap.currency")}
                value={isCurrencyKey(form.currency) ? tl(`currency.${form.currency}`) : form.currency}
              />
            </Recap>

            <div className="text-[13px] text-zinc-500 border-t border-zinc-100 pt-4">
              {t("recap.footer")}
            </div>
          </div>
        )}

        {/* Erreurs d'étape — listées avant les boutons, là où l'utilisateur va cliquer. */}
        {stepErrors.length > 0 && step < 3 && (
          <ul className="px-4 py-3 rounded-xl bg-amber-50 border border-amber-200 text-[14px] text-amber-900 space-y-1">
            {stepErrors.map((e) => <li key={e}>• {e}</li>)}
          </ul>
        )}

        <div className="flex flex-wrap items-center gap-3">
          {step > 0 && (
            <button type="button" onClick={() => setStep(step - 1)} className={btnSecondary}>
              {t("actions.back")}
            </button>
          )}
          {step < STEPS.length - 1 ? (
            <button type="button" disabled={!canContinue} onClick={() => setStep(step + 1)} className={btnPrimary}>
              {t("actions.continue")}
            </button>
          ) : (
            <button type="button" disabled={submitting} onClick={() => submit(true)} className={btnPrimary}>
              {submitting ? t("actions.publishing") : t("actions.publish")}
            </button>
          )}
          <button
            type="button"
            disabled={submitting || !canSaveDraft}
            onClick={() => submit(false)}
            title={
              canSaveDraft
                ? undefined
                : t("actions.draftNeeds", { titleMin: MISSION_TITRE_SAISIE_MIN, descriptionMin: MISSION_DESCRIPTION_SAISIE_MIN })
            }
            className={btnSecondary}
          >
            {t("actions.saveDraft")}
          </button>
        </div>
      </div>
    </div>
  );
}

function Recap({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h2 className="text-[12px] uppercase tracking-widest text-zinc-400 font-bold mb-2">{title}</h2>
      <dl className="space-y-1.5">{children}</dl>
    </div>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex gap-3 text-[14px]">
      <dt className="text-zinc-500 w-36 shrink-0">{label}</dt>
      <dd className="text-zinc-900 font-medium break-words">{value || "—"}</dd>
    </div>
  );
}
