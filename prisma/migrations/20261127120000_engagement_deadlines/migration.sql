-- Garantie de signature et de financement après sélection (2026-11-27) : échéances stockées,
-- annulation automatique pour défaut, réserve rouverte, relance après dépôt tardif.
ALTER TYPE "MissionStatus" ADD VALUE 'expiree_sans_attribution';

ALTER TABLE "Mission" ADD COLUMN "firstSignatureDueAt" TIMESTAMP(3),
ADD COLUMN "counterSignatureDueAt" TIMESTAMP(3),
ADD COLUMN "fundingDueAt" TIMESTAMP(3),
ADD COLUMN "defaultParty" VARCHAR(20),
ADD COLUMN "defaultKind" VARCHAR(30),
ADD COLUMN "reserveOpenUntil" TIMESTAMP(3),
ADD COLUMN "relaunchProposedAt" TIMESTAMP(3),
ADD COLUMN "relaunchExpiresAt" TIMESTAMP(3);

ALTER TABLE "PrestationContract" ADD COLUMN "cancelledAt" TIMESTAMP(3),
ADD COLUMN "cancellationReason" VARCHAR(40);
