// Builds map links for Apple Maps, Google Maps and Baidu Maps.
// Only links are opened; no map data is stored or drawn, so there is no map licensing to handle.

export type MapApp = "apple" | "google" | "baidu";
export type TravelMode = "walk_transit" | "driving" | "cycling";
export type LegMode = "walking" | "transit" | "driving" | "cycling";

export interface Stop {
  name: string;
  query: string; // what the map app should search for, e.g. "鹤鸣茶社 人民公园 成都"
  lat?: number | null;
  lng?: number | null;
  region?: string; // city name for Baidu, e.g. "成都"
}

export interface RouteLink {
  label: string;
  url: string;
}

const GOOGLE_MAX_WAYPOINTS = 9;
const WALK_LIMIT_KM = 1.5;

export function distanceKm(a: Stop, b: Stop): number | null {
  if (a.lat == null || a.lng == null || b.lat == null || b.lng == null) return null;
  const r = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * r * Math.asin(Math.sqrt(h));
}

/** For "walking + transit", walk when every leg is short, otherwise take transit. */
export function legMode(mode: TravelMode, points: Stop[]): LegMode {
  if (mode === "driving") return "driving";
  if (mode === "cycling") return "cycling";
  for (let i = 1; i < points.length; i++) {
    const d = distanceKm(points[i - 1], points[i]);
    if (d == null || d > WALK_LIMIT_KM) return "transit";
  }
  return "walking";
}

const enc = encodeURIComponent;

function appleMode(m: LegMode) {
  return m; // walking, transit, driving, cycling
}
function googleMode(m: LegMode) {
  return m === "cycling" ? "bicycling" : m;
}
function baiduMode(m: LegMode) {
  return m === "cycling" ? "riding" : m;
}

export function appleRoute(points: Stop[], mode: LegMode): string {
  const [first, ...rest] = points;
  const last = rest.pop();
  const params = [`source=${enc(first.query)}`];
  for (const p of rest) params.push(`waypoint=${enc(p.query)}`);
  params.push(`destination=${enc((last ?? first).query)}`);
  params.push(`mode=${appleMode(mode)}`);
  return `https://maps.apple.com/directions?${params.join("&")}`;
}

export function googleRoute(points: Stop[], mode: LegMode): string {
  const [first, ...rest] = points;
  const last = rest.pop() ?? first;
  let url = `https://www.google.com/maps/dir/?api=1&origin=${enc(first.query)}&destination=${enc(last.query)}`;
  if (rest.length) url += `&waypoints=${rest.map((p) => enc(p.query)).join("%7C")}`;
  return `${url}&travelmode=${googleMode(mode)}`;
}

export function baiduRoute(from: Stop, to: Stop, mode: LegMode): string {
  const region = to.region || from.region || "";
  return (
    `https://api.map.baidu.com/direction?origin=${enc(from.query)}&destination=${enc(to.query)}` +
    `&mode=${baiduMode(mode)}&region=${enc(region)}&output=html&src=webapp.travelplacesaver`
  );
}

/** One place, opened as a search in the chosen app. */
export function placeLink(app: MapApp, stop: Stop): string {
  if (app === "google") return `https://www.google.com/maps/search/?api=1&query=${enc(stop.query)}`;
  if (app === "baidu")
    return `https://api.map.baidu.com/place/search?query=${enc(stop.query)}&region=${enc(stop.region || "")}&output=html&src=webapp.travelplacesaver`;
  return `https://maps.apple.com/search?query=${enc(stop.query)}`;
}

/**
 * Links for one day. `points` is the full ordered route, hotel included at both ends if there is one.
 * Apple Maps: one link. Google Maps: split so each link has at most 9 stops in between.
 * Baidu Maps: its web link has no stops in between, so one link per leg.
 */
export function dayLinks(app: MapApp, points: Stop[], mode: TravelMode): RouteLink[] {
  if (points.length === 0) return [];
  const m = legMode(mode, points);
  if (points.length === 1) return [{ label: points[0].name, url: placeLink(app, points[0]) }];

  if (app === "apple") return [{ label: "Route", url: appleRoute(points, m) }];

  if (app === "google") {
    const chunk = GOOGLE_MAX_WAYPOINTS + 2; // origin + waypoints + destination
    if (points.length <= chunk) return [{ label: "Route", url: googleRoute(points, m) }];
    const links: RouteLink[] = [];
    for (let start = 0, part = 1; start < points.length - 1; start += chunk - 1, part++) {
      const slice = points.slice(start, start + chunk);
      links.push({ label: `Part ${part}`, url: googleRoute(slice, legMode(mode, slice)) });
    }
    return links;
  }

  const legs: RouteLink[] = [];
  for (let i = 1; i < points.length; i++) {
    const from = points[i - 1];
    const to = points[i];
    legs.push({ label: `${from.name} → ${to.name}`, url: baiduRoute(from, to, legMode(mode, [from, to])) });
  }
  return legs;
}
