import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { POT_CASES, LEAN_LINKS, LEAN_COMMIT, ROUND_SIZE, judgePot, explainPot, dealRound } from "../src/last-pot.js";

// Reference model written straight from StartEpoch (Impl/StartEpoch.lean startPlan, Impl/Market.lean marketRead).
function model(c, rule) {
  const live = c.market === "trading" || c.market === "resolved";
  let over;
  if (c.market == null) over = null;
  else if (!live) over = true;
  else if (c.market === "trading") over = false;
  else {
    const gainsOk = rule === "new" ? c.gains : 0;
    if (rule === "new" && c.gains == null && c.accrued !== 0 && c.accrued != null) over = false;
    else if (rule === "new" && c.gains > 0) over = false;
    else if (c.accrued > 0) over = false;
    else if ((rule === "new" && c.gains == null) || c.accrued == null) over = null;
    else over = (rule === "new" ? c.gains === 0 : true) && c.accrued === 0;
  }
  const total = c.held - c.pending;
  if (total <= 0) return "waits";
  if (!(total >= c.minBatch || over === true)) {
    if (over === null) return "unknown";
    return "waits";
  }
  const dustIfOver = total < c.minBatch || total === 1;
  if (!dustIfOver) return "reserve";
  if (over === null) return "unknown";
  return over ? "no-reserve" : "reserve";
}

test("every slip matches the Lean StartEpoch rule", () => {
  for (const c of POT_CASES) assert.equal(judgePot(c).call, model(c, "new"), c.id);
});

test("#499 changes exactly the slips where unclaimed gains still count", () => {
  const changed = POT_CASES.filter((c) => judgePot(c).changedBy499).map((c) => c.id);
  assert.deepEqual(changed.sort(), ["lp-11", "lp-4", "lp-9"]);
  for (const c of POT_CASES) assert.equal(judgePot(c).oldCall, model(c, "old"), c.id + " old");
  const lp4 = POT_CASES.find((c) => c.id === "lp-4");
  assert.equal(judgePot(lp4).call, "waits");
  assert.match(explainPot(lp4, judgePot(lp4)), /Before #499/);
});

test("a missing reading is Unknown only when it decides the call", () => {
  const by = (id) => judgePot(POT_CASES.find((c) => c.id === id)).call;
  assert.equal(by("lp-11"), "unknown");
  assert.equal(by("lp-14"), "unknown");
  assert.equal(by("lp-12"), "reserve");
  assert.equal(by("lp-13"), "waits");
});

test("edge: pot of exactly 1 and gone or other-payee markets", () => {
  const by = (id) => judgePot(POT_CASES.find((c) => c.id === id)).call;
  assert.equal(by("lp-8"), "no-reserve");
  assert.equal(by("lp-6"), "no-reserve");
  assert.equal(by("lp-10"), "no-reserve");
  assert.equal(by("lp-7"), "reserve");
  assert.equal(judgePot({ held: 3, pending: 3, minBatch: 1, market: "gone", gains: 0, accrued: 0 }).call, "waits");
});

test("rounds have 8 slips, rise in difficulty, and always include a #499 trap and an Unknown", () => {
  for (let seed = 1; seed <= 300; seed++) {
    const r = dealRound(seed);
    assert.equal(r.length, ROUND_SIZE);
    assert.equal(new Set(r.map((c) => c.id)).size, ROUND_SIZE);
    for (let i = 1; i < r.length; i++) assert.ok(r[i].tier >= r[i - 1].tier, "tier order seed " + seed);
    assert.ok(r.some((c) => c.note499), "trap seed " + seed);
    assert.ok(r.some((c) => judgePot(c).call === "unknown"), "unknown seed " + seed);
  }
});

test("Lean links are pinned to be20f92b59 and the page wires the desk in", () => {
  assert.equal(LEAN_COMMIT, "be20f92b59");
  for (const l of Object.values(LEAN_LINKS)) assert.match(l.url, /percolator-lean\/blob\/be20f92b59\/.+#L\d+$/);
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.match(html, /id="last-pot"/);
  assert.match(html, /href="#last-pot"/);
  const app = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
  assert.match(app, /initLastPot\(\)/);
});
