import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createShift, submitDecision, gradeShift, VERDICTS, DRILL_CASES } from "../src/guard.js";

const history = JSON.parse(await readFile(new URL("../data/history.json", import.meta.url), "utf8"));

test("shifts contain 6 cases mixing real mainnet events and clearly marked drills", () => {
  const shift = createShift(history, 42);
  assert.equal(shift.cases.length, 6);
  const real = shift.cases.filter((c) => !c.isDrill);
  const drills = shift.cases.filter((c) => c.isDrill);
  assert.equal(real.length, 3);
  assert.equal(drills.length, 3);
  for (const c of real) {
    assert.ok(c.signature && c.signature.length > 30);
    assert.equal(c.expected, VERDICTS.NORMAL);
  }
  for (const d of drills) {
    assert.equal(d.signature, null);
    assert.match(d.programId, /^DRILL-/);
    assert.match(d.evidence, /Drill, not real/i);
  }
});

test("different seeds produce varied shifts", () => {
  const s1 = createShift(history, 101).cases.map((c) => c.id).join(",");
  const s2 = createShift(history, 99991).cases.map((c) => c.id).join(",");
  assert.notEqual(s1, s2);
});

test("drill cases include an unknown verdict case and never call anyone a thief", () => {
  assert.ok(DRILL_CASES.some((d) => d.expected === VERDICTS.UNKNOWN));
  for (const d of DRILL_CASES) {
    assert.doesNotMatch(d.evidence + " " + d.clueNote, /\bthief\b/i);
  }
});

test("shift scoring, streak, and grading work end-to-end", () => {
  const shift = createShift(history, 7);
  for (const c of shift.cases) {
    const out = submitDecision(shift, c.expected);
    assert.equal(out.correct, true);
  }
  assert.equal(shift.finished, true);
  assert.equal(shift.score, 6);
  assert.equal(shift.bestStreak, 6);
  assert.equal(gradeShift(shift).badge, "S");
});
