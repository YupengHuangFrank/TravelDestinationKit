import { test } from "node:test";
import assert from "node:assert/strict";
import { nameInText, pickHit, normalize, cityFromAddress } from "../src/verify.ts";

test("name found in OCR text despite spaces and punctuation", () => {
  assert.ok(nameInText("鹤鸣茶社", "下午去 鹤 鸣 茶社 喝茶！"));
  assert.ok(nameInText("Fushimi Inari Taisha", "go to fushimi-inari taisha early"));
  assert.equal(normalize("陈麻婆·豆腐 (青华路)"), "陈麻婆豆腐青华路");
});

test("long names broken by OCR still match on most of the name", () => {
  assert.ok(nameInText("成都远洋太古里购物中心", "晚上去 成都远洋太古里 购物"));
});

test("invented names are not in the text", () => {
  assert.equal(nameInText("锦里古街", "成都必去！鹤鸣茶社喝茶 然后宽窄巷子"), false);
  assert.equal(nameInText("", "abc"), false);
});

test("map hit must be near the AI's guess", () => {
  const hits = [
    { lat: "39.9", lon: "116.4", display_name: "Beijing branch" },
    { lat: "30.66", lon: "104.06", display_name: "Chengdu" },
  ];
  assert.equal(pickHit(hits, { lat: 30.65, lng: 104.05 })?.display_name, "Chengdu");
  assert.equal(pickHit(hits, { lat: null, lng: null })?.display_name, "Beijing branch");
  assert.equal(pickHit([hits[0]], { lat: 30.65, lng: 104.05 }), null);
});

test("city comes from the OpenStreetMap address, never a county or state", () => {
  assert.equal(cityFromAddress({ city: "Miami", county: "Miami-Dade County" }), "Miami");
  assert.equal(cityFromAddress({ town: "Crystal River", county: "Citrus County" }), "Crystal River");
  assert.equal(cityFromAddress({ county: "Citrus County", country: "United States" }), "");
  assert.equal(cityFromAddress(undefined), "");
});
