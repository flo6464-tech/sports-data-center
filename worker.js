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
        return json({ ok: true, service: "Sports Data Center API", time: now(), oddsConfigured: !!env.THE_ODDS_API_KEY, databaseConfigured: !!env.DB });
      }
      if (url.pathname === "/api/odds" && request.method === "GET") return await odds(env);
      if (url.pathname === "/api/scores" && request.method === "GET") return await scores(env);
      if (url.pathname === "/" && request.method === "GET") return json({ service: "Sports Data Center API", routes: ["/api/health", "/api/scores", "/api/odds"] });
      return json({ error: "Route introuvable" }, 404);
    } catch (error) {
      console.error("Worker error:", error);
      return json({ error: error.message || "Erreur serveur" }, 502);
    }
  },
};
