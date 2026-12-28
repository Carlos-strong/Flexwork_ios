-- Comptes de démonstration (2026-12-28) : créés par `npm run demo:seed`, pilotés par le
-- superviseur, retirés au fil des inscriptions réelles (src/lib/demo-accounts.ts).
ALTER TABLE "User" ADD COLUMN "isDemo" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "User" ADD COLUMN "demoBatch" TEXT;
CREATE INDEX "User_isDemo_idx" ON "User"("isDemo");
