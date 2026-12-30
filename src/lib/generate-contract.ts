import { prisma } from "@/lib/db";
import { computeChainedHash } from "@/lib/hash-chain";
import { computeAge, isChantierRole } from "@/lib/age-gate";
import { assertNoSelfDealing } from "@/lib/invariants";
import { validateJalonsSum, type JalonInput } from "@/lib/jalons";
import { getFinancingMode, resolveFinancing, effectiveFinancingModeKey, RETENTION_DELAY_DAYS } from "@/lib/financing-modes";
import { splittingDevis } from "@/lib/devis";
import { normalizeDevisUnit } from "@/lib/devis-units";
import { contractStartDate } from "@/lib/contract-start-date";
import { notifyMissionParties } from "@/lib/mission-notify";
import { resolveTimeTerms, type SpotTimeTerms } from "@/lib/spot-time";
import { NON_START_CLAUSE } from "@/lib/non-start-rules";
import { personFullName } from "@/lib/person-name";
import { firstSignatureDueFrom } from "@/lib/engagement-deadlines";

// US-402 (Phase 4) : génère le contrat de prestation à partir de la proposition acceptée.
// La plateforme n'est jamais signataire — voir la mention obligatoire ci-dessous, testée en
// non-régression (contract.test.ts). Contenu minimal imposé par modele-skillafrica-v3-
// Flexwork.md §2.1 : identités, objet, prix/conditions, délais, déclarations du prestataire
// (ou mention explicite d'absence), responsabilités, médiation facultative.
const PLATFORM_NOT_A_PARTY_CLAUSE = "Jobkito n'est pas partie au présent contrat.";

/** Payload facultatif du CHEMIN DE REPLI (mission sans mode de financement) — voir plus bas. */
export type GenerateContractBody = { jalons?: unknown; financingMode?: unknown; jalonsSequential?: unknown } | null | undefined;

export type GenerateContractResult =
  | { ok: true; contract: { id: string; termsSnapshot: unknown } }
  | { ok: false; status: number; body: { error: string; [k: string]: unknown } };

const fail = (status: number, body: { error: string; [k: string]: unknown }): GenerateContractResult => ({ ok: false, status, body });

/**
 * Génère le contrat de l'engagement `missionId` à partir de la candidature retenue.
 * Appelée par POST /api/missions/[id]/contract, et AUTOMATIQUEMENT dès que le client retient
 * un prestataire (acceptation d'une candidature ou validation d'un devis, 2026-11-25) : le
 * contrat part directement en attente de la signature du prestataire, sans passage du client
 * par la page contrat. `actorId` doit être le client de la mission (sinon `not_found`). Le
 * contrôle KYC reste à la charge de l'appelant.
 */
export async function generateContract(
  missionId: string,
  actorId: string,
  body?: GenerateContractBody,
  opts: { auto?: boolean } = {},
): Promise<GenerateContractResult> {
  // Paiement fractionné optionnel (2026-08-06) : `jalons` est facultatif. Absent → comportement
  // historique inchangé (un seul HOLD/RELEASE sur le prix total). Présent → les montants
  // doivent sommer exactement au prix de la proposition acceptée (validé plus bas, une fois
  // ce prix connu).
  //
  // Depuis 2026-09-10 ce payload n'est plus que le CHEMIN DE REPLI : quand la mission porte un
  // mode de financement choisi à la publication (Mission.financingModeKey), les jalons et les
  // deux options sont DÉRIVÉS du mode et du devis accepté (voir plus bas), et le corps de la
  // requête est ignoré. Le client ne resaisit plus des montants que le prestataire a déjà
  // chiffrés ligne par ligne.
  const rawJalons = Array.isArray(body?.jalons) ? (body.jalons as JalonInput[]) : null;

  // Options de gestion des jalons (règles 18.4/18.8-18.9, 2026-09-08) — repli identique :
  // utilisées seulement en l'absence de mode de financement sur la mission. Défauts stricts :
  // tout payload absent/invalide retombe sur le comportement historique inchangé.
  const fallbackFinancingMode = body?.financingMode === "progressive" ? "progressive" : "lump_sum";
  const fallbackJalonsSequential = body?.jalonsSequential === true;

  const mission = await prisma.mission.findUnique({
    where: { id: missionId },
    include: {
      client: true,
      // Accepte aussi "devis_valide" (mode QUOTE) : le devis validé tient lieu de sélection.
      proposals: { where: { status: { in: ["acceptee", "devis_valide"] } }, include: { provider: { include: { profiles: { include: { declarations: true } } } } } },
      contract: true,
    },
  });
  if (!mission || mission.clientId !== actorId) {
    return fail(404, { error: "not_found" });
  }
  const proposal = mission.proposals[0];
  if (!proposal) {
    return fail(409, { error: "no_accepted_proposal" });
  }
  // Famille 4 — invariant : le client qui génère le contrat ne peut pas être le prestataire
  // sélectionné (un contrat entre une personne et elle-même n'a pas de sens). Défense en
  // profondeur après le blocage de l'auto-candidature (POST proposals / devis).
  if (!assertNoSelfDealing(mission.clientId, proposal.providerId)) {
    return fail(403, { error: "self_dealing_forbidden" });
  }
  if (mission.contract) {
    return fail(409, { error: "contract_already_generated" });
  }

  // ── Financement : dérivé du mode choisi à la publication, sinon repli sur le payload ──────
  //
  // Le devis EST la décomposition en jalons (une ligne = un livrable = une preuve = une
  // libération) : quand la mission porte un mode, les jalons se déduisent de `devisData` selon
  // la stratégie de ce mode (src/lib/financing-modes.ts) au lieu d'être resaisis. Les montants
  // sont proratisés au prix du contrat, main d'œuvre et TVA comprises — les lignes du devis
  // somment au HT hors main d'œuvre, jamais au TTC facturé.
  //
  // Depuis 2026-10-01, le mode est celui du DEVIS accepté (fixe ou par jalons, choisi par le
  // prestataire, accepté par le client) ; le mode de la mission ne vaut plus que pour un
  // contrat au temps, ou pour un devis antérieur à cette règle (effectiveFinancingModeKey).
  const modeKey = effectiveFinancingModeKey({
    missionModeKey: mission.financingModeKey,
    devisModeKey: (proposal.devisData as { financingModeKey?: string } | null)?.financingModeKey,
  });
  const mode = modeKey ? getFinancingMode(modeKey) : null;

  let jalons: JalonInput[] | null = null;
  let financingMode: "lump_sum" | "progressive" = fallbackFinancingMode;
  let jalonsSequential = fallbackJalonsSequential;
  // Retenue de garantie (règle 18.10) : contrairement à `financingMode`/`jalonsSequential`, elle
  // n'a AUCUN repli depuis le corps de la requête — le taux vient du catalogue et de lui seul
  // (voir RETENTION_RATE_J4, src/lib/financing-modes.ts). Un contrat généré sans mode (mission
  // publiée avant les modes) n'a donc jamais de retenue : on n'en invente pas une sur un
  // contrat dont le prestataire n'a pas pu la connaître en chiffrant.
  let retentionRate = 0;
  // Granularité du financement (§8, 2026-09-14) — comme `retentionRate`, elle ne vient QUE du
  // mode : aucun corps de requête ne la porte. Un contrat généré sans mode garde le
  // comportement historique (`per_jalon`), inchangé.
  let fundingGranularity: "per_jalon" | "upfront" = "per_jalon";
  let appliedModeKey: string | null = null;
  // Distinct de `appliedModeKey` : un mode peut s'appliquer (son régime est retenu) sans que
  // les JALONS aient pu en être dérivés (mission à prix fixe sans devis, voir plus bas).
  let jalonsDerived = false;

  // Seul un VRAI devis (mission en mode devis) découpe le contrat. Une candidature à prix fixe
  // porte elle aussi un `devisData`, mais c'est une ligne SYNTHÉTIQUE unique, créée pour réutiliser
  // l'affichage de la négociation par rounds (POST .../proposals). La prendre pour un découpage
  // réduisait tout contrat à jalons en prix fixe à UN jalon et ignorait ceux saisis par le client :
  // J4 devenait impossible (retenue sur un jalon unique refusée), S1/J1/J3 perdaient leur découpage
  // sans le dire. Constaté par le test de workflow complet (2026-09-15).
  const derived = mode
    ? resolveFinancing(
        mode,
        splittingDevis(mission.budgetType, proposal.devisData),
        proposal.montant
      )
    : null;

  if (derived?.ok) {
    jalons = derived.resolved.jalons;
    financingMode = derived.resolved.financingMode;
    jalonsSequential = derived.resolved.jalonsSequential;
    retentionRate = derived.resolved.retentionRate;
    fundingGranularity = derived.resolved.fundingGranularity;
    appliedModeKey = mode!.key;
    jalonsDerived = derived.resolved.jalons !== null;
  } else if (derived && derived.error === "devis_required" && opts.auto) {
    // Génération AUTOMATIQUE : le découpage en jalons de ce mode doit être saisi par le client
    // (aucun devis dont le dériver) — on le laisse le faire sur la page contrat.
    return fail(409, { error: "jalons_input_required" });
  } else if (derived && derived.error === "devis_required") {
    // Mode à jalons sur une mission SANS devis à dériver (prix fixe) : seul le DÉCOUPAGE
    // manque, pas le régime. `financingMode` s'applique avec ou sans jalons
    // (options-gestion-jalons.md §1) et `jalonsSequential` s'appliquera aux jalons saisis à la
    // main juste en dessous — les abandonner tous les deux ferait retomber un contrat J3 en
    // `lump_sum` sans que personne ne l'ait demandé, c'est-à-dire changer silencieusement le
    // régime économique choisi à la publication.
    financingMode = mode!.primitives.financingMode;
    jalonsSequential = mode!.primitives.jalonsSequential;
    retentionRate = mode!.primitives.retentionRate;
    fundingGranularity = mode!.primitives.fundingGranularity;
    appliedModeKey = mode!.key;
  } else if (derived) {
    // Une vraie erreur de dérivation (prix invalide) : ne pas la masquer en retombant
    // silencieusement sur une saisie manuelle, le montant serait faux dans les deux cas.
    return fail(400, { error: derived.error });
  }

  // ── Contrat au TEMPS (S2, 2026-09-15) ────────────────────────────────────────────────────
  // Jusqu'ici un mode S2 générait un contrat SANS conditions tarifaires : aucun code ne créait
  // `SpotTimeTerms`, et tous les relevés de présence répondaient `not_a_time_contract`. Le mode
  // était publiable, et inexécutable. Les conditions sont désormais dérivées de la mission
  // (quantité maximale) et de la candidature acceptée (tarif, plafond = prix du contrat), puis
  // figées au contrat comme le reste.
  let conditionsTemps: SpotTimeTerms | null = null;
  if (mode?.family === "temps" && mode.rateUnit) {
    const resolved = resolveTimeTerms({
      rateUnit: mode.rateUnit,
      maxQuantity: mission.timeMaxQuantity,
      unitRate: proposal.unitRate,
      contractPrice: proposal.montant,
      // Mode de pointage publié par le client, figé ici pour la vie du contrat.
      attendanceValidation: mission.attendanceValidation,
    });
    if (!resolved.ok) {
      return fail(409, { error: resolved.error });
    }
    conditionsTemps = resolved.terms;
  }

  // Repli — mission sans mode (publiée avant 2026-09-10), ou mode à jalons sur une mission à
  // prix fixe SANS devis (`devis_required`) : les jalons éventuels viennent alors du corps de
  // la requête, exactement comme avant. Jamais sur un contrat au temps : ce sont les relevés, et
  // non un découpage d'avance, qui fractionnent son paiement.
  if (!jalons && rawJalons && !conditionsTemps) {
    const parsed = rawJalons
      .filter((j) => j && typeof j.titre === "string" && typeof j.montant === "number")
      .map((j) => ({ titre: j.titre, montant: j.montant }));
    const validation = validateJalonsSum(parsed, proposal.montant);
    if (!validation.ok) {
      return fail(400, { error: validation.error });
    }
    jalons = parsed;
  }

  // Défense en profondeur sur le chemin DÉRIVÉ uniquement (le chemin manuel est déjà validé
  // juste au-dessus, avec un 400 qui revient à l'appelant) : `distributeExact` garantit déjà
  // Σ == prix en mettant le reliquat sur la dernière part, mais un contrat dont les jalons ne
  // somment pas au prix séquestré est un défaut de paiement silencieux. Un échec ici est un
  // bug de la plateforme, pas une faute du client — d'où le 500.
  if (jalonsDerived && jalons) {
    const validation = validateJalonsSum(jalons, proposal.montant);
    if (!validation.ok) {
      return fail(500, { error: validation.error });
    }
  }

  // Sans jalon, pas de retenue — identique à la règle de `resolveFinancing`, réappliquée ici
  // parce que le chemin de REPLI (mode à jalons + mission à prix fixe) peut n'aboutir à aucun
  // jalon si le client n'en a saisi aucun : le régime du mode s'applique alors sur le prix
  // total, et une retenue y serait libérée dans la même seconde que le solde (voir
  // PrestationContract.retentionRate, prisma/schema.prisma).
  const effectiveRetentionRate = jalons ? retentionRate : 0;
  // Délai de versement de la retenue (2026-11-29) — seulement s'il y a une retenue.
  const retentionDelayDays = effectiveRetentionRate > 0 ? RETENTION_DELAY_DAYS : 0;
  // Sans jalon, la granularité n'a pas d'objet — un seul financement, une seule libération.
  const effectiveFundingGranularity = jalons ? fundingGranularity : "per_jalon";

  // Une retenue de garantie sur UN SEUL jalon ne garantit rien : elle est libérée dans la
  // foulée de la validation de ce jalon unique, puisque c'est déjà le dernier. Le mode J4
  // dégénérerait donc silencieusement en J1, avec deux allers-retours PSP de plus et une clause
  // au contrat qui promet une garantie inexistante. Cas réel et non théorique : J4 dérive ses
  // jalons des lignes du devis, et un devis à une seule ligne donne un seul jalon.
  //
  // Refus explicite plutôt que neutralisation silencieuse de la retenue : le client PEUT encore
  // agir — le mode se change tant qu'aucun contrat n'est généré (PUT .../financing-mode), et le
  // prestataire peut redécouper son devis. Le lui dire est la seule façon de lui laisser ce
  // choix ; annuler la retenue dans son dos lui ferait signer autre chose que ce qu'il a choisi.
  if (effectiveRetentionRate > 0 && jalons && jalons.length < 2) {
    return fail(400, { error: "retention_requires_multiple_jalons", jalonsCount: jalons.length });
  }

  let declarationAge: string | null = null;
  if (isChantierRole(proposal.provider.role) && proposal.provider.dateNaissance) {
    // findFirst, pas findUnique : Prisma refuse `null` dans la valeur d'une clé composée
    // (voir le même correctif détaillé dans src/app/api/profile/route.ts) — ça levait une
    // PrismaClientValidationError non interceptée = 500 systématique à CHAQUE génération de
    // contrat pour un prestataire en filière chantier (artisan, manœuvre, entreprise).
    const requirement = await prisma.countryAgeRequirement.findFirst({
      where: {
        country: proposal.provider.country ?? "",
        profileType: proposal.provider.role,
        domain: null,
      },
    });
    const minimumAge = requirement?.minimumAge ?? 18;
    const age = computeAge(proposal.provider.dateNaissance);
    declarationAge = `Le prestataire déclare être âgé de ${age} ans et satisfaire l'âge minimum de ${minimumAge} ans requis au ${proposal.provider.country ?? "pays de la mission"}. Le client reconnaît avoir été informé de cette exigence légale.`;
  }

  const providerDeclarations = proposal.provider.profiles.flatMap((p) => p.declarations);
  const latestInsurance = providerDeclarations
    .filter((d) => d.declarationType === "insurance")
    .sort((a, b) => b.declaredAt.getTime() - a.declaredAt.getTime())[0];
  const latestQualification = providerDeclarations
    .filter((d) => d.declarationType === "qualification")
    .sort((a, b) => b.declaredAt.getTime() - a.declaredAt.getTime())[0];

  // Contre-proposition (workflow étape 2) : le délai contractuel est celui proposé par le
  // prestataire et accepté par le client (delaiPropose), PAS le délai initialement publié
  // par la mission — fallback sur mission.delaiJours pour les candidatures antérieures qui
  // n'ont pas de delaiPropose. Idem pour le prix (prix: proposal.montant ci-dessous).
  const delaiJours = proposal.delaiPropose ?? mission.delaiJours;
  // Date CONVENUE, et non celle de la génération (2026-12-29, src/lib/contract-start-date.ts).
  const dateDebut = contractStartDate({ devisData: proposal.devisData, missionStart: mission.dateDebut });
  const dateDebutLabel = dateDebut.toLocaleDateString("fr-FR");

  // Régime affiché sous le tableau de l'Article 2, au format du modèle de référence
  // (« Le régime de rémunération applicable est : … »).
  const REGIME: Record<string, string> = { FIXED: "Prix fixe", RATE: "Taux (horaire/journalier)", QUOTE: "Sur devis" };

  // Chiffrage de l'offre acceptée, repris à l'Article 2 : une ligne par jalon, ou la ligne unique
  // d'un prix fixe. Un devis à plusieurs lignes payé en une fois reste un livrable au forfait.
  const devis = splittingDevis(mission.budgetType, proposal.devisData);
  const lignes =
    devis && devis.lineItems.length === (jalonsDerived && jalons ? jalons.length : 1)
      ? devis.lineItems.map((l) => ({ unite: normalizeDevisUnit(l.unit), quantite: l.quantity, prixUnitaire: l.unitPrice }))
      : null;
  const montantTexte = (n: number) => `${n.toLocaleString("fr-FR")} ${mission.currency}`;
  const inclus = lignes
    ? [
        devis!.laborCost > 0 ? `la main d'œuvre (${montantTexte(devis!.laborCost)})` : null,
        devis!.tva > 0 ? `la TVA de ${devis!.tvaRate.toLocaleString("fr-FR")} % (${montantTexte(devis!.tva)})` : null,
      ].filter(Boolean)
    : [];
  const clausePrixJalons = inclus.length
    ? `Les prix du tableau comprennent ${inclus.join(" et ")}${jalons && jalons.length > 1 ? ", réparties entre les jalons au prorata de leur montant hors taxes" : ""}.`
    : null;
  const clauseFinancement = !jalons
    ? null
    : effectiveFundingGranularity === "upfront"
      ? "Financement en une fois : le Client place sous séquestre le montant total du contrat avant le démarrage. Chaque jalon validé est payé sur ce séquestre unique."
      : jalonsSequential
        ? "Financement par jalon : le Client place le montant de chaque jalon sous séquestre avant son démarrage, dans l'ordre du tableau de l'Article 2."
        : "Financement par jalon : le Client place le montant de chaque jalon sous séquestre avant son démarrage. Il peut aussi financer en une seule fois tous les jalons restants, au titre du présent contrat.";

  const termsSnapshot = {
    // Bloc « LE CLIENT » / « ET LE PRESTATAIRE » de l'en-tête (modèle de référence) : identité,
    // adresse et contact figés au moment de la génération, au même titre que le reste des
    // conditions. Ni SIRET ni forme juridique — non collectés par ce schéma.
    client: {
      id: mission.client.id,
      email: mission.client.email,
      tel: mission.client.tel,
      name: personFullName(mission.client) || null,
      city: mission.client.city,
      country: mission.client.country,
    },
    provider: {
      id: proposal.provider.id,
      email: proposal.provider.email,
      tel: proposal.provider.tel,
      name: personFullName(proposal.provider) || null,
      city: proposal.provider.city,
      country: proposal.provider.country,
      role: proposal.provider.role,
    },
    regimeRemuneration: REGIME[mission.budgetType ?? "FIXED"] ?? "Prix fixe",
    objet: mission.titre,
    description: mission.description,
    prix: proposal.montant,
    devise: mission.currency,
    delaiJours,
    declarationAssurance: latestInsurance
      ? {
          insurerName: latestInsurance.insurerName,
          policyNumber: latestInsurance.policyNumber,
          coverageCeiling: latestInsurance.coverageCeiling,
          validUntil: latestInsurance.validUntil,
        }
      : "Aucune assurance déclarée par ce prestataire",
    declarationQualification: latestQualification?.label ?? null,
    declarationAge,
    // ── Clauses complètes (modèle « Contrat de prestation », adaptées au contexte Bénin /
    //    XOF : sans SIRET ni forme juridique — non collectées —, droit béninois). Figées
    //    dans le snapshot immuable comme le reste des conditions. ──
    dateDebut: dateDebut.toISOString(),
    clauseDuree: conditionsTemps
      ? `La mission débute le ${dateDebutLabel} pour une durée prévisionnelle de ${delaiJours} jours. Cette durée est indicative. Le présent contrat prend effet à sa signature par les deux parties et s'achève à la clôture de la mission par le Client, ou à l'épuisement de la quantité maximale convenue à l'Article 2, sauf résiliation anticipée.`
      : `La mission débute le ${dateDebutLabel} pour une durée prévisionnelle de ${delaiJours} jours, soit une échéance au ${new Date(dateDebut.getTime() + delaiJours * 86400000).toLocaleDateString("fr-FR")}. Cette durée est indicative et pourra être ajustée d'un commun accord selon l'avancement des jalons. Le présent contrat prend effet à sa signature par les deux parties et s'achève à la validation et au paiement du dernier jalon, sauf résiliation anticipée.`,
    clauseStatutIndependant:
      "Le Prestataire exerce sa mission en toute indépendance, sans lien de subordination juridique avec le Client. Il organise librement son travail, ses méthodes et ses horaires, sous la seule réserve du respect des délais convenus. Il est seul responsable de ses obligations sociales, fiscales et déclaratives.",
    clauseProprieteIntellectuelle:
      "Sous réserve du complet paiement des sommes dues, le Prestataire cède au Client les droits patrimoniaux de propriété intellectuelle sur les livrables développés spécifiquement dans le cadre de la mission, pour le monde entier et pour la durée légale de protection. Cette cession ne s'étend pas aux outils, bibliothèques, composants génériques ou méthodes propres au Prestataire, préexistants ou développés hors du cadre strict de la mission.",
    clauseConfidentialite:
      "Chaque partie s'engage à conserver strictement confidentielles les informations techniques, commerciales ou financières dont elle aurait connaissance à l'occasion de la mission, et à ne les utiliser qu'aux fins de sa réalisation. Cette obligation perdure pendant la durée du contrat et pour une période de deux ans à compter de son terme.",
    clauseResiliation: conditionsTemps
      ? "Chaque partie peut résilier le présent contrat en cas de manquement grave non réparé dans les quinze jours suivant une mise en demeure restée sans effet. Les relevés de présence constatés à la date de résiliation restent dus ; le solde non consommé du plafond est restitué au Client."
      : "Chaque partie peut résilier le présent contrat en cas de manquement grave non réparé dans les quinze jours suivant une mise en demeure restée sans effet. Les jalons achevés et validés à la date de résiliation restent dus ; les jalons non engagés ne donnent lieu à aucun paiement.",
    clauseNonDemarrage: NON_START_CLAUSE,
    clauseResponsabilite:
      "Le Prestataire est tenu à une obligation de moyens dans l'exécution de sa mission. Sa responsabilité ne peut être engagée qu'en cas de faute prouvée, et est en tout état de cause limitée au montant total perçu au titre du présent contrat.",
    clauseDroitApplicable:
      "Le présent contrat est soumis au droit béninois. En cas de différend, les parties s'efforceront de trouver une solution amiable (y compris la médiation facultative proposée par la plateforme) avant toute action contentieuse. À défaut d'accord amiable, les tribunaux compétents du Bénin seront seuls compétents.",
    responsabiliteQualite: "prestataire",
    responsabiliteBesoinEtSite: "client",
    clauseMediationFacultative: true,
    clausePlateformeNonPartie: PLATFORM_NOT_A_PARTY_CLAUSE,
    // Figé dans le snapshot immuable au même titre que le reste des conditions — un jalon
    // ajouté/modifié après génération du contrat n'existe pas (aucune route ne le permet).
    // Mode devis (QUOTE) : le détail du devis validé est figé intégralement.
    devis: proposal.devisData ?? null,
    jalons: jalons ?? null,
    lignes,
    clausePrixJalons,
    clauseFinancement,
    // Figés au même titre que `jalons` — voir le commentaire sur
    // PrestationContract.financingMode (prisma/schema.prisma).
    financingMode,
    jalonsSequential,
    retentionRate: effectiveRetentionRate,
    retentionDelayDays,
    fundingGranularity: effectiveFundingGranularity,
    // Mode de financement effectivement APPLIQUÉ (2026-09-10), null si les jalons viennent du
    // chemin de repli (saisie manuelle). Figé ici parce que le catalogue, lui, peut évoluer :
    // le contrat doit garder trace du régime sous lequel il a été signé, même si le libellé
    // ou la disponibilité du mode changent plus tard côté plateforme.
    financingModeKey: appliedModeKey,
    // Vérification / validation (2026-10-01) — énoncée à l'Article 4 (contract-clauses.ts).
    validationMode: mission.validationMode,
    // Conditions au temps figées (S2) — lues par les Articles 2 et 4 (contract-clauses.ts).
    conditionsTemps: conditionsTemps
      ? {
          rateUnit: conditionsTemps.rateUnit,
          rate: conditionsTemps.rate,
          maxQuantity: conditionsTemps.maxQuantity,
          maxAmount: conditionsTemps.maxAmount,
          attendanceValidation: conditionsTemps.attendanceValidation ?? "partielle",
        }
      : null,
  };

  const currentHash = computeChainedHash(null, termsSnapshot);

  const contract = await prisma.$transaction(async (tx) => {
    const created = await tx.prestationContract.create({
      data: {
        missionId,
        clientId: mission.clientId,
        providerId: proposal.providerId,
        termsSnapshot,
        currentHash,
        financingMode,
        jalonsSequential,
        retentionRate: effectiveRetentionRate,
        retentionDelayDays,
        fundingGranularity: effectiveFundingGranularity,
        // Vérification / validation figée depuis la publication (2026-10-01), avec le
        // responsable déjà désigné le cas échéant (sinon désigné plus tard, sur le contrat).
        validationMode: mission.validationMode,
        siteManagerId: mission.validationMode === "opr" ? mission.siteManagerId : null,
      },
    });
    if (conditionsTemps) {
      await tx.spotTimeTerms.create({ data: { contractId: created.id, ...conditionsTemps } });
    }
    if (jalons) {
      await tx.jalon.createMany({
        data: jalons.map((j, i) => ({ contractId: created.id, ordre: i + 1, titre: j.titre, montant: j.montant })),
      });
    }
    // Échéance de signature du prestataire posée ICI, au début de l'attente (2026-11-27,
    // src/lib/engagement-deadlines.ts) — jamais recalculée ensuite.
    await tx.mission.update({
      where: { id: missionId },
      data: { status: "contrat_genere", firstSignatureDueAt: firstSignatureDueFrom(), counterSignatureDueAt: null, fundingDueAt: null },
    });
    return created;
  });

  // ⚠️ 7 du modèle — notification « Mission à confirmer » au prestataire : le contrat est
  // généré (statut mission = contrat_genere), il doit le signer en premier (1/2). In-app
  // (MissionNotification → fil « Activité récente ») + e-mail. L'e-mail est non bloquant
  // (try/catch dans le helper) — la génération du contrat ne dépend jamais de la notif.
  await notifyMissionParties({
    missionId,
    type: "contract_generated",
    counterpart: {
      userId: proposal.providerId,
      message: `Contrat généré pour « ${mission.titre} » — signez-le pour confirmer la mission`,
      email: {
        subject: "Mission à confirmer — contrat prêt à signer",
        text: `Le contrat pour la mission « ${mission.titre} » vient d'être généré. Connectez-vous pour le signer : vous signez en premier, puis le client contre-signe sous 48h.`,
        html: `<p>Le contrat pour la mission <strong>${mission.titre}</strong> vient d'être généré.</p><p>Connectez-vous pour le signer : <strong>vous signez en premier</strong>, puis le client contre-signe sous 48h.</p>`,
      },
    },
    actor: {
      userId: actorId,
      message: `Contrat généré pour « ${mission.titre} » — le prestataire doit le signer, vous contre-signerez ensuite sous 48h.`,
      email: {
        subject: `Contrat généré — ${mission.titre}`,
        text: `Le contrat de la mission « ${mission.titre} » a été généré et envoyé au prestataire pour signature. Vous serez notifié dès qu'il aura signé, pour contre-signer sous 48h.`,
      },
    },
  });

  return { ok: true, contract };
}
