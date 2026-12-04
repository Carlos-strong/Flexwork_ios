-- Rappels avant échéance de signature / financement (2026-11-27, étape 3).
ALTER TABLE "Mission" ADD COLUMN "deadlineReminders" TEXT[] DEFAULT ARRAY[]::TEXT[];
