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
  { id:"football", sport:"Football", scores:"partiel", competitions:["Premier League","Ligue 1"], source:"ESPN public scoreboard", detail:"Scores/calendrier de deux compétitions uniquement; endpoint non documenté, droits de redistribution à vérifier." },
  { id:"basket", sport:"Basket-ball", scores:"partiel", competitions:["NBA"], source:"ESPN public scoreboard", detail:"Scores NBA; pas de couverture générale des ligues ni de statistiques avancées." },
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
  { id:"tennis", sport:"Tennis", scores:"partiel", competitions:["ATP","WTA"], source:"ESPN public scoreboard", detail:"Scores ATP/WTA; couverture des tournois et statistiques non exhaustive, endpoint non documenté." },
  { id:"volley", sport:"Volley-ball", scores:"indisponible", competitions:[], source:null, detail:"Aucun flux automatisé validé." }
].map(item => ({ ...item, standings:"indisponible", athlete_stats:"indisponible", injuries:"indisponible", bookmaker_odds:"indisponible" }));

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
      "Aucune cote Betclic ou Winamax n'est connectée.",
      "Les cotes The Odds API restent limitées aux marchés h2h NBA/MLB et aux opérateurs disponibles dans la région US.",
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

async function odds(env) {
  if (!env.THE_ODDS_API_KEY) return json({ error: "Secret THE_ODDS_API_KEY absent côté Worker." }, 503);
  const sports = ["basketball_nba", "baseball_mlb"];
  const all = [];
  const details = [];
  for (const sport of sports) {
    const url = new URL(`https://api.the-odds-api.com/v4/sports/${sport}/odds/`);
    url.searchParams.set("apiKey", env.THE_ODDS_API_KEY);
    url.searchParams.set("regions", "us");
    url.searchParams.set("markets", "h2h");
    url.searchParams.set("oddsFormat", "decimal");
    const { response, cached } = await cachedFetch(url.toString(), 120);
    const rows = await response.json();
    if (!Array.isArray(rows)) throw new Error(`Réponse Odds API inattendue pour ${sport}.`);
    all.push(...rows);
    details.push({
      sport, cached,
      remaining: response.headers.get("x-requests-remaining"),
      used: response.headers.get("x-requests-used"),
    });
  }
  const payload = {
    fetched_at: now(), provider: "The Odds API", coverage: ["NBA", "MLB"],
    markets: ["h2h"], region: "us", events: all, quota: details,
    limitations: ["Bookmakers américains uniquement selon disponibilité fournisseur", "Pas de Betclic/Winamax dans ce flux", "Pas de couverture des 18 sports"],
  };
  await recordSnapshot(env, "odds", payload);
  return json(payload, 200, { "Cache-Control": "public, max-age=60" });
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
        return json({ ok: true, service: "Sports Data Center API", time: now(), oddsConfigured: !!env.THE_ODDS_API_KEY, databaseConfigured: !!env.DB, routes: ["/api/scores", "/api/odds", "/api/coverage", "/api/history"] });
      }
      if (url.pathname === "/api/odds" && request.method === "GET") return await odds(env);\n      if (url.pathname === "/api/coverage" && request.method === "GET") return await coverage(env);\n      if (url.pathname === "/api/history" && request.method === "GET") return await history(url, env);
      if (url.pathname === "/api/scores" && request.method === "GET") return await scores(env);
      if (url.pathname === "/" && request.method === "GET") return json({ service: "Sports Data Center API", routes: ["/api/health", "/api/scores", "/api/odds", "/api/coverage", "/api/history"] });
      return json({ error: "Route introuvable" }, 404);
    } catch (error) {
      console.error("Worker error:", error);
      return json({ error: error.message || "Erreur serveur" }, 502);
    }
  },
};
