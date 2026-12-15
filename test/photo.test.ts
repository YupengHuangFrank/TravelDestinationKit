import { test } from "node:test";
import assert from "node:assert/strict";
import { findPhoto, plainText } from "../src/photo.ts";

const ok = (data: unknown) => new Response(JSON.stringify(data), { headers: { "content-type": "application/json" } });

function fakeWikipedia(pages: unknown, files: unknown) {
  const calls: URL[] = [];
  const fetcher = (async (input: string) => {
    const url = new URL(input);
    calls.push(url);
    return ok(url.searchParams.get("prop") === "imageinfo" ? files : pages);
  }) as typeof fetch;
  return { fetcher, calls };
}

const info = (title: string, extra: Record<string, unknown> = {}, meta: Record<string, unknown> = {}) => ({
  title: `File:${title}`,
  imageinfo: [{
    thumburl: `https://thumb.example/${title}`, thumbwidth: 1280, thumbheight: 850, width: 4000, height: 2660, mime: "image/jpeg",
    descriptionurl: `https://commons.wikimedia.org/wiki/File:${title}`,
    extmetadata: { Artist: { value: '<a href="x">Jane &amp; Co</a>' }, LicenseShortName: { value: "CC BY-SA 4.0" }, LicenseUrl: { value: "https://cc/by-sa" }, ...meta },
    ...extra,
  }],
});

test("picks the first free landscape photo, following redirects and skipping disambiguation pages", async () => {
  const { fetcher, calls } = fakeWikipedia(
    { query: {
      redirects: [{ from: "Wat Arun Temple", to: "Wat Arun" }],
      pages: [
        { title: "Nassau", pageprops: { disambiguation: "" }, pageimage: "Nassau_flag.jpg" },
        { title: "Wat Arun", pageimage: "Wat_Arun.jpg" },
        { title: "Bangkok", pageimage: "Bangkok_skyline.jpg" },
      ] } },
    { query: { pages: [info("Bangkok skyline.jpg"), info("Wat Arun.jpg", { thumbwidth: 700, thumbheight: 1000 })] } },
  );
  const p = await findPhoto(["Nassau", "Wat Arun Temple", "Bangkok"], fetcher);
  assert.equal(p?.article, "Bangkok"); // Wat Arun's photo is portrait, so the landscape one wins
  assert.equal(p?.artist, "Jane & Co");
  assert.equal(p?.license, "CC BY-SA 4.0");
  assert.match(calls[0].searchParams.get("titles")!, /Wat Arun Temple/);
  assert.equal(calls[1].searchParams.get("titles"), "File:Wat_Arun.jpg|File:Bangkok_skyline.jpg");
});

test("skips non-free, SVG and missing images", async () => {
  const { fetcher } = fakeWikipedia(
    { query: { pages: [{ title: "A", pageimage: "A_map.svg" }, { title: "B", pageimage: "B.jpg" }, { title: "C", missing: true }] } },
    { query: { pages: [info("B.jpg", {}, { NonFree: { value: "true" } })] } },
  );
  assert.equal(await findPhoto(["A", "B", "C"], fetcher), null);
});

test("plainText strips tags and entities", () => {
  assert.equal(plainText('<span class="x"><a href="/u">Li  Wei</a></span>&nbsp;(talk)'), "Li Wei (talk)");
});
