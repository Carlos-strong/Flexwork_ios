-- Métiers secondaires du catalogue (2026-12-20) : un artisan ne candidate qu'aux missions de
-- son métier principal ou de l'un de ses (au plus 2) métiers secondaires.
ALTER TABLE "Profile" ADD COLUMN "secondaryMetierIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
