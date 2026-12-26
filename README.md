# Sports Data Center — pack de mise en ligne

Ce dépôt contient l'interface web, le Worker Cloudflare, le schéma D1 et la configuration Wrangler.

## État réel de la couverture

- Catalogue de 18 disciplines dans l'interface.
- Scores actuellement collectés via des tableaux ESPN pour NBA, NHL, NFL, Premier League, Ligue 1, ATP et WTA, ainsi que via la MLB Stats API pour le baseball. Les flux ESPN sont non documentés et expérimentaux ; ATP/WTA et Ligue 1 doivent être considérés comme des couvertures de scores, pas comme des statistiques complètes. Les endpoints ESPN sont publics mais non documentés ; les conditions de réutilisation des flux doivent être vérifiées avant redistribution.
- Cotes The Odds API : NBA et MLB, marché vainqueur (`h2h`), région US. Cela ne correspond pas à Betclic ni Winamax.
- Les autres sports restent au catalogue mais ne sont pas alimentés automatiquement. Le tennis est désormais filtrable dans « Données connectées ». Aucune blessure/absence n'est déduite d'une non-participation.
- Les snapshots sont enregistrés dans D1 quand le binding `DB` fonctionne. Un déclencheur Cloudflare Cron est configuré toutes les 15 minutes pour collecter les scores ; les cotes restent à la demande.
- Le quota réellement disponible est celui retourné par les en-têtes du fournisseur ; il dépend du forfait et des appels.

## API exposée par le Worker

- `GET /api/health` : état du service, présence du secret de cotes et du binding D1.
- `GET /api/scores` : collecte des tableaux de scores disponibles (ESPN expérimental, MLB Stats API et dernier Grand Prix via Jolpica).
- `GET /api/odds` : cotes NBA/MLB du fournisseur The Odds API, marché vainqueur, région US uniquement. Pas de Betclic/Winamax.
- `GET /api/coverage` : registre machine-readable des 18 disciplines, avec distinction entre scores partiels, résultat historique et absence de flux; indique aussi les domaines non connectés (classements, statistiques athlètes, blessures et cotes bookmakers).
- `GET /api/history?kind=scores&limit=20` : derniers snapshots D1 (types autorisés `scores` et `odds`, limite de 1 à 100). Nécessite le binding D1.

## État de couverture détaillé

Le registre `/api/coverage` est la référence utilisée par l'interface V11. Il indique actuellement six disciplines avec des scores partiels (football : Premier League/Ligue 1; basket : NBA; hockey : NHL; baseball : MLB; football américain : NFL; tennis : ATP/WTA) et une discipline en données historiques seulement (F1 : dernier Grand Prix terminé). Les onze autres disciplines n'ont pas de collecte automatisée validée. Les scores ESPN reposent sur des endpoints non documentés et les droits de redistribution ne sont pas établis par le projet. La couverture ne doit donc pas être présentée comme un service complet ou garanti.

Aucun flux de blessures, d'absences médicales, de classements complets ou de statistiques athlètes n'est connecté. Aucune blessure n'est déduite d'une non-participation. Aucune cote Betclic ou Winamax n'est fournie. L'interface affiche ces limites explicitement au lieu de créer des données de démonstration.

Les snapshots bruts `scores` et `odds` peuvent être relus via `/api/history`; cela n'en fait pas une base sportive normalisée : il n'existe pas encore de tables dédiées aux équipes, athlètes, classements, statistiques ou blessures.

## Déploiement Cloudflare Worker

1. Importer `worker.js`, `wrangler.toml` et `schema.sql` dans le dépôt GitHub existant (remplacer les versions présentes).
2. Dans Cloudflare > Workers & Pages > `sports-data-center-api` > Settings > Variables and Secrets, conserver le secret `THE_ODDS_API_KEY` déjà configuré. Ne jamais le mettre dans GitHub ni dans `index.html`.
3. Vérifier le binding D1 `DB` vers la base `sports-data-center`.
4. Déployer le Worker (la configuration inclut un Cron `*/15 * * * *`, soit toutes les 15 minutes). Vérifier `https://sports-data-center-api.flo6464.workers.dev/api/health`.
5. Vérifier ensuite `/api/health`, `/api/scores`, `/api/odds` et `/api/coverage`.\n6. Vérifier `/api/history?kind=scores&limit=5` après qu'au moins une collecte a été enregistrée.

## Déploiement de l'interface avec Cloudflare Pages

1. Créer un projet Pages connecté au dépôt `flo6464-tech/sports-data-center`.
2. Framework preset : None. Build command : vide. Build output directory : `/` (ou `.` si l'interface Cloudflare l'exige).
3. Déployer la branche `main`.
4. L'interface préremplit déjà l'URL du Worker : `https://sports-data-center-api.flo6464.workers.dev`.
5. Dans l'application publiée, ouvrir « Direct & cotes », puis lancer « Charger les scores » et « Charger les cotes ».

## Sécurité et limites

- Le secret Odds API reste côté Worker.
- CORS est ouvert car le Worker sert une interface publique. Pour une exploitation à plus grande échelle, restreindre les origines au domaine Pages.
- ESPN est non documenté ; vérifier les conditions d'utilisation avant redistribution publique ou usage commercial.
- Ce pack ne contourne pas les accès Betclic/Winamax. Aucune API développeur publique documentée n'est configurée ici.
- Une couverture complète et fiable des 18 sports ne peut pas être garantie gratuitement avec une seule API. Les sources doivent être validées sport par sport.


## Extension multi-sport — décembre 2026

- **Formule 1 :** ajout du dernier Grand Prix terminé via Jolpica F1 (API communautaire au format Ergast). Il s'agit d'un résultat historique récent, pas d'un chronométrage live ni d'une télémétrie en direct.
- **Filtrage :** la discipline Formule 1 est sélectionnable dans le collecteur.
- **Limites :** la couverture réelle dépend de la disponibilité de chaque source. Les flux ESPN sont non documentés ; MLB Stats API et Jolpica ont leurs propres conditions et limites. Vérifier les licences et les conditions d'utilisation avant toute redistribution ou usage commercial.
- **Sports sans source active :** ne pas présenter le catalogue de 18 sports comme 18 flux opérationnels. Les disciplines non connectées restent à intégrer.


## V12 — nouveaux connecteurs

SportsEvents24 (bêta gratuite) : GET /api/events?sport=football&country=FR. Sports disponibles : football, basket, hockey, volley, rugby, handball, baseball et football américain. Données de calendrier/résultats publiés, sans garantie live. Quota documenté : 100 requêtes/jour et 500 enregistrements/mois sans clé par IP; 1 000 avec clé gratuite, 1 500 après inscription email. Les appels sont à la demande et mis en cache six heures.

Classements : GET /api/standings?sport=nhl|mlb|f1-drivers|f1-constructors, via NHL Web API, MLB Stats API et Jolpica F1.

Cotes : GET /api/odds?sport=soccer_epl (ou soccer_france_ligue_one, basketball_nba, icehockey_nhl, baseball_mlb, americanfootball_nfl) demande les marchés h2h Betclic FR et Winamax FR via The Odds API. La présence effective dépend du sport, de l'événement et du forfait actif. Les réponses exposent les erreurs et quotas fournisseur; aucune cote n'est inventée.

Blessures/absences : aucune source gratuite automatisée suffisamment fiable et autorisée n'a été validée pour les 18 disciplines. Aucune blessure n'est déduite d'une non-participation. Import manuel sourcé et daté uniquement.

Documentation : https://sportsevents24.com/api ; https://the-odds-api.com/liveapi/guides/v4/ ; https://the-odds-api.com/sports-odds-data/bookmaker-apis.html ; https://api-web.nhle.com/ ; https://statsapi.mlb.com/ ; https://api.jolpi.ca/ .


## V13 — intégration des calendriers SportsEvents24 dans l'interface

- Le bouton « Charger le calendrier du sport sélectionné » interroge à la demande l'un des huit sports couverts : football, basket, hockey, volley, rugby (code non distingué), handball, baseball et football américain.
- Le navigateur passe par le Worker; aucun appel direct au fournisseur ni aucune clé n'est exposée.
- Les résultats affichent source, date de collecte, cache, quota communiqué et limites du fournisseur.
- La réponse vide est présentée comme « aucun événement renvoyé », pas comme une erreur.
- Les appels sont à la demande et mis en cache six heures. Ne pas lancer des rafraîchissements en boucle : le quota reste limité.
- Fenêtre de dates validée côté Worker : de 7 jours dans le passé à 30 jours dans le futur.
- Le rugby XIII et XV ne sont pas séparés par ce connecteur; aucune distinction ne doit être inventée.
- Le test réel communiqué pour le handball FR a retourné une réponse valide, sans événement sur la période interrogée, avec suivi du quota (1 requête consommée, 99 restantes ce jour-là; 19 lignes consommées sur 500 mensuelles).
