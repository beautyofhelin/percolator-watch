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
  simulateArchetype,
  pickDisplayPrecision,
  fmtMoneyAt,
  fmtSignedMoneyAt,
  VERDICTS,
  STATIONS,
  STATION_LIST,
  TRAINING_NOTICE,
  CHANGE_KINDS,
  SYNTHETIC_BADGES,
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

test("training notice states records were changed and real cases show only Solana facts", () => {
  assert.match(TRAINING_NOTICE, /Training:/i);
  assert.match(TRAINING_NOTICE, /Solana facts/i);
});

test("all 308 round movements (and all 317 total) round with exact visual math and no rounding error", () => {
  const roundEvents = history.events.filter((e) => e.phase === "round");
  assert.equal(roundEvents.length, 308);

  for (const ev of history.events) {
    const bef = Number(ev.balanceBeforeMicro);
    const del = Number(ev.deltaMicro);
    const aft = Number(ev.balanceAfterMicro);
    assert.equal(bef + del, aft, `Raw micro math broken on event ${ev.index}`);

    const d = pickDisplayPrecision({ beforeMicro: bef, deltaMicro: del, afterMicro: aft });
    assert.ok(d >= 2 && d <= 6, `Invalid precision ${d}`);

    const bStr = fmtMoneyAt(bef / 1e6, d);
    const dStr = fmtSignedMoneyAt(del / 1e6, d);
    const aStr = fmtMoneyAt(aft / 1e6, d);

    // Parse back the displayed strings to verify visual math adds up to the last displayed digit!
    const parseNum = (s) => Math.round(Number(s.replace(/[$,+]/g, "")) * Math.pow(10, d));
    const bInt = parseNum(bStr);
    const dInt = parseNum(dStr);
    const aInt = parseNum(aStr);

    assert.notEqual(dInt, 0, `Non-zero delta rounded to zero on event ${ev.index}: ${dStr}`);
    assert.equal(bInt + dInt, aInt, `Visual rounding mismatch on event ${ev.index}: ${bStr} ${dStr} != ${aStr}`);
  }
});

test("synthetic badge names are clearly invented training names and not real protocols", () => {
  assert.ok(SYNTHETIC_BADGES.length >= 6);
  for (const b of SYNTHETIC_BADGES) {
    assert.equal(/quickswap|uniswap|jupiter|raydium|orca|drift|kamino|shadow/i.test(b.name), false, `Real-sounding badge: ${b.name}`);
    assert.match(b.tag, /^TRN-\d+$/);
  }
});

test("10,000 simulated shifts: solvable within budget, every station matters, zero real ID leaks, honest Solana facts", () => {
  const kindCounts = Object.fromEntries(CHANGE_KINDS.map((k) => [k, 0]));
  const stationNeeded = Object.fromEntries(STATION_LIST.map((s) => [s, 0]));
  const seenShiftFingerprints = new Set();

  for (let seed = 1; seed <= 10000; seed++) {
    const shift = createShift(history, seed * 7919 + 17);
    assert.equal(shift.cases.length, 12);

    const seenSourceIdx = new Set();
    const seenIds = new Set();

    for (const c of shift.cases) {
      assert.equal(seenSourceIdx.has(c.sourceIndex), false);
      assert.equal(seenIds.has(c.id), false);
      seenSourceIdx.add(c.sourceIndex);
      seenIds.add(c.id);

      // Focus pair fits inside inspection budget
      assert.ok(c.focusStations.length <= c.inspectionBudget, `Focus stations exceed budget on ${c.id}`);
      for (const st of c.focusStations) stationNeeded[st]++;

      // Solvable strictly from focusStations
      const solved = solveCaseFromVisibleClues(c, c.focusStations);
      assert.equal(solved, c.expected, `Unsolvable case ${c.id} (${c.changeKind}): solved=${solved} expected=${c.expected}`);

      if (c.isChanged) {
        kindCounts[c.changeKind] = (kindCounts[c.changeKind] || 0) + 1;
        assert.equal(c.signature, null);
        assert.equal(c.explorerUrl, null);
        assert.equal(c.solanaFacts.length, 0);
        const blob = JSON.stringify(c);
        for (const addr of REAL_ADDRESSES) {
          assert.equal(blob.includes(addr), false, "Changed case leaked real address " + addr);
        }
        if (c.changeKind === "log-gap" || c.changeKind === "badge-unreadable") {
          assert.equal(c.expected, VERDICTS.UNKNOWN);
        } else {
          assert.equal(c.expected, VERDICTS.SUSPICIOUS);
        }
      } else {
        assert.equal(c.expected, VERDICTS.NORMAL);
        assert.ok(REAL_SIGNATURES.has(c.signature));
        assert.ok(c.explorerUrl.startsWith("https://explorer.solana.com/tx/"));
        assert.ok(c.solanaFacts.length >= 4, "Real case must list exact Solana facts");
        // No invented video feed claims on real cases
        assert.equal(/video feed|camera/i.test(c.monitorNote + c.explanation), false);
      }
    }

    if (seed <= 20) {
      seenShiftFingerprints.add(shift.cases.map((c) => c.sourceIndex + ":" + (c.changeKind || "real")).join("|"));
    }
  }

  for (const k of CHANGE_KINDS) {
    assert.ok(kindCounts[k] >= 2500, `Change kind ${k} under-represented: ${kindCounts[k]}`);
  }
  for (const s of STATION_LIST) {
    assert.ok(stationNeeded[s] >= 25000, `Station ${s} under-used: ${stationNeeded[s]}`);
  }
  assert.equal(seenShiftFingerprints.size, 20);
});

test("player archetype balance across simulated shifts: careless loses, average sometimes wins, careful usually wins", () => {
  const careless = simulateArchetype(history, "careless", 2000, 101);
  const average = simulateArchetype(history, "average", 2000, 202);
  const careful = simulateArchetype(history, "careful", 2000, 303);
  const optimal = simulateArchetype(history, "optimal", 2000, 404);

  console.log("SIMULATION_RESULTS", JSON.stringify({ careless, average, careful, optimal }));

  assert.ok(careless.winRate <= 0.25, `Careless won too often: ${careless.winRate}`);
  assert.ok(average.winRate >= 0.30 && average.winRate <= 0.70, `Average win rate out of band: ${average.winRate}`);
  assert.ok(careful.winRate >= 0.75 && careful.winRate <= 0.90, `Careful win rate out of 75-90% target band: ${careful.winRate}`);
  assert.equal(optimal.winRate, 1, "Optimal solver must win 100%");
});

test("win path, loss path, tutorial, inspection budget, and plain wording on grade card", () => {
  const winShift = createShift(history, 12345, { includeTutorial: true });
  const tut = getActiveCase(winShift);
  assert.equal(tut.isTutorial, true);
  assert.equal(submitDecision(winShift, VERDICTS.SUSPICIOUS).correct, true);
  assert.equal(winShift.tutorialDone, true);

  for (let i = 0; i < 12; i++) {
    const c = getActiveCase(winShift);
    for (const st of c.focusStations) {
      assert.equal(inspectStation(winShift, st).ok, true);
    }
    if (c.inspectionBudget === 2) {
      assert.equal(remainingInspections(winShift), 0);
      const third = STATION_LIST.find((s) => !c.focusStations.includes(s));
      assert.equal(inspectStation(winShift, third).ok, false);
    }
    const out = submitDecision(winShift, c.expected);
    assert.equal(out.correct, true);
  }
  assert.equal(winShift.finished, true);
  assert.equal(winShift.won, true);
  const grade = gradeShift(winShift);
  assert.equal(grade.badge, "S");
  assert.equal(/\btx\b|tamper|0 gaps|reconciled/i.test(grade.note), false);

  // Loss path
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
});

test("every case's roomCue matches its exact focusStations with zero misdirected hints", async () => {
  for (let seed = 1; seed <= 40; seed++) {
    const snap = JSON.parse(await readFile(new URL("../data/snapshot.json", import.meta.url), "utf8"));
    const shift = createShift(history, round, snap, { timed: true, seed });
    for (const c of shift.cases) {
      const cue = c.roomCue || "";
      const mentions = {
        receipt: /receipt|paper slip|slip printed|slip landed|clipboard/i.test(cue),
        badge: /badge|card|courier/i.test(cue),
        scale: /tank|scale|latch|lock/i.test(cue),
        monitor: /chain log|wall screen|wall monitor|monitor/i.test(cue),
      };
      for (const st of c.focusStations) {
        assert.equal(mentions[st], true, `seed ${seed} case ${c.caseNum} (${c.focusStations.join("+")}) cue "${cue}" failed to reference ${st}`);
      }
    }
  }
});
