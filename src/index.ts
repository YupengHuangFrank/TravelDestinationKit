import { verifyPending } from "./verify.ts";
import { AiError, askGemini, extractPrompt, planPrompt, type AiEnv } from "./ai.ts";
import { GUIDE_VERSION, guidePrompt, normalizeGuide, type Guide } from "./guide.ts";
import { findPhoto } from "./photo.ts";
import { dayLinks, placeLink, type MapApp, type Stop, type TravelMode } from "./links.ts";

interface Env extends AiEnv {
  DB: D1Database;
  ASSETS: Fetcher;
  APP_TOKEN: string;
}

interface PlaceRow {
  id: number;
  name: string;
  query: string;
  type: string;
  note: string;
  lat: number | null;
  lng: number | null;
  country: string;
  country_local: string;
  country_code: string;
  city: string;
  city_local: string;
  source: string;
  visited: number;
  created_at: string;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS captures (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  text TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  error TEXT,
  place_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS places (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  query TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'sight',
  note TEXT NOT NULL DEFAULT '',
  lat REAL,
  lng REAL,
  country TEXT NOT NULL,
  country_local TEXT NOT NULL DEFAULT '',
  country_code TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL,
  city_local TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'other',
  visited INTEGER NOT NULL DEFAULT 0,
  capture_id INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS places_scope ON places (country, city);
CREATE TABLE IF NOT EXISTS plans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  country TEXT NOT NULL,
  city TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS city_guides (
  country TEXT NOT NULL,
  city TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  body TEXT,
  error TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (country, city)
);`;

let schemaReady = false;
async function ensureSchema(db: D1Database) {
  if (schemaReady) return;
  await db.batch(
    SCHEMA.split(";")
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => db.prepare(s)),
  );
  // Added after the first release: the AI's raw answer, shown on the "Recent screenshots" page.
  await db.prepare("ALTER TABLE captures ADD COLUMN response TEXT").run().catch(() => {});
  // Added with place checking: found / unlisted / doubtful / kept, plus the address OpenStreetMap gave.
  for (const col of ["verified TEXT NOT NULL DEFAULT 'pending'", "verify_note TEXT NOT NULL DEFAULT ''", "address TEXT"]) {
    await db.prepare(`ALTER TABLE places ADD COLUMN ${col}`).run().catch(() => {});
  }
  schemaReady = true;
}

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8" } });
const text = (body: string, status = 200) =>
  new Response(body, { status, headers: { "content-type": "text/plain; charset=utf-8" } });

function authorized(req: Request, env: Env): boolean {
  if (!env.APP_TOKEN) return false;
  const header = req.headers.get("authorization") ?? "";
  return header === `Bearer ${env.APP_TOKEN}`;
}

const TYPES = new Set(["food", "sight", "shop", "nightlife", "stay", "activity"]);
const str = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const normName = (s: string) => s.toLowerCase().replace(/[\s·・\-_'"“”‘’()（）]/g, "");

// ---------- capture ----------

async function existingScopes(db: D1Database): Promise<string> {
  const { results } = await db
    .prepare("SELECT DISTINCT country, country_local, city, city_local FROM places ORDER BY country, city")
    .all<{ country: string; country_local: string; city: string; city_local: string }>();
  return results.map((r) => `${r.country} (${r.country_local}) / ${r.city} (${r.city_local})`).join("\n");
}

/** Sends one capture's text to the AI and saves the places it finds. Returns a short message. */
async function processCapture(env: Env, captureId: number, screenText: string): Promise<string> {
  const db = env.DB;
  try {
    const answer = (await askGemini(env, extractPrompt(screenText, await existingScopes(db)), env.GEMINI_MODEL || "gemini-3.5-flash-lite")) as {
      places?: Record<string, unknown>[];
      source?: string;
    };
    await db.prepare("UPDATE captures SET response = ? WHERE id = ?").bind(JSON.stringify(answer, null, 1).slice(0, 20000), captureId).run();
    const source = str(answer.source, 20) || "other";
    const saved: { name: string; city: string }[] = [];
    let skipped = 0;
    for (const p of answer.places ?? []) {
      const name = str(p.name);
      if (!name) continue;
      const country = str(p.country, 80) || "Unsorted";
      const city = str(p.city, 80) || "Unsorted";
      const { results: same } = await db
        .prepare("SELECT name FROM places WHERE country = ? AND city = ?")
        .bind(country, city)
        .all<{ name: string }>();
      if (same.some((s) => normName(s.name) === normName(name))) {
        skipped++;
        continue;
      }
      const type = TYPES.has(str(p.type)) ? str(p.type) : "sight";
      await db
        .prepare(
          `INSERT INTO places (name, query, type, note, lat, lng, country, country_local, country_code, city, city_local, source, capture_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          name,
          str(p.query) || `${name} ${str(p.city_local) || city}`,
          type,
          str(p.note, 300),
          num(p.lat),
          num(p.lng),
          country,
          str(p.country_local, 80),
          str(p.country_code, 2).toUpperCase(),
          city,
          str(p.city_local, 80),
          source,
          captureId,
        )
        .run();
      saved.push({ name, city: str(p.city_local, 80) || city });
    }
    await db.prepare("UPDATE captures SET status = 'done', error = NULL, place_count = ? WHERE id = ?").bind(saved.length, captureId).run();
    if (!saved.length) return skipped ? `Already saved (${skipped} place${skipped > 1 ? "s" : ""})` : "No places found in this screenshot";
    const cities = [...new Set(saved.map((s) => s.city))].join(", ");
    return `📍 Saved ${saved.length} to ${cities}: ${saved.map((s) => s.name).join(", ")}`;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await db.prepare("UPDATE captures SET status = 'failed', error = ? WHERE id = ?").bind(msg.slice(0, 500), captureId).run();
    throw e;
  }
}

async function capture(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const raw = await req.text();
  let body: { text?: unknown } = {};
  try {
    body = JSON.parse(raw);
  } catch {}
  const screenText = str(body.text, 20000);
  if (!screenText) {
    // Keep a record so the "Recent screenshots" page shows what the Shortcut actually sent.
    const detail = `No text was sent. Content-Type: ${req.headers.get("content-type") || "none"}. Body: ${raw.slice(0, 500) || "(empty)"}`;
    console.log(detail);
    await env.DB.prepare("INSERT INTO captures (text, status, error) VALUES (?, 'done', ?)").bind("", detail).run();
    return text("No text was sent. Check that the Shortcut sends the extracted text.", 400);
  }
  const row = await env.DB.prepare("INSERT INTO captures (text) VALUES (?) RETURNING id").bind(screenText).first<{ id: number }>();
  try {
    const message = await processCapture(env, row!.id, screenText);
    ctx.waitUntil(fillMissingGuides(env));
    ctx.waitUntil(verifyPending(env));
    return text(message);
  } catch (e) {
    // Never lose a screenshot: the text is kept and retried when the app is opened.
    const busy = e instanceof AiError && (e.status === 429 || e.status >= 500);
    return text(busy ? "Saved for later: the AI is busy. Places will appear when you open the app." : `Saved for later: ${e instanceof Error ? e.message : e}`);
  }
}

async function retryCaptures(env: Env, ctx: ExecutionContext): Promise<Response> {
  const { results } = await env.DB.prepare("SELECT id, text FROM captures WHERE status != 'done' ORDER BY id LIMIT 5").all<{ id: number; text: string }>();
  const messages: string[] = [];
  for (const c of results) {
    try {
      messages.push(await processCapture(env, c.id, c.text));
    } catch (e) {
      messages.push(`Still waiting: ${e instanceof Error ? e.message : e}`);
      break; // the AI is still failing; try again later
    }
  }
  if (messages.length) ctx.waitUntil(fillMissingGuides(env));
  ctx.waitUntil(verifyPending(env)); // also catches places left unchecked earlier
  return json({ messages, pending: await pendingCount(env.DB) });
}

async function listCaptures(env: Env): Promise<Response> {
  const { results } = await env.DB.prepare(
    "SELECT id, text, status, error, place_count, response, created_at FROM captures ORDER BY id DESC LIMIT 30",
  ).all();
  return json({ captures: results });
}

async function retryOne(id: number, env: Env, ctx: ExecutionContext): Promise<Response> {
  const row = await env.DB.prepare("SELECT text FROM captures WHERE id = ?").bind(id).first<{ text: string }>();
  if (!row) return json({ error: "Not found" }, 404);
  try {
    const message = await processCapture(env, id, row.text);
    ctx.waitUntil(fillMissingGuides(env));
    ctx.waitUntil(verifyPending(env));
    return json({ message });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 502);
  }
}

async function pendingCount(db: D1Database) {
  return (await db.prepare("SELECT COUNT(*) AS n FROM captures WHERE status != 'done'").first<{ n: number }>())!.n;
}

// ---------- browse ----------

async function tree(env: Env): Promise<Response> {
  const { results } = await env.DB.prepare(
    `SELECT country, MAX(country_local) AS country_local, MAX(country_code) AS country_code, city, MAX(city_local) AS city_local,
            COUNT(*) AS places, SUM(visited) AS visited
     FROM places GROUP BY country, city ORDER BY country, city`,
  ).all();
  return json({ scopes: results, pending: await pendingCount(env.DB) });
}

async function listPlaces(url: URL, env: Env): Promise<Response> {
  const country = url.searchParams.get("country") ?? "";
  const city = url.searchParams.get("city");
  const stmt = city
    ? env.DB.prepare("SELECT * FROM places WHERE country = ? AND city = ? ORDER BY type, id").bind(country, city)
    : env.DB.prepare("SELECT * FROM places WHERE country = ? ORDER BY city, type, id").bind(country);
  const { results } = await stmt.all<PlaceRow>();
  const app = (url.searchParams.get("app") as MapApp) || "apple";
  return json({ places: results.map((p) => ({ ...p, link: placeLink(app, toStop(p)) })) });
}

async function updatePlace(id: number, req: Request, env: Env): Promise<Response> {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const fields = ["name", "query", "note", "type", "country", "country_local", "city", "city_local"];
  const sets: string[] = [];
  const values: unknown[] = [];
  for (const f of fields) {
    if (typeof body[f] === "string" && (body[f] as string).trim()) {
      sets.push(`${f} = ?`);
      values.push(str(body[f], 300));
    }
  }
  if (typeof body.visited === "boolean") {
    sets.push("visited = ?");
    values.push(body.visited ? 1 : 0);
  }
  if (["name", "query", "city"].some((f) => typeof body[f] === "string")) {
    const cur = await env.DB.prepare("SELECT name, query, city FROM places WHERE id = ?").bind(id).first<Record<string, string>>();
    if (cur && ["name", "query", "city"].some((f) => typeof body[f] === "string" && str(body[f], 300) && str(body[f], 300) !== cur[f])) {
      sets.push("verified = 'pending'", "verify_note = ''");
    }
  }
  if (body.keep === true) sets.push("verified = 'kept'", "verify_note = 'Kept by you'");
  if (!sets.length) return json({ error: "Nothing to change" }, 400);
  await env.DB.prepare(`UPDATE places SET ${sets.join(", ")} WHERE id = ?`).bind(...values, id).run();
  return json({ ok: true });
}

// ---------- plan ----------

function toStop(p: PlaceRow): Stop {
  return { name: p.name, query: p.query, lat: p.lat, lng: p.lng, region: p.city_local || p.city };
}

const MODE_TEXT: Record<TravelMode, string> = {
  walk_transit: "walking + public transit",
  driving: "driving",
  cycling: "cycling",
};

async function plan(req: Request, env: Env): Promise<Response> {
  const body = (await req.json().catch(() => ({}))) as {
    country?: string;
    city?: string;
    days?: number;
    hotel?: string;
    mode?: TravelMode;
    app?: MapApp;
  };
  const country = str(body.country, 80);
  const city = str(body.city, 80);
  const days = Math.min(Math.max(Math.round(Number(body.days) || 1), 1), 30);
  const hotel = str(body.hotel, 200);
  const mode: TravelMode = body.mode && body.mode in MODE_TEXT ? body.mode : "walk_transit";
  const app: MapApp = body.app === "google" || body.app === "baidu" ? body.app : "apple";

  const stmt = city
    ? env.DB.prepare("SELECT * FROM places WHERE country = ? AND city = ? AND visited = 0 AND verified != 'doubtful' ORDER BY id").bind(country, city)
    : env.DB.prepare("SELECT * FROM places WHERE country = ? AND visited = 0 AND verified != 'doubtful' ORDER BY city, id").bind(country);
  const { results: places } = await stmt.all<PlaceRow>();
  if (!places.length) return json({ error: "There are no places to plan here yet." }, 400);

  const lines = places.map((p, i) => `${i} | ${p.name} | ${p.city} | ${p.type} | ${p.note} | ${p.lat ?? "?"},${p.lng ?? "?"}`).join("\n");
  const scope = city ? `${places[0].city_local || city}, ${country}` : country;
  let answer: { summary?: string; days?: { title?: string; city?: string; items?: { i: number; time?: string; tip?: string }[] }[]; leftover?: number[] };
  try {
    const prompt = planPrompt({ scope, days, hotel, mode: MODE_TEXT[mode], places: lines });
    try {
      answer = (await askGemini(env, prompt, env.PLAN_MODEL || "gemini-3.6-flash")) as typeof answer;
    } catch (e) {
      // The bigger model has a smaller free quota; fall back to the light one.
      if (!(e instanceof AiError) || e.status === 0 || e.status === 400) throw e;
      answer = (await askGemini(env, prompt, env.GEMINI_MODEL || "gemini-3.5-flash-lite")) as typeof answer;
    }
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 502);
  }

  const used = new Set<number>();
  const hotelStop: Stop | null = hotel ? { name: hotel, query: hotel, region: places[0].city_local || places[0].city } : null;
  const outDays = (answer.days ?? []).map((d, n) => {
    const items = (d.items ?? [])
      .filter((it) => Number.isInteger(it.i) && places[it.i] && !used.has(it.i))
      .map((it) => {
        used.add(it.i);
        const p = places[it.i];
        return { id: p.id, name: p.name, type: p.type, note: p.note, city: p.city_local || p.city, time: str(it.time, 20), tip: str(it.tip, 300), link: placeLink(app, toStop(p)) };
      });
    const stops = items.map((it) => toStop(places.find((p) => p.id === it.id)!));
    const points = hotelStop ? [hotelStop, ...stops, hotelStop] : stops;
    return { title: str(d.title, 120) || `Day ${n + 1}`, items, links: dayLinks(app, points, mode) };
  }).filter((d) => d.items.length);
  const leftover = places
    .map((p, i) => ({ p, i }))
    .filter(({ i }) => !used.has(i))
    .map(({ p }) => ({ id: p.id, name: p.name, city: p.city_local || p.city, link: placeLink(app, toStop(p)) }));

  const result = { scope, country, city, days, hotel, mode, app, summary: str(answer.summary, 500), plan: outDays, leftover, created_at: new Date().toISOString() };
  await env.DB.prepare("INSERT INTO plans (country, city, body) VALUES (?, ?, ?)").bind(country, city, JSON.stringify(result)).run();
  return json(result);
}

async function lastPlan(url: URL, env: Env): Promise<Response> {
  const row = await env.DB.prepare("SELECT body FROM plans WHERE country = ? AND city = ? ORDER BY id DESC LIMIT 1")
    .bind(url.searchParams.get("country") ?? "", url.searchParams.get("city") ?? "")
    .first<{ body: string }>();
  return json(row ? JSON.parse(row.body) : null);
}

// ---------- city guides ----------

interface GuideRow {
  country: string;
  city: string;
  status: "pending" | "ready" | "failed";
  body: string | null;
  error: string | null;
  updated_at: string;
}

const STALE_PENDING_SECONDS = 90;

/**
 * Asks Gemini for a city's "when to go" guide and stores it. One request per city, made when the city
 * first gets places (and again only when the user taps Refresh), so it stays well inside the free tier.
 * Without force, it does nothing if another request is already working on the same city.
 */
async function generateGuide(env: Env, country: string, city: string, force: boolean): Promise<void> {
  const db = env.DB;
  const claim = await db
    .prepare(
      `INSERT INTO city_guides (country, city, status) VALUES (?, ?, 'pending')
       ON CONFLICT (country, city) DO UPDATE SET status = 'pending', error = NULL, updated_at = datetime('now')
       WHERE ? = 1 OR city_guides.status = 'failed'
          OR (city_guides.status = 'ready' AND IFNULL(json_extract(city_guides.body, '$.v'), 1) < ${GUIDE_VERSION})
          OR (city_guides.status = 'pending' AND city_guides.updated_at < datetime('now', '-${STALE_PENDING_SECONDS} seconds'))`,
    )
    .bind(country, city, force ? 1 : 0)
    .run();
  if (!claim.meta.changes) return;
  const local = await db
    .prepare("SELECT MAX(city_local) AS city_local FROM places WHERE country = ? AND city = ?")
    .bind(country, city)
    .first<{ city_local: string | null }>();
  try {
    const today = new Date().toISOString().slice(0, 10);
    const answer = await askGemini(env, guidePrompt(city, local?.city_local ?? "", country, today), env.GEMINI_MODEL || "gemini-3.5-flash-lite");
    const guide = normalizeGuide(answer);
    await attachPhoto(guide, country, city);
    await db
      .prepare("UPDATE city_guides SET status = 'ready', body = ?, error = NULL, updated_at = datetime('now') WHERE country = ? AND city = ?")
      .bind(JSON.stringify(guide), country, city)
      .run();
  } catch (e) {
    // Keep the old guide (if any) so a failed refresh doesn't wipe it.
    await db
      .prepare("UPDATE city_guides SET status = 'failed', error = ?, updated_at = datetime('now') WHERE country = ? AND city = ?")
      .bind((e instanceof Error ? e.message : String(e)).slice(0, 500), country, city)
      .run();
  }
}

const PHOTO_RETRY_MS = 60 * 60 * 1000;

/**
 * Looks up a free Wikipedia/Commons photo for the guide. photo stays undefined when Wikipedia was
 * unreachable or rate-limited (so it is tried again later), and becomes null when no free photo exists.
 */
async function attachPhoto(guide: Guide, country: string, city: string): Promise<void> {
  try {
    guide.photo = await findPhoto([...guide.photo_titles, `${city}, ${country}`, city]);
  } catch {
    delete guide.photo;
  }
  guide.photo_tried = new Date().toISOString();
}

/** Retries the photo for a guide whose earlier lookup failed, without asking the AI again. */
async function retryPhoto(env: Env, country: string, city: string, guide: Guide): Promise<void> {
  await attachPhoto(guide, country, city);
  await env.DB.prepare(
    "UPDATE city_guides SET body = ? WHERE country = ? AND city = ? AND status = 'ready' AND json_extract(body, '$.v') = ?",
  )
    .bind(JSON.stringify(guide), country, city, GUIDE_VERSION)
    .run();
}

/** Makes guides for cities that don't have one yet. Runs in the background after a capture. */
async function fillMissingGuides(env: Env, limit = 3): Promise<void> {
  const { results } = await env.DB.prepare(
    `SELECT DISTINCT p.country, p.city FROM places p
     LEFT JOIN city_guides g ON g.country = p.country AND g.city = p.city
     WHERE g.city IS NULL AND p.city != 'Unsorted' AND p.country != 'Unsorted'
     LIMIT ?`,
  )
    .bind(limit)
    .all<{ country: string; city: string }>();
  for (const r of results) await generateGuide(env, r.country, r.city, false);
}

async function readGuide(env: Env, country: string, city: string) {
  const row = await env.DB.prepare("SELECT * FROM city_guides WHERE country = ? AND city = ?").bind(country, city).first<GuideRow>();
  if (!row) return null;
  return {
    status: row.status,
    guide: row.body ? JSON.parse(row.body) : null,
    error: row.status === "failed" ? row.error : null,
    updated_at: row.updated_at,
  };
}

async function getGuide(url: URL, env: Env, ctx: ExecutionContext): Promise<Response> {
  const country = url.searchParams.get("country") ?? "";
  const city = url.searchParams.get("city") ?? "";
  if (!country || !city || city === "Unsorted") return json(null);
  const current = await readGuide(env, country, city);
  if (current?.guide && (current.guide.v ?? 1) < GUIDE_VERSION) {
    // Written by an older version (for example in English): show it now and rewrite it in the background.
    // generateGuide skips this if a rewrite is already running.
    ctx.waitUntil(generateGuide(env, country, city, false));
    return json({ ...current, status: "pending" });
  }
  const g = current?.guide as Guide | null | undefined;
  if (g && current?.status === "ready" && g.photo === undefined && Date.now() - Date.parse(g.photo_tried ?? "") > PHOTO_RETRY_MS) {
    ctx.waitUntil(retryPhoto(env, country, city, g));
  }
  if (current?.guide || current?.status === "ready") return json(current);
  // No guide yet (a city made by editing a place, or the first try failed): start one; the app checks back.
  ctx.waitUntil(generateGuide(env, country, city, false));
  return json({ status: "pending", guide: null, error: current?.error ?? null });
}

async function refreshGuide(req: Request, env: Env): Promise<Response> {
  const body = (await req.json().catch(() => ({}))) as { country?: string; city?: string };
  const country = str(body.country, 80);
  const city = str(body.city, 80);
  if (!country || !city || city === "Unsorted") return json({ error: "Pick a city first" }, 400);
  await generateGuide(env, country, city, true);
  return json(await readGuide(env, country, city));
}

// ---------- router ----------

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(req);
    if (!authorized(req, env)) return text("Wrong or missing token. Check APP_TOKEN.", 401);
    await ensureSchema(env.DB);

    const path = url.pathname.slice(4);
    const method = req.method;
    try {
      if (path === "/capture" && method === "POST") return await capture(req, env, ctx);
      if (path === "/captures/retry" && method === "POST") return await retryCaptures(env, ctx);
      if (path === "/tree" && method === "GET") return await tree(env);
      if (path === "/places" && method === "GET") return await listPlaces(url, env);
      if (path === "/plan" && method === "POST") return await plan(req, env);
      if (path === "/plan" && method === "GET") return await lastPlan(url, env);
      if (path === "/guide" && method === "GET") return await getGuide(url, env, ctx);
      if (path === "/guide" && method === "POST") return await refreshGuide(req, env);
      if (path === "/captures" && method === "GET") return await listCaptures(env);
      if (path === "/scope" && method === "DELETE") return await deleteScope(url, env);
      if (path === "/places/verify" && method === "POST") return json({ checked: await verifyPending(env, 5) });
      const r = path.match(/^\/captures\/(\d+)\/retry$/);
      if (r && method === "POST") return await retryOne(Number(r[1]), env, ctx);
      const cd = path.match(/^\/captures\/(\d+)$/);
      if (cd && method === "DELETE") {
        await env.DB.prepare("DELETE FROM captures WHERE id = ?").bind(Number(cd[1])).run();
        return json({ ok: true });
      }
      const m = path.match(/^\/places\/(\d+)$/);
      if (m && method === "PATCH") return await updatePlace(Number(m[1]), req, env);
      if (m && method === "DELETE") {
        await env.DB.prepare("DELETE FROM places WHERE id = ?").bind(Number(m[1])).run();
        return json({ ok: true });
      }
      return json({ error: "Not found" }, 404);
    } catch (e) {
      return json({ error: e instanceof Error ? e.message : String(e) }, 500);
    }
  },
} satisfies ExportedHandler<Env>;

// Deletes every place in a country, or in one city of it, with its saved plans and city guides.
// Screenshot records are kept, so "Recent screenshots" still shows what was sent.
async function deleteScope(url: URL, env: Env) {
  const country = url.searchParams.get("country") ?? "";
  const city = url.searchParams.get("city") ?? "";
  if (!country) return json({ error: "country is required" }, 400);
  const where = city ? "country = ? AND city = ?" : "country = ?";
  const args = city ? [country, city] : [country];
  const res = await env.DB.batch([
    env.DB.prepare(`DELETE FROM places WHERE ${where}`).bind(...args),
    env.DB.prepare(city ? "DELETE FROM plans WHERE country = ? AND (city = ? OR city = '')" : "DELETE FROM plans WHERE country = ?").bind(...args),
    env.DB.prepare(`DELETE FROM city_guides WHERE ${where}`).bind(...args),
  ]);
  return json({ ok: true, deleted: res[0].meta.changes ?? 0 });
}
