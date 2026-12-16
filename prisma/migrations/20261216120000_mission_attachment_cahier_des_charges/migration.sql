-- Pièces du cahier des charges (2026-12-16) : marquées pour pouvoir s'ouvrir aux comptes
-- vérifiés sans exposer livrables, preuves ni constats. Les lignes existantes restent fermées.
ALTER TABLE "MissionAttachment" ADD COLUMN "isSpec" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "MissionAttachment" ADD COLUMN "fileName" TEXT;
ALTER TABLE "MissionAttachment" ADD COLUMN "size" INTEGER;

CREATE INDEX "MissionAttachment_missionId_isSpec_idx" ON "MissionAttachment"("missionId", "isSpec");
