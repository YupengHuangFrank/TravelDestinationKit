// "When to go" summary for a city: best time, when to avoid, holidays and tips.

export type MonthRating = "great" | "good" | "ok" | "avoid";

export interface Guide {
  summary: string;
  months: MonthRating[]; // 12 entries, January first
  best: { when: string; why: string }[];
  avoid: { when: string; why: string }[];
  events: { when: string; what: string }[];
  tips: string[];
}

export function guidePrompt(city: string, cityLocal: string, country: string, today: string): string {
  const name = cityLocal && cityLocal !== city ? `${city} (${cityLocal})` : city;
  return `You are a seasoned travel advisor. Write a short "when to go" guide for a tourist visiting ${name}, ${country}.
Today is ${today}.

Cover:
- best: the best periods to visit and why (weather, prices, scenery, seasonal food or flowers).
- avoid: periods to avoid and why: extreme heat or cold, rainy or typhoon season, smog, peak crowds, school holidays, national holidays when trains, hotels and sights are packed or prices spike, and holidays when many shops and restaurants close.
- events: holidays, festivals and events that affect a visit, good or bad. For holidays whose dates move each year (for example Chinese New Year, Golden Week, Ramadan, Easter), give the actual dates for the next 12 months from today.
- tips: 2 to 4 practical timing tips (best time of day or week for busy sights, booking ahead for holidays, what to pack for the season).
- months: a rating for each month, January to December: "great", "good", "ok" or "avoid".
Be specific to this city, not just the country: give temperatures in °C and name the busy sights where it matters. Keep each "why" or "what" under 25 words. Write in English.

Return only JSON in this shape, with no explanation:
{"summary": "one or two sentences: the best time to go and the main thing to avoid",
 "months": ["good", "good", "great", "great", "good", "ok", "avoid", "avoid", "good", "great", "good", "ok"],
 "best": [{"when": "Mar to May", "why": ""}],
 "avoid": [{"when": "Jul to Aug", "why": ""}],
 "events": [{"when": "1 to 7 Oct 2027", "what": ""}],
 "tips": [""]}`;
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
    summary: s(r.summary, 400),
    months: Array.from({ length: 12 }, (_, i) => {
      const m = s(months[i], 10).toLowerCase() as MonthRating;
      return RATINGS.has(m) ? m : "ok";
    }),
    best: list(r.best).map((x) => ({ when: s(x.when, 60), why: s(x.why, 250) })).filter((x) => x.when),
    avoid: list(r.avoid).map((x) => ({ when: s(x.when, 60), why: s(x.why, 250) })).filter((x) => x.when),
    events: list(r.events, 8).map((x) => ({ when: s(x.when, 60), what: s(x.what, 250) })).filter((x) => x.when && x.what),
    tips: (Array.isArray(r.tips) ? r.tips : []).map((t) => s(t, 250)).filter(Boolean).slice(0, 5),
  };
  if (!guide.summary && !guide.best.length && !guide.avoid.length) throw new Error("The AI returned an empty guide");
  return guide;
}
