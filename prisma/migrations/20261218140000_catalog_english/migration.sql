-- Libellés anglais du référentiel (2026-12-18). Facultatifs : vide = affichage du français.
-- Remplis par `npm run db:translate-catalog` depuis prisma/catalog-en.json.
ALTER TABLE "categories" ADD COLUMN "libelleEn" TEXT;
ALTER TABLE "categories" ADD COLUMN "descriptionEn" TEXT;
ALTER TABLE "metiers" ADD COLUMN "libelleEn" TEXT;
ALTER TABLE "metiers" ADD COLUMN "descriptionEn" TEXT;
ALTER TABLE "services" ADD COLUMN "libelleEn" TEXT;
ALTER TABLE "services" ADD COLUMN "descriptionEn" TEXT;
ALTER TABLE "qualification_specialties" ADD COLUMN "libelleEn" TEXT;
