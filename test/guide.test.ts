import { test } from "node:test";
import assert from "node:assert/strict";
import { guidePrompt, normalizeGuide } from "../src/guide.ts";

test("guide prompt names the city in both languages and today's date", () => {
  const p = guidePrompt("Chengdu", "成都", "China", "2026-12-15");
  assert.match(p, /Chengdu \(成都\), China/);
  assert.match(p, /Today is 2026-12-15/);
  assert.match(p, /Simplified Chinese/);
  assert.match(p, /Bahamas, Nassau/);
});

test("normalizeGuide fixes months and drops junk", () => {
  const g = normalizeGuide({
    intro: "成都是四川省会。",
    highlights: [{ name: "宽窄巷子", why: "老街" }, { why: "no name" }],
    summary: " Go in spring. ",
    months: ["great", "AVOID", "bad", 3],
    best: [{ when: "Mar to May", why: "mild, 15-25°C" }, { why: "no when" }, "x"],
    avoid: [{ when: "Golden Week", why: "packed" }],
    events: [{ when: "17 Feb 2027", what: "Chinese New Year" }, { when: "x" }],
    tips: ["Go early", "", 5],
  });
  assert.equal(g.summary, "Go in spring.");
  assert.equal(g.v, 3);
  assert.equal(g.intro, "成都是四川省会。");
  assert.deepEqual(g.highlights, [{ name: "宽窄巷子", why: "老街" }]);
  assert.equal(g.months.length, 12);
  assert.deepEqual(g.months.slice(0, 4), ["great", "avoid", "ok", "ok"]);
  assert.equal(g.best.length, 1);
  assert.equal(g.events.length, 1);
  assert.deepEqual(g.tips, ["Go early"]);
});

test("normalizeGuide rejects an empty answer", () => {
  assert.throws(() => normalizeGuide({ months: [] }));
});
