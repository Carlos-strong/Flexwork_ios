-- Modèle de paiement imposé par le client et jalons définis par lui (2026-12-18).
ALTER TABLE "Mission" ADD COLUMN "imposedFinancingModeKey" TEXT;
ALTER TABLE "Mission" ADD COLUMN "clientJalons" JSONB;
