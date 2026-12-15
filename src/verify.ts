// Checks that a saved place is real, for free:
// 1. Its name must appear in the screenshot text (catches names the AI made up or stitched together).
// 2. It is looked up on OpenStreetMap (Nominatim). A match also replaces the AI's guessed coordinates.
// OpenStreetMap misses many small shops and restaurants, especially in mainland China, so a place
// that is in the text but not on the map is flagged for checking, never deleted.

export type Verified = "pending" | "found" | "unlisted" | "doubtful" | "kept";

export interface VerifyEnv {
  DB: D1Database;
  NOMINATIM_URL?: string; // only for local tests
}

interface PlaceToCheck {
  id: number;
  name: string;
  query: string;
  lat: number | null;
  lng: number | null;
  city: string;
  city_local: string;
  country: string;
  country_local: string;
  country_code: string;
  text: string | null; // the screenshot text it came from
}

/** Lowercase, no spaces or punctuation, Traditional and Simplified kept as written. */
export function normalize(s: string): string {
  return s.toLowerCase().replace(/[\s\p{P}\p{S}]/gu, "");
}

/** True when the place name (or most of it, for long names) appears in the screenshot text. */
export function nameInText(name: string, text: string): boolean {
  const n = normalize(name);
  const t = normalize(text);
  if (!n || !t) return false;
  if (t.includes(n)) return true;
  // OCR often breaks long names; accept when a 4+ character chunk covering most of the name matches.
  const size = Math.max(4, Math.ceil(n.length * 0.6));
  if (n.length < size) return false;
  for (let i = 0; i + size <= n.length; i++) if (t.includes(n.slice(i, i + size))) return true;
  return false;
}

export function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const r = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * r * Math.asin(Math.sqrt(h));
}

interface OsmHit {
  lat: string;
  lon: string;
  display_name: string;
}

export const UNSORTED = "Unsorted";

// Countries whose city names are saved in Chinese characters too (city_local), see HANZI_COUNTRY_NAMES.
const HANZI_CODES = new Set(["CN", "HK", "MO", "TW", "JP", "KR", "TH", "VN", "MY", "SG"]);

interface OsmAddress {
  city?: string;
  town?: string;
  village?: string;
  municipality?: string;
  hamlet?: string;
  suburb?: string;
  county?: string;
  country?: string;
  country_code?: string;
}

/** The city or town from an OpenStreetMap address, or "" when it only knows a county or region. */
export function cityFromAddress(a: OsmAddress | undefined): string {
  if (!a) return "";
  return (a.city || a.town || a.village || a.municipality || a.hamlet || "").trim();
}

async function reverseOsm(env: VerifyEnv, lat: number, lng: number, lang: string): Promise<OsmAddress | undefined> {
  const base = env.NOMINATIM_URL || "https://nominatim.openstreetmap.org";
  const url = `${base}/reverse?format=jsonv2&zoom=14&addressdetails=1&accept-language=${lang}&lat=${lat}&lon=${lng}`;
  const res = await fetch(url, {
    headers: { "user-agent": "TravelPlaceSaver/1.0 (personal app; https://github.com/YupengHuangFrank/TravelDestinationKit)" },
  });
  await sleep(1100);
  if (!res.ok) throw new Error(`OpenStreetMap ${res.status}`);
  return ((await res.json()) as { address?: OsmAddress }).address;
}

interface Where {
  city: string;
  city_local: string;
  country: string;
  country_local: string;
  country_code: string;
}

/** For a place saved under "Unsorted", works out its city from where OpenStreetMap found it. */
async function placeCity(env: VerifyEnv, p: PlaceToCheck, lat: number, lng: number): Promise<Where | null> {
  const en = await reverseOsm(env, lat, lng, "en");
  const city = cityFromAddress(en);
  if (!city) return null;
  const code = (en?.country_code || p.country_code || "").toUpperCase();
  const country = p.country !== UNSORTED ? p.country : en?.country || "";
  if (!country) return null;
  let cityLocal = city;
  if (HANZI_CODES.has(code)) cityLocal = cityFromAddress(await reverseOsm(env, lat, lng, "zh")) || city;
  // Reuse the exact names of a city that is already saved, so the place joins it.
  const same = await env.DB.prepare(
    `SELECT city, city_local FROM places WHERE country = ? AND (lower(city) = lower(?) OR city_local = ?) AND city != ? LIMIT 1`,
  )
    .bind(country, city, cityLocal, UNSORTED)
    .first<{ city: string; city_local: string }>();
  return {
    city: same?.city ?? city,
    city_local: same?.city_local ?? cityLocal,
    country,
    country_local: p.country !== UNSORTED ? p.country_local : country,
    country_code: code || p.country_code,
  };
}

async function searchOsm(env: VerifyEnv, q: string): Promise<OsmHit[]> {
  const base = env.NOMINATIM_URL || "https://nominatim.openstreetmap.org";
  const url = `${base}/search?format=jsonv2&limit=5&accept-language=zh,en&q=${encodeURIComponent(q)}`;
  const res = await fetch(url, {
    headers: { "user-agent": "TravelPlaceSaver/1.0 (personal app; https://github.com/YupengHuangFrank/TravelDestinationKit)" },
  });
  if (!res.ok) throw new Error(`OpenStreetMap ${res.status}`);
  return (await res.json()) as OsmHit[];
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Picks the first hit inside the city (within 60 km of the AI's guess, when there is one). */
export function pickHit(hits: OsmHit[], guess: { lat: number | null; lng: number | null }): OsmHit | null {
  for (const h of hits) {
    const p = { lat: Number(h.lat), lng: Number(h.lon) };
    if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng)) continue;
    if (guess.lat == null || guess.lng == null) return h;
    if (distanceKm(p, { lat: guess.lat, lng: guess.lng }) <= 60) return h;
  }
  return null;
}

interface CheckResult {
  status: Verified;
  note: string;
  lat?: number;
  lng?: number;
  address?: string;
  where?: Where | null;
}

async function checkOne(env: VerifyEnv, p: PlaceToCheck): Promise<CheckResult> {
  const inText = p.text == null ? true : nameInText(p.name, p.text);
  const city = p.city === UNSORTED ? (p.country === UNSORTED ? "" : p.country) : p.city_local || p.city;
  const queries = [...new Set([`${p.name} ${city}`.trim(), p.query.replaceAll(UNSORTED, "").trim()])];
  for (const q of queries) {
    const hit = pickHit(await searchOsm(env, q), p);
    await sleep(1100); // OpenStreetMap allows one request per second
    if (hit) {
      const lat = Number(hit.lat), lng = Number(hit.lon);
      let where: Where | null = null;
      if (p.city === UNSORTED) {
        try {
          where = await placeCity(env, p, lat, lng);
        } catch (e) {
          console.log(`city lookup for ${p.id} failed: ${e instanceof Error ? e.message : e}`);
        }
      }
      return { status: "found", note: "Found on OpenStreetMap", lat, lng, address: hit.display_name.slice(0, 300), where };
    }
  }
  if (!inText) return { status: "doubtful", note: "Not in the screenshot text and not on the map. The AI may have made it up." };
  return { status: "unlisted", note: "Not on OpenStreetMap, which misses many small places. Check it before you go." };
}

/** Checks up to `limit` places that haven't been checked yet. Safe to run in the background. */
export async function verifyPending(env: VerifyEnv, limit = 8): Promise<number> {
  const { results } = await env.DB.prepare(
    `SELECT p.id, p.name, p.query, p.lat, p.lng, p.city, p.city_local, p.country, p.country_local, p.country_code, c.text
     FROM places p LEFT JOIN captures c ON c.id = p.capture_id
     WHERE p.verified = 'pending' ORDER BY p.id LIMIT ?`,
  )
    .bind(limit)
    .all<PlaceToCheck>();
  let done = 0;
  for (const p of results) {
    let r: CheckResult;
    try {
      r = await checkOne(env, p);
    } catch (e) {
      console.log(`verify ${p.id} failed: ${e instanceof Error ? e.message : e}`);
      // OpenStreetMap is unreachable or busy. The text check still works on its own.
      if (p.text != null && !nameInText(p.name, p.text)) {
        r = { status: "doubtful" as Verified, note: "Not in the screenshot text, so the AI may have made it up. (The map check is unavailable right now.)" };
      } else {
        break; // try the map again later
      }
    }
    await env.DB.prepare(
      `UPDATE places SET verified = ?, verify_note = ?, address = COALESCE(?, address),
         lat = COALESCE(?, lat), lng = COALESCE(?, lng) WHERE id = ? AND verified = 'pending'`,
    )
      .bind(r.status, r.note, r.address ?? null, r.lat ?? null, r.lng ?? null, p.id)
      .run();
    if (r.where) {
      const w = r.where;
      await env.DB.prepare(
        `UPDATE places SET city = ?, city_local = ?, country = ?, country_local = ?, country_code = ? WHERE id = ? AND city = ?`,
      )
        .bind(w.city, w.city_local, w.country, w.country_local, w.country_code, p.id, UNSORTED)
        .run();
      console.log(`moved place ${p.id} from Unsorted to ${w.country}/${w.city}`);
    }
    done++;
  }
  return done;
}
