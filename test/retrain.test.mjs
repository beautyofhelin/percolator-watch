import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  createShift,
  getActiveCase,
  inspectStation,
  submitDecision,
  buildMistakeReview,
  createRetrainShift,
  solveCaseFromVisibleClues,
  gradeShift,
  buildShiftShareText,
} from "../src/guard.js";

const ROOT = path.resolve(import.meta.dirname, "..");
const history = JSON.parse(fs.readFileSync(path.join(ROOT, "data/history.json"), "utf8"));

function playWithMistakes(seed, wrongAt) {
  const sh = createShift(history, seed);
  let i = 0;
  while (!sh.finished) {
    const c = getActiveCase(sh);
    inspectStation(sh, c.focusStations[0]);
    const wrong = wrongAt.includes(i);
    submitDecision(sh, wrong ? (c.expected === "normal" ? "suspicious" : "normal") : c.expected);
    i++;
  }
  return sh;
}

test("mistake review lists every wrong call with what was opened and what decided it", () => {
  const sh = playWithMistakes(42, [1, 6]);
  const review = buildMistakeReview(sh);
  assert.equal(review.length, 2);
  for (const m of review) {
    assert.ok(m.decisive.length >= 1);
    assert.equal(m.checked.length, 1);
    assert.ok(m.lesson.length > 20);
    assert.notEqual(m.chosen, m.expected);
    if (m.isChanged) assert.equal(m.signature, null, "changed cases never carry a real signature");
  }
});

test("perfect shift has nothing to retrain", () => {
  const sh = playWithMistakes(7, []);
  assert.equal(buildMistakeReview(sh).length, 0);
  assert.equal(createRetrainShift(history, sh, 1), null);
});

test("retrain drills the same fault kinds on fresh real movements, fair and hint-free", () => {
  for (let seed = 1; seed < 200; seed++) {
    const sh = playWithMistakes(seed, [seed % 12, (seed + 5) % 12]);
    const review = buildMistakeReview(sh);
    const drill = createRetrainShift(history, sh, seed * 13, { level: seed % 4 });
    assert.ok(drill.cases.length >= 4 && drill.cases.length <= 8);
    assert.ok(drill.cases.some((c) => !c.isChanged), "real decoys present");
    assert.ok(drill.cases.some((c) => c.isChanged), "changed cases present");
    for (const m of review) {
      if (m.isChanged) assert.ok(drill.cases.some((c) => c.changeKind === m.changeKind));
    }
    const prevIndices = new Set(sh.results.map((r) => r.caseObj.sourceIndex));
    for (const c of drill.cases) {
      assert.equal(solveCaseFromVisibleClues(c), c.expected);
      assert.ok(c.focusStations.length <= c.inspectionBudget);
      assert.doesNotMatch(c.roomCue, /Hint:/);
      assert.ok(!prevIndices.has(c.sourceIndex), "drill uses a movement not judged in the previous shift");
      if (!c.isChanged) assert.equal(c.monitorSeqLabel, "Movement #" + c.sourceIndex + " of " + history.events.length);
      else if (c.monitorAvailable) assert.equal(c.monitorSeqLabel, "Training drill #" + c.caseNum + " of " + drill.cases.length);
    }
  }
});

test("retrain grading and share text", () => {
  const sh = playWithMistakes(99, [2]);
  const drill = createRetrainShift(history, sh, 5);
  while (!drill.finished) {
    const c = getActiveCase(drill);
    submitDecision(drill, c.expected);
  }
  const g = gradeShift(drill);
  assert.equal(g.rank, "Retrain Cleared");
  assert.match(buildShiftShareText(drill, g), /retrained/);
});

test("timeouts are reviewed and untimed drills stay untimed", () => {
  const sh = createShift(history, 12);
  const c = getActiveCase(sh);
  submitDecision(sh, "timeout", { timedOut: true });
  while (!sh.finished) submitDecision(sh, getActiveCase(sh).expected);
  const review = buildMistakeReview(sh);
  assert.equal(review.length, 1);
  assert.equal(review[0].timedOut, true);
  assert.deepEqual(review[0].checked, []);
  assert.equal(review[0].missed.length, c.focusStations.length);
  const drill = createRetrainShift(history, sh, 3, { timedMode: false, level: 3 });
  assert.equal(drill.timedMode, false);
  assert.ok(drill.cases.every((x) => x.blackout && x.timeLimitSec === 21));
  assert.equal(createRetrainShift(null, sh, 3), null);
  assert.equal(createRetrainShift({ events: [] }, sh, 3), null);
});

test("every fault kind remains solvable in mixed drills", () => {
  const sh = playWithMistakes(21, [0]);
  const template = sh.results[0];
  const kinds = ["receipt-math", "scale-mismatch", "role-mismatch", "unlisted-badge", "vault-frozen", "seal-broken", "order-break", "log-gap", "badge-unreadable", null];
  for (const kind of kinds) {
    const sample = { ...sh, results: [{ ...template, correct: false, caseObj: { ...template.caseObj, isChanged: Boolean(kind), changeKind: kind } }] };
    const drill = createRetrainShift(history, sample, 8);
    assert.ok(drill.cases.some((c) => c.isChanged));
    assert.ok(drill.cases.some((c) => !c.isChanged));
    if (kind) assert.ok(drill.cases.some((c) => c.isChanged && c.changeKind === kind), JSON.stringify({ sample: buildMistakeReview(sample).map((m) => [m.isChanged, m.changeKind]), kind, generated: drill.cases.map((c) => c.changeKind) }));
    for (const c of drill.cases) {
      assert.equal(solveCaseFromVisibleClues(c), c.expected);
      if (c.isChanged) assert.equal(c.signature, null);
    }
  }
});

test("a drill lost after three wrong calls can be retried", () => {
  const sh = playWithMistakes(31, [0, 1, 2]);
  const drill = createRetrainShift(history, sh, 4, { level: 1 });
  while (!drill.finished) {
    const c = getActiveCase(drill);
    submitDecision(drill, c.expected === "normal" ? "suspicious" : "normal");
  }
  assert.equal(drill.won, false);
  assert.equal(gradeShift(drill).rank, "Retrain Failed");
  assert.equal(buildMistakeReview(drill).length, 3);
  assert.ok(createRetrainShift(history, drill, 9, { level: 1 }));
});
