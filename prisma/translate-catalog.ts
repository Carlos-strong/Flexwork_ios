import { PrismaClient } from "@prisma/client";
import dictionary from "./catalog-en.json";

// Libellés anglais du référentiel (2026-12-18).
//
// `catalog-en.json` associe un libellé FRANÇAIS à sa traduction anglaise. Il est indexé par le
// texte, pas par l'identifiant : les identifiants diffèrent d'une base à l'autre (dev, recette,
// production) et le catalogue s'édite depuis le Back Office, alors que le libellé français, lui,
// est la référence partagée.
//
// Le script ne remplit que les colonnes anglaises VIDES : une traduction corrigée à la main dans
// le Back Office n'est jamais écrasée. Il liste les libellés sans traduction connue (catégorie,
// métier ou compétence ajoutés depuis) pour qu'on complète le dictionnaire ou le Back Office.
//
//   npm run db:translate-catalog

const EN = dictionary as Record<string, string>;

type Row = { id: string; libelle: string; libelleEn: string | null; description?: string | null; descriptionEn?: string | null };

export async function translateCatalog(prisma: PrismaClient): Promise<{ updated: number; missing: string[] }> {
  const missing = new Set<string>();
  let updated = 0;

  // Mise à jour d'une ligne : seules les colonnes anglaises vides et traduisibles sont écrites.
  const patchFor = (row: Row) => {
    const data: { libelleEn?: string; descriptionEn?: string } = {};
    if (!row.libelleEn) {
      if (EN[row.libelle]) data.libelleEn = EN[row.libelle];
      else missing.add(row.libelle);
    }
    if (row.description && !row.descriptionEn) {
      if (EN[row.description]) data.descriptionEn = EN[row.description];
      else missing.add(row.description);
    }
    return Object.keys(data).length > 0 ? data : null;
  };

  const select = { id: true, libelle: true, libelleEn: true, description: true, descriptionEn: true } as const;

  for (const row of await prisma.categorie.findMany({ select })) {
    const data = patchFor(row);
    if (data) (await prisma.categorie.update({ where: { id: row.id }, data }), updated++);
  }
  for (const row of await prisma.metier.findMany({ select })) {
    const data = patchFor(row);
    if (data) (await prisma.metier.update({ where: { id: row.id }, data }), updated++);
  }
  // 1 300 compétences : regroupées par traduction pour n'écrire qu'une requête par libellé.
  const services = await prisma.service.findMany({ select });
  const byPatch = new Map<string, { data: { libelleEn?: string; descriptionEn?: string }; ids: string[] }>();
  for (const row of services) {
    const data = patchFor(row);
    if (!data) continue;
    const key = JSON.stringify(data);
    const entry = byPatch.get(key) ?? { data, ids: [] };
    entry.ids.push(row.id);
    byPatch.set(key, entry);
  }
  for (const { data, ids } of byPatch.values()) {
    const { count } = await prisma.service.updateMany({ where: { id: { in: ids } }, data });
    updated += count;
  }
  for (const row of await prisma.qualificationSpecialty.findMany({ select: { id: true, libelle: true, libelleEn: true } })) {
    const data = patchFor(row);
    if (data) (await prisma.qualificationSpecialty.update({ where: { id: row.id }, data }), updated++);
  }

  return { updated, missing: [...missing].sort((a, b) => a.localeCompare(b, "fr")) };
}

if (require.main === module) {
  const prisma = new PrismaClient();
  translateCatalog(prisma)
    .then(({ updated, missing }) => {
      console.log(`🌍 Libellés anglais : ${updated} ligne(s) complétée(s).`);
      if (missing.length > 0) {
        console.log(`⚠️  ${missing.length} libellé(s) sans traduction connue — à ajouter dans prisma/catalog-en.json ou dans le Back Office :`);
        for (const m of missing) console.log(`   - ${m}`);
      } else {
        console.log("✅ Tout le référentiel a sa traduction anglaise.");
      }
    })
    .catch((e) => {
      console.error("❌ Erreur:", e);
      process.exit(1);
    })
    .finally(() => prisma.$disconnect());
}
