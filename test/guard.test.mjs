import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  createShift,
  getActiveCase,
  inspectStation,
  remainingInspections,
  submitDecision,
  gradeShift,
  solveCaseFromVisibleClues,
  VERDICTS,
  STATIONS,
  TRAINING_NOTICE,
  CHANGE_KINDS,
} from "../src/guard.js";

const history = JSON.parse(await readFile(new URL("../data/history.json", import.meta.url), "utf8"));
const round = JSON.parse(await readFile(new URL("../data/round.json", import.meta.url), "utf8"));

const REAL_SIGNATURES = new Set(history.events.map((e) => e.signature));
const REAL_ADDRESSES = new Set([
  round.vault,
  round.dex,
  ...round.programs.map((p) => p.address),
  ...round.prizes.map((p) => p.address),
  round.keeper.address,
  ...round.markets.map((m) => m.market),
]);

test("training notice matches required wording", () => {
  assert.equal(
    TRAINING_NOTICE,
    "Training shift. Some records were changed on purpose. After each call you see which."
  );
});

test("10,000 simulated shifts: every case is solvable, correct answer matches change, zero real IDs on changed cases, zero duplicates", () => {
  const kindCounts = Object.fromEntries(CHANGE_KINDS.map((k) => [k, 0]));
  const seenShiftFingerprints = new Set();

  for (let seed = 1; seed <= 10000; seed++) {
    const shift = createShift(history, seed * 7919 + 17);
    assert.equal(shift.cases.length, 12);

    const seenSourceIdx = new Set();
    const seenIds = new Set();

    for (const c of shift.cases) {
      // 1. No duplicates within a shift
      assert.equal(seenSourceIdx.has(c.sourceIndex), false, "Duplicate source event in shift seed " + seed);
      assert.equal(seenIds.has(c.id), false, "Duplicate case ID in shift seed " + seed);
      seenSourceIdx.add(c.sourceIndex);
      seenIds.add(c.id);

      // 2. Every case is deterministically solvable from its visible clues within inspection budget
      const solved = solveCaseFromVisibleClues(c);
      assert.equal(solved, c.expected, `Unsolvable or mismatched case ${c.id} (${c.changeKind}): solved=${solved} expected=${c.expected}`);

      // 3. Real vs Changed invariants
      if (c.isChanged) {
        kindCounts[c.changeKind] = (kindCounts[c.changeKind] || 0) + 1;
        assert.equal(c.signature, null, "Changed case leaked signature");
        assert.equal(c.explorerUrl, null, "Changed case leaked explorerUrl");
        const blob = JSON.stringify(c);
        for (const addr of REAL_ADDRESSES) {
          assert.equal(blob.includes(addr), false, "Changed case leaked real address " + addr);
        }
        // Expected verdict matches change kind
        if (c.changeKind === "missing-evidence") {
          assert.equal(c.expected, VERDICTS.UNKNOWN);
        } else {
          assert.equal(c.expected, VERDICTS.SUSPICIOUS);
        }
      } else {
        assert.equal(c.expected, VERDICTS.NORMAL);
        assert.ok(REAL_SIGNATURES.has(c.signature), "Real case must have real mainnet signature");
        assert.ok(c.explorerUrl.startsWith("https://explorer.solana.com/tx/"));
      }
    }

    if (seed <= 20) {
      seenShiftFingerprints.add(shift.cases.map((c) => c.sourceIndex + ":" + (c.changeKind || "real")).join("|"));
    }
  }

  // Every change kind appears ~10,000 times across 10,000 shifts
  for (const k of CHANGE_KINDS) {
    assert.ok(kindCounts[k] >= 9500, `Change kind ${k} under-represented: ${kindCounts[k]}`);
  }
  // 20 consecutive shifts are all distinct
  assert.equal(seenShiftFingerprints.size, 20);
});

test("win path, loss path (trust hits 0), tutorial, and inspection budget work cleanly", () => {
  // Win with tutorial
  const winShift = createShift(history, 12345, { includeTutorial: true });
  const tut = getActiveCase(winShift);
  assert.equal(tut.isTutorial, true);
  assert.equal(submitDecision(winShift, VERDICTS.SUSPICIOUS).correct, true);
  assert.equal(winShift.tutorialDone, true);

  for (let i = 0; i < 12; i++) {
    const c = getActiveCase(winShift);
    inspectStation(winShift, STATIONS.RECEIPT); // free
    inspectStation(winShift, STATIONS.BADGE);
    inspectStation(winShift, STATIONS.SCALE);
    if (c.inspectionBudget === 2) {
      assert.equal(remainingInspections(winShift), 0);
      assert.equal(inspectStation(winShift, STATIONS.CAMERA).ok, false);
    }
    const out = submitDecision(winShift, c.expected);
    assert.equal(out.correct, true);
  }
  assert.equal(winShift.finished, true);
  assert.equal(winShift.won, true);
  assert.equal(gradeShift(winShift).badge, "S");

  // Loss path: 3 wrong calls drop trust to 0
  const loseShift = createShift(history, 54321, { includeTutorial: false });
  for (let i = 0; i < 3; i++) {
    const c = getActiveCase(loseShift);
    const wrong = c.expected === VERDICTS.NORMAL ? VERDICTS.SUSPICIOUS : VERDICTS.NORMAL;
    submitDecision(loseShift, wrong);
  }
  assert.equal(loseShift.finished, true);
  assert.equal(loseShift.won, false);
  assert.equal(loseShift.trust, 0);
  assert.equal(gradeShift(loseShift).badge, "F");
  assert.equal(loseShift.missedClues.length, 3);
});
