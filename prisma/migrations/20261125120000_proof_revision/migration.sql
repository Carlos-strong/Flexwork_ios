-- Révision de preuves : lien vers la preuve rejetée que la correction remplace.
ALTER TABLE "MissionAttachment" ADD COLUMN "replacesId" TEXT;
CREATE INDEX "MissionAttachment_replacesId_idx" ON "MissionAttachment"("replacesId");
