-- Délai d'acceptation tacite compté depuis la soumission À 100 % (2026-12-02).
ALTER TABLE "Mission" ADD COLUMN "completeSubmittedAt" TIMESTAMP(3);
ALTER TABLE "Jalon" ADD COLUMN "completeSubmittedAt" TIMESTAMP(3);

-- Livrables déjà en revue avec 100 % déclarés : le délai garde son point de départ actuel.
UPDATE "Mission" SET "completeSubmittedAt" = "submittedAt"
  WHERE "status" = 'livrable_soumis' AND "declaredProgress" >= 100 AND "submittedAt" IS NOT NULL;
UPDATE "Jalon" SET "completeSubmittedAt" = "submittedAt"
  WHERE "status" = 'livrable_soumis' AND "declaredProgress" >= 100 AND "submittedAt" IS NOT NULL;
