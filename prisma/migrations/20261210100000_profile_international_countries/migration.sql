-- Intervention à l'international (2026-12-10) : pays couverts en plus du pays de rattachement.
-- Liste vide par défaut : aucun profil existant n'intervient hors de son pays sans l'avoir dit.
ALTER TABLE "Profile" ADD COLUMN "internationalCountries" TEXT[] DEFAULT ARRAY[]::TEXT[];
