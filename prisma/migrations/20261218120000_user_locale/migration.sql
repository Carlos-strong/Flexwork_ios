-- Langue de l'interface (2026-12-18) : les comptes existants restent en français.
ALTER TABLE "User" ADD COLUMN "locale" TEXT NOT NULL DEFAULT 'fr';
