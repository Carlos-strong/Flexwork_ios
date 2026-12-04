-- Retenue de garantie versée N jours après le dernier jalon (2026-11-29). Les contrats existants
-- gardent 0 : leur Article 4 promet un versement à la validation du dernier jalon.
ALTER TABLE "PrestationContract" ADD COLUMN "retentionDelayDays" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "PrestationContract" ADD COLUMN "retentionDueAt" TIMESTAMP(3);
CREATE INDEX "PrestationContract_retentionDueAt_idx" ON "PrestationContract"("retentionDueAt");
