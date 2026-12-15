// Calls Gemini (free tier) and turns its answer into JSON.

export interface AiEnv {
  GEMINI_API_KEY: string;
  GEMINI_MODEL?: string;
  PLAN_MODEL?: string;
  GEMINI_BASE_URL?: string; // only for local tests
}

import { HANZI_COUNTRY_NAMES } from "./guide.ts";

export class AiError extends Error {
  status: number;
  constructor(message: string, status = 0) {
    super(message);
    this.status = status;
  }
}

export async function askGemini(env: AiEnv, prompt: string, model: string): Promise<unknown> {
  if (!env.GEMINI_API_KEY) throw new AiError("GEMINI_API_KEY is not set on the server");
  const base = env.GEMINI_BASE_URL || "https://generativelanguage.googleapis.com";
  const res = await fetch(`${base}/v1beta/models/${model}:generateContent`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.2 },
    }),
  });
  const body = await res.text();
  if (!res.ok) {
    let msg = body.slice(0, 300);
    try {
      msg = JSON.parse(body).error?.message ?? msg;
    } catch {}
    throw new AiError(`Gemini ${res.status}: ${msg}`, res.status);
  }
  const data = JSON.parse(body);
  const text: string = (data.candidates?.[0]?.content?.parts ?? [])
    .filter((p: { thought?: boolean }) => !p.thought)
    .map((p: { text?: string }) => p.text ?? "")
    .join("");
  return parseJson(text);
}

/** Accepts a JSON answer even when wrapped in code fences or a sentence. */
export function parseJson(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end < start) throw new AiError("The AI did not return JSON");
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    throw new AiError("The AI returned broken JSON");
  }
}

export function extractPrompt(screenText: string, existing: string): string {
  return `You read text copied from a phone screenshot of a social media post, a video page or its comments (often 小红书, Bilibili or Douyin, often in Chinese). Find every specific place someone could visit: restaurant, cafe, bar, shop, market, street, viewpoint, park, museum, temple, hotel, activity.

Rules:
- Only include places with a real name. Skip vague mentions like "那家店", "附近的小吃", "the cafe downstairs".
- Keep each name exactly as written in the post.
- Work out the country and city from the post, hashtags (#成都美食), addresses or the places themselves.
- country and city are English names ("China", "Chengdu"). country_code is the ISO 3166 two-letter code.
- country_local and city_local: in ${HANZI_COUNTRY_NAMES}, the Chinese name in Chinese characters ("中国", "成都"; "泰国", "曼谷"; "韩国", "首尔"; "日本", "东京"; "越南", "河内"; "马来西亚", "吉隆坡"; "新加坡", "新加坡"). Everywhere else, the same Latin-alphabet name as country and city ("Bahamas", "Nassau").
- If a country and city match one in the existing list below, use exactly those names.
- If the post doesn't name the city, use the city or town the place is in or next to: you often know it for well-known places, chains' branches, attractions and hotels, or can tell from an address, a region name (e.g. 佛罗里达 → pick the actual town) or your lat/lng guess. Never put a state, province or region in city.
- Only if you really can't tell where the place is, use "Unsorted" for city and your best guess for country, or "Unsorted" for both.
- query is what a map app should search for: name, plus district if mentioned, plus city, in the local language. Example: "鹤鸣茶社 人民公园 成都".
- lat and lng: your best guess with 4 decimals, or null if you have no idea.
- type is one of: food, sight, shop, nightlife, stay, activity.
- note: why people recommended it, at most 15 words, in the post's language.
- source: xiaohongshu, bilibili, douyin, instagram, tiktok, youtube or other, guessed from the screenshot.

Return only JSON in this shape, with no explanation:
{"places": [{"name": "", "query": "", "type": "", "note": "", "lat": 0, "lng": 0,
             "country": "", "country_local": "", "country_code": "", "city": "", "city_local": ""}],
 "source": "other"}
If there are no places, return {"places": [], "source": "other"}.

Existing countries and cities:
${existing || "(none yet)"}

Screenshot text:
${screenText}`;
}

export function planPrompt(opts: {
  scope: string;
  days: number;
  hotel: string;
  mode: string;
  places: string;
}): string {
  return `You are planning a trip to ${opts.scope} for ${opts.days} days.
Hotel or starting point: ${opts.hotel ? `"${opts.hotel}"` : "none"}.
How we get around: ${opts.mode}.

Saved places, one per line, as: index | name | city | type | note | lat,lng
${opts.places}

Make a day-by-day plan:
1. Treat places that are clearly the same place as one; use the first index.
2. Group places that are close together (use the coordinates) into the same day, so each day stays in one or two neighbourhoods. Walking + transit: about 4 to 6 places a day. Driving: up to 8, over a wider area. Cycling: about 5.
3. If the places are in several cities, keep each city's places on consecutive days and order the cities to avoid backtracking. Mention the travel between cities in that day's tip.
4. Order each day to avoid backtracking. If there is a hotel, each day starts and ends there (don't list the hotel as a place).
5. Put food near lunch or dinner time and nightlife in the evening.
6. If there are more places than the days allow, keep the best spread and put the rest in "leftover".
7. If there are fewer places than days, use fewer days.
Write titles and tips in the same language as most of the notes.

Return only JSON in this shape, with no explanation:
{"summary": "one or two sentences about the plan",
 "days": [{"title": "Day 1 · 宽窄巷子 and 人民公园", "city": "Chengdu",
           "items": [{"i": 3, "time": "10:00", "tip": "short tip"}]}],
 "leftover": [7, 9]}`;
}
