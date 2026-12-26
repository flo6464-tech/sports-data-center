# Sports Data Center — V10 (public web app + API Worker)

## Architecture
- `index.html`: interface publique statique.
- `worker.js`: API Cloudflare Worker. Les clés fournisseurs restent côté serveur.
- `schema.sql`: table D1 pour snapshots.
- `wrangler.toml`: configuration de départ.

## Données disponibles dans le connecteur prêt à déployer
- Scores : ESPN public scoreboards (NBA, NHL, NFL, Premier League). Endpoints non documentés, sans garantie de stabilité.
- Cotes : The Odds API Free, NBA + MLB, marché h2h, bookmakers US, 25 requêtes/jour. Ce n'est PAS Betclic et ce n'est pas un flux couvrant les 18 sports.
- Aucun flux blessure/absence n'est déduit des compositions ou des non-participations.

## Déploiement gratuit (Cloudflare)
1. Créer un compte Cloudflare.
2. Créer une base D1 `sports-data-center` et exécuter `schema.sql`.
3. Récupérer l'identifiant D1 et le mettre dans `wrangler.toml`.
4. Installer Wrangler localement : `npm install -g wrangler`, puis `wrangler login`.
5. Depuis ce dossier : `wrangler d1 execute sports-data-center --remote --file=schema.sql`.
6. Déployer l'API : `wrangler deploy`.
7. Ajouter la clé The Odds API comme secret serveur : `wrangler secret put THE_ODDS_API_KEY`.
8. Publier `index.html` sur Cloudflare Pages (Direct Upload ou dépôt Git).
9. Dans l'onglet « Direct & cotes », saisir l'URL `https://<worker>.<account>.workers.dev` du Worker.

## Fournisseur de cotes
Créer une clé gratuite sur https://theoddsapi.com/pricing puis l'enregistrer exclusivement comme secret du Worker. La formule gratuite affichée actuellement est limitée à 25 requêtes/jour, NBA + MLB, vainqueur (h2h), bookmakers US. Deux requêtes sont faites par rafraîchissement si le cache est expiré. Surveiller les en-têtes de quota.

## Betclic / Winamax
Pas de connexion directe incluse : aucun accès public gratuit et documenté compatible n'a été validé. Ne pas scraper une session connectée. Pour ajouter ces opérateurs, il faudra un flux autorisé ou une source fournisseur qui les couvre et permet l'affichage public.

## Sécurité / publication
- Ne jamais mettre `THE_ODDS_API_KEY` dans `index.html`, dans Git, ni dans un champ public du site.
- Les routes sont en lecture seule et CORS ouvert pour une app publique.
- Les données affichées doivent garder le fournisseur et l'heure de collecte.
- Vérifier les conditions de réutilisation de chaque fournisseur avant mise en ligne.
- Le niveau gratuit a des quotas ; un grand trafic public peut les dépasser.
