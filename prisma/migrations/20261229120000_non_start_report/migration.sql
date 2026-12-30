-- Signalement de non-démarrage (2026-12-29).
CREATE TYPE "MediationKind" AS ENUM ('litige', 'non_demarrage');

ALTER TYPE "MediationOutcome" ADD VALUE 'nouvelle_date';
ALTER TYPE "MediationOutcome" ADD VALUE 'non_demarrage_constate';
ALTER TYPE "MediationOutcome" ADD VALUE 'non_demarrage_ecarte';

ALTER TABLE "Mediation" ADD COLUMN "kind" "MediationKind" NOT NULL DEFAULT 'litige',
ADD COLUMN "responseDueAt" TIMESTAMP(3),
ADD COLUMN "providerResponse" VARCHAR(20),
ADD COLUMN "providerRespondedAt" TIMESTAMP(3),
ADD COLUMN "proposedStartAt" TIMESTAMP(3),
ADD COLUMN "dateDeclinedAt" TIMESTAMP(3),
ADD COLUMN "decisionReason" TEXT;

CREATE INDEX "Mediation_kind_outcome_idx" ON "Mediation"("kind", "outcome");
