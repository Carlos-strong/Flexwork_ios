-- Démarrage confirmé et réserve classée (2026-12-29).
ALTER TABLE "Mission" ADD COLUMN "startDueAt" TIMESTAMP(3),
ADD COLUMN "startedAt" TIMESTAMP(3),
ADD COLUMN "startConfirmedAt" TIMESTAMP(3);

ALTER TABLE "MissionProposal" ADD COLUMN "reserveRank" INTEGER,
ADD COLUMN "reserveDeclinedAt" TIMESTAMP(3);

-- Favoris existants : classés par ordre de candidature.
UPDATE "MissionProposal" p
SET "reserveRank" = r.rank
FROM (
  SELECT id, ROW_NUMBER() OVER (PARTITION BY "missionId" ORDER BY "createdAt", id)::int AS rank
  FROM "MissionProposal"
  WHERE status = 'preselectionnee'
) r
WHERE p.id = r.id;
