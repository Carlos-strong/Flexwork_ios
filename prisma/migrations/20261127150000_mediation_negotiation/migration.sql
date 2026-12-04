-- Délai de négociation directe d'un litige (2026-11-27) : échéance figée à l'ouverture, réglage admin.
ALTER TABLE "Mediation" ADD COLUMN "negotiationDeadline" TIMESTAMP(3);

CREATE TABLE "PlatformSetting" (
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlatformSetting_pkey" PRIMARY KEY ("key")
);
