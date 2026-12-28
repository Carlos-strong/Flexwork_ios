/**
 * Comptes de démonstration (2026-12-28) — 25 clients, 25 indépendants, 25 artisans, 25 manœuvres.
 *
 *   npm run demo:seed            crée ou met à jour les 100 comptes et les 25 missions publiées
 *   npm run demo:seed -- --dry   affiche ce qui serait créé, sans rien écrire
 *
 * Relançable sans doublon : comptes repérés par leur e-mail, missions par (client, titre). Un
 * compte démo déjà retiré (supprimé) est recréé ; un compte suspendu reste suspendu.
 *
 * Aucune notification n'est envoyée à la création : les vrais prestataires ne sont pas
 * prévenus des missions démo, ils les découvrent dans la liste comme les autres.
 *
 * Règles des comptes démo : src/lib/demo-accounts.ts. Données : scripts/demo/demo-data.ts.
 */

import { Prisma, PrismaClient, type ProviderKind, type UserRole, type WorkMode } from "@prisma/client";
import { computeChainedHash } from "../src/lib/hash-chain";
import { COUNTRIES } from "../src/lib/countries";
import { DEMO_EMAIL_DOMAIN } from "../src/lib/demo-email";
import { publicationExpiry } from "../src/lib/mission-expiry";
import { CITIES_BY_COUNTRY } from "../src/lib/cities";
import { ARTISANS, CLIENTS, INDEPENDANTS, MANOEUVRES, type DemoClient, type DemoProvider, type MetierRef } from "./demo/demo-data";

const prisma = new PrismaClient();
const DRY = process.argv.includes("--dry");
const BATCH = "demo-2026-12";
const NGN_PER_XOF = 2.5;

const COUNTRY_NAME = Object.fromEntries(COUNTRIES.map((c) => [c.code, c.name]));
const DIAL = Object.fromEntries(COUNTRIES.map((c) => [c.code, c.dial]));
const MAIN_LANG: Record<string, { code: string; niveau: "natif" | "courant" }> = {
  BJ: { code: "fr", niveau: "courant" },
  TG: { code: "fr", niveau: "courant" },
  SN: { code: "fr", niveau: "courant" },
  CI: { code: "fr", niveau: "natif" },
  BF: { code: "fr", niveau: "courant" },
  NE: { code: "fr", niveau: "courant" },
  NG: { code: "en", niveau: "natif" },
};

// ── Utilitaires ──────────────────────────────────────────────────────────────────────────────

const slug = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");

const emailOf = (p: { firstname: string; lastname: string }) => `${slug(p.firstname)}.${slug(p.lastname)}@${DEMO_EMAIL_DOMAIN}`;

/** Numéro hors plan de numérotation (préfixe 0099) : il n'appartient à personne. */
const telOf = (country: string, n: number) => `${DIAL[country]}0099${String(n).padStart(4, "0")}`;

const money = (country: string, xof: number) => (country === "NG" ? Math.round((xof * NGN_PER_XOF) / 500) * 500 : xof);
const currencyOf = (country: string) => (country === "NG" ? "NGN" : "XOF");

const e = (g: "f" | "m", masc: string, fem: string) => (g === "f" ? fem : masc);

/** Âge plausible : 20 ans + années d'expérience + un écart fixe tiré de la clé. */
function birthDate(key: string, years: number): Date {
  const spread = [...key].reduce((a, c) => a + c.charCodeAt(0), 0) % 6;
  const age = Math.max(21, 20 + years + spread);
  return new Date(Date.UTC(2026 - age, (spread * 2) % 12, 1 + spread * 4));
}

const otherCities = (country: string, city: string) => (CITIES_BY_COUNTRY[country] ?? []).filter((c) => c !== city).slice(0, 2);

const UNIT_FR: Record<string, string> = { heure: "de l'heure", jour: "par jour", semaine: "par semaine", mois: "par mois", mission: "par prestation" };
const UNIT_EN: Record<string, string> = { heure: "per hour", jour: "per day", semaine: "per week", mois: "per month", mission: "per job" };
const MODE_FR: Record<string, string> = { presentiel: "sur place", distance: "à distance", hybride: "en hybride" };
const MODE_EN: Record<string, string> = { presentiel: "on site", distance: "remotely", hybride: "in a hybrid setup" };

// ── Catalogue ────────────────────────────────────────────────────────────────────────────────

type MetierRow = {
  id: string;
  libelle: string;
  categorieId: string;
  riskLevel: "low" | "medium" | "high";
  categorie: { libelle: string; secteur: string | null };
  services: { libelle: string }[];
};
let catalog: MetierRow[] = [];
const missing = new Set<string>();

function findMetier([cat, met]: MetierRef): MetierRow | null {
  const row = catalog.find((m) => m.categorie.libelle === cat && m.libelle === met) ?? null;
  if (!row) missing.add(`${cat} > ${met}`);
  return row;
}

// ── Textes de profil ─────────────────────────────────────────────────────────────────────────

type Kind = "independant" | "artisan" | "manoeuvre";

/** Présentation détaillée du profil (`Profile.overview`). */
function providerTexts(p: DemoProvider, kind: Kind, rayon: number): string {
  const en = p.country === "NG";
  const amount = money(p.country, p.rate);
  const modes = kind === "independant" ? p.modes ?? ["distance"] : ["presentiel"];
  const school = `${p.diploma.school}, ${p.diploma.year}`;
  // Métiers du bâtiment : le vocabulaire du chantier. Les autres artisans (atelier, salon,
  // garage, cuisine) travaillent à la commande, pas sur un chantier.
  const building = BUILDING_CATEGORIES.includes(p.metier[0]);

  if (en) {
    // Montant au format anglais (« NGN 15,000 »), jamais au format français (« 15 000 NGN »).
    const rate = `${currencyOf(p.country)} ${amount.toLocaleString("en-US")}`;
    const field = kind === "independant" ? "in this field" : kind === "artisan" ? "in my trade" : "in this line of work";
    const method =
      kind === "independant"
        ? `How I work: a written brief before we start, regular progress updates and deliverables approved one at a time. I work ${listEn(modes.map((m) => MODE_EN[m]), "or")}.`
        : kind === "artisan" && building
          ? `On every job: a site visit and a detailed quote before any work starts, quality materials, and a clean site at the end of each day. I work on site only, in ${p.city} and within ${rayon} km.`
          : kind === "artisan"
            ? `For every job: a conversation first to understand exactly what you need, a detailed quote, careful finishing and deadlines kept. I work in person only, in ${p.city} and within ${rayon} km.`
          : `Punctual, physically fit and used to working in a team, I follow the safety instructions on every job. I work on site in ${p.city} and the surrounding area.`;
    const description = [
      `Based in ${p.city} (${p.quartier}), ${COUNTRY_NAME[p.country]}, I have ${p.years} years of experience ${field}. ${p.spec}`,
      `What I offer: ${listEn(p.tags.map(lowerFirst))}.`,
      `Recent work for ${p.xp.client}: ${lowerFirst(p.xp.desc)}`,
      method,
      `Training: ${p.diploma.name} (${school}). Indicative rate: ${rate} ${UNIT_EN[p.unit]}, confirmed in a quote once I have the details of your request.`,
    ].join("\n\n");
    return description;
  }

  const rate = `${amount.toLocaleString("fr-FR")} ${currencyOf(p.country)}`;
  const method =
    kind === "independant"
      ? `Ma méthode : un cadrage écrit avant de commencer, des points d'étape réguliers et des livrables validés un à un. Je travaille ${listFr(modes.map((m) => MODE_FR[m]), "ou")}.`
      : kind === "artisan" && building
        ? `Sur chaque chantier : visite et devis détaillé avant d'intervenir, matériel de qualité, chantier propre en fin de journée. J'interviens uniquement sur place, à ${p.city} et dans un rayon de ${rayon} km.`
        : kind === "artisan"
          ? `Pour chaque prestation : un échange d'abord pour bien comprendre votre besoin, un devis détaillé, des finitions soignées et des délais tenus. Je travaille uniquement en présentiel, à ${p.city} et dans un rayon de ${rayon} km.`
        : `${e(p.g, "Ponctuel", "Ponctuelle")}, en bonne condition physique et ${e(p.g, "habitué", "habituée")} au travail en équipe, je respecte les consignes de sécurité sur chaque mission. Je travaille sur place, à ${p.city} et dans les environs.`;
  const description = [
    `${e(p.g, "Basé", "Basée")} à ${p.city} (${p.quartier}), ${COUNTRY_NAME[p.country]}, j'exerce depuis ${p.years} ans. ${p.spec}`,
    `Ce que je propose : ${listFr(p.tags.map(lowerFirst))}.`,
    `Réalisation récente (${p.xp.client}) : ${lowerFirst(p.xp.desc)}`,
    method,
    `Formation : ${p.diploma.name} (${school}). Tarif indicatif : ${rate} ${UNIT_FR[p.unit]}, confirmé par un devis une fois votre demande précisée.`,
  ].join("\n\n");
  return description;
}

/** Minuscule initiale, sauf sigle ou nom propre (« SQL », « Microsoft 365 », « Figma »). */
function lowerFirst(s: string): string {
  const word = s.split(/\s/)[0];
  if (word.length > 1 && (word === word.toUpperCase() || /[A-Z].*[A-Z]/.test(word) || KEEP_CASE.has(word))) return s;
  return s.charAt(0).toLowerCase() + s.slice(1);
}
const KEEP_CASE = new Set(["Python", "Figma", "Flutter", "Kotlin", "Firebase", "React", "Next.js", "Node.js", "PostgreSQL", "Linux", "Docker", "Microsoft", "Google", "Meta", "Facebook", "Instagram", "TikTok", "WhatsApp", "Premiere", "After", "Illustrator", "Photoshop", "ArchiCAD", "AutoCAD", "Windows", "Sage", "Power", "Hausa", "Casamance", "Agadez"]);

const BUILDING_CATEGORIES = ["BTP et Construction", "Énergie et Électricité"];
const listEn = (items: string[], last = "and") => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} ${last} ${items[items.length - 1]}`);
const listFr = (items: string[], last = "et") => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} ${last} ${items[items.length - 1]}`);

// ── Création ─────────────────────────────────────────────────────────────────────────────────

const stats = { users: 0, missions: 0, declarations: 0 };

async function upsertUser(data: {
  n: number;
  person: { firstname: string; lastname: string; country: string; city: string; quartier: string };
  role: UserRole;
  isProvider: boolean;
  dateNaissance: Date | null;
}) {
  const email = emailOf(data.person);
  const now = new Date();
  const base = {
    tel: telOf(data.person.country, data.n),
    telVerified: true,
    emailVerified: now,
    role: data.role,
    firstname: data.person.firstname,
    lastname: data.person.lastname,
    locale: data.person.country === "NG" ? "en" : "fr",
    country: data.person.country,
    city: data.person.city,
    locality: data.person.quartier,
    kycStatus: "verifie" as const,
    isProvider: data.isProvider,
    providerActivatedAt: data.isProvider ? now : null,
    cgvAcceptedAt: now,
    dateNaissance: data.dateNaissance,
    isDemo: true,
    demoBatch: BATCH,
    // Connexion récente, échelonnée : le badge « Disponible » (3 jours) s'éteint de lui-même
    // pour les comptes que personne ne pilote plus.
    lastSeenAt: new Date(now.getTime() - ((data.n * 7) % 48) * 3600 * 1000),
  };
  if (DRY) {
    console.log(`  [dry] ${data.role.padEnd(18)} ${email}`);
    return { id: `dry-${data.n}`, email };
  }
  const user = await prisma.user.upsert({
    where: { email },
    create: { email, ...base },
    // Ni le statut ni l'identifiant ne sont touchés : un compte suspendu par l'admin le reste.
    update: base,
    select: { id: true, email: true },
  });
  stats.users++;
  return user;
}

async function seedDeclarations(profileId: string, p: DemoProvider) {
  // Compte démo : ses déclarations sont refaites à chaque passage, pour que leur texte suive les
  // données. La chaîne (hash-chain.ts) repart de zéro et reste donc intègre. Jamais appliqué à un
  // compte réel : seul ce script, qui ne touche que des comptes démo, appelle cette fonction.
  await prisma.professionalDeclaration.deleteMany({ where: { profileId, profile: { user: { isDemo: true } } } });
  let previous: string | null = null;
  const en = p.country === "NG";
  const period = `${p.xp.from}${p.xp.to ? ` – ${p.xp.to}` : en ? " – present" : " – en cours"}`;
  const blocks = [
    {
      declarationType: "experience" as const,
      label: p.xp.role,
      text: en
        ? `I declare on my honour the following experience: ${p.xp.role} for ${p.xp.client} (${period}). ${p.xp.desc}`
        : `Je déclare sur l'honneur l'expérience suivante : ${p.xp.role} pour ${p.xp.client} (${period}). ${p.xp.desc}`,
    },
    {
      declarationType: "qualification" as const,
      label: p.diploma.name,
      text: en
        ? `I declare on my honour that I hold the following qualification: ${p.diploma.name}, ${p.diploma.school}, ${p.diploma.year}.`
        : `Je déclare sur l'honneur détenir la qualification suivante : ${p.diploma.name}, ${p.diploma.school}, ${p.diploma.year}.`,
    },
  ];
  for (const b of blocks) {
    const currentHash = computeChainedHash(previous, { profileId, declarationTextSnapshot: b.text, declarationType: b.declarationType });
    await prisma.professionalDeclaration.create({
      data: {
        profileId,
        declarationType: b.declarationType,
        label: b.label,
        declarationTextSnapshot: b.text,
        previousHash: previous,
        currentHash,
        ...(b.declarationType === "experience"
          ? {
              experiences: {
                create: {
                  clientType: /^(Famille|Boutique)/.test(p.xp.client) ? "INDIVIDUAL" : "COMPANY",
                  clientName: p.xp.client,
                  role: p.xp.role,
                  domain: p.metier[1],
                  description: p.xp.desc,
                  startDate: p.xp.from,
                  endDate: p.xp.to ?? null,
                },
              },
            }
          : {
              diplomas: {
                create: { qualificationName: p.diploma.name, institution: p.diploma.school, year: p.diploma.year, country: p.country, specialty: p.metier[1] },
              },
            }),
      },
    });
    previous = currentHash;
    stats.declarations++;
  }
}

async function seedProvider(p: DemoProvider, n: number, kind: Kind) {
  const role: UserRole = kind === "independant" ? "expert_digital" : kind;
  const providerKind: ProviderKind = kind;
  const user = await upsertUser({ n, person: p, role, isProvider: true, dateNaissance: birthDate(p.key, p.years) });
  const metier = findMetier(p.metier);
  const secondary = (p.secondary ?? []).map(findMetier).filter((m): m is MetierRow => !!m && m.id !== metier?.id).slice(0, 2);
  const rayon = kind === "independant" ? 50 : kind === "artisan" ? 30 : 15;
  // Bio courte des cartes dans `description`, présentation détaillée dans `overview` — les deux
  // champs du formulaire (onglet Présentation). Compétences : celles du CATALOGUE du métier, comme
  // le formulaire l'impose depuis le 2026-12-28 ; le détail déclaré reste dans la présentation.
  const overview = providerTexts(p, kind, rayon);
  const description = p.bio;
  const tags = metier?.services.map((s) => s.libelle).slice(0, 6) ?? p.tags.slice(0, 6);
  const workModes: WorkMode[] = kind === "independant" ? p.modes ?? ["distance"] : ["presentiel"];
  const languages = [MAIN_LANG[p.country], ...(p.extraLangs ?? [])].filter((l, i, all) => all.findIndex((x) => x.code === l.code) === i);

  const data = {
    isDefault: true,
    mainDomain: metier?.libelle ?? p.metier[1],
    metierId: metier?.id ?? null,
    secondaryMetierIds: secondary.map((m) => m.id),
    secondaryDomain: secondary[0]?.libelle ?? null,
    sector: metier?.categorie.libelle ?? p.metier[0],
    indicativeRate: money(p.country, p.rate),
    tarifUnite: p.unit,
    declaredExperienceYears: p.years,
    declaredLevel: p.level,
    tags,
    title: p.title,
    providerKind,
    overview,
    description,
    zonePays: p.country,
    zoneVille: p.city,
    quartier: p.quartier,
    zoneRayonKm: rayon,
    // Artisans et manœuvres : leur ville seulement, cohérente avec le rayon (30 / 15 km).
    coverageZones: [p.city, ...(kind === "independant" ? otherCities(p.country, p.city) : [])],
    workModes,
    availability: (kind === "manoeuvre" ? "temps_plein" : p.level === "expert" ? "temps_partiel" : "ponctuel") as "temps_plein" | "temps_partiel" | "ponctuel",
    deplacement: kind === "independant" ? ["voiture"] : kind === "artisan" ? ["moto"] : ["moto", "pied"],
    modeContact: "flexwork",
    currency: currencyOf(p.country),
    languages: languages as unknown as Prisma.InputJsonValue,
  };
  if (DRY) return;
  const profile = await prisma.profile.upsert({
    where: { userId_label: { userId: user.id, label: "Principal" } },
    create: { userId: user.id, label: "Principal", ...data },
    update: data,
    select: { id: true },
  });
  await seedDeclarations(profile.id, p);
}

async function seedClient(c: DemoClient, n: number) {
  const user = await upsertUser({ n, person: c, role: "client", isProvider: false, dateNaissance: null });
  if (DRY) return;
  const clientData = {
    profession: c.profession,
    clientType: c.clientType,
    company: c.company ?? null,
    sector: c.sector ?? null,
    languages: c.country === "NG" ? ["en"] : ["fr"],
    currency: currencyOf(c.country),
  };
  await prisma.clientProfile.upsert({ where: { userId: user.id }, create: { userId: user.id, ...clientData }, update: clientData });

  const m = c.mission;
  const metier = findMetier(m.metier);
  const isTime = m.budgetType === "RATE";
  const timeRate = isTime ? money(c.country, m.timeRate!) : null;
  const budget = isTime ? timeRate! * m.timeMaxQuantity! : m.budget ? money(c.country, m.budget) : 0;
  const imposed = !isTime && m.model ? m.model : null;
  const riskLevel = metier?.riskLevel ?? "low";
  const now = new Date();

  const data = {
    description: m.description,
    domaine: metier?.libelle ?? m.metier[1],
    categorieId: metier?.categorieId ?? null,
    metierId: metier?.id ?? null,
    mode: m.mode,
    pays: c.country,
    ville: c.city,
    quartier: c.quartier,
    urgent: m.urgent ?? false,
    materiel: m.materiel ?? null,
    cahierDesCharges: m.cahierDesCharges ?? null,
    budget,
    currency: currencyOf(c.country),
    delaiJours: m.delaiJours,
    riskLevel,
    insuranceRequired: riskLevel === "high",
    professionalType: m.professionalType,
    requiredLevel: m.level ?? null,
    budgetType: m.budgetType,
    financingModeKey: isTime ? m.model! : null,
    imposedFinancingModeKey: imposed,
    clientJalons: m.jalons && m.budgetType === "QUOTE" ? (m.jalons as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
    timeRate,
    timeMaxQuantity: isTime ? m.timeMaxQuantity! : null,
    attendanceValidation: isTime ? ("partielle" as const) : null,
    validationMode: "client" as const,
    tags: m.tags,
    status: "publiee" as const,
    dureePublicationJours: 30,
    dateExpiration: publicationExpiry(now, 30),
  };

  const existing = await prisma.mission.findFirst({ where: { clientId: user.id, titre: m.titre }, select: { id: true, status: true } });
  if (existing) {
    // Une mission déjà engagée (candidat retenu, contrat…) n'est pas réécrite.
    if (existing.status === "publiee" || existing.status === "annonce_close" || existing.status === "expiree_sans_attribution") {
      await prisma.mission.update({ where: { id: existing.id }, data });
    }
  } else {
    await prisma.mission.create({ data: { clientId: user.id, titre: m.titre, ...data } });
  }
  stats.missions++;
}

async function main() {
  const total = INDEPENDANTS.length + ARTISANS.length + MANOEUVRES.length + CLIENTS.length;
  console.log(`🎭 Comptes démo (${BATCH}) — ${total} comptes${DRY ? " [simulation]" : ""}\n`);

  catalog = (await prisma.metier.findMany({
    select: {
      id: true,
      libelle: true,
      categorieId: true,
      riskLevel: true,
      categorie: { select: { libelle: true, secteur: true } },
      services: { select: { libelle: true }, orderBy: { libelle: "asc" } },
    },
  })) as MetierRow[];
  if (catalog.length === 0) throw new Error("Catalogue vide : lancer d'abord `npm run db:seed`.");

  let n = 0;
  for (const c of CLIENTS) await seedClient(c, ++n);
  console.log(`  ✅ ${CLIENTS.length} clients et leurs missions`);
  for (const p of INDEPENDANTS) await seedProvider(p, ++n, "independant");
  console.log(`  ✅ ${INDEPENDANTS.length} prestataires indépendants`);
  for (const p of ARTISANS) await seedProvider(p, ++n, "artisan");
  console.log(`  ✅ ${ARTISANS.length} artisans`);
  for (const p of MANOEUVRES) await seedProvider(p, ++n, "manoeuvre");
  console.log(`  ✅ ${MANOEUVRES.length} manœuvres`);

  if (missing.size) {
    console.warn(`\n⚠️  Métiers absents du catalogue (profil gardé avec le libellé seul) :\n  - ${[...missing].join("\n  - ")}`);
  }
  console.log(`\nTerminé : ${stats.users} comptes, ${stats.missions} missions, ${stats.declarations} déclarations.`);
  console.log("Pilotage : /admin/comptes-demo (superviseur).");
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
