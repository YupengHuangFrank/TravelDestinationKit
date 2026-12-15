import { test } from "node:test";
import assert from "node:assert/strict";
import { dayLinks, legMode, appleRoute } from "../src/links.ts";
import { parseJson } from "../src/ai.ts";

const a = { name: "宽窄巷子", query: "宽窄巷子 成都", lat: 30.6696, lng: 104.0532, region: "成都" };
const b = { name: "人民公园", query: "人民公园 成都", lat: 30.6577, lng: 104.0587, region: "成都" };
const c = { name: "太古里", query: "太古里 成都", lat: 30.6532, lng: 104.0829, region: "成都" };

test("walk when legs are short, transit otherwise", () => {
  assert.equal(legMode("walk_transit", [a, b]), "walking");
  assert.equal(legMode("walk_transit", [a, b, c]), "transit");
  assert.equal(legMode("driving", [a, b]), "driving");
});

test("apple: one link with repeated waypoints, encoded", () => {
  const url = appleRoute([a, b, c], "walking");
  assert.equal(
    url,
    "https://maps.apple.com/directions?source=%E5%AE%BD%E7%AA%84%E5%B7%B7%E5%AD%90%20%E6%88%90%E9%83%BD&waypoint=%E4%BA%BA%E6%B0%91%E5%85%AC%E5%9B%AD%20%E6%88%90%E9%83%BD&destination=%E5%A4%AA%E5%8F%A4%E9%87%8C%20%E6%88%90%E9%83%BD&mode=walking",
  );
});

test("google: splits after 9 waypoints and chains the parts", () => {
  const many = Array.from({ length: 15 }, (_, i) => ({ name: `P${i}`, query: `P${i}` }));
  const links = dayLinks("google", many, "driving");
  assert.equal(links.length, 2);
  assert.match(links[0].url, /origin=P0&destination=P10&waypoints=P1%7CP2/);
  assert.match(links[1].url, /origin=P10&destination=P14/);
  assert.match(links[0].url, /travelmode=driving/);
});

test("baidu: one link per leg with region and riding for cycling", () => {
  const links = dayLinks("baidu", [a, b, c], "cycling");
  assert.equal(links.length, 2);
  assert.equal(links[0].label, "宽窄巷子 → 人民公园");
  assert.match(links[0].url, /^https:\/\/api\.map\.baidu\.com\/direction\?origin=/);
  assert.match(links[0].url, /mode=riding&region=%E6%88%90%E9%83%BD/);
});

test("parseJson tolerates code fences", () => {
  assert.deepEqual(parseJson('```json\n{"x": 1}\n```'), { x: 1 });
  assert.throws(() => parseJson("sorry"));
});
