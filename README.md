# Sports Data Center

Application web publique multi-sports, interface statique, Worker Cloudflare et base D1. Objectif de coût des sources : 0 €/mois. La couverture est déclarée partielle lorsqu'une source ou un droit de réutilisation n'est pas validé.

## État réel des 18 disciplines

- **Scores partiels via ESPN** : Premier League, Ligue 1, NBA, NHL, NFL, ATP et WTA. ESPN est un flux public non documenté; les droits de réutilisation/redistribution restent à vérifier.
- **Baseball** : calendrier et scores MLB via MLB Stats API.
- **Formule 1** : dernier Grand Prix terminé via Jolpica F1; ce n'est pas du live ni de la télémétrie.
- **Calendriers et résultats publiés à la demande** : SportsEvents24 (bêta) pour football, basket, hockey, volley, rugby (sans distinction XIII/XV), handball, baseball et football américain. Ce connecteur ne garantit pas le live.
- **Classements partiels** : NHL, MLB, pilotes F1 et constructeurs F1.
- **Non alimentés automatiquement** : biathlon, boxe, cyclisme, golf, MMA, ski alpin, snooker et speedway; les autres disciplines ont uniquement la couverture décrite ci-dessus.
- **Blessures/absences** : aucune source automatisée validée. Ne jamais déduire une blessure d'une non-participation.
- **Statistiques athlètes normalisées** : pas de couche unifiée dans l'application à ce stade.

Le registre `GET /api/coverage` fait foi pour la couverture détaillée par sport et type de donnée.

## API Worker

- `GET /api/health` : disponibilité du Worker, présence du secret de cotes et du binding D1.
- `GET /api/scores` : collecteur de scores ESPN expérimental, MLB et dernier résultat F1.
- `GET /api/events?sport=football&country=FR` : événements publiés SportsEvents24. Sports autorisés : football, basket, hockey, volley, rugby, handball, baseball, football américain. Fenêtre de dates : 7 jours passés à 30 jours futurs. Cache 6 h.
- `GET /api/standings?sport=nhl|mlb|f1-drivers|f1-constructors` : classements partiels.
- `GET /api/odds?sport=soccer_epl` : cotes The Odds API à la demande. Sports configurés : Premier League, Ligue 1, NBA, NHL, MLB, NFL. Marché `h2h`; bookmakers demandés : Betclic FR et Winamax FR. La réponse effective dépend du forfait et des événements/bookmakers disponibles. Aucun résultat n'est simulé.
- `GET /api/coverage` : registre machine-readable des 18 disciplines, scores, classements, statistiques, blessures et cotes.
- `GET /api/history?kind=scores&limit=20` : snapshots D1 des scores ou cotes, si le binding D1 est actif.

## Sources et limites

### SportsEvents24
Bêta gratuite : 100 requêtes/jour/IP, 500 enregistrements/mois sans clé, 1 000 avec clé gratuite, 1 500 après inscription email. Maximum 10 requêtes/minute/IP. Les données sont des événements publiés, calendriers et résultats disponibles; pas de garantie de scores live. Les appels du Worker sont mis en cache six heures. Documentation : https://sportsevents24.com/api

### The Odds API
La liste officielle documente Betclic FR et Winamax FR. Le Worker demande ces deux bookmakers pour six compétitions et le marché vainqueur. Les appels dépendent du forfait, du crédit disponible et de la disponibilité effective des bookmakers/événements. Le fait qu'un bookmaker figure dans le catalogue ne garantit pas un retour pour chaque sport ou événement. Les quotas sont exposés dans la réponse. Documentation : https://the-odds-api.com/liveapi/guides/v4/ et https://the-odds-api.com/sports-odds-data/bookmaker-apis.html

### Autres sources
- MLB Stats API : https://statsapi.mlb.com/
- NHL Web API : https://api-web.nhle.com/
- Jolpica F1 : https://api.jolpi.ca/
- ESPN public scoreboard : endpoints non documentés, conditions de réutilisation à vérifier.
- Snooker.org : accès conditionné à un identifiant `X-Requested-By` approuvé et aux conditions du fournisseur.

### SportScore (V16–V17)
API publique gratuite sans clé pour football, basket, cricket et tennis, avec matchs, classements, buteurs, fiches joueurs, statistiques basket, calendriers d’équipes, tableaux et détails de match. Attribution visible « Powered by SportScore » obligatoire. Le projet utilise un proxy Worker avec cache 60 s; les ressources avancées sont chargées à la demande et les paramètres slug/id doivent correspondre aux identifiants SportScore. Aucune blessure ni statistique absente de la réponse source n’est déduite. Documentation : https://sportscore.com/developers/

## Déploiement

### Worker
- Projet Cloudflare : `sports-data-center-api`
- Fichier d'entrée : `worker.js`
- Secret : `THE_ODDS_API_KEY` (uniquement dans Cloudflare, jamais dans Git)
- Binding D1 : `DB` vers `sports-data-center`
- Cron : toutes les 15 minutes.

### Pages
- Dépôt : https://github.com/flo6464-tech/sports-data-center
- Branche : `main`
- Build statique, sortie `/` ou `.`.
- Site : https://sports-data-center.pages.dev
- Worker : https://sports-data-center-api.flo6464.workers.dev

## Principes de fiabilité

- Chaque donnée doit conserver sa source et sa date de collecte/mise à jour.
- Un flux vide n'est pas une preuve qu'aucun événement n'existe.
- Une réponse absente ou en erreur ne doit jamais être remplacée par une donnée fictive.
- Ne pas afficher « live » si le fournisseur ne garantit pas le direct.
- Ne pas afficher une blessure sans confirmation explicite, source et date.
- Vérifier les licences et conditions de redistribution avant de rendre une source publique ou commerciale.


## SportScore (V16)
- Route Worker : `GET /api/sportscore?sport=football|basketball|tennis&limit=30`.
- Source : `https://sportscore.com/api/widget/matches/`; cache Worker 60 secondes; limite de 1 à 50 matchs.
- Interface : chargement manuel depuis l'onglet Données connectées; l'attribution visible « Powered by SportScore » pointe vers https://sportscore.com/.
- Le connecteur expose les matchs récents/live. Les classements, détails de matchs, buteurs, joueurs et statistiques basket restent à brancher dans une prochaine version.
- Le fournisseur annonce un accès gratuit sans clé, environ 10 000 requêtes/24 h/IP, sans garantie de disponibilité. Pas de blessures, pas de flux push; actualisation conseillée toutes les 30 à 60 secondes.
- Documentation : https://sportscore.com/developers/


## Ressources SportScore exposées (V17)
- `GET /api/sportscore?sport=football|basketball|tennis&resource=matches&limit=30`
- `resource=standings|topscorers|player|team|bracket` avec `slug` de la compétition, du joueur ou de l’équipe.
- `resource=leaders|team-leaders` pour les statistiques individuelles et collectives de basket.
- `resource=match|tracker` avec l’identifiant exact `id` du match.
- `topscorers` accepte `stat=goals|assists`; les limites de résultats sont validées côté Worker.
- Cache 60 secondes; chargement manuel depuis l’onglet « Données connectées ». Les réponses sont affichées telles que renvoyées par SportScore, sans inventer ni compléter les champs absents.
- La documentation publique annonce environ 10 000 requêtes/24 h/IP, sans garantie de disponibilité. Les quotas et la couverture réelle restent ceux du fournisseur.
