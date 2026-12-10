// Villes principales par pays, pour la cascade Pays → Ville du formulaire de mission.
//
// Aucun référentiel de villes n'existe en base, et en créer un (table + administration +
// import) serait un chantier à part entière pour une liste qui ne bouge pas. C'est donc une
// constante, comme `COUNTRIES` dont elle suit exactement les codes : les sept pays ouverts à
// l'inscription sont couverts, aucun autre.
//
// `autre` est volontaire : la liste n'est pas exhaustive, et une mission dans une ville
// absente doit rester publiable. Le champ libre prend alors le relais côté formulaire.
export const CITIES_BY_COUNTRY: Record<string, readonly string[]> = {
  BJ: ["Cotonou", "Porto-Novo", "Parakou", "Abomey-Calavi", "Bohicon", "Djougou", "Natitingou"],
  TG: ["Lomé", "Sokodé", "Kara", "Kpalimé", "Atakpamé"],
  SN: ["Dakar", "Thiès", "Saint-Louis", "Touba", "Ziguinchor", "Kaolack"],
  CI: ["Abidjan", "Yamoussoukro", "Bouaké", "Daloa", "San-Pédro", "Korhogo"],
  BF: ["Ouagadougou", "Bobo-Dioulasso", "Koudougou", "Banfora"],
  NE: ["Niamey", "Zinder", "Maradi", "Agadez"],
  NG: ["Lagos", "Abuja", "Kano", "Ibadan", "Port Harcourt"],
};

export function citiesFor(countryCode: string | null | undefined): readonly string[] {
  return (countryCode && CITIES_BY_COUNTRY[countryCode]) || [];
}

// ── Liste complète, pour « Zones couvertes » (profil prestataire, onglet Localisation), 2026-12-10 ──
//
// Bénin : les 77 communes. Autres pays : les principales villes (chefs-lieux et grandes
// agglomérations). Pas exhaustive partout : le formulaire garde une saisie libre (« Autre ville… »).
// La liste courte ci-dessus reste celle du formulaire de mission, inchangée.
const FULL_CITIES_BY_COUNTRY: Record<string, readonly string[]> = {
  BJ: [
    // Alibori
    "Banikoara", "Gogounou", "Kandi", "Karimama", "Malanville", "Ségbana",
    // Atacora
    "Boukoumbé", "Cobly", "Kérou", "Kouandé", "Matéri", "Natitingou", "Péhunco", "Tanguiéta", "Toucountouna",
    // Atlantique
    "Abomey-Calavi", "Allada", "Kpomassè", "Ouidah", "Sô-Ava", "Toffo", "Tori-Bossito", "Zè",
    // Borgou
    "Bembèrèkè", "Kalalé", "N'Dali", "Nikki", "Parakou", "Pèrèrè", "Sinendé", "Tchaourou",
    // Collines
    "Bantè", "Dassa-Zoumè", "Glazoué", "Ouèssè", "Savalou", "Savè",
    // Couffo
    "Aplahoué", "Djakotomey", "Dogbo", "Klouékanmè", "Lalo", "Toviklin",
    // Donga
    "Bassila", "Copargo", "Djougou", "Ouaké",
    // Littoral
    "Cotonou",
    // Mono
    "Athiémé", "Bopa", "Comè", "Grand-Popo", "Houéyogbé", "Lokossa",
    // Ouémé
    "Adjarra", "Adjohoun", "Aguégués", "Akpro-Missérété", "Avrankou", "Bonou", "Dangbo", "Porto-Novo", "Sèmè-Kpodji",
    // Plateau
    "Adja-Ouèrè", "Ifangni", "Kétou", "Pobè", "Sakété",
    // Zou
    "Abomey", "Agbangnizoun", "Bohicon", "Covè", "Djidja", "Ouinhi", "Za-Kpota", "Zagnanado", "Zogbodomey",
  ],
  TG: [
    "Lomé", "Baguida", "Aného", "Agbodrafo", "Tsévié", "Vogan", "Tabligbo", "Kévé", "Notsé", "Atakpamé",
    "Kpalimé", "Badou", "Amlamé", "Kougnohou", "Tohoun", "Anié", "Sotouboua", "Sokodé", "Tchamba", "Blitta",
    "Bafilo", "Bassar", "Kara", "Niamtougou", "Pagouda", "Kandé", "Guérin-Kouka", "Dapaong", "Mango",
    "Cinkassé", "Tandjouaré", "Mandouri",
  ],
  SN: [
    "Dakar", "Pikine", "Guédiawaye", "Rufisque", "Keur Massar", "Bargny", "Diamniadio", "Thiès", "Mbour",
    "Saly", "Joal-Fadiouth", "Tivaouane", "Touba", "Mbacké", "Diourbel", "Bambey", "Kaolack", "Nioro du Rip",
    "Guinguinéo", "Kaffrine", "Koungheul", "Fatick", "Foundiougne", "Gossas", "Sokone", "Saint-Louis",
    "Richard-Toll", "Dagana", "Podor", "Louga", "Kébémer", "Linguère", "Matam", "Ourossogui", "Kanel",
    "Tambacounda", "Bakel", "Kédougou", "Kolda", "Vélingara", "Sédhiou", "Ziguinchor", "Bignona", "Oussouye",
  ],
  CI: [
    "Abidjan", "Yamoussoukro", "Bouaké", "Daloa", "San-Pédro", "Korhogo", "Man", "Gagnoa", "Divo",
    "Abengourou", "Soubré", "Anyama", "Bingerville", "Grand-Bassam", "Bonoua", "Dabou", "Agboville",
    "Adzopé", "Aboisso", "Adiaké", "Bondoukou", "Bouna", "Tanda", "Agnibilékrou", "Odienné", "Séguéla",
    "Mankono", "Ferkessédougou", "Boundiali", "Tengréla", "Katiola", "Dimbokro", "Bongouanou", "Daoukro",
    "Toumodi", "Tiassalé", "Bouaflé", "Sinfra", "Zuénoula", "Oumé", "Lakota", "Issia", "Vavoua", "Duékoué",
    "Guiglo", "Danané", "Biankouma", "Touba", "Sassandra", "Tabou",
  ],
  BF: [
    "Ouagadougou", "Bobo-Dioulasso", "Koudougou", "Banfora", "Ouahigouya", "Pouytenga", "Kaya", "Tenkodogo",
    "Fada N'Gourma", "Dédougou", "Dori", "Gaoua", "Ziniaré", "Réo", "Kombissiri", "Manga", "Pô", "Léo",
    "Sapouy", "Houndé", "Boromo", "Diébougou", "Batié", "Nouna", "Tougan", "Toma", "Solenzo", "Yako",
    "Gourcy", "Titao", "Kongoussi", "Djibo", "Boulsa", "Bogandé", "Koupéla", "Garango", "Zorgho", "Orodara",
    "Sindou", "Diapaga", "Pama", "Gayéri", "Sebba",
  ],
  NE: [
    "Niamey", "Zinder", "Maradi", "Agadez", "Tahoua", "Dosso", "Tillabéri", "Diffa", "Arlit", "Birni-N'Konni",
    "Gaya", "Dogondoutchi", "Loga", "Tessaoua", "Madarounfa", "Guidan Roumdji", "Dakoro", "Aguié", "Mayahi",
    "Madaoua", "Bouza", "Keita", "Illéla", "Abalak", "Tchintabaraden", "Mirriah", "Magaria", "Tanout",
    "Gouré", "Filingué", "Téra", "Say", "Kollo", "Ouallam", "Nguigmi", "Mainé-Soroa", "Bilma", "Ingall",
  ],
  NG: [
    "Lagos", "Ikeja", "Ikorodu", "Lekki", "Badagry", "Abuja", "Kano", "Ibadan", "Ogbomosho", "Oyo",
    "Port Harcourt", "Benin City", "Kaduna", "Zaria", "Abeokuta", "Ijebu-Ode", "Sagamu", "Ota", "Ilorin",
    "Onitsha", "Nnewi", "Awka", "Aba", "Umuahia", "Enugu", "Abakaliki", "Owerri", "Jos", "Warri", "Asaba",
    "Yenagoa", "Calabar", "Uyo", "Akure", "Osogbo", "Ilesa", "Ife", "Ado-Ekiti", "Sokoto", "Katsina",
    "Maiduguri", "Yola", "Bauchi", "Gombe", "Jalingo", "Makurdi", "Lafia", "Lokoja", "Minna",
    "Birnin Kebbi", "Gusau", "Dutse", "Damaturu",
  ],
};

/**
 * Toutes les villes connues d'un pays (liste complète + liste courte), sans doublon, triées par
 * ordre alphabétique français ; liste vide pour un pays inconnu.
 */
export function allCitiesFor(countryCode: string | null | undefined): string[] {
  if (!countryCode) return [];
  const all = new Set([...(FULL_CITIES_BY_COUNTRY[countryCode] ?? []), ...(CITIES_BY_COUNTRY[countryCode] ?? [])]);
  return [...all].sort((x, y) => x.localeCompare(y, "fr"));
}
