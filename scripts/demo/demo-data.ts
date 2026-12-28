// Données des 100 comptes de démonstration (2026-12-28) — lues par scripts/seed-demo.ts.
//
// Tout est fictif : noms, quartiers et références. Les téléphones sont hors plan de numérotation
// (préfixe 0099) et les e-mails sur un domaine réservé (src/lib/demo-email.ts) : aucun message
// ne peut atteindre une vraie personne.
//
// Métiers : [catégorie, métier] tels qu'ils figurent dans le catalogue (prisma/seed-catalog.ts).
// Un métier introuvable n'empêche pas la création : le profil garde son libellé sans lien.

export type Country = "BJ" | "TG" | "SN" | "CI" | "BF" | "NE" | "NG";
export type MetierRef = [categorie: string, metier: string];
export type Level = "debutant" | "intermediaire" | "senior" | "expert";
export type Unit = "heure" | "jour" | "semaine" | "mois" | "mission";

export type DemoProvider = {
  key: string;
  g: "f" | "m";
  firstname: string;
  lastname: string;
  country: Country;
  city: string;
  quartier: string;
  metier: MetierRef;
  /** Artisans : deux métiers secondaires (src/lib/metier-eligibility.ts). */
  secondary?: MetierRef[];
  title: string;
  /** Bio courte des cartes (`Profile.description`) : [Métier + spécialité]. [Livrable + outil]. 140 caractères au plus. */
  bio: string;
  /** Compétences détaillées, reprises dans la présentation longue (les étiquettes viennent du catalogue). */
  tags: string[];
  years: number;
  level: Level;
  rate: number; // en XOF (converti pour le Nigeria)
  unit: Unit;
  /** Ce qui distingue ce prestataire — une ou deux phrases concrètes. */
  spec: string;
  /** Expérience déclarée phare. */
  xp: { client: string; role: string; desc: string; from: string; to?: string };
  diploma: { name: string; school: string; year: number };
  /** Indépendants : modes acceptés (artisans et manœuvres : présentiel imposé). */
  modes?: ("presentiel" | "distance" | "hybride")[];
  extraLangs?: { code: string; niveau: "debutant" | "intermediaire" | "courant" | "natif" }[];
};

export type DemoClient = {
  key: string;
  g: "f" | "m";
  firstname: string;
  lastname: string;
  country: Country;
  city: string;
  quartier: string;
  clientType: "particulier" | "entreprise" | "association" | "administration";
  profession: string;
  company?: string;
  sector?: string;
  mission: DemoMission;
};

export type DemoMission = {
  titre: string;
  description: string;
  metier: MetierRef;
  professionalType: "EXPERT_DIGITAL" | "ARTISAN" | "MANOEUVRE";
  mode: "presentiel" | "distance" | "hybride";
  /** FIXED = prix fixe ; QUOTE = demande de devis ; RATE = au temps (modèle S2*). */
  budgetType: "FIXED" | "QUOTE" | "RATE";
  /** Modèle de paiement : imposé (F2, J1, J3, J4, S1) ou au temps (S2H, S2J, S2W, S2M). Absent = libre. */
  model?: "F2" | "J1" | "J3" | "J4" | "S1" | "S2H" | "S2J" | "S2W" | "S2M";
  budget?: number;
  budgetMin?: number;
  budgetMax?: number;
  timeRate?: number;
  timeMaxQuantity?: number;
  delaiJours: number;
  level?: string;
  tags: string[];
  materiel?: "client" | "prestataire" | "mixte";
  urgent?: boolean;
  jalons?: { description: string; echeance?: string }[];
  cahierDesCharges?: string;
};

// ─────────────────────────────── 25 prestataires indépendants ─────────────────────────────────

export const INDEPENDANTS: DemoProvider[] = [
  {
    key: "ind01", g: "m", firstname: "Rodrigue", lastname: "Hounkpatin", country: "BJ", city: "Cotonou", quartier: "Haie Vive",
    metier: ["Digital et Informatique", "Développement web"], title: "Développeur web full-stack (React, Node.js)", bio: "Développeur web full-stack spécialisé en sites e-commerce. Boutiques en ligne avec paiement mobile, livrées sous Next.js.",
    tags: ["React", "Next.js", "Node.js", "PostgreSQL", "API REST", "Intégration paiement mobile"], years: 7, level: "senior", rate: 45000, unit: "jour",
    spec: "J'ai livré une quinzaine de sites et d'applications web pour des PME béninoises, dont deux boutiques en ligne avec paiement mobile.",
    xp: { client: "Groupe scolaire Les Lauriers", role: "Développeur principal", desc: "Plateforme d'inscription et de paiement des frais de scolarité en ligne, 1 200 familles utilisatrices.", from: "2023-02", to: "2023-09" },
    diploma: { name: "Licence en informatique", school: "IFRI — Université d'Abomey-Calavi", year: 2017 }, modes: ["distance", "hybride", "presentiel"],
    extraLangs: [{ code: "en", niveau: "courant" }],
  },
  {
    key: "ind02", g: "f", firstname: "Mariam", lastname: "Diallo", country: "SN", city: "Dakar", quartier: "Mermoz",
    metier: ["Digital et Informatique", "Développement mobile"], title: "Développeuse mobile Flutter & Kotlin", bio: "Développeuse mobile spécialisée en applis hors ligne. Applications Android fluides en 3G, publiées sur le Play Store.",
    tags: ["Flutter", "Kotlin", "Firebase", "Publication Play Store", "Mode hors ligne", "UX mobile"], years: 5, level: "senior", rate: 50000, unit: "jour",
    spec: "Spécialisée dans les applications qui fonctionnent avec une connexion faible : synchronisation hors ligne, données légères.",
    xp: { client: "Coopérative Jappo", role: "Développeuse mobile", desc: "Application de collecte pour 300 agents terrain, synchronisée hors ligne.", from: "2022-05", to: "2023-03" },
    diploma: { name: "Master génie logiciel", school: "École Supérieure Polytechnique de Dakar", year: 2019 }, modes: ["distance", "hybride"],
    extraLangs: [{ code: "wo", niveau: "natif" }, { code: "en", niveau: "courant" }],
  },
  {
    key: "ind03", g: "f", firstname: "Akossiwa", lastname: "Mensah", country: "TG", city: "Lomé", quartier: "Tokoin",
    metier: ["Digital et Informatique", "Design et UX/UI"], title: "Designer UX/UI — interfaces web et mobiles", bio: "Designer UX/UI spécialisée en applications mobiles et sites vitrines. Maquettes prêtes à développer, livrées sur Figma.",
    tags: ["Figma", "Design system", "Prototypage", "Tests utilisateurs", "Accessibilité", "Maquettes responsive"], years: 6, level: "senior", rate: 40000, unit: "jour",
    spec: "Je conçois des parcours simples pour des utilisateurs peu habitués au numérique, testés sur le terrain avant développement.",
    xp: { client: "Microfinance Espoir", role: "Designer UX", desc: "Refonte du parcours de demande de crédit mobile : taux d'abandon divisé par deux.", from: "2023-01", to: "2023-06" },
    diploma: { name: "Licence en design graphique", school: "Université de Lomé", year: 2018 }, modes: ["distance", "hybride"],
    extraLangs: [{ code: "ee", niveau: "natif" }, { code: "en", niveau: "intermediaire" }],
  },
  {
    key: "ind04", g: "m", firstname: "Yao", lastname: "Kouassi", country: "CI", city: "Abidjan", quartier: "Cocody Angré",
    metier: ["Digital et Informatique", "Marketing digital"], title: "Consultant marketing digital & publicité en ligne", bio: "Consultant marketing digital spécialisé en publicité Meta et Google. Campagnes qui génèrent des clients, avec rapport mensuel.",
    tags: ["Meta Ads", "Google Ads", "Stratégie de contenu", "Tunnel de vente", "Analytics", "WhatsApp Business"], years: 8, level: "expert", rate: 55000, unit: "jour",
    spec: "J'accompagne des marques ivoiriennes du commerce et de la restauration pour transformer leurs abonnés en clients mesurables.",
    xp: { client: "Chaîne de restaurants Le Maquis Moderne", role: "Responsable acquisition", desc: "Campagnes multi-canal sur 4 restaurants, +38 % de commandes en ligne en six mois.", from: "2022-01", to: "2023-12" },
    diploma: { name: "Master marketing et communication", school: "INP-HB Yamoussoukro", year: 2016 }, modes: ["distance", "hybride", "presentiel"],
  },
  {
    key: "ind05", g: "m", firstname: "Chukwuemeka", lastname: "Okafor", country: "NG", city: "Lagos", quartier: "Yaba",
    metier: ["Digital et Informatique", "Data et intelligence artificielle"], title: "Data scientist — dashboards and forecasting models", bio: "Data scientist specialised in retail and logistics. Clear Power BI dashboards and sales forecasts built from your data.",
    tags: ["Python", "SQL", "Power BI", "Machine learning", "Sales forecasting", "Data cleaning"], years: 6, level: "senior", rate: 60000, unit: "jour",
    spec: "I turn messy spreadsheets into clear dashboards and forecasting models for retail and logistics companies.",
    xp: { client: "FreshCart Logistics", role: "Data scientist", desc: "Demand forecasting model across 40 outlets, stock-outs reduced by 25%.", from: "2022-06", to: "2023-11" },
    diploma: { name: "BSc Computer Science", school: "University of Lagos", year: 2017 }, modes: ["distance", "hybride"],
    extraLangs: [{ code: "en", niveau: "natif" }, { code: "ig", niveau: "natif" }],
  },
  {
    key: "ind06", g: "m", firstname: "Abdoul Aziz", lastname: "Ouédraogo", country: "BF", city: "Ouagadougou", quartier: "Ouaga 2000",
    metier: ["Digital et Informatique", "Cybersécurité"], title: "Consultant cybersécurité — audit et sensibilisation", bio: "Consultant cybersécurité pour PME et ONG. Audit complet et plan d'action concret, avec formation de vos équipes.",
    tags: ["Audit de sécurité", "Tests d'intrusion", "Politique de mots de passe", "Sauvegardes", "Sensibilisation phishing", "ISO 27001"], years: 9, level: "expert", rate: 65000, unit: "jour",
    spec: "J'audite les systèmes des PME et des ONG et je forme leurs équipes aux bons réflexes, sans jargon.",
    xp: { client: "ONG Santé Sahel", role: "Auditeur sécurité", desc: "Audit complet du système d'information et plan de remédiation sur 12 mois.", from: "2023-03", to: "2023-05" },
    diploma: { name: "Master sécurité des systèmes d'information", school: "Université Joseph Ki-Zerbo", year: 2015 }, modes: ["distance", "hybride", "presentiel"],
  },
  {
    key: "ind07", g: "m", firstname: "Ibrahim", lastname: "Maïga", country: "NE", city: "Niamey", quartier: "Plateau",
    metier: ["Digital et Informatique", "Cloud et DevOps"], title: "Ingénieur cloud & DevOps", bio: "Ingénieur DevOps spécialisé en mise en ligne fiable. Déploiement automatique, supervision et sauvegardes testées sous Docker.",
    tags: ["Linux", "Docker", "CI/CD", "AWS", "Supervision", "Sauvegardes automatisées"], years: 5, level: "senior", rate: 50000, unit: "jour",
    spec: "Je mets en ligne et je fiabilise les applications : déploiement automatique, supervision et sauvegardes testées.",
    xp: { client: "Agence Sahel Digital", role: "Ingénieur DevOps", desc: "Migration de 12 sites clients vers une infrastructure conteneurisée, temps d'arrêt quasi nul.", from: "2022-09", to: "2023-04" },
    diploma: { name: "Licence réseaux et télécommunications", school: "Université Abdou Moumouni", year: 2018 }, modes: ["distance"],
    extraLangs: [{ code: "ha", niveau: "courant" }],
  },
  {
    key: "ind08", g: "f", firstname: "Nafissatou", lastname: "Sow", country: "SN", city: "Thiès", quartier: "Grand Thiès",
    metier: ["Digital et Informatique", "Support informatique"], title: "Technicienne support informatique & bureautique", bio: "Technicienne support informatique pour petites structures. Dépannage à distance ou sur site, avec compte rendu écrit.",
    tags: ["Dépannage PC", "Microsoft 365", "Imprimantes réseau", "Installation logiciels", "Assistance à distance", "Formation utilisateurs"], years: 4, level: "intermediaire", rate: 4000, unit: "heure",
    spec: "J'assure l'assistance informatique de petites structures, à distance ou sur site, avec un suivi écrit de chaque intervention.",
    xp: { client: "Cabinet notarial Ndiaye", role: "Support informatique", desc: "Maintenance de 15 postes et mise en place de la messagerie professionnelle.", from: "2021-10" },
    diploma: { name: "BTS informatique de gestion", school: "Lycée technique de Thiès", year: 2020 }, modes: ["distance", "hybride", "presentiel"],
    extraLangs: [{ code: "wo", niveau: "natif" }],
  },
  {
    key: "ind09", g: "m", firstname: "Komi", lastname: "Agbeko", country: "TG", city: "Lomé", quartier: "Bè",
    metier: ["Digital et Informatique", "Réseaux et systèmes"], title: "Administrateur réseaux et systèmes", bio: "Administrateur réseaux pour bureaux, écoles et hôtels. Wi-Fi stable et sécurisé, du câblage au pare-feu.",
    tags: ["Câblage réseau", "Wi-Fi entreprise", "Pare-feu", "Windows Server", "VPN", "Vidéosurveillance IP"], years: 10, level: "expert", rate: 55000, unit: "jour",
    spec: "J'installe et j'administre les réseaux de bureaux, d'écoles et d'hôtels, du câblage jusqu'à la sécurité.",
    xp: { client: "Hôtel Le Belvédère", role: "Administrateur réseau", desc: "Réseau Wi-Fi de 80 chambres et séparation réseau clients / administration.", from: "2022-02", to: "2022-07" },
    diploma: { name: "Licence professionnelle réseaux", school: "Université de Kara", year: 2014 }, modes: ["hybride", "presentiel", "distance"],
  },
  {
    key: "ind10", g: "f", firstname: "Grâce", lastname: "Adjovi", country: "BJ", city: "Porto-Novo", quartier: "Ouando",
    metier: ["Digital et Informatique", "Production multimédia"], title: "Monteuse vidéo & motion designer", bio: "Monteuse vidéo spécialisée en formats courts. Vidéos réseaux sociaux sous-titrées, livrées sous Premiere Pro.",
    tags: ["Premiere Pro", "After Effects", "Motion design", "Sous-titrage", "Vidéos réseaux sociaux", "Étalonnage"], years: 5, level: "senior", rate: 35000, unit: "jour",
    spec: "Je produis des vidéos courtes qui expliquent un service en moins d'une minute, avec sous-titres en français et en fon.",
    xp: { client: "Festival Porto-Novo Culture", role: "Monteuse vidéo", desc: "Clips promotionnels et résumé quotidien du festival, 200 000 vues cumulées.", from: "2023-07", to: "2023-08" },
    diploma: { name: "Diplôme en audiovisuel", school: "ISMA Cotonou", year: 2019 }, modes: ["distance", "hybride"],
    extraLangs: [{ code: "fon", niveau: "natif" }],
  },
  {
    key: "ind11", g: "m", firstname: "Moussa", lastname: "Coulibaly", country: "CI", city: "Bouaké", quartier: "Commerce",
    metier: ["Administration et Gestion", "Comptabilité"], title: "Comptable indépendant — PME et associations", bio: "Comptable indépendant pour PME et associations. Comptabilité SYSCOHADA à jour et point de trésorerie chaque mois.",
    tags: ["Tenue de comptabilité", "SYSCOHADA", "Déclarations fiscales", "Paie", "États financiers", "Sage"], years: 12, level: "expert", rate: 150000, unit: "mois",
    spec: "Je tiens la comptabilité de PME et d'associations selon le SYSCOHADA, avec un point mensuel clair sur la trésorerie.",
    xp: { client: "Coopérative anacarde de Bouaké", role: "Comptable", desc: "Tenue complète, clôture annuelle et préparation de l'audit pour 600 membres.", from: "2019-01" },
    diploma: { name: "DECF — comptabilité et finance", school: "Université Alassane Ouattara", year: 2011 }, modes: ["hybride", "presentiel", "distance"],
  },
  {
    key: "ind12", g: "f", firstname: "Fatimata", lastname: "Zongo", country: "BF", city: "Bobo-Dioulasso", quartier: "Koko",
    metier: ["Administration et Gestion", "Gestion de projet"], title: "Cheffe de projet — développement et ONG", bio: "Cheffe de projet spécialisée en projets financés par des bailleurs. Pilotage complet, du cadre logique au rapport final.",
    tags: ["Cadre logique", "Suivi-évaluation", "Planification", "Rapports bailleurs", "Gestion budgétaire", "Coordination d'équipe"], years: 9, level: "expert", rate: 60000, unit: "jour",
    spec: "Je pilote des projets financés par des bailleurs, du cadre logique au rapport final, en gardant l'équipe terrain au centre.",
    xp: { client: "ONG Eau Pour Tous", role: "Coordinatrice de projet", desc: "Projet de 25 forages sur 3 ans, livré dans le budget.", from: "2020-03", to: "2023-03" },
    diploma: { name: "Master gestion de projets", school: "Institut 2iE", year: 2014 }, modes: ["hybride", "presentiel", "distance"],
  },
  {
    key: "ind13", g: "f", firstname: "Adaeze", lastname: "Nwosu", country: "NG", city: "Abuja", quartier: "Wuse 2",
    metier: ["Administration et Gestion", "Ressources humaines"], title: "HR consultant — recruitment and organisation", bio: "HR consultant specialised in growing companies. Structured recruitment, clear job descriptions and a proper onboarding plan.",
    tags: ["Recruitment", "Job descriptions", "Structured interviews", "Salary scales", "Onboarding", "Staff handbook"], years: 7, level: "senior", rate: 50000, unit: "jour",
    spec: "I help growing companies hire well: clear job descriptions, structured interviews and proper onboarding.",
    xp: { client: "GreenField Agro", role: "HR consultant", desc: "Recruited 18 staff and wrote a job description for every role.", from: "2023-01", to: "2023-07" },
    diploma: { name: "MSc Human Resource Management", school: "University of Abuja", year: 2016 }, modes: ["distance", "hybride"],
    extraLangs: [{ code: "en", niveau: "natif" }],
  },
  {
    key: "ind14", g: "m", firstname: "Serge", lastname: "Kpadé", country: "BJ", city: "Abomey-Calavi", quartier: "Godomey",
    metier: ["Communication et Marketing", "Graphisme"], title: "Graphiste — identité visuelle et supports imprimés", bio: "Graphiste spécialisé en identité visuelle. Logo, charte et supports imprimés, livrés en fichiers Illustrator.",
    tags: ["Logo", "Charte graphique", "Illustrator", "Photoshop", "Affiches et flyers", "Packaging"], years: 8, level: "senior", rate: 30000, unit: "jour",
    spec: "Je crée des identités visuelles qui restent lisibles aussi bien sur une enseigne que sur un écran de téléphone.",
    xp: { client: "Savonnerie Bio Calavi", role: "Graphiste", desc: "Logo, étiquettes et packaging d'une gamme de 8 produits.", from: "2023-04", to: "2023-05" },
    diploma: { name: "Licence arts graphiques", school: "Université d'Abomey-Calavi", year: 2016 }, modes: ["distance", "hybride"],
  },
  {
    key: "ind15", g: "f", firstname: "Aminata", lastname: "Ba", country: "SN", city: "Saint-Louis", quartier: "Sor",
    metier: ["Communication et Marketing", "Rédaction"], title: "Rédactrice web & conceptrice-rédactrice", bio: "Rédactrice web spécialisée en pages de vente et fiches produits. Textes clairs qui font agir, en français et en anglais.",
    tags: ["Rédaction web", "Fiches produits", "Articles de blog", "Newsletters", "Relecture", "Ton de marque"], years: 6, level: "senior", rate: 25000, unit: "jour",
    spec: "J'écris des textes clairs qui donnent envie d'agir : pages de site, fiches produits, newsletters et rapports.",
    xp: { client: "Agence touristique Fleuve Évasion", role: "Rédactrice", desc: "Contenus du site et 40 articles de blog en français et en anglais.", from: "2022-03", to: "2022-12" },
    diploma: { name: "Master lettres modernes", school: "Université Gaston Berger", year: 2017 }, modes: ["distance"],
    extraLangs: [{ code: "en", niveau: "courant" }, { code: "wo", niveau: "natif" }],
  },
  {
    key: "ind16", g: "m", firstname: "Kofi", lastname: "Amegah", country: "TG", city: "Kpalimé", quartier: "Centre",
    metier: ["Communication et Marketing", "Vidéo"], title: "Vidéaste & photographe événementiel", bio: "Vidéaste et photographe pour entreprises et événements. Films et photos prêts à publier, tournés avec drone si besoin.",
    tags: ["Tournage", "Drone", "Photo produit", "Montage", "Interviews", "Reportage"], years: 7, level: "senior", rate: 60000, unit: "mission",
    spec: "Je filme et je photographie entreprises et événements, du repérage à la livraison des fichiers prêts à publier.",
    xp: { client: "Coopérative café-cacao des Plateaux", role: "Vidéaste", desc: "Film documentaire de 12 minutes sur la filière, diffusé aux acheteurs européens.", from: "2023-09", to: "2023-10" },
    diploma: { name: "Certificat en réalisation audiovisuelle", school: "Centre de formation audiovisuelle de Lomé", year: 2017 }, modes: ["presentiel", "hybride"],
  },
  {
    key: "ind17", g: "f", firstname: "Aïcha", lastname: "Touré", country: "CI", city: "Abidjan", quartier: "Plateau",
    metier: ["Communication et Marketing", "Communication digitale"], title: "Community manager & stratège réseaux sociaux", bio: "Community manager spécialisée en marques locales. Calendrier éditorial, publications et rapport mensuel des résultats.",
    tags: ["Community management", "Calendrier éditorial", "Facebook", "Instagram", "TikTok", "Modération"], years: 5, level: "senior", rate: 180000, unit: "mois",
    spec: "J'anime les réseaux sociaux de marques locales avec un calendrier éditorial et un rapport mensuel des résultats.",
    xp: { client: "Boutique Wax & Co", role: "Community manager", desc: "Animation Instagram et TikTok, communauté passée de 3 000 à 25 000 abonnés.", from: "2022-01" },
    diploma: { name: "Licence communication", school: "ISTC Polytechnique Abidjan", year: 2018 }, modes: ["distance", "hybride"],
  },
  {
    key: "ind18", g: "m", firstname: "Hamidou", lastname: "Sawadogo", country: "BF", city: "Ouagadougou", quartier: "Gounghin",
    metier: ["Communication et Marketing", "SEO"], title: "Consultant SEO & référencement local", bio: "Consultant SEO spécialisé en référencement local. Fiche Google et site optimisés pour sortir en tête sur Google Maps.",
    tags: ["Audit SEO", "Google Business Profile", "Mots-clés", "SEO technique", "Netlinking", "Rapports mensuels"], years: 4, level: "intermediaire", rate: 30000, unit: "jour",
    spec: "J'aide les commerces et les cliniques à apparaître en tête des recherches locales et sur Google Maps.",
    xp: { client: "Clinique Dentaire du Faso", role: "Consultant SEO", desc: "Fiche Google optimisée et site retravaillé : appels entrants multipliés par trois.", from: "2023-02", to: "2023-08" },
    diploma: { name: "Licence informatique", school: "Université Nazi Boni", year: 2020 }, modes: ["distance"],
  },
  {
    key: "ind19", g: "f", firstname: "Rachidatou", lastname: "Issoufou", country: "NE", city: "Niamey", quartier: "Koira Kano",
    metier: ["Droit et Conseil professionnel", "Conseil juridique"], title: "Juriste d'affaires — contrats et création d'entreprise", bio: "Juriste d'affaires spécialisée en droit OHADA. Contrats, statuts et pactes d'associés rédigés et relus sous 5 jours.",
    tags: ["Rédaction de contrats", "Statuts de société", "Droit OHADA", "Droit du travail", "Conformité", "Recouvrement amiable"], years: 8, level: "expert", rate: 70000, unit: "mission",
    spec: "Je rédige et je relis les contrats des entrepreneurs et j'accompagne la création de sociétés selon le droit OHADA.",
    xp: { client: "Start-up AgriTech Niger", role: "Juriste conseil", desc: "Statuts, pacte d'associés et contrats fournisseurs d'une jeune entreprise.", from: "2023-05", to: "2023-06" },
    diploma: { name: "Master droit des affaires", school: "Université Abdou Moumouni", year: 2015 }, modes: ["distance", "hybride", "presentiel"],
    extraLangs: [{ code: "ha", niveau: "natif" }, { code: "en", niveau: "intermediaire" }],
  },
  {
    key: "ind20", g: "m", firstname: "Olumide", lastname: "Adeyemi", country: "NG", city: "Ibadan", quartier: "Bodija",
    metier: ["Droit et Conseil professionnel", "Fiscalité"], title: "Tax consultant — small business taxation", bio: "Tax consultant specialised in small businesses. Tax returns filed on time and full support during tax audits.",
    tags: ["Tax returns", "VAT", "Tax planning", "Tax audits", "Small business advice", "Payroll"], years: 11, level: "expert", rate: 65000, unit: "jour",
    spec: "I prepare tax returns and represent small businesses during tax audits, with a clear yearly calendar.",
    xp: { client: "Ibadan Furniture Makers", role: "Tax consultant", desc: "Brought 3 financial years into tax compliance and supported the client through an audit.", from: "2022-04", to: "2022-10" },
    diploma: { name: "ACA — Chartered Accountant", school: "ICAN Nigeria", year: 2013 }, modes: ["distance", "hybride"],
    extraLangs: [{ code: "en", niveau: "natif" }, { code: "yo", niveau: "natif" }],
  },
  {
    key: "ind21", g: "f", firstname: "Clarisse", lastname: "Gbaguidi", country: "BJ", city: "Parakou", quartier: "Albarika",
    metier: ["Enseignement et Formation", "Formation entreprise"], title: "Formatrice en entreprise — vente et relation client", bio: "Formatrice en vente et relation client. Ateliers pratiques avec mises en situation et suivi des équipes à un mois.",
    tags: ["Techniques de vente", "Accueil client", "Gestion des réclamations", "Ingénierie de formation", "Animation d'atelier", "Évaluation"], years: 10, level: "expert", rate: 80000, unit: "jour",
    spec: "J'anime des formations pratiques pour les équipes commerciales et d'accueil, avec mises en situation et suivi à un mois.",
    xp: { client: "Banque régionale du Nord", role: "Formatrice", desc: "Parcours relation client pour 60 agents de guichet.", from: "2023-01", to: "2023-04" },
    diploma: { name: "Master sciences de l'éducation", school: "Université de Parakou", year: 2013 }, modes: ["presentiel", "hybride", "distance"],
  },
  {
    key: "ind22", g: "m", firstname: "Pape", lastname: "Ndiaye", country: "SN", city: "Dakar", quartier: "Point E",
    metier: ["Enseignement et Formation", "Langues"], title: "Formateur d'anglais professionnel & traducteur", bio: "Formateur d'anglais professionnel. Cours individuels ou en groupe pour réunions, e-mails et présentations, en ligne ou sur site.",
    tags: ["Anglais des affaires", "Préparation TOEIC", "Traduction FR-EN", "Cours en ligne", "Présentations orales", "Rédaction d'e-mails"], years: 9, level: "expert", rate: 10000, unit: "heure",
    spec: "J'aide les professionnels à travailler en anglais : réunions, e-mails et présentations, en cours individuels ou en groupe.",
    xp: { client: "Port autonome — service logistique", role: "Formateur d'anglais", desc: "Cours d'anglais logistique pour 25 agents, niveau moyen gagné : un palier.", from: "2022-09", to: "2023-06" },
    diploma: { name: "Master anglais appliqué", school: "Université Cheikh Anta Diop", year: 2014 }, modes: ["distance", "hybride", "presentiel"],
    extraLangs: [{ code: "en", niveau: "courant" }, { code: "wo", niveau: "natif" }],
  },
  {
    key: "ind23", g: "m", firstname: "Ahmed", lastname: "Diabaté", country: "CI", city: "Yamoussoukro", quartier: "Habitat",
    metier: ["BTP et Construction", "Architecture et études"], title: "Architecte — plans, permis et suivi de chantier", bio: "Architecte spécialisé en maisons et petits bâtiments. Plans, dossier de permis et suivi de chantier, sous ArchiCAD.",
    tags: ["Plans 2D/3D", "ArchiCAD", "Dossier de permis", "Métré et devis", "Suivi de chantier", "Rénovation"], years: 13, level: "expert", rate: 350000, unit: "mission",
    spec: "Je dessine des maisons et des petits bâtiments adaptés au climat, et je suis le chantier pour que le plan soit respecté.",
    xp: { client: "Famille Konan", role: "Architecte", desc: "Villa R+1 de 220 m² : plans, permis et suivi de chantier sur 10 mois.", from: "2022-03", to: "2023-01" },
    diploma: { name: "Diplôme d'architecte", school: "EAMAU Lomé", year: 2010 }, modes: ["hybride", "presentiel"],
  },
  {
    key: "ind24", g: "m", firstname: "Boukari", lastname: "Garba", country: "NE", city: "Maradi", quartier: "Zaria",
    metier: ["Agriculture et Élevage", "Conseil agricole"], title: "Agronome conseil — maraîchage et irrigation", bio: "Agronome spécialisé en maraîchage irrigué. Plans de culture et goutte-à-goutte pour de meilleurs rendements avec moins d'eau.",
    tags: ["Plan de culture", "Irrigation goutte-à-goutte", "Fertilisation", "Lutte intégrée", "Formation de producteurs", "Étude de rentabilité"], years: 10, level: "expert", rate: 45000, unit: "jour",
    spec: "J'accompagne producteurs et coopératives pour augmenter les rendements avec moins d'eau et moins d'intrants.",
    xp: { client: "Union des maraîchers de Maradi", role: "Agronome", desc: "Installation du goutte-à-goutte sur 12 hectares et formation de 80 producteurs.", from: "2021-10", to: "2022-06" },
    diploma: { name: "Ingénieur agronome", school: "Université Dan Dicko Dankoulodo", year: 2013 }, modes: ["presentiel", "hybride"],
    extraLangs: [{ code: "ha", niveau: "natif" }],
  },
  {
    key: "ind25", g: "f", firstname: "Ablavi", lastname: "Kodjo", country: "TG", city: "Lomé", quartier: "Adidogomé",
    metier: ["Sciences et Expertise technique", "Topographie"], title: "Géomètre-topographe", bio: "Géomètre-topographe pour levés et bornages. Plans précis au GPS RTK, livrés sous AutoCAD et en PDF.",
    tags: ["Levé topographique", "Bornage", "Implantation", "GPS RTK", "AutoCAD", "Plan de lotissement"], years: 7, level: "senior", rate: 120000, unit: "mission",
    spec: "Je réalise levés, bornages et implantations de bâtiments, avec un plan livré sous AutoCAD et en PDF.",
    xp: { client: "Promoteur Cité Verte", role: "Topographe", desc: "Levé et plan de lotissement de 60 parcelles.", from: "2023-02", to: "2023-03" },
    diploma: { name: "BTS géomètre-topographe", school: "École nationale des géomètres de Lomé", year: 2016 }, modes: ["presentiel", "hybride"],
  },
];

// ────────────────────────────────────────── 25 artisans ───────────────────────────────────────

export const ARTISANS: DemoProvider[] = [
  {
    key: "art01", g: "m", firstname: "Gilbert", lastname: "Ahouansou", country: "BJ", city: "Cotonou", quartier: "Akpakpa",
    metier: ["BTP et Construction", "Plomberie"], secondary: [["BTP et Construction", "Climatisation et ventilation"], ["Artisanat", "Soudure"]],
    title: "Plombier sanitaire — installation et dépannage", bio: "Plombier spécialisé en salles de bain et dépannage. Installation et réparation sans fuite, garantie 3 mois sur les raccords.", tags: ["Installation sanitaire", "Recherche de fuite", "Chauffe-eau", "Pompe et surpresseur", "Tuyauterie PPR", "Fosse septique"],
    years: 14, level: "expert", rate: 15000, unit: "jour",
    spec: "J'installe et je répare tout ce qui touche à l'eau dans la maison, avec garantie de 3 mois sur mes raccords.",
    xp: { client: "Résidence Les Cocotiers", role: "Plombier", desc: "Réfection complète de la plomberie de 12 appartements.", from: "2023-03", to: "2023-05" },
    diploma: { name: "CAP plomberie sanitaire", school: "Lycée technique Coulibaly de Cotonou", year: 2009 },
  },
  {
    key: "art02", g: "m", firstname: "Mamadou", lastname: "Sarr", country: "SN", city: "Dakar", quartier: "Parcelles Assainies",
    metier: ["BTP et Construction", "Maçonnerie"], secondary: [["BTP et Construction", "Peinture et finition"], ["BTP et Construction", "Toiture et charpente"]],
    title: "Maçon — gros œuvre et carrelage", bio: "Maçon spécialisé en gros œuvre et clôtures. Murs, dalles et carrelage réalisés avec mon équipe, dans les délais.", tags: ["Fondations", "Élévation de murs", "Dalle", "Carrelage", "Enduit", "Clôture"],
    years: 16, level: "expert", rate: 12000, unit: "jour",
    spec: "Je construis murs, dalles et clôtures avec mon équipe de trois aides, et je pose le carrelage pour finir le travail proprement.",
    xp: { client: "Famille Diop — Keur Massar", role: "Chef maçon", desc: "Construction d'une maison de 4 pièces du terrassement à la dalle.", from: "2022-10", to: "2023-04" },
    diploma: { name: "CAP maçonnerie", school: "Centre de formation professionnelle de Dakar", year: 2007 },
  },
  {
    key: "art03", g: "m", firstname: "Kodjo", lastname: "Afanou", country: "TG", city: "Lomé", quartier: "Hédzranawoé",
    metier: ["BTP et Construction", "Menuiserie bâtiment"], secondary: [["Artisanat", "Menuiserie"], ["BTP et Construction", "Toiture et charpente"]],
    title: "Menuisier bois — portes, fenêtres et placards", bio: "Menuisier spécialisé en portes et placards sur mesure. Menuiseries en iroko et teck, fabriquées en atelier et posées.", tags: ["Portes en bois massif", "Fenêtres", "Placards sur mesure", "Escaliers", "Vernis et finition", "Pose"],
    years: 12, level: "expert", rate: 13000, unit: "jour",
    spec: "Je fabrique et je pose des menuiseries sur mesure en iroko et en teck, dans mon atelier équipé.",
    xp: { client: "Hôtel du Golfe", role: "Menuisier", desc: "Fabrication et pose de 40 portes de chambres.", from: "2022-05", to: "2022-08" },
    diploma: { name: "CAP menuiserie", school: "Centre de formation technique de Lomé", year: 2011 },
  },
  {
    key: "art04", g: "m", firstname: "Konan", lastname: "Kouadio", country: "CI", city: "Abidjan", quartier: "Yopougon",
    metier: ["BTP et Construction", "Toiture et charpente"], secondary: [["BTP et Construction", "Maçonnerie"], ["BTP et Construction", "Menuiserie bâtiment"]],
    title: "Charpentier-couvreur", bio: "Charpentier-couvreur spécialisé en toitures tôle. Pose et réparation, avec contrôle d'étanchéité avant les pluies.", tags: ["Charpente bois", "Charpente métallique", "Tôles bac alu", "Étanchéité", "Gouttières", "Faux plafond"],
    years: 11, level: "senior", rate: 15000, unit: "jour",
    spec: "Je pose et je répare charpentes et toitures, avec un contrôle d'étanchéité avant chaque saison des pluies.",
    xp: { client: "École primaire de Yopougon", role: "Charpentier", desc: "Remplacement de la toiture de 6 salles de classe.", from: "2023-01", to: "2023-02" },
    diploma: { name: "CAP charpente", school: "Lycée professionnel de Yopougon", year: 2012 },
  },
  {
    key: "art05", g: "m", firstname: "Salif", lastname: "Kaboré", country: "BF", city: "Ouagadougou", quartier: "Tampouy",
    metier: ["BTP et Construction", "Peinture et finition"], secondary: [["BTP et Construction", "Maçonnerie"], ["Entretien et Nettoyage", "Nettoyage après chantier"]],
    title: "Peintre en bâtiment — intérieur et façade", bio: "Peintre en bâtiment pour intérieurs et façades. Murs préparés et peints pour tenir des années, chantier laissé propre.", tags: ["Peinture intérieure", "Ravalement de façade", "Enduit de lissage", "Peinture décorative", "Imperméabilisation", "Pose de papier peint"],
    years: 9, level: "senior", rate: 10000, unit: "jour",
    spec: "Je prépare les murs avant de peindre — c'est ce qui fait tenir une peinture des années — et je laisse le chantier propre.",
    xp: { client: "Immeuble administratif SONABEL", role: "Chef peintre", desc: "Peinture des bureaux sur 3 niveaux, 1 800 m².", from: "2023-06", to: "2023-07" },
    diploma: { name: "CQP peinture bâtiment", school: "Centre de formation de Ouagadougou", year: 2015 },
  },
  {
    key: "art06", g: "f", firstname: "Fatou", lastname: "Sène", country: "SN", city: "Thiès", quartier: "Randoulène",
    metier: ["Artisanat", "Couture"], secondary: [["Artisanat", "Artisanat textile"], ["Beauté et Soins esthétiques", "Conseil image"]],
    title: "Couturière — tenues sur mesure et uniformes", bio: "Couturière spécialisée en tenues sur mesure et uniformes. Confection en série, essayage et retouches comprises.", tags: ["Tenues traditionnelles", "Uniformes", "Retouches", "Broderie", "Patronage", "Tenues de cérémonie"],
    years: 13, level: "expert", rate: 25000, unit: "mission",
    spec: "Je couds tenues de cérémonie et uniformes en série, avec essayage et retouches comprises.",
    xp: { client: "Lycée privé Thiès Excellence", role: "Couturière", desc: "Confection de 250 uniformes scolaires en 4 semaines.", from: "2023-08", to: "2023-09" },
    diploma: { name: "CAP couture", school: "Centre de formation féminine de Thiès", year: 2010 },
  },
  {
    key: "art07", g: "m", firstname: "Issa", lastname: "Abdou", country: "NE", city: "Niamey", quartier: "Lazaret",
    metier: ["Artisanat", "Soudure"], secondary: [["Mécanique et Automobile", "Usinage et soudure mécanique"], ["BTP et Construction", "Toiture et charpente"]],
    title: "Soudeur-ferronnier — portails et structures", bio: "Soudeur-ferronnier spécialisé en portails et grilles. Ouvrages sur mesure traités antirouille et posés par mon équipe.", tags: ["Portails", "Grilles de protection", "Soudure à l'arc", "Charpente métallique", "Garde-corps", "Réparation"],
    years: 15, level: "expert", rate: 12000, unit: "jour",
    spec: "Je fabrique portails, grilles et garde-corps sur mesure, traités antirouille et posés par mon équipe.",
    xp: { client: "Centre de santé de Lazaret", role: "Soudeur", desc: "Fabrication et pose des grilles et du portail principal.", from: "2022-11", to: "2022-12" },
    diploma: { name: "CAP construction métallique", school: "Centre de formation aux métiers de Niamey", year: 2008 },
    extraLangs: [{ code: "ha", niveau: "natif" }],
  },
  {
    key: "art08", g: "m", firstname: "Emeka", lastname: "Eze", country: "NG", city: "Port Harcourt", quartier: "GRA Phase 2",
    metier: ["Énergie et Électricité", "Climatisation"], secondary: [["Énergie et Électricité", "Groupes électrogènes"], ["Mécanique et Automobile", "Climatisation automobile"]],
    title: "Refrigeration and air-conditioning technician", bio: "Refrigeration technician specialised in air-conditioning and cold rooms. Installation and servicing with a written maintenance plan.", tags: ["Split AC installation", "Gas recharge", "Preventive maintenance", "Cold rooms", "Fault diagnosis", "Maintenance contracts"],
    years: 10, level: "senior", rate: 18000, unit: "jour",
    spec: "I install and service air-conditioners and cold rooms, with a written maintenance plan for every client.",
    xp: { client: "Riverside Supermarket", role: "Refrigeration technician", desc: "Installation and ongoing maintenance of 2 cold rooms and 14 air-conditioners.", from: "2021-06" },
    diploma: { name: "NABTEB Refrigeration & Air-Conditioning", school: "Government Technical College Port Harcourt", year: 2013 },
    extraLangs: [{ code: "en", niveau: "natif" }],
  },
  {
    key: "art09", g: "m", firstname: "Théophile", lastname: "Dossou", country: "BJ", city: "Bohicon", quartier: "Zakpo",
    metier: ["Énergie et Électricité", "Électricité bâtiment"], secondary: [["Énergie et Électricité", "Solaire photovoltaïque"], ["Énergie et Électricité", "Éclairage public"]],
    title: "Électricien bâtiment habilité", bio: "Électricien bâtiment habilité. Installations conformes avec mise à la terre, schéma électrique remis en fin de chantier.", tags: ["Installation électrique", "Tableau et disjoncteurs", "Mise à la terre", "Dépannage", "Éclairage", "Mise en conformité"],
    years: 12, level: "expert", rate: 15000, unit: "jour",
    spec: "Je réalise des installations électriques conformes, avec mise à la terre et schéma remis au client en fin de chantier.",
    xp: { client: "Centre commercial Bohicon", role: "Électricien", desc: "Installation de 20 boutiques et de l'éclairage des parties communes.", from: "2022-07", to: "2022-10" },
    diploma: { name: "BEP électrotechnique", school: "Lycée technique de Bohicon", year: 2010 },
  },
  {
    key: "art10", g: "m", firstname: "Adama", lastname: "Traoré", country: "BF", city: "Koudougou", quartier: "Secteur 5",
    metier: ["Énergie et Électricité", "Solaire photovoltaïque"], secondary: [["Énergie et Électricité", "Batteries et stockage"], ["Énergie et Électricité", "Électricité bâtiment"]],
    title: "Installateur solaire photovoltaïque", bio: "Installateur solaire pour maisons, boutiques et forages. Kits dimensionnés sur votre consommation réelle, batteries comprises.", tags: ["Dimensionnement", "Panneaux solaires", "Onduleurs", "Batteries lithium", "Pompage solaire", "Maintenance"],
    years: 8, level: "senior", rate: 15000, unit: "jour",
    spec: "J'installe des kits solaires pour maisons, boutiques et forages, dimensionnés sur la consommation réelle.",
    xp: { client: "Centre de santé de Réo", role: "Installateur solaire", desc: "Système de 6 kWc avec stockage pour la maternité.", from: "2023-04", to: "2023-05" },
    diploma: { name: "Certificat installateur photovoltaïque", school: "Institut 2iE", year: 2016 },
  },
  {
    key: "art11", g: "m", firstname: "Kossi", lastname: "Lawson", country: "TG", city: "Sokodé", quartier: "Komah",
    metier: ["Mécanique et Automobile", "Mécanique automobile"], secondary: [["Mécanique et Automobile", "Diagnostic électronique"], ["Mécanique et Automobile", "Électricité automobile"]],
    title: "Mécanicien automobile — essence et diesel", bio: "Mécanicien automobile essence et diesel. Diagnostic électronique et devis avant toute réparation, véhicules légers et utilitaires.", tags: ["Vidange et entretien", "Diagnostic électronique", "Freinage", "Embrayage", "Moteur diesel", "Suspension"],
    years: 15, level: "expert", rate: 12000, unit: "jour",
    spec: "J'entretiens et je répare véhicules légers et utilitaires, avec diagnostic électronique et devis avant toute intervention.",
    xp: { client: "Société de transport Tchaoudjo", role: "Chef mécanicien", desc: "Entretien d'une flotte de 15 minibus.", from: "2019-03" },
    diploma: { name: "CAP mécanique automobile", school: "Lycée technique de Sokodé", year: 2008 },
  },
  {
    key: "art12", g: "m", firstname: "Lamine", lastname: "Faye", country: "SN", city: "Kaolack", quartier: "Médina Baye",
    metier: ["Mécanique et Automobile", "Moto"], secondary: [["Mécanique et Automobile", "Pièces et pneus"], ["Mécanique et Automobile", "Électricité automobile"]],
    title: "Mécanicien moto et tricycle", bio: "Mécanicien moto et tricycle de livraison. Réparations rapides pour limiter l'immobilisation, pièces d'origine.", tags: ["Moteur 2 et 4 temps", "Carburation", "Freins", "Électricité moto", "Tricycles de livraison", "Révision"],
    years: 10, level: "senior", rate: 8000, unit: "jour",
    spec: "Je répare motos et tricycles de livraison rapidement, parce que chaque jour d'immobilisation coûte à mes clients.",
    xp: { client: "Kaolack Express Livraison", role: "Mécanicien moto", desc: "Entretien de 30 motos de livraison.", from: "2021-01" },
    diploma: { name: "Formation mécanique deux-roues", school: "Centre de formation professionnelle de Kaolack", year: 2013 },
    extraLangs: [{ code: "wo", niveau: "natif" }],
  },
  {
    key: "art13", g: "f", firstname: "Awa", lastname: "Koné", country: "CI", city: "Daloa", quartier: "Lobia",
    metier: ["Beauté et Soins esthétiques", "Coiffure"], secondary: [["Beauté et Soins esthétiques", "Extensions et perruques"], ["Beauté et Soins esthétiques", "Maquillage"]],
    title: "Coiffeuse — tresses, tissages et soins", bio: "Coiffeuse spécialisée en tresses, tissages et mariages. Coiffure en salon ou à domicile, avec essai la semaine avant.", tags: ["Tresses", "Tissage", "Perruques", "Soins capillaires", "Coiffure de mariage", "Coiffure à domicile"],
    years: 9, level: "senior", rate: 10000, unit: "mission",
    spec: "Je coiffe en salon et à domicile, notamment pour les mariages, avec un essai la semaine précédente.",
    xp: { client: "Salon Belle Ivoirienne", role: "Coiffeuse principale", desc: "Gestion des prestations de mariage, une centaine par an.", from: "2020-02" },
    diploma: { name: "CAP coiffure", school: "Centre de formation de Daloa", year: 2014 },
  },
  {
    key: "art14", g: "m", firstname: "Ousmane", lastname: "Cissé", country: "SN", city: "Ziguinchor", quartier: "Boucotte",
    metier: ["Artisanat", "Menuiserie"], secondary: [["Artisanat", "Réparation artisanale"], ["BTP et Construction", "Menuiserie bâtiment"]],
    title: "Ébéniste — mobilier sur mesure", bio: "Ébéniste spécialisé en mobilier sur mesure. Meubles durables en bois local, du dessin à la livraison, et restauration.", tags: ["Meubles sur mesure", "Lits et armoires", "Bois de Casamance", "Restauration de meubles", "Vernissage", "Agencement de boutique"],
    years: 18, level: "expert", rate: 15000, unit: "jour",
    spec: "Je fabrique du mobilier durable en bois local, du dessin à la livraison, et je restaure les meubles anciens.",
    xp: { client: "Campement touristique Kassoumay", role: "Ébéniste", desc: "Mobilier complet de 10 bungalows.", from: "2022-01", to: "2022-04" },
    diploma: { name: "CAP ébénisterie", school: "Lycée technique de Ziguinchor", year: 2005 },
  },
  {
    key: "art15", g: "m", firstname: "Yacouba", lastname: "Sanogo", country: "BF", city: "Banfora", quartier: "Secteur 2",
    metier: ["Artisanat", "Cordonnerie"], secondary: [["Artisanat", "Artisanat textile"], ["Artisanat", "Réparation artisanale"]],
    title: "Cordonnier-maroquinier", bio: "Cordonnier-maroquinier. Chaussures et articles en cuir fabriqués ou réparés, à l'unité ou en séries pour boutiques.", tags: ["Réparation de chaussures", "Sandales en cuir", "Sacs et ceintures", "Tannage", "Sur mesure", "Commandes en série"],
    years: 20, level: "expert", rate: 7000, unit: "mission",
    spec: "Je fabrique et je répare chaussures et articles en cuir, à l'unité ou en petites séries pour les boutiques.",
    xp: { client: "Boutique Faso Cuir", role: "Maroquinier", desc: "Production de 300 paires de sandales par trimestre.", from: "2018-05" },
    diploma: { name: "Apprentissage cordonnerie — certificat", school: "Chambre des métiers de Banfora", year: 2005 },
  },
  {
    key: "art16", g: "f", firstname: "Hadiza", lastname: "Moussa", country: "NE", city: "Zinder", quartier: "Birni",
    metier: ["Artisanat", "Bijouterie"], secondary: [["Artisanat", "Poterie"], ["Artisanat", "Artisanat textile"]],
    title: "Bijoutière — argent et perles", bio: "Bijoutière spécialisée en argent et perles. Bijoux aux motifs touaregs et haoussas, à l'unité ou pour boutiques.", tags: ["Bijoux en argent", "Croix d'Agadez", "Perlage", "Réparation de bijoux", "Créations sur commande", "Gravure"],
    years: 11, level: "senior", rate: 15000, unit: "mission",
    spec: "Je crée des bijoux en argent inspirés des motifs touaregs et haoussas, à l'unité ou pour des boutiques.",
    xp: { client: "Galerie Sahel Art", role: "Bijoutière", desc: "Collection de 120 pièces pour une exposition-vente.", from: "2023-03", to: "2023-06" },
    diploma: { name: "Certificat de bijouterie traditionnelle", school: "Centre des métiers d'art de Zinder", year: 2012 },
    extraLangs: [{ code: "ha", niveau: "natif" }],
  },
  {
    key: "art17", g: "m", firstname: "Babatunde", lastname: "Afolabi", country: "NG", city: "Lagos", quartier: "Surulere",
    metier: ["Mécanique et Automobile", "Carrosserie"], secondary: [["Mécanique et Automobile", "Mécanique automobile"], ["Artisanat", "Soudure"]],
    title: "Panel beater and car sprayer", bio: "Panel beater and car sprayer. Bodywork repaired to factory standard, with photos at each step for insurance claims.", tags: ["Dent repair", "Oven spray painting", "Body welding", "Windscreen replacement", "Polishing", "Insurance estimates"],
    years: 13, level: "expert", rate: 20000, unit: "jour",
    spec: "I repair and repaint car bodies to factory standard, with photos at each step for insurance claims.",
    xp: { client: "Lagos Fleet Services", role: "Panel beater", desc: "Repaired and resprayed 25 company vehicles.", from: "2022-02", to: "2022-09" },
    diploma: { name: "Trade Test Grade 1 — Panel Beating", school: "Federal Science and Technical College Yaba", year: 2010 },
    extraLangs: [{ code: "en", niveau: "natif" }, { code: "yo", niveau: "natif" }],
  },
  {
    key: "art18", g: "m", firstname: "Marcellin", lastname: "Tossou", country: "BJ", city: "Abomey-Calavi", quartier: "Zogbadjè",
    metier: ["BTP et Construction", "Climatisation et ventilation"], secondary: [["Énergie et Électricité", "Climatisation"], ["BTP et Construction", "Plomberie"]],
    title: "Technicien climatisation et ventilation", bio: "Technicien climatisation et ventilation. Installation, entretien et dépannage, avec contrat d'entretien annuel.", tags: ["Climatiseurs split", "VMC", "Entretien", "Recharge de gaz", "Gaines", "Dépannage"],
    years: 7, level: "senior", rate: 15000, unit: "jour",
    spec: "J'installe et j'entretiens climatisation et ventilation dans les logements et bureaux, avec un contrat d'entretien annuel.",
    xp: { client: "Université privée de Calavi", role: "Technicien", desc: "Installation de 30 climatiseurs dans les amphithéâtres.", from: "2023-02", to: "2023-03" },
    diploma: { name: "BT froid et climatisation", school: "Lycée technique Coulibaly de Cotonou", year: 2016 },
  },
  {
    key: "art19", g: "f", firstname: "Mawuena", lastname: "Ahiadzro", country: "TG", city: "Atakpamé", quartier: "Djama",
    metier: ["Hôtellerie, Restauration et Tourisme", "Pâtisserie"], secondary: [["Hôtellerie, Restauration et Tourisme", "Cuisine"], ["Artisanat", "Fabrication alimentaire"]],
    title: "Pâtissière — gâteaux d'événement et viennoiseries", bio: "Pâtissière spécialisée en gâteaux d'événement. Pièces montées et buffets sucrés livrés et installés le jour J.", tags: ["Gâteaux de mariage", "Pièces montées", "Viennoiseries", "Petits fours", "Commandes en volume", "Pâtisserie locale"],
    years: 8, level: "senior", rate: 30000, unit: "mission",
    spec: "Je réalise gâteaux de cérémonie et buffets sucrés, livrés et installés le jour J.",
    xp: { client: "Salle des fêtes Le Plateau", role: "Pâtissière", desc: "Desserts de 40 mariages et réceptions sur l'année.", from: "2023-01", to: "2023-12" },
    diploma: { name: "CAP pâtisserie", school: "École hôtelière de Lomé", year: 2015 },
    extraLangs: [{ code: "ee", niveau: "natif" }],
  },
  {
    key: "art20", g: "m", firstname: "Siaka", lastname: "Ouattara", country: "CI", city: "Korhogo", quartier: "Soba",
    metier: ["Artisanat", "Poterie"], secondary: [["Artisanat", "Vannerie"], ["Artisanat", "Artisanat textile"]],
    title: "Potier-céramiste", bio: "Potier-céramiste spécialisé en céramique décorative. Jarres, luminaires et vaisselle sénoufo, cuits au four sur commande.", tags: ["Jarres et canaris", "Céramique décorative", "Cuisson au four", "Pièces sur commande", "Décoration d'hôtel", "Ateliers d'initiation"],
    years: 17, level: "expert", rate: 20000, unit: "mission",
    spec: "Je perpétue la poterie sénoufo en l'adaptant à la décoration d'intérieur : jarres, luminaires, vaisselle.",
    xp: { client: "Hôtel Mont Korhogo", role: "Céramiste", desc: "Pièces décoratives et vaisselle pour le restaurant de l'hôtel.", from: "2022-06", to: "2022-09" },
    diploma: { name: "Certificat des métiers d'art", school: "INSAAC Abidjan", year: 2009 },
  },
  {
    key: "art21", g: "f", firstname: "Seynabou", lastname: "Gueye", country: "SN", city: "Touba", quartier: "Darou Marnane",
    metier: ["Beauté et Soins esthétiques", "Esthétique"], secondary: [["Beauté et Soins esthétiques", "Manucure et pédicure"], ["Beauté et Soins esthétiques", "Maquillage"]],
    title: "Esthéticienne — soins du visage et manucure", bio: "Esthéticienne spécialisée en soins du visage et manucure. Soins en institut ou à domicile, adaptés aux peaux noires.", tags: ["Soins du visage", "Manucure", "Pédicure", "Épilation", "Maquillage de cérémonie", "Soins à domicile"],
    years: 6, level: "senior", rate: 12000, unit: "mission",
    spec: "Je propose des soins en institut ou à domicile, avec des produits adaptés aux peaux noires et métissées.",
    xp: { client: "Institut Beauté Touba", role: "Esthéticienne", desc: "Gestion de la cabine soins et formation de deux apprenties.", from: "2021-03" },
    diploma: { name: "CAP esthétique", school: "Institut de formation en esthétique de Dakar", year: 2017 },
    extraLangs: [{ code: "wo", niveau: "natif" }],
  },
  {
    key: "art22", g: "m", firstname: "Abubakar", lastname: "Bello", country: "NG", city: "Kano", quartier: "Nassarawa",
    metier: ["Artisanat", "Artisanat textile"], secondary: [["Artisanat", "Couture"], ["Artisanat", "Cordonnerie"]],
    title: "Traditional dyer and weaver", bio: "Traditional dyer and weaver from Kano. Indigo fabrics and Hausa embroidery, from single pieces to orders for fashion brands.", tags: ["Indigo dyeing", "Weaving", "Hausa embroidery", "Orders for boutiques", "Upholstery fabrics", "Export orders"],
    years: 19, level: "expert", rate: 25000, unit: "mission",
    spec: "I dye and weave fabrics in the Kano tradition, from single pieces to orders for fashion brands.",
    xp: { client: "Atelier mode Arewa Couture", role: "Dyer and weaver", desc: "Produced 500 metres of indigo fabric for a fashion collection.", from: "2023-05", to: "2023-07" },
    diploma: { name: "Certificate in Textile Craft", school: "Kano State Polytechnic", year: 2006 },
    extraLangs: [{ code: "en", niveau: "courant" }, { code: "ha", niveau: "natif" }],
  },
  {
    key: "art23", g: "m", firstname: "Florent", lastname: "Agossou", country: "BJ", city: "Parakou", quartier: "Banikanni",
    metier: ["Mécanique et Automobile", "Électricité automobile"], secondary: [["Mécanique et Automobile", "Diagnostic électronique"], ["Mécanique et Automobile", "Climatisation automobile"]],
    title: "Électricien automobile", bio: "Électricien automobile spécialisé en pannes difficiles. Diagnostic et réparation des démarreurs, alternateurs et faisceaux.", tags: ["Démarreur et alternateur", "Faisceaux électriques", "Diagnostic", "Climatisation auto", "Alarme et éclairage", "Batteries"],
    years: 9, level: "senior", rate: 12000, unit: "jour",
    spec: "Je trouve et je répare les pannes électriques que les garages généralistes n'arrivent pas à résoudre.",
    xp: { client: "Garage Central de Parakou", role: "Électricien auto", desc: "Sous-traitance de tous les diagnostics électriques du garage.", from: "2020-09" },
    diploma: { name: "BT électricité automobile", school: "Lycée technique de Parakou", year: 2014 },
  },
  {
    key: "art24", g: "f", firstname: "Ramatou", lastname: "Idrissa", country: "NE", city: "Agadez", quartier: "Dagmanet",
    metier: ["Hôtellerie, Restauration et Tourisme", "Cuisine"], secondary: [["Hôtellerie, Restauration et Tourisme", "Événement culinaire"], ["Artisanat", "Fabrication alimentaire"]],
    title: "Cuisinière traiteur — cuisine sahélienne", bio: "Cuisinière traiteur spécialisée en cuisine sahélienne. Buffets jusqu'à 300 couverts, dans le respect des règles d'hygiène.", tags: ["Traiteur", "Buffets", "Cuisine sahélienne", "Repas d'entreprise", "Hygiène alimentaire", "Grandes quantités"],
    years: 12, level: "expert", rate: 40000, unit: "mission",
    spec: "Je prépare repas et buffets pour séminaires et cérémonies, jusqu'à 300 couverts, dans le respect des règles d'hygiène.",
    xp: { client: "Séminaire régional du tourisme", role: "Traiteur", desc: "Repas de 150 participants pendant 3 jours.", from: "2023-11", to: "2023-11" },
    diploma: { name: "Certificat hygiène alimentaire HACCP", school: "Chambre de commerce d'Agadez", year: 2018 },
    extraLangs: [{ code: "ha", niveau: "courant" }],
  },
  {
    key: "art25", g: "m", firstname: "Pierre", lastname: "Zinsou", country: "BJ", city: "Natitingou", quartier: "Yokossi",
    metier: ["Beauté et Soins esthétiques", "Barbier"], secondary: [["Beauté et Soins esthétiques", "Coiffure"], ["Beauté et Soins esthétiques", "Gestion salon"]],
    title: "Barbier — coupes et soins de barbe", bio: "Barbier spécialisé en dégradés et soins de barbe. Coupes nettes en salon ou à domicile, matériel stérilisé.", tags: ["Coupes modernes", "Dégradés", "Taille de barbe", "Rasage traditionnel", "Soins du cuir chevelu", "Déplacement à domicile"],
    years: 6, level: "senior", rate: 3000, unit: "mission",
    spec: "Je tiens un salon de barbier et je me déplace pour les mariages et les événements, avec un matériel stérilisé.",
    xp: { client: "Salon Gentleman Natitingou", role: "Barbier gérant", desc: "Création et gestion du salon, 2 employés.", from: "2020-05" },
    diploma: { name: "Certificat coiffure homme", school: "Centre de formation de Natitingou", year: 2018 },
  },
];

// ────────────────────────────────────────── 25 manœuvres ──────────────────────────────────────

const MAN = "Manœuvre et Main-d'œuvre";

export const MANOEUVRES: DemoProvider[] = [
  { key: "man01", g: "m", firstname: "Bernard", lastname: "Houngbédji", country: "BJ", city: "Cotonou", quartier: "Agla", metier: [MAN, "Manœuvre chantier"], title: "Manœuvre de chantier — gros œuvre", bio: "Manœuvre de chantier en gros œuvre. Mortier, coffrage et transport de matériaux en appui des maçons, toujours à l'heure.", tags: ["Préparation du mortier", "Transport de matériaux", "Coffrage", "Démolition", "Nettoyage de chantier"], years: 6, level: "intermediaire", rate: 5000, unit: "jour", spec: "Je travaille en appui des maçons sur les chantiers de maisons et d'immeubles, toujours à l'heure.", xp: { client: "Entreprise Bâtir Plus", role: "Manœuvre", desc: "Chantier d'un immeuble R+3 pendant 8 mois.", from: "2022-09", to: "2023-05" }, diploma: { name: "Formation sécurité chantier", school: "Centre de formation BTP de Cotonou", year: 2021 } },
  { key: "man02", g: "m", firstname: "Cheikh", lastname: "Mbaye", country: "SN", city: "Dakar", quartier: "Pikine", metier: [MAN, "Déménagement"], title: "Déménageur — emballage et transport", bio: "Déménageur avec équipe de quatre. Emballage, port et remontage de vos meubles avec soin, objets fragiles compris.", tags: ["Emballage", "Démontage de meubles", "Chargement de camion", "Objets fragiles", "Déménagement de bureaux"], years: 5, level: "intermediaire", rate: 6000, unit: "jour", spec: "J'emballe, je porte et je remonte vos meubles avec soin ; je travaille avec une équipe de quatre personnes.", xp: { client: "Dakar Move", role: "Déménageur", desc: "Une centaine de déménagements de particuliers et de bureaux.", from: "2021-02" }, diploma: { name: "Formation gestes et postures", school: "Office national de formation professionnelle", year: 2020 }, extraLangs: [{ code: "wo", niveau: "natif" }] },
  { key: "man03", g: "m", firstname: "Yawo", lastname: "Akakpo", country: "TG", city: "Lomé", quartier: "Agoè", metier: [MAN, "Manutention"], title: "Manutentionnaire — chargement et déchargement", bio: "Manutentionnaire au port et en entrepôt. Chargement et déchargement de camions et conteneurs, de jour comme de nuit.", tags: ["Chargement de conteneurs", "Port de sacs de 50 kg", "Conduite de transpalette", "Rangement de stock", "Inventaire"], years: 7, level: "intermediaire", rate: 5000, unit: "jour", spec: "Je charge et je décharge camions et conteneurs au port et dans les entrepôts, de jour comme de nuit.", xp: { client: "Entrepôt Port de Lomé — zone franche", role: "Manutentionnaire", desc: "Déchargement de conteneurs et rangement en entrepôt.", from: "2020-01" }, diploma: { name: "Certificat de cariste, en cours", school: "Centre de formation portuaire de Lomé", year: 2023 }, extraLangs: [{ code: "ee", niveau: "natif" }] },
  { key: "man04", g: "f", firstname: "Adjoua", lastname: "Yao", country: "CI", city: "Abidjan", quartier: "Treichville", metier: [MAN, "Nettoyage"], title: "Agente de nettoyage — bureaux et logements", bio: "Agente de nettoyage pour bureaux et logements. Entretien soigné et régulier, dans la discrétion attendue chez les clients.", tags: ["Nettoyage de bureaux", "Lavage des sols", "Vitres", "Désinfection", "Sanitaires"], years: 8, level: "senior", rate: 70000, unit: "mois", spec: "J'entretiens bureaux et logements avec méthode, et je respecte la discrétion attendue chez les clients.", xp: { client: "Immeuble de bureaux Le Plateau", role: "Agente d'entretien", desc: "Entretien quotidien de 2 étages de bureaux.", from: "2019-06" }, diploma: { name: "Formation hygiène et propreté", school: "Agence emploi jeunes Abidjan", year: 2018 } },
  { key: "man05", g: "m", firstname: "Ali", lastname: "Ouédraogo", country: "BF", city: "Ouagadougou", quartier: "Pissy", metier: [MAN, "Travaux agricoles"], title: "Ouvrier agricole — maraîchage et récolte", bio: "Ouvrier agricole en maraîchage et vergers. Semis, arrosage et récolte, seul ou à la tête d'une petite équipe.", tags: ["Labour", "Semis", "Arrosage", "Désherbage", "Récolte", "Conditionnement"], years: 10, level: "senior", rate: 4000, unit: "jour", spec: "Je travaille dans les périmètres maraîchers et les vergers, seul ou en chef d'une petite équipe saisonnière.", xp: { client: "Ferme maraîchère de Loumbila", role: "Ouvrier agricole", desc: "Saisons de maraîchage sur 5 hectares.", from: "2018-10" }, diploma: { name: "Formation techniques maraîchères", school: "Centre agricole de Loumbila", year: 2017 } },
  { key: "man06", g: "m", firstname: "Moussa", lastname: "Hamani", country: "NE", city: "Niamey", quartier: "Boukoki", metier: [MAN, "Magasinage"], title: "Magasinier — réception et préparation de commandes", bio: "Magasinier en réception et préparation de commandes. Stock rangé, entrées et sorties tenues à jour chaque jour.", tags: ["Réception de marchandises", "Préparation de commandes", "Inventaire", "Étiquetage", "Gestion des sorties"], years: 4, level: "intermediaire", rate: 60000, unit: "mois", spec: "Je réceptionne, je range et je prépare les commandes en tenant à jour les entrées et sorties.", xp: { client: "Grossiste Sahel Distribution", role: "Magasinier", desc: "Gestion d'un dépôt de produits alimentaires.", from: "2021-08" }, diploma: { name: "Formation logistique de base", school: "Centre de formation professionnelle de Niamey", year: 2020 }, extraLangs: [{ code: "ha", niveau: "natif" }] },
  { key: "man07", g: "m", firstname: "Tunde", lastname: "Bakare", country: "NG", city: "Lagos", quartier: "Ikeja", metier: [MAN, "Événementiel"], title: "Event crew — setup and logistics", bio: "Event crew for weddings, concerts and corporate events. Tents, stages and seating set up on time and taken down.", tags: ["Tent setup", "Seating setup", "Stage and sound setup", "Teardown", "Guest reception"], years: 6, level: "intermediaire", rate: 7000, unit: "jour", spec: "I set up and take down tents, stages and seating for weddings, concerts and corporate events.", xp: { client: "Lagos Party Rentals", role: "Event crew member", desc: "Setup and teardown for around 80 events a year.", from: "2020-04" }, diploma: { name: "Event Safety Training", school: "Lagos State Safety Commission", year: 2021 }, extraLangs: [{ code: "en", niveau: "natif" }, { code: "yo", niveau: "natif" }] },
  { key: "man08", g: "m", firstname: "Sylvain", lastname: "Ahyi", country: "BJ", city: "Porto-Novo", quartier: "Djègan Kpèvi", metier: [MAN, "Espaces verts"], title: "Ouvrier espaces verts", bio: "Ouvrier espaces verts pour jardins et entreprises. Tonte, taille et débroussaillage avec mon propre petit matériel.", tags: ["Tonte", "Taille de haies", "Débroussaillage", "Plantation", "Arrosage", "Évacuation des déchets verts"], years: 7, level: "intermediaire", rate: 5000, unit: "jour", spec: "J'entretiens jardins, cours et espaces verts d'entreprises, avec mon propre petit matériel.", xp: { client: "Résidence administrative de Porto-Novo", role: "Jardinier", desc: "Entretien hebdomadaire de 2 hectares d'espaces verts.", from: "2020-03" }, diploma: { name: "Formation jardinage", school: "Centre Songhaï de Porto-Novo", year: 2016 }, extraLangs: [{ code: "fon", niveau: "natif" }] },
  { key: "man09", g: "f", firstname: "Rokhaya", lastname: "Diouf", country: "SN", city: "Thiès", quartier: "Mbour 1", metier: [MAN, "Services polyvalents"], title: "Aide polyvalente — ménage, courses, petits travaux", bio: "Aide polyvalente pour familles et petites structures. Ménage, repassage, courses et rangement au quotidien.", tags: ["Ménage", "Repassage", "Courses", "Aide au rangement", "Petits travaux"], years: 5, level: "intermediaire", rate: 50000, unit: "mois", spec: "J'aide les familles et les petites structures au quotidien : ménage, repassage, courses et rangement.", xp: { client: "Famille Fall", role: "Aide ménagère", desc: "Aide à domicile 5 jours par semaine.", from: "2021-01" }, diploma: { name: "Formation aide à domicile", school: "Association Femmes Actives de Thiès", year: 2020 }, extraLangs: [{ code: "wo", niveau: "natif" }] },
  { key: "man10", g: "m", firstname: "Komlan", lastname: "Ayivi", country: "TG", city: "Kara", quartier: "Tomdè", metier: [MAN, "Assistance production"], title: "Aide de production — atelier et usine", bio: "Aide de production en atelier et usine. Conditionnement et alimentation de machines, poste laissé propre.", tags: ["Alimentation de machine", "Conditionnement", "Contrôle visuel", "Nettoyage de poste", "Travail en équipe"], years: 4, level: "intermediaire", rate: 4500, unit: "jour", spec: "Je travaille en usine et en atelier sur des postes de conditionnement et d'alimentation de machines.", xp: { client: "Unité de transformation de soja de Kara", role: "Aide de production", desc: "Conditionnement et mise en sacs.", from: "2022-01" }, diploma: { name: "Formation hygiène en agro-alimentaire", school: "Chambre de commerce de Kara", year: 2021 } },
  { key: "man11", g: "m", firstname: "Brahima", lastname: "Konaté", country: "CI", city: "San-Pédro", quartier: "Bardot", metier: [MAN, "Manutention"], title: "Docker — manutention portuaire", bio: "Docker au port de San-Pédro. Chargement du cacao et des conteneurs dans le respect des consignes de sécurité.", tags: ["Chargement de navires", "Sacs de cacao", "Arrimage", "Conteneurs", "Travail de nuit"], years: 9, level: "senior", rate: 6000, unit: "jour", spec: "Je travaille au port de San-Pédro sur le chargement du cacao et des conteneurs, en respectant les consignes de sécurité.", xp: { client: "Société de manutention portuaire", role: "Docker", desc: "Chargement des campagnes de cacao.", from: "2017-10" }, diploma: { name: "Formation sécurité portuaire", school: "Port autonome de San-Pédro", year: 2017 } },
  { key: "man12", g: "m", firstname: "Ousséni", lastname: "Compaoré", country: "BF", city: "Bobo-Dioulasso", quartier: "Accart-Ville", metier: [MAN, "Manœuvre chantier"], title: "Manœuvre — routes et assainissement", bio: "Manœuvre en voirie et assainissement. Terrassement, bordures et caniveaux en appui des équipes de chantier.", tags: ["Terrassement manuel", "Pose de bordures", "Caniveaux", "Transport de matériaux", "Compactage"], years: 8, level: "senior", rate: 4500, unit: "jour", spec: "Je travaille sur les chantiers de voirie et d'assainissement, du terrassement à la pose des caniveaux.", xp: { client: "Entreprise Routes du Faso", role: "Manœuvre", desc: "Chantier de pavage de 3 km de voirie urbaine.", from: "2022-01", to: "2022-11" }, diploma: { name: "Formation sécurité chantier routier", school: "Centre de formation BTP de Bobo", year: 2019 } },
  { key: "man13", g: "m", firstname: "Hassane", lastname: "Souley", country: "NE", city: "Zinder", quartier: "Zengou", metier: [MAN, "Travaux agricoles"], title: "Ouvrier agricole — céréales et élevage", bio: "Ouvrier agricole en céréales et élevage. Semis, récoltes et soins aux animaux, surtout en saison des pluies.", tags: ["Semis de mil", "Récolte", "Battage", "Soins aux animaux", "Irrigation"], years: 12, level: "senior", rate: 3500, unit: "jour", spec: "Je participe aux semis, aux récoltes et aux soins des animaux, surtout pendant la saison des pluies.", xp: { client: "Exploitation agropastorale de Mirriah", role: "Ouvrier agricole", desc: "Campagnes agricoles et soins au troupeau.", from: "2016-06" }, diploma: { name: "Formation agropastorale", school: "Centre de promotion rurale de Zinder", year: 2015 }, extraLangs: [{ code: "ha", niveau: "natif" }] },
  { key: "man14", g: "f", firstname: "Ngozi", lastname: "Obi", country: "NG", city: "Abuja", quartier: "Garki", metier: [MAN, "Nettoyage"], title: "Cleaner — offices and post-construction", bio: "Cleaner for offices and new homes. Thorough cleaning after construction work, with my own professional products.", tags: ["Office cleaning", "Post-construction cleaning", "Window cleaning", "Floor care", "Disinfection"], years: 6, level: "intermediaire", rate: 75000, unit: "mois", spec: "I clean offices and newly built homes, with my own professional products when needed.", xp: { client: "Garki Business Centre", role: "Cleaner", desc: "Daily cleaning of 30 offices.", from: "2020-07" }, diploma: { name: "Professional Cleaning Certificate", school: "Abuja Skills Centre", year: 2019 }, extraLangs: [{ code: "en", niveau: "natif" }, { code: "ig", niveau: "natif" }] },
  { key: "man15", g: "m", firstname: "Rafiou", lastname: "Bio", country: "BJ", city: "Djougou", quartier: "Kilir", metier: [MAN, "Déménagement"], title: "Porteur — déménagement et livraison lourde", bio: "Porteur pour déménagements et livraisons lourdes. Meubles et électroménager montés dans les étages sans ascenseur.", tags: ["Port de charges", "Chargement", "Livraison de meubles", "Électroménager", "Montée d'étages"], years: 4, level: "intermediaire", rate: 4000, unit: "jour", spec: "Je porte et je livre meubles et électroménager, y compris dans les étages sans ascenseur.", xp: { client: "Magasin Meubles Djougou", role: "Livreur-porteur", desc: "Livraisons à domicile des clients du magasin.", from: "2021-11" }, diploma: { name: "Formation gestes et postures", school: "Centre de formation de Djougou", year: 2021 } },
  { key: "man16", g: "m", firstname: "Ibrahima", lastname: "Ndao", country: "SN", city: "Saint-Louis", quartier: "Pikine Saint-Louis", metier: [MAN, "Événementiel"], title: "Agent de montage — salons et cérémonies", bio: "Agent de montage pour cérémonies et festivals. Tentes, scènes et décors installés à l'heure, puis démontés.", tags: ["Montage de tentes", "Décoration de salle", "Installation de tables", "Logistique", "Démontage"], years: 5, level: "intermediaire", rate: 6000, unit: "jour", spec: "Je monte et je démonte tentes, scènes et décors pour les cérémonies et les festivals de Saint-Louis.", xp: { client: "Festival de jazz de Saint-Louis", role: "Agent de montage", desc: "Montage des scènes et des espaces d'accueil.", from: "2023-05", to: "2023-05" }, diploma: { name: "Formation sécurité événementielle", school: "Office du tourisme de Saint-Louis", year: 2022 }, extraLangs: [{ code: "wo", niveau: "natif" }] },
  { key: "man17", g: "m", firstname: "Edem", lastname: "Kponton", country: "TG", city: "Lomé", quartier: "Avédji", metier: [MAN, "Espaces verts"], title: "Jardinier — entretien et aménagement", bio: "Jardinier pour villas et hôtels. Entretien et aménagement des jardins, avec conseils sur les plantes adaptées.", tags: ["Tonte", "Taille", "Création de massifs", "Arrosage automatique", "Élagage léger"], years: 9, level: "senior", rate: 5500, unit: "jour", spec: "J'entretiens et j'aménage jardins de villas et d'hôtels, et je conseille sur les plantes adaptées.", xp: { client: "Hôtel Sarakawa — jardins", role: "Jardinier", desc: "Entretien des jardins et de la piscine paysagère.", from: "2019-04" }, diploma: { name: "Formation horticulture", school: "Centre horticole de Lomé", year: 2014 } },
  { key: "man18", g: "f", firstname: "Mariam", lastname: "Bamba", country: "CI", city: "Bouaké", quartier: "Air France", metier: [MAN, "Services polyvalents"], title: "Aide polyvalente — cantine et entretien", bio: "Aide polyvalente en cantine et entretien. Service des repas, plonge et nettoyage des locaux, jusqu'à 400 couverts.", tags: ["Service en cantine", "Plonge", "Entretien des locaux", "Aide en cuisine", "Distribution des repas"], years: 6, level: "intermediaire", rate: 4000, unit: "jour", spec: "Je travaille en cantine scolaire et d'entreprise : service, plonge et entretien des locaux.", xp: { client: "Cantine du lycée moderne de Bouaké", role: "Aide de cantine", desc: "Service de 400 repas par jour.", from: "2020-10" }, diploma: { name: "Formation hygiène alimentaire", school: "Agence emploi jeunes Bouaké", year: 2020 } },
  { key: "man19", g: "m", firstname: "Karim", lastname: "Sawadogo", country: "BF", city: "Ouagadougou", quartier: "Dassasgho", metier: [MAN, "Magasinage"], title: "Aide-magasinier", bio: "Aide-magasinier en dépôt de matériaux. Rangement, comptage du stock et chargement soigné des commandes clients.", tags: ["Rangement", "Chargement des clients", "Comptage de stock", "Nettoyage du dépôt", "Étiquetage"], years: 3, level: "debutant", rate: 3500, unit: "jour", spec: "Je range le dépôt, je compte le stock et je charge les commandes des clients avec soin.", xp: { client: "Quincaillerie du Centre", role: "Aide-magasinier", desc: "Gestion du dépôt de matériaux.", from: "2022-03" }, diploma: { name: "CEP — certificat d'études primaires", school: "École de Dassasgho", year: 2012 } },
  { key: "man20", g: "m", firstname: "Abdoulaye", lastname: "Mahamadou", country: "NE", city: "Maradi", quartier: "Sabon Gari", metier: [MAN, "Manœuvre chantier"], title: "Manœuvre en construction", bio: "Manœuvre en construction de maisons et d'écoles. Fabrication de briques et appui des maçons sur le chantier.", tags: ["Fabrication de briques", "Mortier", "Transport de sable", "Ferraillage", "Nettoyage"], years: 5, level: "intermediaire", rate: 3500, unit: "jour", spec: "Je fabrique les briques et j'assiste les maçons sur les chantiers de maisons et d'écoles.", xp: { client: "Programme de construction d'écoles de Maradi", role: "Manœuvre", desc: "Construction de 4 salles de classe.", from: "2022-10", to: "2023-03" }, diploma: { name: "Formation sécurité chantier", school: "Centre de formation aux métiers de Maradi", year: 2021 }, extraLangs: [{ code: "ha", niveau: "natif" }] },
  { key: "man21", g: "m", firstname: "Chinedu", lastname: "Okeke", country: "NG", city: "Port Harcourt", quartier: "Rumuokoro", metier: [MAN, "Manutention"], title: "Loader — warehouse and trucks", bio: "Loader for warehouses and delivery trucks. Fast, careful loading and stock organisation, on day or night shifts.", tags: ["Truck loading", "Palletising", "Warehouse storage", "Stock counts", "Pallet jack operation"], years: 5, level: "intermediaire", rate: 6000, unit: "jour", spec: "I load trucks and organise warehouse stock for distribution companies, day or night shifts.", xp: { client: "Rivers Beverage Distribution", role: "Loader", desc: "Loading of the daily delivery rounds, on day and night shifts.", from: "2021-05" }, diploma: { name: "Warehouse Safety Training", school: "Port Harcourt Skills Centre", year: 2021 }, extraLangs: [{ code: "en", niveau: "natif" }] },
  { key: "man22", g: "f", firstname: "Pélagie", lastname: "Assogba", country: "BJ", city: "Abomey-Calavi", quartier: "Tankpè", metier: [MAN, "Nettoyage"], title: "Agente d'entretien — après chantier", bio: "Agente d'entretien après chantier. Logements neufs ou rénovés rendus prêts à habiter : gravats, peinture, vitres.", tags: ["Nettoyage après travaux", "Décapage", "Vitres", "Évacuation des gravats légers", "Finition"], years: 4, level: "intermediaire", rate: 5000, unit: "jour", spec: "Je rends les logements neufs ou rénovés prêts à habiter : gravats, traces de peinture, vitres et sols.", xp: { client: "Promoteur immobilier Calavi Habitat", role: "Agente d'entretien", desc: "Nettoyage de fin de chantier de 30 logements.", from: "2023-01", to: "2023-06" }, diploma: { name: "Formation propreté professionnelle", school: "Centre de formation de Calavi", year: 2022 } },
  { key: "man23", g: "m", firstname: "Modou", lastname: "Seck", country: "SN", city: "Touba", quartier: "Ndamatou", metier: [MAN, "Travaux agricoles"], title: "Ouvrier agricole — arachide et maraîchage", bio: "Ouvrier agricole en arachide et maraîchage. Semis, désherbage et récolte pendant la campagne et en contre-saison.", tags: ["Semis", "Désherbage", "Récolte d'arachide", "Conditionnement", "Arrosage"], years: 8, level: "senior", rate: 4000, unit: "jour", spec: "Je travaille pendant la campagne arachidière et en maraîchage de contre-saison.", xp: { client: "Exploitation agricole de Mbacké", role: "Ouvrier agricole", desc: "Campagnes arachidières successives.", from: "2017-07" }, diploma: { name: "Formation agricole de base", school: "Centre d'initiation horticole de Touba", year: 2016 }, extraLangs: [{ code: "wo", niveau: "natif" }] },
  { key: "man24", g: "f", firstname: "Afi", lastname: "Dzifa", country: "TG", city: "Sokodé", quartier: "Kparatao", metier: [MAN, "Déménagement"], title: "Déménageur — particuliers et administrations", bio: "Déménageuse pour particuliers et administrations. Logements, bureaux et archives transférés sans rien égarer.", tags: ["Emballage", "Port de charges", "Démontage-remontage", "Chargement", "Archives"], years: 6, level: "intermediaire", rate: 5000, unit: "jour", spec: "Je déménage logements et bureaux, y compris les archives des administrations, sans rien égarer.", xp: { client: "Préfecture de Tchaoudjo", role: "Déménageur", desc: "Transfert des archives vers les nouveaux locaux.", from: "2023-04", to: "2023-04" }, diploma: { name: "Formation gestes et postures", school: "Centre de formation de Sokodé", year: 2020 } },
  { key: "man25", g: "m", firstname: "Lassina", lastname: "Fofana", country: "CI", city: "Korhogo", quartier: "Petit Paris", metier: [MAN, "Espaces verts"], title: "Agent d'entretien des espaces verts", bio: "Agent d'entretien des espaces verts. Cours et jardins débroussaillés et entretenus, à la journée ou sous contrat.", tags: ["Débroussaillage", "Tonte", "Taille", "Ramassage des feuilles", "Plantation d'arbres"], years: 5, level: "intermediaire", rate: 4000, unit: "jour", spec: "J'entretiens cours, jardins et abords de bâtiments, à la journée ou en contrat régulier.", xp: { client: "Mairie de Korhogo — espaces publics", role: "Agent d'entretien", desc: "Entretien des jardins publics du centre-ville.", from: "2021-02" }, diploma: { name: "Formation entretien des espaces verts", school: "Agence emploi jeunes Korhogo", year: 2020 } },
];

// ─────────────────────────────────── 25 clients et leurs missions ─────────────────────────────

export const CLIENTS: DemoClient[] = [
  {
    key: "cli01", g: "f", firstname: "Estelle", lastname: "Akpovi", country: "BJ", city: "Cotonou", quartier: "Fidjrossè", clientType: "entreprise",
    profession: "Gérante", company: "Boutique Akpovi Cosmétiques", sector: "Commerce de détail",
    mission: {
      titre: "Site vitrine avec catalogue pour une boutique de cosmétiques", metier: ["Digital et Informatique", "Développement web"], professionalType: "EXPERT_DIGITAL",
      mode: "distance", budgetType: "FIXED", model: "F2", budget: 450000, delaiJours: 30, level: "Intermédiaire",
      tags: ["Site vitrine", "Catalogue produits", "WhatsApp", "Responsive"],
      description: "Nous vendons des cosmétiques naturels à Cotonou et voulons un site vitrine de 5 pages avec un catalogue d'une quarantaine de produits, un bouton de commande WhatsApp et une page contact avec carte. Le site doit être rapide sur mobile et modifiable par nous ensuite. Nous fournissons les photos et les textes.",
    },
  },
  {
    key: "cli02", g: "m", firstname: "Ousmane", lastname: "Thiam", country: "SN", city: "Thiès", quartier: "Cité Lamy", clientType: "administration",
    profession: "Intendant", company: "Lycée technique de Thiès", sector: "Éducation",
    mission: {
      titre: "Confection de 180 uniformes scolaires", metier: ["Artisanat", "Couture"], professionalType: "ARTISAN",
      mode: "presentiel", budgetType: "FIXED", model: "F2", budget: 1080000, delaiJours: 35, materiel: "prestataire",
      tags: ["Uniformes", "Confection en série", "Tissu kaki"],
      description: "Le lycée commande 180 uniformes (chemise et pantalon ou jupe) en tissu kaki, tailles 10 à 18 ans selon la liste fournie. Prise de mesures possible au lycée sur deux matinées. Livraison avant la rentrée, avec retouches incluses pendant les deux premières semaines.",
    },
  },
  {
    key: "cli03", g: "m", firstname: "Jean-Baptiste", lastname: "Koffi", country: "TG", city: "Lomé", quartier: "Kégué", clientType: "particulier",
    profession: "Enseignant",
    mission: {
      titre: "Réfection de la plomberie d'une salle de bain", metier: ["BTP et Construction", "Plomberie"], professionalType: "ARTISAN",
      mode: "presentiel", budgetType: "QUOTE", model: "F2", delaiJours: 7, materiel: "mixte", urgent: true,
      tags: ["Fuite", "Remplacement de tuyauterie", "WC", "Douche"],
      description: "Fuite sous le carrelage de la salle de bain et chasse d'eau défectueuse. Je souhaite remplacer la tuyauterie apparente, le WC et le mitigeur de douche. Je fournis le WC et le mitigeur ; le plombier fournit tuyaux et raccords. Merci d'indiquer dans le devis le détail des fournitures.",
    },
  },
  {
    key: "cli04", g: "m", firstname: "Didier", lastname: "Yapo", country: "CI", city: "Abidjan", quartier: "Marcory Zone 4", clientType: "entreprise",
    profession: "Directeur général", company: "Livraizo SARL", sector: "Livraison et logistique",
    mission: {
      titre: "Application mobile de suivi de livraisons (Android)", metier: ["Digital et Informatique", "Développement mobile"], professionalType: "EXPERT_DIGITAL",
      mode: "distance", budgetType: "QUOTE", model: "J1", delaiJours: 90, level: "Senior",
      tags: ["Android", "Géolocalisation", "Mode hors ligne", "Tableau de bord"],
      jalons: [
        { description: "Maquettes validées des écrans livreur et client", echeance: "Semaine 3" },
        { description: "Version test de l'application livreur", echeance: "Semaine 8" },
        { description: "Tableau de bord web et mise en production", echeance: "Semaine 12" },
      ],
      description: "Nos 40 livreurs doivent pouvoir voir leurs courses, confirmer la livraison avec une photo et une signature, et fonctionner sans réseau. Le client final reçoit un lien de suivi. Un tableau de bord web simple pour le dispatch. Merci de chiffrer chaque jalon dans votre devis.",
      cahierDesCharges: "Android 8 minimum ; synchronisation hors ligne ; photo + signature ; notification SMS au client ; export des courses du mois.",
    },
  },
  {
    key: "cli05", g: "f", firstname: "Aminata", lastname: "Kaboré", country: "BF", city: "Ouagadougou", quartier: "Zogona", clientType: "association",
    profession: "Trésorière", company: "Association des femmes transformatrices de karité", sector: "Agroalimentaire",
    mission: {
      titre: "Mise à jour de la comptabilité 2025 et états financiers", metier: ["Administration et Gestion", "Comptabilité"], professionalType: "EXPERT_DIGITAL",
      mode: "hybride", budgetType: "FIXED", model: "J1", budget: 600000, delaiJours: 45,
      tags: ["SYSCOHADA", "États financiers", "Rapprochement bancaire"],
      description: "Notre association (120 membres) a besoin de remettre sa comptabilité 2025 à jour à partir des pièces papier, puis de produire les états financiers pour l'assemblée générale et le bailleur. Deux réunions sur place à Ouagadougou, le reste à distance.",
    },
  },
  {
    key: "cli06", g: "m", firstname: "Hamza", lastname: "Moussa", country: "NE", city: "Niamey", quartier: "Yantala", clientType: "particulier",
    profession: "Commerçant",
    mission: {
      titre: "Construction d'un mur de clôture de 60 mètres", metier: ["BTP et Construction", "Maçonnerie"], professionalType: "ARTISAN",
      mode: "presentiel", budgetType: "QUOTE", model: "J1", delaiJours: 30, materiel: "prestataire",
      tags: ["Clôture", "Fondations", "Agglos", "Enduit"],
      description: "Terrain de 600 m² à clôturer : 60 m linéaires, hauteur 2,20 m, en agglos de 15 avec fondations et chaînages, enduit côté rue et portail à prévoir (pose seulement). Merci de détailler dans votre devis les étapes payables une à une.",
    },
  },
  {
    key: "cli07", g: "f", firstname: "Funmilayo", lastname: "Adebayo", country: "NG", city: "Lagos", quartier: "Lekki Phase 1", clientType: "particulier",
    profession: "Pharmacist",
    mission: {
      titre: "Make and install 8 solid-wood interior doors", metier: ["BTP et Construction", "Menuiserie bâtiment"], professionalType: "ARTISAN",
      mode: "presentiel", budgetType: "QUOTE", model: "J3", delaiJours: 40, materiel: "prestataire",
      tags: ["Wooden doors", "Made to measure", "Installation", "Varnishing"],
      description: "New apartment: 8 interior doors in solid wood with frames, hinges and locks, varnished. Measurements available. Payment as work progresses (manufacturing, delivery, installation).",
    },
  },
  {
    key: "cli08", g: "m", firstname: "Rodrigue", lastname: "Azonhiho", country: "BJ", city: "Cotonou", quartier: "Cadjèhoun", clientType: "entreprise",
    profession: "Responsable commercial", company: "AutoPlus Bénin", sector: "Vente de véhicules",
    mission: {
      titre: "Campagne publicitaire Facebook et Instagram sur 3 mois", metier: ["Digital et Informatique", "Marketing digital"], professionalType: "EXPERT_DIGITAL",
      mode: "distance", budgetType: "FIXED", model: "J3", budget: 900000, delaiJours: 90,
      tags: ["Meta Ads", "Génération de prospects", "Reporting"],
      description: "Nous vendons des véhicules d'occasion importés et voulons générer des demandes d'essai qualifiées. Création des visuels et des textes, paramétrage des campagnes, suivi des prospects et rapport mensuel. Budget publicitaire payé à part par nous.",
    },
  },
  {
    key: "cli09", g: "m", firstname: "Kwame", lastname: "Asante", country: "TG", city: "Kpalimé", quartier: "Nyivémé", clientType: "association",
    profession: "Président", company: "Centre culturel Kpalimé Arts", sector: "Culture",
    mission: {
      titre: "Remplacement de la toiture d'une salle polyvalente", metier: ["BTP et Construction", "Toiture et charpente"], professionalType: "ARTISAN",
      mode: "presentiel", budgetType: "QUOTE", model: "J4", delaiJours: 25, materiel: "prestataire",
      tags: ["Charpente", "Tôles bac alu", "Étanchéité", "Gouttières"],
      jalons: [
        { description: "Dépose de l'ancienne toiture et traitement de la charpente" },
        { description: "Pose des tôles et des faîtières" },
        { description: "Gouttières, finitions et essai d'étanchéité" },
      ],
      description: "Salle de 220 m² dont la toiture fuit. Dépose des anciennes tôles, vérification et renfort de la charpente, pose de tôles bac alu et de gouttières. Une retenue de garantie de 5 % est prévue jusqu'à la vérification après les premières pluies.",
    },
  },
  {
    key: "cli10", g: "f", firstname: "Mariama", lastname: "Camara", country: "SN", city: "Dakar", quartier: "Sacré-Cœur", clientType: "entreprise",
    profession: "Gestionnaire de patrimoine", company: "SCI Les Almadies", sector: "Immobilier",
    mission: {
      titre: "Peinture complète d'un immeuble de 6 appartements", metier: ["BTP et Construction", "Peinture et finition"], professionalType: "ARTISAN",
      mode: "presentiel", budgetType: "FIXED", model: "J4", budget: 2400000, delaiJours: 30, materiel: "prestataire",
      tags: ["Peinture intérieure", "Façade", "Enduit", "Cage d'escalier"],
      description: "Peinture intérieure de 6 appartements, de la cage d'escalier et ravalement de la façade (environ 1 500 m² au total). Préparation des murs incluse. Peinture fournie par le prestataire selon les références que nous validerons.",
    },
  },
  {
    key: "cli11", g: "m", firstname: "Koffi", lastname: "N'Guessan", country: "CI", city: "Abidjan", quartier: "Deux Plateaux", clientType: "entreprise",
    profession: "Fondateur", company: "EduTech Côte d'Ivoire", sector: "Éducation numérique",
    mission: {
      titre: "Refonte UX/UI d'une plateforme de cours en ligne", metier: ["Digital et Informatique", "Design et UX/UI"], professionalType: "EXPERT_DIGITAL",
      mode: "distance", budgetType: "FIXED", model: "S1", budget: 1200000, delaiJours: 45, level: "Senior",
      tags: ["Figma", "Design system", "Tests utilisateurs", "Mobile"],
      description: "Notre plateforme compte 8 000 élèves. Nous voulons refondre les parcours d'inscription, de suivi de cours et de paiement. Livrables : audit, maquettes Figma de 25 écrans, design system et tests auprès de 10 élèves. Paiement forfaitaire avec sous-tâches validées une à une.",
    },
  },
  {
    key: "cli12", g: "f", firstname: "Salamatou", lastname: "Garba", country: "NE", city: "Niamey", quartier: "Terminus", clientType: "entreprise",
    profession: "Directrice des ressources humaines", company: "Banque Sahel Crédit", sector: "Banque",
    mission: {
      titre: "Formation « accueil et relation client » pour 30 agents", metier: ["Enseignement et Formation", "Formation entreprise"], professionalType: "EXPERT_DIGITAL",
      mode: "hybride", budgetType: "QUOTE", model: "S1", delaiJours: 30,
      tags: ["Relation client", "Mises en situation", "Évaluation"],
      description: "Formation de 3 jours pour 30 agents de guichet répartis en 2 groupes, avec un module à distance de suivi à un mois. Merci de proposer un programme, les supports et une évaluation avant / après.",
    },
  },
  {
    key: "cli13", g: "m", firstname: "Ikechukwu", lastname: "Nnamdi", country: "NG", city: "Abuja", quartier: "Maitama", clientType: "entreprise",
    profession: "Office manager", company: "Maitama Legal Partners", sector: "Services juridiques",
    mission: {
      titre: "Remote IT support for a 12-workstation law firm", metier: ["Digital et Informatique", "Support informatique"], professionalType: "EXPERT_DIGITAL",
      mode: "distance", budgetType: "RATE", model: "S2H", timeRate: 4000, timeMaxQuantity: 40, delaiJours: 60,
      tags: ["Microsoft 365", "Troubleshooting", "Printers", "Backups"],
      description: "We need remote IT support for 12 workstations: Microsoft 365 issues, printers, backups and new staff setup. Billed per hour, up to 40 hours over two months, with a short report for each intervention.",
    },
  },
  {
    key: "cli14", g: "f", firstname: "Nadège", lastname: "Houessou", country: "BJ", city: "Porto-Novo", quartier: "Tokpota", clientType: "particulier",
    profession: "Infirmière",
    mission: {
      titre: "Aide au déménagement d'un appartement 3 pièces", metier: [MAN, "Déménagement"], professionalType: "MANOEUVRE",
      mode: "presentiel", budgetType: "RATE", model: "S2H", timeRate: 1500, timeMaxQuantity: 24, delaiJours: 3,
      tags: ["Port de charges", "Emballage", "Démontage de meubles"],
      description: "Déménagement d'un 3 pièces au 2e étage vers une maison à 5 km. Besoin de 3 personnes pendant environ 8 heures pour emballer, porter et charger le camion (camion fourni). Payé à l'heure, 24 heures maximum au total.",
    },
  },
  {
    key: "cli15", g: "m", firstname: "Adama", lastname: "Diarra", country: "CI", city: "Abidjan", quartier: "Bingerville", clientType: "entreprise",
    profession: "Conducteur de travaux", company: "Ivoire Bâtiment Services", sector: "BTP",
    mission: {
      titre: "Manœuvres pour chantier de villa — 20 jours", metier: [MAN, "Manœuvre chantier"], professionalType: "MANOEUVRE",
      mode: "presentiel", budgetType: "RATE", model: "S2J", timeRate: 6000, timeMaxQuantity: 20, delaiJours: 25,
      tags: ["Mortier", "Transport de matériaux", "Coffrage"],
      description: "Chantier de villa à Bingerville : nous cherchons un manœuvre pour 20 jours ouvrés, de 7 h à 16 h, en appui de notre équipe de maçons. Pointage quotidien validé par notre chef de chantier.",
    },
  },
  {
    key: "cli16", g: "m", firstname: "Souleymane", lastname: "Barry", country: "BF", city: "Bobo-Dioulasso", quartier: "Sarfalao", clientType: "entreprise",
    profession: "Gérant", company: "Ferme avicole Barry", sector: "Élevage",
    mission: {
      titre: "Soudure de cages et d'abreuvoirs pour un poulailler", metier: ["Artisanat", "Soudure"], professionalType: "ARTISAN",
      mode: "presentiel", budgetType: "RATE", model: "S2J", timeRate: 15000, timeMaxQuantity: 8, delaiJours: 15, materiel: "client",
      tags: ["Soudure", "Cages", "Structures métalliques"],
      description: "Fabrication de 20 cages de ponte et réparation des structures métalliques d'un poulailler. Matériaux fournis par nos soins. Payé à la journée, 8 jours maximum.",
    },
  },
  {
    key: "cli17", g: "f", firstname: "Ayodele", lastname: "Ogunleye", country: "NG", city: "Lagos", quartier: "Apapa", clientType: "entreprise",
    profession: "Warehouse manager", company: "Apapa Foods Distribution", sector: "Distribution alimentaire",
    mission: {
      titre: "Warehouse loaders for stock count and reorganisation", metier: [MAN, "Manutention"], professionalType: "MANOEUVRE",
      mode: "presentiel", budgetType: "RATE", model: "S2J", timeRate: 7000, timeMaxQuantity: 10, delaiJours: 14,
      tags: ["Palletising", "Stock count", "Shelving"],
      description: "Our warehouse needs a full stock count and reorganisation: moving pallets, labelling, cleaning shelves. 10 working days maximum, paid per day.",
    },
  },
  {
    key: "cli18", g: "m", firstname: "Mahamadou", lastname: "Issa", country: "NE", city: "Maradi", quartier: "Dan Goulbi", clientType: "association",
    profession: "Coordinateur", company: "Coopérative maraîchère Dan Goulbi", sector: "Agriculture",
    mission: {
      titre: "Ouvriers agricoles pour la campagne de récolte d'oignons", metier: [MAN, "Travaux agricoles"], professionalType: "MANOEUVRE",
      mode: "presentiel", budgetType: "RATE", model: "S2W", timeRate: 20000, timeMaxQuantity: 4, delaiJours: 30,
      tags: ["Récolte", "Conditionnement", "Séchage"],
      description: "Récolte, séchage et mise en sacs des oignons sur 8 hectares. Engagement à la semaine (6 jours de travail), 4 semaines maximum. Repas de midi offert.",
    },
  },
  {
    key: "cli19", g: "f", firstname: "Delphine", lastname: "Agbodjan", country: "TG", city: "Lomé", quartier: "Nyékonakpoè", clientType: "association",
    profession: "Directrice exécutive", company: "ONG Jeunesse et Avenir", sector: "Développement social",
    mission: {
      titre: "Coordination d'un projet d'insertion de jeunes — 6 semaines", metier: ["Administration et Gestion", "Gestion de projet"], professionalType: "EXPERT_DIGITAL",
      mode: "hybride", budgetType: "RATE", model: "S2W", timeRate: 250000, timeMaxQuantity: 6, delaiJours: 45,
      tags: ["Planification", "Suivi-évaluation", "Rapport bailleur"],
      description: "Nous cherchons une personne pour coordonner le démarrage d'un projet d'insertion de 100 jeunes : planning, recrutement des formateurs, outils de suivi et premier rapport au bailleur. Payé à la semaine, 6 semaines maximum.",
    },
  },
  {
    key: "cli20", g: "m", firstname: "Babacar", lastname: "Ndoye", country: "SN", city: "Dakar", quartier: "Plateau", clientType: "entreprise",
    profession: "Directeur administratif", company: "Cabinet d'expertise Ndoye & Associés", sector: "Conseil",
    mission: {
      titre: "Entretien quotidien de bureaux (contrat de 3 mois)", metier: [MAN, "Nettoyage"], professionalType: "MANOEUVRE",
      mode: "presentiel", budgetType: "RATE", model: "S2M", timeRate: 90000, timeMaxQuantity: 3, delaiJours: 95,
      tags: ["Nettoyage de bureaux", "Sanitaires", "Vitres"],
      description: "Entretien de 250 m² de bureaux, du lundi au vendredi de 6 h à 9 h : sols, poubelles, sanitaires, vitres une fois par semaine. Produits fournis. Contrat mensuel, 3 mois maximum, renouvelable.",
    },
  },
  {
    key: "cli21", g: "f", firstname: "Sandrine", lastname: "Kouamé", country: "CI", city: "Yamoussoukro", quartier: "Morofé", clientType: "entreprise",
    profession: "Gérante", company: "Hôtel Les Lacs", sector: "Hôtellerie",
    mission: {
      titre: "Animation des réseaux sociaux d'un hôtel — 4 mois", metier: ["Communication et Marketing", "Communication digitale"], professionalType: "EXPERT_DIGITAL",
      mode: "distance", budgetType: "RATE", model: "S2M", timeRate: 200000, timeMaxQuantity: 4, delaiJours: 125,
      tags: ["Community management", "Instagram", "Facebook", "Calendrier éditorial"],
      description: "Animation Facebook et Instagram : 12 publications par mois, stories, réponses aux messages sous 24 h et rapport mensuel. Photos fournies par l'hôtel, une séance photo à prévoir au premier mois. Payé au mois, 4 mois maximum.",
    },
  },
  {
    key: "cli22", g: "m", firstname: "Ismaël", lastname: "Ouattara", country: "BF", city: "Ouagadougou", quartier: "Cissin", clientType: "particulier",
    profession: "Médecin",
    mission: {
      titre: "Installation de 3 climatiseurs dans une maison", metier: ["Énergie et Électricité", "Climatisation"], professionalType: "ARTISAN",
      mode: "presentiel", budgetType: "QUOTE", delaiJours: 10, materiel: "client",
      tags: ["Installation split", "Liaisons frigorifiques", "Mise en service"],
      description: "Pose de 3 climatiseurs split (achetés par mes soins) : un salon et deux chambres, avec liaisons frigorifiques, évacuation des condensats et mise en service. Merci de préciser dans le devis le prix par appareil et le modèle de paiement que vous proposez.",
    },
  },
  {
    key: "cli23", g: "f", firstname: "Blessing", lastname: "Ibe", country: "NG", city: "Port Harcourt", quartier: "Trans-Amadi", clientType: "administration",
    profession: "Facility officer", company: "Rivers State Primary Health Centre", sector: "Santé publique",
    mission: {
      titre: "Grounds clearing at a primary health centre", metier: [MAN, "Espaces verts"], professionalType: "MANOEUVRE",
      mode: "presentiel", budgetType: "FIXED", budget: 150000, delaiJours: 7,
      tags: ["Bush clearing", "Green waste removal", "Grass cutting"],
      description: "Clearing and cleaning of the 3,000 m² grounds around the health centre: bush clearing, grass cutting and removal of green waste. Tools available on site.",
    },
  },
  {
    key: "cli24", g: "m", firstname: "Lionel", lastname: "Dégbé", country: "BJ", city: "Parakou", quartier: "Zongo", clientType: "entreprise",
    profession: "Fondateur", company: "Borgou Agro Export", sector: "Export agricole",
    mission: {
      titre: "Rédaction des contenus d'un site d'export de produits agricoles", metier: ["Communication et Marketing", "Rédaction"], professionalType: "EXPERT_DIGITAL",
      mode: "distance", budgetType: "QUOTE", delaiJours: 20,
      tags: ["Rédaction web", "Fiches produits", "Français et anglais"],
      description: "Rédaction de 6 pages de site et de 15 fiches produits (soja, anacarde, karité…) en français et en anglais, orientées acheteurs internationaux. Interview de 1 h avec le fondateur pour cadrer le ton.",
    },
  },
  {
    key: "cli25", g: "f", firstname: "Coumba", lastname: "Faye", country: "SN", city: "Saint-Louis", quartier: "Nord", clientType: "particulier",
    profession: "Organisatrice de mariages",
    mission: {
      titre: "Équipe de montage pour un mariage de 300 invités", metier: [MAN, "Événementiel"], professionalType: "MANOEUVRE",
      mode: "presentiel", budgetType: "FIXED", budget: 120000, delaiJours: 5,
      tags: ["Montage de tentes", "Installation de tables", "Démontage"],
      description: "Montage de 2 tentes, installation de 30 tables et 300 chaises la veille, puis démontage le lendemain du mariage. Deux personnes, matériel sur place.",
    },
  },
];
