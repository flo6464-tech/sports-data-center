# Sports Data Center — V18

Application web multi-sports en français, servie par Cloudflare Pages avec un Worker API et une base D1. Objectif : **0 €/mois de coûts de données**. Le projet ne promet pas une couverture complète : il affiche ce que les sources gratuites renvoient réellement.

## Version V18

Cette livraison consolide les versions précédentes :
- interface marquée V18 ;
- Worker avec version exposée par `GET /api/health` ;
- dates par défaut des calendriers calculées sur le fuseau `America/Martinique` ;
- nouvel endpoint `GET /api/tournaments` pour découvrir les compétitions publiées par SportsEvents24 avant de charger leurs événements ;
- cache côté Worker et messages d'erreur explicites ;
- conservation de SportScore pour les matchs et données détaillées disponibles selon le sport et la compétition.

## Les 18 disciplines

1. Football
2. Basket-ball
3. Hockey sur glace
4. Baseball
5. Biathlon
6. Boxe
7. Cyclisme
8. Football américain
9. Formule 1
10. Golf
11. Handball
12. MMA
13. Rugby à XIII et à XV
14. Ski alpin
15. Snooker
16. Speedway
17. Tennis
18. Volley-ball

La présence d'une discipline dans l'interface ne signifie pas que tous ses résultats, classements, statistiques ou profils sont disponibles. Le registre `GET /api/coverage` décrit les limites par discipline.

## État de couverture connu

- **ESPN public scoreboard (expérimental/non documenté)** : NBA, NHL, NFL, Premier League, Ligue 1, ATP et WTA. Conditions de réutilisation et redistribution non établies par ce projet ; ne pas considérer ce flux comme garanti.
- **MLB Stats API** : calendrier, scores du jour et classements MLB. API officielle de la ligue mais non documentée publiquement ; vérifier les conditions d'utilisation avant redistribution.
- **Jolpica F1** : résultats et classements historiques/récents de Formule 1 ; pas de télémétrie live garantie.
- **NHL Web API** : classement NHL.
- **SportsEvents24 (bêta gratuite)** : événements publiés, calendriers et résultats pour football, basket, hockey, volley, rugby, handball, baseball et football américain. Ce n'est pas un flux live garanti. Le fournisseur publie une limite de 100 requêtes/jour/IP, 500 enregistrements/mois sans clé, jusqu'à 1 000 avec clé gratuite, 1 500 après inscription email et 10 requêtes/minute/IP. Les quotas sont partagés selon l'adresse IP et les appels doivent rester parcimonieux. La période `from`/`to` est limitée à 7 jours passés et 30 jours futurs ; `to` est exclusif.
- **SportScore** : football, basket, tennis (et cricket dans l'API du fournisseur, non activé ici). Matchs, classements, buteurs, profils, équipes, tableaux et ressources de suivi selon disponibilité. Chargement manuel, cache 60 secondes et attribution visible « Powered by SportScore » obligatoire.
- **The Odds API** : demande de cotes vainqueur pour Premier League, Ligue 1, NBA, NHL, MLB et NFL, en demandant Betclic FR et Winamax FR. La disponibilité réelle dépend du forfait, des crédits, des événements et des bookmakers renvoyés. Une cote vide ne doit jamais être interprétée comme une cote à zéro.
- **Aucune source automatisée validée** pour les blessures/absences médicales. Ne jamais inférer une blessure à partir d'une absence de feuille de match.
- Les sports biathlon, boxe, cyclisme, golf, MMA, rugby détaillé XIII/XV, ski alpin, snooker, speedway et volley n'ont pas une couverture complète dans ce projet. Les données disponibles ponctuellement via SportsEvents24 ne constituent pas une base exhaustive ni un direct garanti.

## API Worker

Toutes les routes sont en lecture seule et répondent en JSON.

| Route | Fonction |
|---|---|
| `GET /api/health` | État du Worker, version V18, présence du secret Odds API et de D1 |
| `GET /api/coverage` | Registre des 18 sports et limites de couverture |
| `GET /api/scores` | Collecte des flux expérimentaux ESPN, MLB et dernier résultat F1 |
| `GET /api/events?sport=football&country=FR` | Calendrier/résultats publiés SportsEvents24 |
| `GET /api/tournaments?sport=football&country=FR` | Compétitions SportsEvents24 disponibles pour un sport et un pays |
| `GET /api/standings?sport=nhl` | Classements NHL, MLB, pilotes F1 ou constructeurs F1 |
| `GET /api/sportscore?sport=football&resource=matches` | Matchs SportScore ; ressources avancées avec `resource`, `slug` ou `id` |
| `GET /api/odds?sport=soccer_epl` | Cotes réellement retournées pour les bookmakers demandés |
| `GET /api/history?kind=scores&limit=20` | Historique des snapshots D1 |

### SportsEvents24

Sports autorisés : `football`, `basket`, `hockey`, `volley`, `rugby`, `handball`, `baseball`, `footballamericain`.

Exemples :
- `/api/tournaments?sport=football&country=FR`
- `/api/events?sport=football&country=FR&from=2026-12-26&to=2027-01-02`

La réponse conserve le fournisseur, l'heure de collecte, l'usage/quota communiqué, les événements retournés et le curseur éventuel. Le curseur doit être réutilisé avec les mêmes filtres.

### SportScore

Ressources documentées exposées : `matches`, `match`, `team`, `standings`, `topscorers`, `player`, `leaders`, `team-leaders`, `bracket`, `tracker`. Les leaders et statistiques d'équipe sont limités au basket dans ce connecteur. Les ressources avancées nécessitent un slug ou un identifiant exact. Les réponses sont conservées dans leur structure fournisseur, sans compléter les champs absents.

### Cotes

Le Worker ne renvoie que les cotes présentes dans la réponse de The Odds API. Les clés restent dans les secrets Cloudflare, jamais dans le navigateur ou le dépôt. Les crédits et en-têtes de quota sont restitués lorsqu'ils sont fournis.

## Déploiement Cloudflare

### Worker
- Nom : `sports-data-center-api`
- Entrée : `worker.js`
- Secret : `THE_ODDS_API_KEY` (facultatif pour les scores, requis pour les cotes)
- Binding D1 : `DB` vers `sports-data-center`
- Cron configuré : toutes les 15 minutes pour les snapshots de scores.

### Pages
- Dépôt : https://github.com/flo6464-tech/sports-data-center
- Branche : `main`
- Site : https://sports-data-center.pages.dev
- Worker : https://sports-data-center-api.flo6464.workers.dev

Après fusion de la PR V18, vérifier `/api/health` et `/api/coverage` sur le Worker public puis ouvrir le site Pages. La fusion GitHub ne prouve pas à elle seule que Cloudflare a terminé son déploiement.

## Principes de fiabilité

- Chaque réponse indique sa source et sa date de collecte lorsque le fournisseur le permet.
- Un flux vide ne prouve pas qu'aucun événement n'existe.
- Une réponse absente ou en erreur n'est jamais remplacée par une donnée fictive.
- Ne pas afficher « live » si le fournisseur ne garantit pas le direct.
- Ne pas afficher de blessure ou d'absence sans confirmation explicite, source et date.
- Les sources expérimentales/non documentées sont étiquetées comme telles.
- Vérifier les licences et conditions de redistribution avant tout usage commercial ou publication à grande échelle.

## Sources officielles / documentation

- SportsEvents24 : https://sportsevents24.com/api
- SportScore : https://sportscore.com/developers/
- The Odds API : https://the-odds-api.com/liveapi/guides/v4/
- MLB Stats API : https://statsapi.mlb.com/
- NHL Web API : https://api-web.nhle.com/
- Jolpica F1 : https://api.jolpi.ca/
- ESPN scoreboard : endpoints publics non documentés.

**Limite essentielle :** cette version est une consolidation technique et fonctionnelle du projet, pas un fournisseur professionnel de données sportives. Les données gratuites sont fragmentaires, parfois non documentées et sans SLA.