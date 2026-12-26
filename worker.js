/**
 * Sports Data Center — Cloudflare Worker
 * Secrets: THE_ODDS_API_KEY (required for odds)
 * Binding: DB (D1 database, optional but recommended)
 */
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};
const json = (body, status=200, extra={}) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type":"application/json; charset=utf-8", ...cors, ...extra }
});
const now = () => new Date().toISOString();

async function cachedFetch(url, ttl=90) {
  const cache = caches.default;
  const key = new Request(url, { method:"GET" });
  let response = await cache.match(key);
  if (response) return { response, cached:true };
  response = await fetch(url, { headers:{Accept:"application/json"} });
  if (!response.ok) throw new Error(`Upstream HTTP ${response.status}`);
  const copy = new Response(response.body, response);
  copy.headers.set("Cache-Control", `public, max-age=${ttl}`);
  await cache.put(key, copy.clone());
  return { response:copy, cached:false };
}
async function recordSnapshot(env, kind, payload) {
  if (!env.DB) return;
  try {
    await env.DB.prepare(
      "INSERT INTO snapshots (kind, fetched_at, payload_json) VALUES (?, ?, ?)"
    ).bind(kind, now(), JSON.stringify(payload)).run();
  } catch (_) { /* storage must not break public data delivery */ }
}
async function odds(env) {
  if (!env.THE_ODDS_API_KEY) return json({error:"Secret THE_ODDS_API_KEY absent côté Worker."}, 503);
  const sports = ["basketball_nba", "baseball_mlb"];
  const all = [];
  const details = [];
  for (const sport of sports) {
    const url = new URL(`https://api.the-odds-api.com/v4/sports/${sport}/odds/`);
    url.searchParams.set("apiKey", env.THE_ODDS_API_KEY);
    url.searchParams.set("regions", "us");
    url.searchParams.set("markets", "h2h");
    url.searchParams.set("oddsFormat", "decimal");
    const {response, cached} = await cachedFetch(url.toString(), 120);
    const rows = await response.json();
    if (!Array.isArray(rows)) throw new Error("Format odds inattendu.");
    all.push(...rows);
    details.push({sport, cached, remaining:response.headers.get("x-requests-remaining"), used:response.headers.get("x-requests-used")});
  }
  const payload = {fetched_at:now(), provider:"The Odds API", coverage:["NBA","MLB"], markets:["h2h"], region:"us", events:all, quota:details};
  await recordSnapshot(env, "odds", payload);
  return json(payload, 200, {"Cache-Control":"public, max-age=60"});
}
function parseEspn(data, sport, competition) {
  return (data.events||[]).map(e=>{
    const comp=e.competitions?.[0], teams=comp?.competitors||[];
    const away=teams.find(t=>t.homeAway==="away"), home=teams.find(t=>t.homeAway==="home");
    return {sport, competition:e.league?.name||competition, event:`${away?.team?.displayName||"—"} – ${home?.team?.displayName||"—"}`,
      score:away?.score!=null?`${away.score} – ${home?.score}`:"—",
      state:comp?.status?.type?.detail||comp?.status?.type?.name||"À venir", source:"ESPN public scoreboard"};
  });
}
async function scores(env) {
  const date = new Date().toISOString().slice(0,10).replaceAll("-","");
  const specs = [
    ["https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates="+date,"Basket-ball","NBA"],
    ["https://site.api.espn.com/apis/site/v2/sports/hockey/nhl/scoreboard?dates="+date,"Hockey sur glace","NHL"],
    ["https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard?dates="+date,"Football américain","NFL"],
    ["https://site.api.espn.com/apis/site/v2/sports/soccer/eng.1/scoreboard?dates="+date,"Football","Premier League"]
  ];
  const events=[];
  for (const [url,sport,league] of specs) {
    try {
      const {response}=await cachedFetch(url,60);
      events.push(...parseEspn(await response.json(),sport,league));
    } catch (e) {
      events.push({sport,competition:league,event:"Flux temporairement indisponible",score:"—",state:e.message,source:"ESPN"});
    }
  }
  const payload={fetched_at:now(),provider:"ESPN public scoreboards",events};
  await recordSnapshot(env,"scores",payload);
  return json(payload,200,{"Cache-Control":"public, max-age=45"});
}
export default {
  async fetch(request, env) {
    if (request.method==="OPTIONS") return new Response(null,{headers:cors});
    const url=new URL(request.url);
    try {
      if (url.pathname==="/api/health") return json({ok:true,service:"Sports Data Center API",time:now(),oddsConfigured:!!env.THE_ODDS_API_KEY,databaseConfigured:!!env.DB});
      if (url.pathname==="/api/odds" && request.method==="GET") return await odds(env);
      if (url.pathname==="/api/scores" && request.method==="GET") return await scores(env);
      if (url.pathname==="/") return json({service:"Sports Data Center API",routes:["/api/health","/api/scores","/api/odds"]});
      return json({error:"Route introuvable"},404);
    } catch (e) { return json({error:e.message||"Erreur serveur"},502); }
  }
};
