-- Compteur d'abandons du client (2026-11-27, étape 4) : incident PSP exclu, contestation par le support.
ALTER TABLE "Mission" ADD COLUMN "defaultPspIncident" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "abandonVoidedAt" TIMESTAMP(3),
ADD COLUMN "abandonVoidReason" TEXT,
ADD COLUMN "abandonVoidedById" TEXT;

CREATE INDEX "Mission_clientId_defaultParty_annuleeAt_idx" ON "Mission"("clientId", "defaultParty", "annuleeAt");
