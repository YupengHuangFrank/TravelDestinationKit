// Finds a freely licensed photo for a city: the lead image of a Wikipedia article (usually hosted on
// Wikimedia Commons), with the author and license so the app can credit it. Two small API calls per city.

export interface Photo {
  url: string; // 1280px-wide thumbnail, hot-linkable from Wikimedia
  width: number;
  height: number;
  article: string; // Wikipedia article the photo leads
  file_page: string; // the file's page, with full license details
  artist: string;
  license: string;
  license_url: string;
}

const API = "https://en.wikipedia.org/w/api.php";
// Wikimedia asks API clients to identify themselves.
const HEADERS = { "user-agent": "TravelPlaceSaver/1.0 (self-hosted personal travel app)", "api-user-agent": "TravelPlaceSaver/1.0" };

type Fetch = typeof fetch;

async function query(params: Record<string, string>, fetcher: Fetch): Promise<any> {
  const url = new URL(API);
  for (const [k, v] of Object.entries({ action: "query", format: "json", formatversion: "2", ...params })) url.searchParams.set(k, v);
  const res = await fetcher(url.toString(), { headers: HEADERS, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`Wikipedia ${res.status}`);
  return res.json();
}

/** Strips the HTML Commons puts in author fields ("<a href=...>Jane</a>") down to plain text. */
export function plainText(html: string): string {
  return html
    .replace(/<[^>]*>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

/**
 * Tries each Wikipedia article title in order (most iconic first) and returns the first lead image that
 * is free to reuse, is a photo (not a map, flag or logo) and is big enough. Returns null if none fit.
 */
export async function findPhoto(titles: string[], fetcher: Fetch = fetch): Promise<Photo | null> {
  const wanted = [...new Set(titles.map((t) => t.trim()).filter(Boolean))].slice(0, 5);
  if (!wanted.length) return null;

  const pages = await query(
    { titles: wanted.join("|"), redirects: "1", prop: "pageimages|pageprops", piprop: "name", ppprop: "disambiguation" },
    fetcher,
  );
  // Follow normalisation and redirects so results can be put back in the order we asked.
  const final = new Map<string, string>();
  for (const n of pages.query?.normalized ?? []) final.set(n.from, n.to);
  for (const r of pages.query?.redirects ?? []) final.set(r.from, r.to);
  const resolve = (t: string) => {
    let cur = t;
    for (let i = 0; i < 3 && final.has(cur); i++) cur = final.get(cur)!;
    return cur;
  };
  const byTitle = new Map<string, any>((pages.query?.pages ?? []).map((p: any) => [p.title, p]));
  const files: { file: string; article: string }[] = [];
  for (const t of wanted) {
    const p = byTitle.get(resolve(t));
    if (!p || p.missing || p.pageprops?.disambiguation !== undefined || !p.pageimage) continue;
    if (/\.(svg|gif)$/i.test(p.pageimage)) continue;
    if (!files.some((f) => f.file === p.pageimage)) files.push({ file: p.pageimage, article: p.title });
  }
  if (!files.length) return null;

  const info = await query(
    {
      titles: files.map((f) => `File:${f.file}`).join("|"),
      prop: "imageinfo",
      iiprop: "url|size|mime|extmetadata",
      iiurlwidth: "1280",
      iiextmetadatafilter: "Artist|LicenseShortName|LicenseUrl|NonFree",
    },
    fetcher,
  );
  const infoByName = new Map<string, any>();
  for (const p of info.query?.pages ?? []) infoByName.set(String(p.title).replace(/^File:/, "").replace(/ /g, "_"), p.imageinfo?.[0]);

  const candidates: Photo[] = [];
  for (const f of files) {
    const ii = infoByName.get(f.file.replace(/ /g, "_"));
    if (!ii?.thumburl || ii.mime !== "image/jpeg") continue;
    const meta = ii.extmetadata ?? {};
    const license = plainText(meta.LicenseShortName?.value ?? "");
    if (meta.NonFree?.value || !license || /fair use|non-free/i.test(license)) continue;
    if ((ii.width ?? 0) < 800) continue;
    candidates.push({
      url: ii.thumburl,
      width: ii.thumbwidth ?? ii.width,
      height: ii.thumbheight ?? ii.height,
      article: f.article,
      file_page: ii.descriptionurl ?? "",
      artist: plainText(meta.Artist?.value ?? "") || "Unknown author",
      license,
      license_url: meta.LicenseUrl?.value ?? "",
    });
  }
  // Prefer landscape photos: they fit the banner without awkward cropping.
  return candidates.find((c) => c.width / c.height >= 1.2) ?? candidates[0] ?? null;
}
