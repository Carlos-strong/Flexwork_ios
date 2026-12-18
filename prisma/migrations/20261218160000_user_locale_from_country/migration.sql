-- Langue par défaut selon le pays d'inscription (2026-12-18), pour les comptes créés AVANT
-- cette règle : ils ont tous reçu « fr » par défaut, aucun n'a encore pu choisir (le sélecteur
-- FR/EN n'a jamais été en ligne). Même correspondance que src/lib/countries.ts : seul le
-- Nigeria, parmi les pays ouverts, est anglophone. Chacun peut ensuite changer librement.
UPDATE "User" SET "locale" = 'en' WHERE "country" = 'NG' AND "locale" = 'fr';
