-- Type de prestataire repris du type d'activité (2026-12-18), pour les profils créés avant
-- que la création ne le remplisse d'elle-même (src/app/api/profile/route.ts). Même
-- correspondance que providerKindForRole (src/lib/provider-options.ts). Un type déjà choisi
-- n'est jamais remplacé.
UPDATE "Profile" p
SET "providerKind" = CASE u."role"
    WHEN 'expert_digital' THEN 'independant'::"ProviderKind"
    WHEN 'expert_btp_autres' THEN 'entreprise'::"ProviderKind"
    WHEN 'artisan' THEN 'artisan'::"ProviderKind"
    WHEN 'manoeuvre' THEN 'manoeuvre'::"ProviderKind"
  END
FROM "User" u
WHERE p."userId" = u."id"
  AND p."providerKind" IS NULL
  AND u."role" IN ('expert_digital', 'expert_btp_autres', 'artisan', 'manoeuvre');
