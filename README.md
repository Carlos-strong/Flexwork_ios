# Flexwork

Plateforme de mise en relation entre clients et prestataires (missions, devis, contrats signés, séquestre et versements).

Stack : Next.js 14 (App Router), Prisma + PostgreSQL, NextAuth (connexion par code OTP), pg-boss pour le worker, Tailwind.

## Démarrer en local

Prérequis : Node 20 et un PostgreSQL local.

```bash
npm install
cp .env.example .env.local   # puis ajuster DATABASE_URL et AUTH_SECRET
npm run db:migrate           # applique les migrations
npm run db:seed              # données de démo (db:seed-catalog pour le catalogue)
npm run dev                  # Next.js sur :3000 + Mailpit
```

Les codes OTP et les e-mails arrivent dans Mailpit : http://localhost:8025.

Le worker (tâches planifiées et files) tourne à part : `npm run worker`.

Pour créer un compte administrateur : `npx tsx scripts/create-admin.ts`.

## Tests

```bash
npm run test:db:prepare   # crée la base flexwork_test (une fois, puis après chaque migration)
npm test                  # Vitest
npx playwright test       # tests navigateur (dossier e2e/)
```

Les tests refusent de tourner sur une base dont le nom ne finit pas par `_test`.

## Structure

- `src/app` : pages et routes API
- `src/lib` : logique métier (séquestre, contrats, médiation…) et ses tests
- `src/components` : composants React
- `src/worker` : worker de fond
- `prisma` : schéma, migrations et seeds
- `scripts` : outils de maintenance

## Mise en production

Voir [deploy/README.md](deploy/README.md) (Docker Compose sur un VPS), [DEPLOYMENT-PRODUCTION.md](DEPLOYMENT-PRODUCTION.md) (prérequis) et [devops.md](devops.md) (pas à pas sur OVH).
