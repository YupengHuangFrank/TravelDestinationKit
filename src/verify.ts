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

async function checkOne(env: VerifyEnv, p: PlaceToCheck): Promise<{ status: Verified; note: string; lat?: number; lng?: number; address?: string }> {
  const inText = p.text == null ? true : nameInText(p.name, p.text);
  const city = p.city_local || p.city;
  const queries = [...new Set([`${p.name} ${city}`, p.query])];
  for (const q of queries) {
    const hit = pickHit(await searchOsm(env, q), p);
    await sleep(1100); // OpenStreetMap allows one request per second
    if (hit) {
      return { status: "found", note: "Found on OpenStreetMap", lat: Number(hit.lat), lng: Number(hit.lon), address: hit.display_name.slice(0, 300) };
    }
  }
  if (!inText) return { status: "doubtful", note: "Not in the screenshot text and not on the map. The AI may have made it up." };
  return { status: "unlisted", note: "Not on OpenStreetMap, which misses many small places. Check it before you go." };
}

/** Checks up to `limit` places that haven't been checked yet. Safe to run in the background. */
export async function verifyPending(env: VerifyEnv, limit = 8): Promise<number> {
  const { results } = await env.DB.prepare(
    `SELECT p.id, p.name, p.query, p.lat, p.lng, p.city, p.city_local, p.country, c.text
     FROM places p LEFT JOIN captures c ON c.id = p.capture_id
     WHERE p.verified = 'pending' ORDER BY p.id LIMIT ?`,
  )
    .bind(limit)
    .all<PlaceToCheck>();
  let done = 0;
  for (const p of results) {
    let r;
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
    done++;
  }
  return done;
}
