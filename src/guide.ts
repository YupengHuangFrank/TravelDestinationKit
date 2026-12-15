import type { Photo } from "./photo.ts";

// City guide: background, places to go, best time, when to avoid, holidays and tips. Written in Chinese.

export type MonthRating = "great" | "good" | "ok" | "avoid";

/** Bump when the guide's shape or language changes; older guides are rewritten in the background. */
export const GUIDE_VERSION = 3;

export interface Guide {
  v: number;
  intro: string; // background about the city
  highlights: { name: string; why: string }[]; // places worth going to
  summary: string;
  months: MonthRating[]; // 12 entries, January first
  best: { when: string; why: string }[];
  avoid: { when: string; why: string }[];
  events: { when: string; what: string }[];
  tips: string[];
  photo_titles: string[]; // English Wikipedia articles to take the city's photo from, most iconic first
  photo?: Photo | null; // filled in after the AI answers; null if no free photo was found
  photo_tried?: string; // when the photo lookup last ran
}

/** Countries whose place names are written in Chinese characters; elsewhere names stay in the Latin alphabet. */
export const HANZI_COUNTRIES = ["CN", "JP", "KR", "TH", "VN", "MY", "SG"];
export const HANZI_COUNTRY_NAMES = "China (including Hong Kong, Macau and Taiwan), Japan, South Korea, Thailand, Vietnam, Malaysia and Singapore";

export const NAMING_RULE = `Names of countries, cities and places: in ${HANZI_COUNTRY_NAMES}, write them in Chinese characters (Bangkok → 曼谷, Seoul → 首尔, Hanoi → 河内, Kuala Lumpur → 吉隆坡, Shibuya → 涩谷, Wat Arun → 郑王庙). Everywhere else, keep them in the Latin alphabet as locals write them (Bahamas, Nassau, Cable Beach, Paris, Louvre), even inside Chinese sentences.`;

export function guidePrompt(city: string, cityLocal: string, country: string, today: string): string {
  const name = cityLocal && cityLocal !== city ? `${city} (${cityLocal})` : city;
  return `You are a seasoned travel advisor writing for a Chinese-speaking traveller. Write a short city guide for ${name}, ${country}.
Today is ${today}.

Write every sentence in Simplified Chinese.
${NAMING_RULE}

Cover:
- intro: 2 to 3 sentences of background: what the city is known for, its character, and which areas a visitor stays in or spends time in.
- highlights: 5 to 8 places most worth going to (sights, neighbourhoods, food streets, day trips), each with why in one short sentence.
- best: the best periods to visit and why (weather, prices, scenery, seasonal food or flowers).
- avoid: periods to avoid and why: extreme heat or cold, rainy or typhoon season, smog, peak crowds, school holidays, national holidays when trains, hotels and sights are packed or prices spike, and holidays when many shops and restaurants close.
- events: holidays, festivals and events that affect a visit, good or bad. For holidays whose dates move each year (for example Chinese New Year, Golden Week, Ramadan, Easter), give the actual dates for the next 12 months from today.
- tips: 2 to 4 practical timing tips (best time of day or week for busy sights, booking ahead for holidays, what to pack for the season).
- photo_titles: exact titles of 3 English Wikipedia articles whose lead photo best shows this city to a visitor: first its single most iconic landmark or view, then a second famous sight, then the city's own article (use the disambiguated title when needed, e.g. "Nassau, Bahamas"). These titles stay in English.
- months: a rating for each month, January to December: "great", "good", "ok" or "avoid" (keep these four words in English).
Be specific to this city, not just the country: give temperatures in °C and name the busy sights where it matters. Keep each "why" or "what" under 40 Chinese characters. Write "when" in Chinese too, like "3月至5月" or "2027年10月1日至7日".

Return only JSON in this shape, with no explanation:
{"intro": "",
 "highlights": [{"name": "", "why": ""}],
 "summary": "一两句话：最佳出行时间和最需要避开的时间",
 "months": ["good", "good", "great", "great", "good", "ok", "avoid", "avoid", "good", "great", "good", "ok"],
 "best": [{"when": "3月至5月", "why": ""}],
 "avoid": [{"when": "7月至8月", "why": ""}],
 "events": [{"when": "2027年10月1日至7日", "what": ""}],
 "tips": [""],
 "photo_titles": ["", "", ""]}`;
}

const RATINGS = new Set<MonthRating>(["great", "good", "ok", "avoid"]);
const s = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const list = (v: unknown, max = 6): Record<string, unknown>[] =>
  Array.isArray(v) ? v.filter((x) => x && typeof x === "object").slice(0, max) : [];

/** Cleans the AI's answer so the app can trust its shape. */
export function normalizeGuide(raw: unknown): Guide {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const months = Array.isArray(r.months) ? r.months : [];
  const guide: Guide = {
    v: GUIDE_VERSION,
    intro: s(r.intro, 600),
    highlights: list(r.highlights, 10).map((x) => ({ name: s(x.name, 80), why: s(x.why, 250) })).filter((x) => x.name),
    summary: s(r.summary, 400),
    months: Array.from({ length: 12 }, (_, i) => {
      const m = s(months[i], 10).toLowerCase() as MonthRating;
      return RATINGS.has(m) ? m : "ok";
    }),
    best: list(r.best).map((x) => ({ when: s(x.when, 60), why: s(x.why, 250) })).filter((x) => x.when),
    avoid: list(r.avoid).map((x) => ({ when: s(x.when, 60), why: s(x.why, 250) })).filter((x) => x.when),
    events: list(r.events, 8).map((x) => ({ when: s(x.when, 60), what: s(x.what, 250) })).filter((x) => x.when && x.what),
    photo_titles: (Array.isArray(r.photo_titles) ? r.photo_titles : []).map((x) => s(x, 120)).filter(Boolean).slice(0, 4),
    tips: (Array.isArray(r.tips) ? r.tips : []).map((t) => s(t, 250)).filter(Boolean).slice(0, 5),
  };
  if (!guide.summary && !guide.best.length && !guide.avoid.length) throw new Error("The AI returned an empty guide");
  return guide;
}
