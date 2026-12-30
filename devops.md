Ton poste est sous Windows et le VPS est un Ubuntu chez OVH : j'adapte les étapes à ce cas. Côté Windows, Git Bash a `ssh`, `scp` et `tar`, mais ni `rsync` ni WSL Ubuntu. Le script `deploy/push.sh` ne fonctionnera donc pas tel quel. Je propose à la place d'envoyer le code avec `tar` à travers `ssh`, ce qui marche directement depuis Git Bash.

## 1. Se connecter (particularité OVH)

Sur les VPS OVH, l'utilisateur par défaut est **`ubuntu`** (avec `sudo`), pas `root`. Ses identifiants sont dans le mail de livraison, ou ta clé SSH si tu l'as ajoutée à la commande. Depuis Git Bash :

```bash
ssh ubuntu@IP_DU_VPS
```

Vérifie ensuite la RAM avec `free -h` : il faut au moins 4 Go pour compiler.

## 2. Préparer le serveur (une seule fois, sur le VPS)

```bash
sudo apt update && sudo apt -y upgrade
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker ubuntu          # docker sans sudo
sudo ufw allow OpenSSH && sudo ufw allow 80 && sudo ufw allow 443 && sudo ufw --force enable
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
sudo mkdir -p /opt/flexwork/deploy/backups && sudo chown -R ubuntu:ubuntu /opt/flexwork
exit                                    # puis se reconnecter pour que le groupe docker soit pris en compte
```

`ufw allow OpenSSH` doit passer **avant** `ufw enable`, sinon tu perds l'accès SSH. Le pare-feu réseau d'OVH (dans le Manager) est désactivé par défaut : tu peux le laisser ainsi.

## 3. Envoyer le code (depuis Git Bash, à la racine du projet)

```bash
cd /c/laragon/www/Flexwork_ios
tar czf - \
  --exclude=.git --exclude=node_modules --exclude='.next*' --exclude=storage \
  --exclude='.env' --exclude='.env.*' --exclude=mailpit --exclude=mailpit.exe \
  --exclude=deploy/backups --exclude=.playwright-mcp --exclude='*.pdf' \
  --exclude=tsconfig.tsbuildinfo . \
| ssh ubuntu@IP_DU_VPS "tar xzf - -C /opt/flexwork"
```

Cette méthode envoie le dossier tel quel, y compris tes modifications non commitées. Les fichiers `.env` et les uploads (`storage`) ne partent jamais.

Autre possibilité : un `git clone` du dépôt GitHub sur le VPS. Mais le dépôt est probablement privé (il faudrait alors une deploy key), et il faudrait commiter avant chaque mise à jour.

## 4. Configurer `.env.production` (sur le VPS)

```bash
cd /opt/flexwork
cp deploy/env.production.example .env.production && chmod 600 .env.production
for k in POSTGRES_PASSWORD AUTH_SECRET ESCROW_WEBHOOK_SECRET CRON_SECRET; do
  sed -i "s|^$k=\"A_GENERER\"|$k=\"$(openssl rand -hex 32)\"|" .env.production
done
nano .env.production
```

Les valeurs à renseigner :
- `NEXT_PUBLIC_APP_URL="http://IP_DU_VPS"` et `SITE_ADDRESS=":80"` ;
- `NEXT_PUBLIC_APP_ENV="staging"` ;
- `MAILTRAP_*` : une inbox Mailtrap *Email Testing*, pour que les e-mails de test soient capturés sans partir chez de vrais destinataires.

## 5. Lancer

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml up -d --build
docker compose --env-file .env.production -f docker-compose.prod.yml ps
curl -s http://localhost/api/health
```

Le site est alors accessible sur `http://IP_DU_VPS`.

## 6. Remplir la base

Pour charger les données de démo et le catalogue :

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml exec web npx tsx prisma/seed.ts
docker compose --env-file .env.production -f docker-compose.prod.yml exec web npx tsx prisma/seed-catalog.ts
```

## 7. Mettre à jour plus tard

Relance la commande de l'étape 3, puis sur le VPS la commande `up -d --build` de l'étape 5.

## 8. Domaine et HTTPS (recommandé)

Si ton domaine est chez OVH : dans le Manager, va dans **Noms de domaine → Zone DNS**, et ajoute un enregistrement `A` qui fait pointer `test.tondomaine.com` vers l'IP du VPS. Ensuite, dans `.env.production` :
- `SITE_ADDRESS="test.tondomaine.com"` ;
- `NEXT_PUBLIC_APP_URL="https://test.tondomaine.com"`.

Relance avec `up -d --build`, et Caddy obtient le certificat tout seul.

## Toujours à décider pour le mode test

Comme indiqué au message précédent, l'image Docker force `NODE_ENV=production`. En l'état, la PSP virtuelle est donc coupée : pas de paiement possible, et pas d'OTP par SMS. Pour que les testeurs puissent faire une mission de bout en bout, il faut un mode staging qui garde la PSP virtuelle active.

Veux-tu que j'ajoute le mode staging, la protection par mot de passe dans le Caddyfile et un script `deploy/push-windows.sh` qui reprend l'étape 3 ?

deploy/push.sh <utilisateur>@<serveur>