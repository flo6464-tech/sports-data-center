/**
 * Sports Data Center — API Worker
 * Secrets Cloudflare: THE_ODDS_API_KEY
 * Binding D1: DB
 * Sources currently active: ESPN public scoreboards (experimental) + The Odds API (NBA/MLB only).
 */
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};
const json = (body, status = 200, extra = {}) => new Response(JSON.stringify(body), {
  status,
  headers: { "Content-Type": "application/json; charset=utf-8", ...cors, ...extra },
});
const now = () => new Date().toISOString();
const localDateMartinique = () => new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Martinique", year: "numeric", month: "2-digit", day: "2-digit",
}).format(new Date()).replaceAll("-", "");

async function cachedFetch(url, ttl = 90) {
  const cache = caches.default;
  const key = new Request(url, { method: "GET" });
  const hit = await cache.match(key);
  if (hit) return { response: hit, cached: true };
  const upstream = await fetch(url, { headers: { Accept: "application/json" } });
  if (!upstream.ok) throw new Error(`Source distante HTTP ${upstream.status}`);
  const copy = new Response(upstream.body, upstream);
  copy.headers.set("Cache-Control", `public, max-age=${ttl}`);
  await cache.put(key, copy.clone());
  return { response: copy, cached: false };
}

async function recordSnapshot(env, kind, payload) {
  if (!env.DB) return;
  try {
    await env.DB.prepare(
      "INSERT INTO snapshots (kind, fetched_at, payload_json) VALUES (?, ?, ?)"
    ).bind(kind, now(), JSON.stringify(payload)).run();
  } catch (error) {
    console.error("D1 snapshot error:", error);
  }
}

const COVERAGE = [
  { id:"football", sport:"Football", scores:"partiel", competitions:["Premier League","Ligue 1"], source:"ESPN public scoreboard + SportScore", detail:"Scores/calendrier ESPN partiels; SportScore apporte matchs live/récents, détails, classements et buteurs selon compétition. Attribution visible obligatoire." },
  { id:"basket", sport:"Basket-ball", scores:"partiel", competitions:["NBA"], source:"ESPN public scoreboard + SportScore", detail:"Scores NBA via ESPN; SportScore apporte matchs, boxscores, classements et leaders NBA. Attribution visible obligatoire." },
  { id:"hockey", sport:"Hockey sur glace", scores:"partiel", competitions:["NHL"], source:"ESPN public scoreboard", detail:"Scores NHL uniquement; autres ligues non connectées." },
  { id:"baseball", sport:"Baseball", scores:"partiel", competitions:["MLB"], source:"MLB Stats API", detail:"Calendrier et scores MLB; statistiques détaillées non exposées dans ce collecteur." },
  { id:"biathlon", sport:"Biathlon", scores:"indisponible", competitions:[], source:null, detail:"Aucun flux automatisé validé." },
  { id:"boxe", sport:"Boxe", scores:"indisponible", competitions:[], source:null, detail:"Aucun flux automatisé validé." },
  { id:"cyclisme", sport:"Cyclisme", scores:"indisponible", competitions:[], source:null, detail:"Aucun flux automatisé validé." },
  { id:"footballamericain", sport:"Football américain", scores:"partiel", competitions:["NFL"], source:"ESPN public scoreboard", detail:"Scores NFL uniquement; NCAA et autres compétitions non connectées." },
  { id:"f1", sport:"Formule 1", scores:"historique", competitions:["Championnat du monde"], source:"Jolpica F1 API", detail:"Dernier Grand Prix terminé uniquement; aucun chronométrage live ni télémétrie." },
  { id:"golf", sport:"Golf", scores:"indisponible", competitions:[], source:null, detail:"Aucun flux automatisé validé." },
  { id:"handball", sport:"Handball", scores:"indisponible", competitions:[], source:null, detail:"Aucun flux automatisé validé." },
  { id:"mma", sport:"MMA", scores:"indisponible", competitions:[], source:null, detail:"Aucun flux automatisé validé." },
  { id:"rugby", sport:"Rugby XIII / XV", scores:"indisponible", competitions:[], source:null, detail:"Aucun flux automatisé validé; XIII et XV restent à distinguer dans les données." },
  { id:"ski", sport:"Ski alpin", scores:"indisponible", competitions:[], source:null, detail:"Aucun flux automatisé validé." },
  { id:"snooker", sport:"Snooker", scores:"indisponible", competitions:[], source:null, detail:"API publique identifiée mais accès conditionné à un identifiant X-Requested-By approuvé." },
  { id:"speedway", sport:"Speedway", scores:"indisponible", competitions:[], source:null, detail:"Aucun flux automatisé validé." },
  { id:"tennis", sport:"Tennis", scores:"partiel", competitions:["ATP","WTA"], source:"ESPN public scoreboard + SportScore", detail:"Scores ATP/WTA via ESPN; SportScore apporte matchs et scores set par set selon tournois. Attribution visible obligatoire." },
  { id:"volley", sport:"Volley-ball", scores:"indisponible", competitions:[], source:null, detail:"Aucun flux automatisé validé." }
].map(item => { const eventSports=["football","basket","hockey","baseball","footballamericain","handball","rugby","volley"]; const oddsSports=["football","basket","hockey","baseball","footballamericain"]; const standingsSports=["hockey","baseball","f1"]; if(eventSports.includes(item.id)){item.detail += " Calendriers/résultats publiés aussi interrogeables à la demande via SportsEvents24 (bêta), pays FR; quota mensuel limité."; if(["handball","rugby","volley"].includes(item.id)){item.scores="partiel";item.source="SportsEvents24 (bêta)";item.competitions=["Événements publiés en France"];}} return {...item,standings:standingsSports.includes(item.id)?"partiel":"indisponible",athlete_stats:"indisponible",injuries:"indisponible",bookmaker_odds:oddsSports.includes(item.id)?"selon disponibilité The Odds API":"indisponible"}; });

async function coverage(env) {
  const payload = {
    generated_at: now(),
    timezone: "America/Martinique",
    total_sports: COVERAGE.length,
    connected_score_sports: COVERAGE.filter(x => x.scores === "partiel").length,
    historical_only_sports: COVERAGE.filter(x => x.scores === "historique").length,
    sports: COVERAGE,
    global_limits: [
      "Aucun flux de blessures ou d'absences médicales n'est connecté.",
      "Aucun classement général ni profil/statistique athlète normalisé n'est alimenté par ce Worker.",
      "The Odds API est interrogée à la demande pour Premier League, Ligue 1, NBA, NHL, MLB et NFL, en demandant Betclic FR et Winamax FR; les retours effectifs dépendent du forfait, du sport et des événements.",
      "Une demande de cotes ne garantit pas qu'un bookmaker ou une rencontre soit retourné; seuls les résultats réellement fournis sont affichés.",
      "Les flux ESPN sont non documentés et leur droit de redistribution n'est pas établi par ce projet."
    ]
  };
  return json(payload, 200, { "Cache-Control": "public, max-age=300" });
}

async function history(url, env) {
  if (!env.DB) return json({ error: "Base D1 non configurée." }, 503);
  const kind = url.searchParams.get("kind") || "scores";
  if (!["scores", "odds"].includes(kind)) return json({ error: "Type d'historique invalide." }, 400);
  const rawLimit = Number(url.searchParams.get("limit") || 20);
  if (!Number.isInteger(rawLimit) || rawLimit < 1 || rawLimit > 100) return json({ error: "La limite doit être comprise entre 1 et 100." }, 400);
  const result = await env.DB.prepare(
    "SELECT id, kind, fetched_at, payload_json FROM snapshots WHERE kind = ? ORDER BY fetched_at DESC LIMIT ?"
  ).bind(kind, rawLimit).all();
  const snapshots = (result.results || []).map(row => {
    let payload;
    try { payload = JSON.parse(row.payload_json); } catch { payload = null; }
    return { id: row.id, kind: row.kind, fetched_at: row.fetched_at, payload };
  });
  return json({ kind, count: snapshots.length, snapshots }, 200, { "Cache-Control": "no-store" });
}

const SE24_SPORTS={football:{id:1,label:"Football"},basket:{id:2,label:"Basket-ball"},hockey:{id:3,label:"Hockey sur glace"},volley:{id:4,label:"Volley-ball"},rugby:{id:5,label:"Rugby XIII / XV"},handball:{id:6,label:"Handball"},baseball:{id:8,label:"Baseball"},footballamericain:{id:9,label:"Football américain"}};
const SPORTScore_ALLOWED=new Set(["football","basketball","tennis"]);
const SPORTScore_RESOURCES=new Set(["matches","match","team","standings","topscorers","player","leaders","team-leaders","bracket","tracker"]);
async function sportScoreMatches(url){
 const sport=(url.searchParams.get("sport")||"").toLowerCase();
 const resource=(url.searchParams.get("resource")||"matches").toLowerCase();
 if(!SPORTScore_ALLOWED.has(sport)) return json({error:"SportScore couvre ici football, basketball et tennis."},400);
 if(!SPORTScore_RESOURCES.has(resource)) return json({error:"Ressource invalide. Choix : "+Array.from(SPORTScore_RESOURCES).join(", ")},400);
 if(["leaders","team-leaders"].includes(resource)&&sport!=="basketball") return json({error:"Les ressources leaders et team-leaders sont réservées au basket-ball."},400);
 const params=new URLSearchParams({sport});
 const rawLimit=Number(url.searchParams.get("limit")||30);
 if(["matches","team","topscorers","leaders","team-leaders"].includes(resource)){
  const max=resource==="team-leaders"?40:50;
  if(!Number.isInteger(rawLimit)||rawLimit<1||rawLimit>max) return json({error:"Limite invalide pour cette ressource."},400);
  params.set("limit",String(rawLimit));
 }
 const slug=(url.searchParams.get("slug")||"").trim();
 const id=(url.searchParams.get("id")||"").trim();
 if(["match","tracker"].includes(resource)){
  if(!id||id.length>160) return json({error:"Un identifiant de match (id) est requis."},400);
  params.set("id",id);
 }else if(resource!=="matches"){
  if(!slug||slug.length>160||! /^[a-zA-Z0-9._-]+$/.test(slug)) return json({error:"Un slug valide est requis pour cette ressource."},400);
  params.set("slug",slug);
 }
 if(resource==="topscorers"){
  const stat=(url.searchParams.get("stat")||"goals").toLowerCase();
  if(!["goals","assists"].includes(stat)) return json({error:"stat doit être goals ou assists."},400);
  params.set("stat",stat);
 }
 const upstreamUrl="https://sportscore.com/api/widget/"+resource+"/?"+params.toString();
 const {response,cached}=await cachedFetch(upstreamUrl,60);
 const data=await response.json();
 return json({provider:"SportScore",sport,resource,fetched_at:now(),cached,attribution_required:true,data},200,{"Cache-Control":"public, max-age=60"});
}
async function sportEvents(url,env){
 const sport=url.searchParams.get("sport")||"",cfg=SE24_SPORTS[sport];
 if(!cfg)return json({error:"Sport non pris en charge. Choix : "+Object.keys(SE24_SPORTS).join(", ")},400);
 const country=(url.searchParams.get("country")||"FR").toUpperCase();
 if(!/^[A-Z]{2}$/.test(country))return json({error:"Code pays ISO à deux lettres requis."},400);
 const today=new Date();
 const isoDay=d=>d.toISOString().slice(0,10);
 const martiniqueToday=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Martinique",year:"numeric",month:"2-digit",day:"2-digit"}).format(today);
 const from=url.searchParams.get("from")||martiniqueToday;
 const to=url.searchParams.get("to")||isoDay(new Date(Date.parse(martiniqueToday+"T00:00:00Z")+7*86400000));
 const validDate=s=>/^\d{4}-\d{2}-\d{2}$/.test(s)&&!Number.isNaN(Date.parse(s+"T00:00:00Z"))&&new Date(s+"T00:00:00Z").toISOString().slice(0,10)===s;
 if(!validDate(from)||!validDate(to)||from>to)return json({error:"Dates invalides. Format attendu : AAAA-MM-JJ, avec from antérieur ou égal à to."},400);
 const earliest=isoDay(new Date(today.getTime()-7*86400000));
 const latest=isoDay(new Date(today.getTime()+30*86400000));
 if(from<earliest||to>latest)return json({error:"SportsEvents24 accepte une fenêtre comprise entre 7 jours dans le passé et 30 jours dans le futur.",allowed_from:earliest,allowed_to:latest},400);
 const target=new URL("https://sportsevents24.com/api/v1/events");
 target.searchParams.set("country",country);
 target.searchParams.set("sport_id",String(cfg.id));
 target.searchParams.set("from",from);
 target.searchParams.set("to",to);
 target.searchParams.set("limit","50");
 try{
  const x=await cachedFetch(target.toString(),21600),raw=await x.response.json();
  const events=(raw.data||[]).map(e=>({
   sport:cfg.label,
   competition:e.tournament_name||e.tournament?.name||e.competition||"Compétition non précisée",
   event:e.name||e.event_name||[e.home_team,e.away_team].filter(Boolean).join(" – ")||"Événement",
   score:e.result||e.score||(e.home_score!=null&&e.away_score!=null?e.home_score+" – "+e.away_score:"—"),
   state:e.status||e.event_status||"Calendrier publié",
   source:"SportsEvents24 (bêta)",
   event_id:e.id||null,
   start_time:e.start_time||e.starts_at||e.date||null,
   updated_at:e.updated_at||null
  }));
  const payload={
   fetched_at:now(),timezone:"America/Martinique",sport,sport_id:cfg.id,country,from,to,
   provider:"SportsEvents24",cached:x.cached,events,usage:raw.usage||null,
   nextCursor:raw.nextCursor||null,
   limitations:[
    "Calendriers et résultats publiés, pas de scores live garantis.",
    "Quota gratuit documenté : 100 requêtes/jour et 500 enregistrements/mois sans clé IP; 1 000 avec clé gratuite, 1 500 après inscription email.",
    "Pas de statistiques individuelles ni de flux de blessures.",
    ...(sport==="rugby"?["Le fournisseur ne distingue pas explicitement les codes rugby à XIII et à XV dans ce connecteur."]:[])
   ]
  };
  await recordSnapshot(env,"events",payload);
  return json(payload,200,{"Cache-Control":"public, max-age=300"});
 }catch(error){return json({error:"SportsEvents24 indisponible : "+error.message},502);}
}
async function tournaments(url){
 const sport=url.searchParams.get("sport")||"",cfg=SE24_SPORTS[sport];
 if(!cfg)return json({error:"Sport non pris en charge. Choix : "+Object.keys(SE24_SPORTS).join(", ")},400);
 const country=(url.searchParams.get("country")||"FR").toUpperCase();
 if(!/^[A-Z]{2}$/.test(country))return json({error:"Code pays ISO à deux lettres requis."},400);
 const target=new URL("https://sportsevents24.com/api/v1/tournaments");
 target.searchParams.set("country",country);
 target.searchParams.set("sport_id",String(cfg.id));
 target.searchParams.set("limit","100");
 const cursor=(url.searchParams.get("cursor")||"").trim();
 if(cursor){if(cursor.length>500)return json({error:"Curseur trop long."},400);target.searchParams.set("cursor",cursor);}
 try{
  const x=await cachedFetch(target.toString(),21600),raw=await x.response.json();
  if(!Array.isArray(raw.data))throw new Error("Réponse fournisseur inattendue.");
  return json({provider:"SportsEvents24",sport,sport_id:cfg.id,country,fetched_at:now(),cached:x.cached,tournaments:raw.data,nextCursor:raw.nextCursor||null,usage:raw.usage||null,limitations:["Liste des compétitions publiées par SportsEvents24, pas un catalogue exhaustif.","Les lignes retournées consomment le quota mensuel du fournisseur.","Les compétitions rugby ne sont pas distinguées automatiquement entre XIII et XV."]},200,{"Cache-Control":"public, max-age=21600"});
 }catch(error){return json({error:"Liste des compétitions indisponible : "+error.message},502);}
}

async function standings(url){
 const sport=url.searchParams.get("sport")||"";try{
 if(sport==="f1-drivers"||sport==="f1-constructors"){const path=sport==="f1-drivers"?"driverStandings":"constructorStandings",field=sport==="f1-drivers"?"DriverStandings":"ConstructorStandings",x=await cachedFetch("https://api.jolpi.ca/ergast/f1/current/"+path+".json",3600),data=await x.response.json(),list=data?.MRData?.StandingsTable?.StandingsLists?.[0];return json({sport,competition:"Championnat du monde de Formule 1",season:list?.season||null,fetched_at:now(),source:"Jolpica F1 API",cached:x.cached,standings:list?.[field]||[]});}
 if(sport==="nhl"){const x=await cachedFetch("https://api-web.nhle.com/v1/standings/now",1800),data=await x.response.json();return json({sport,competition:"NHL",fetched_at:now(),source:"NHL Web API",cached:x.cached,standings:data.standings||[]});}
 if(sport==="mlb"){const season=new Date().getUTCFullYear(),x=await cachedFetch("https://statsapi.mlb.com/api/v1/standings?leagueId=103,104&season="+season+"&standingsTypes=regularSeason",1800),data=await x.response.json();return json({sport,competition:"MLB",season,fetched_at:now(),source:"MLB Stats API",cached:x.cached,standings:data.records||[]});}
 return json({error:"Classements disponibles : f1-drivers, f1-constructors, nhl, mlb."},400);
 }catch(error){return json({error:"Classement indisponible : "+error.message},502);}
}
async function odds(env,requestedSport){
 if(!env.THE_ODDS_API_KEY)return json({error:"Secret THE_ODDS_API_KEY absent côté Worker."},503);
 const supported={soccer_epl:"Premier League",soccer_france_ligue_one:"Ligue 1",basketball_nba:"NBA",icehockey_nhl:"NHL",baseball_mlb:"MLB",americanfootball_nfl:"NFL"};
 const keys=requestedSport?[requestedSport]:Object.keys(supported);if(keys.some(k=>!supported[k]))return json({error:"Sport non pris en charge. Choix : "+Object.keys(supported).join(", ")},400);
 const events=[],quota=[];for(const sport of keys){const target=new URL("https://api.the-odds-api.com/v4/sports/"+sport+"/odds/");target.searchParams.set("apiKey",env.THE_ODDS_API_KEY);target.searchParams.set("bookmakers","betclic_fr,winamax_fr");target.searchParams.set("markets","h2h");target.searchParams.set("oddsFormat","decimal");
 try{const x=await cachedFetch(target.toString(),120),rows=await x.response.json();if(!x.response.ok){quota.push({sport,ok:false,error:rows.message||("HTTP "+x.response.status)});continue;}if(!Array.isArray(rows))throw new Error("Réponse Odds API inattendue.");events.push(...rows);quota.push({sport,ok:true,cached:x.cached,events:rows.length,remaining:x.response.headers.get("x-requests-remaining"),used:x.response.headers.get("x-requests-used")});}catch(error){quota.push({sport,ok:false,error:error.message});}}
 const payload={fetched_at:now(),provider:"The Odds API",coverage:keys,bookmakers:["Betclic FR","Winamax FR"],markets:["h2h"],events,quota,limitations:["Disponibilité variable selon le sport, l’événement et le forfait fournisseur.","Une réponse vide signifie qu’aucune cote n’a été fournie à cet instant.","Les crédits dépendent des marchés et groupes de bookmakers; consulter les en-têtes quota."]};await recordSnapshot(env,"odds",payload);return json(payload,200,{"Cache-Control":"public, max-age=60"});
}
function parseEspn(data, sport, competition) {
  return (data.events || []).map((event) => {
    const comp = event.competitions?.[0];
    const competitors = comp?.competitors || [];
    const away = competitors.find((item) => item.homeAway === "away");
    const home = competitors.find((item) => item.homeAway === "home");
    const label = (item) => item?.team?.displayName || item?.athlete?.displayName || item?.displayName || "—";
    const state = comp?.status?.type?.detail || comp?.status?.type?.name || "À venir";
    const awayScore = away?.score ?? (away?.linescores || []).map((x) => x.displayValue ?? x.value).join(" / ");
    const homeScore = home?.score ?? (home?.linescores || []).map((x) => x.displayValue ?? x.value).join(" / ");
    return {
      sport,
      competition: event.league?.name || competition,
      event: `${label(away)} – ${label(home)}`,
      score: awayScore !== "" && awayScore != null ? `${awayScore} – ${homeScore || "—"}` : "—",
      state,
      source: "ESPN public scoreboard (non documenté)",
      event_id: event.id || null,
      start_time: event.date || null,
    };
  });
}

async function scores(env) {
  const date = localDateMartinique();
  const specs = [
    ["https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates=" + date, "Basket-ball", "NBA"],
    ["https://site.api.espn.com/apis/site/v2/sports/hockey/nhl/scoreboard?dates=" + date, "Hockey sur glace", "NHL"],
    ["https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard?dates=" + date, "Football américain", "NFL"],
    ["https://site.api.espn.com/apis/site/v2/sports/soccer/eng.1/scoreboard?dates=" + date, "Football", "Premier League"],
    ["https://site.api.espn.com/apis/site/v2/sports/soccer/fra.1/scoreboard?dates=" + date, "Football", "Ligue 1"],
    ["https://site.api.espn.com/apis/site/v2/sports/tennis/atp/scoreboard?dates=" + date, "Tennis", "ATP"],
    ["https://site.api.espn.com/apis/site/v2/sports/tennis/wta/scoreboard?dates=" + date, "Tennis", "WTA"],
  ];
  const events = [];
  const feeds = [];
  for (const [url, sport, league] of specs) {
    try {
      const { response, cached } = await cachedFetch(url, 60);
      const rows = parseEspn(await response.json(), sport, league);
      events.push(...rows);
      feeds.push({ sport, competition: league, provider: "ESPN public scoreboard", ok: true, cached, events: rows.length });
    } catch (error) {
      feeds.push({ sport, competition: league, provider: "ESPN public scoreboard", ok: false, error: error.message });
    }
  }

  // MLB Stats API : calendrier et scores officiels de la ligue.
  try {
    const mlbUrl = new URL("https://statsapi.mlb.com/api/v1/schedule");
    mlbUrl.searchParams.set("sportId", "1");
    mlbUrl.searchParams.set("date", `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`);
    mlbUrl.searchParams.set("hydrate", "team,linescore");
    const { response, cached } = await cachedFetch(mlbUrl.toString(), 60);
    const data = await response.json();
    const rows = (data.dates || []).flatMap((day) => (day.games || []).map((game) => {
      const away = game.teams?.away;
      const home = game.teams?.home;
      const hasScore = away?.score != null && home?.score != null;
      return {
        sport: "Baseball",
        competition: game.league?.name || "MLB",
        event: `${away?.team?.name || "—"} – ${home?.team?.name || "—"}`,
        score: hasScore ? `${away.score} – ${home.score}` : "—",
        state: game.status?.detailedState || "À venir",
        source: "MLB Stats API",
        event_id: game.gamePk ? String(game.gamePk) : null,
        start_time: game.gameDate || null,
      };
    }));
    events.push(...rows);
    feeds.push({ sport: "Baseball", competition: "MLB", provider: "MLB Stats API", ok: true, cached, events: rows.length });
  } catch (error) {
    feeds.push({ sport: "Baseball", competition: "MLB", provider: "MLB Stats API", ok: false, error: error.message });
  }

  // Jolpica F1 : dernier Grand Prix terminé, format Ergast.
  try {
    const { response, cached } = await cachedFetch("https://api.jolpi.ca/ergast/f1/current/last/results.json", 300);
    const data = await response.json();
    const races = data?.MRData?.RaceTable?.Races || [];
    const rows = races.map((race) => {
      const winner = (race.Results || [])[0];
      return {
        sport: "Formule 1",
        competition: race.raceName || "Championnat du monde de F1",
        event: race.Circuit?.circuitName ? `${race.raceName} — ${race.Circuit.circuitName}` : race.raceName || "Grand Prix",
        score: winner ? `${winner.Driver?.givenName || ""} ${winner.Driver?.familyName || ""} (${winner.Constructor?.name || "—"})`.trim() : "Résultat indisponible",
        state: "Résultat publié",
        source: "Jolpica F1 API",
        event_id: race.round ? `f1-${race.season}-${race.round}` : null,
        start_time: race.date && race.time ? `${race.date}T${race.time}` : race.date || null,
      };
    });
    events.push(...rows);
    feeds.push({ sport: "Formule 1", competition: "Championnat du monde", provider: "Jolpica F1 API", ok: true, cached, events: rows.length, data_type: "dernier Grand Prix terminé", freshness: "historique récent" });
  } catch (error) {
    feeds.push({ sport: "Formule 1", competition: "Championnat du monde", provider: "Jolpica F1 API", ok: false, error: error.message });
  }

  const payload = { fetched_at: now(), date, timezone: "America/Martinique", provider: "ESPN + MLB Stats API + Jolpica F1", events, feeds };
  await recordSnapshot(env, "scores", payload);
  return json(payload, 200, { "Cache-Control": "public, max-age=45" });
}

export default {
  async scheduled(controller, env, ctx) {
    // Collecte automatique des scores toutes les 15 minutes.
    // Les cotes restent à la demande pour préserver le quota fournisseur.
    ctx.waitUntil((async () => {
      try {
        await scores(env);
        if (env.DB) {
          await env.DB.prepare(
            "DELETE FROM snapshots WHERE julianday(fetched_at) < julianday('now', '-30 days')"
          ).run();
        }
      } catch (error) {
        console.error("Scheduled collection error:", error);
      }
    })());
  },
  async fetch(request, env) {
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });
    const url = new URL(request.url);
    try {
      if (url.pathname === "/api/health" && request.method === "GET") {
        return json({ ok: true, service: "Sports Data Center API", version: "V18", time: now(), oddsConfigured: !!env.THE_ODDS_API_KEY, databaseConfigured: !!env.DB, routes: ["/api/scores", "/api/odds", "/api/coverage", "/api/history", "/api/events", "/api/tournaments", "/api/standings", "/api/sportscore"] });
      }
      if (url.pathname === "/api/odds" && request.method === "GET") return await odds(env,url.searchParams.get("sport"));
      if (url.pathname === "/api/events" && request.method === "GET") return await sportEvents(url,env);\n      if (url.pathname === "/api/tournaments" && request.method === "GET") return await tournaments(url);
      if (url.pathname === "/api/sportscore" && request.method === "GET") return await sportScoreMatches(url);
      if (url.pathname === "/api/standings" && request.method === "GET") return await standings(url);
      if (url.pathname === "/api/coverage" && request.method === "GET") return await coverage(env);
      if (url.pathname === "/api/history" && request.method === "GET") return await history(url, env);
      if (url.pathname === "/api/scores" && request.method === "GET") return await scores(env);
      if (url.pathname === "/" && request.method === "GET") return json({ service: "Sports Data Center API", routes: ["/api/health", "/api/scores", "/api/odds", "/api/coverage", "/api/history", "/api/events", "/api/tournaments", "/api/standings", "/api/sportscore"] });
      return json({ error: "Route introuvable" }, 404);
    } catch (error) {
      console.error("Worker error:", error);
      return json({ error: error.message || "Erreur serveur" }, 502);
    }
  },
};
