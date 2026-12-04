-- Archivage manuel, par le client, du prestataire retenu sur une mission clôturée (2026-11-30).
ALTER TABLE "MissionProposal" ADD COLUMN "clientArchivedAt" TIMESTAMP(3);
