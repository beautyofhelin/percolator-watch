import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  createShift,
  createDailyShift,
  getActiveCase,
  inspectStation,
  remainingInspections,
  submitDecision,
  gradeShift,
  getPercolatorProofNote,
  buildShiftShareText,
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
import { computeVaultBacking } from "../src/status.js";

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
    assert.ok(kindCounts[k] >= 1800, `Change kind ${k} under-represented: ${kindCounts[k]}`);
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

test("Daily Shift is deterministic per UTC date, differs across dates, and prioritizes interesting real movements", async () => {
  const history = JSON.parse(await readFile(new URL("../data/history.json", import.meta.url), "utf8"));
  const { createDailyShift, getUtcDateKey, fmtEquation } = await import("../src/guard.js");
  assert.match(getUtcDateKey(new Date("2026-12-31T05:00:00Z")), /^2026-12-31$/);

  const a = createDailyShift(history, "2026-12-31");
  const b = createDailyShift(history, "2026-12-31");
  const c = createDailyShift(history, "2027-01-01");
  assert.equal(a.mode, "daily");
  assert.equal(a.dailyDate, "2026-12-31");
  assert.deepEqual(a.cases.map((x) => x.id), b.cases.map((x) => x.id));
  assert.notDeepEqual(a.cases.map((x) => x.id), c.cases.map((x) => x.id));

  // Opening real cases should not be tiny sub-$1 dust when larger real movements exist
  const openingReal = a.cases.slice(0, 6).filter((x) => !x.isChanged);
  assert.ok(openingReal.length >= 2);
  for (const rc of openingReal) {
    assert.ok(Math.abs(rc.deltaUsd) >= 5, `Expected interesting opening real move >= $5, got ${rc.deltaText}`);
    assert.ok(!rc.explanation.includes(" -$"), `Sentence should not have awkward ' -$' format: ${rc.explanation}`);
  }
  assert.equal(fmtEquation("$8,959.92", -0.01, 2, "$8,959.91"), "$8,959.92 minus $0.01 equals $8,959.91");
  assert.equal(fmtEquation("$8,959.92", 1000, 2, "$9,959.92"), "$8,959.92 plus $1,000.00 equals $9,959.92");
});

test("Overtime mode runs endlessly until trust hits zero and generates harder cases", async () => {
  const history = JSON.parse(await readFile(new URL("../data/history.json", import.meta.url), "utf8"));
  const { createOvertimeShift, ensureOvertimeCase, getActiveCase, inspectStation, solveCaseFromVisibleClues, submitDecision, gradeShift } = await import("../src/guard.js");
  const ot = createOvertimeShift(history, 20261231);
  assert.equal(ot.mode, "overtime");
  assert.equal(ot.overtime, true);

  for (let i = 0; i < 15; i++) {
    const c = ensureOvertimeCase(ot, history);
    assert.ok(c.blackout, "Overtime cases use blackout mode");
    for (const st of c.focusStations) inspectStation(ot, st);
    const out = submitDecision(ot, solveCaseFromVisibleClues(c, ot.inspected), { history });
    assert.equal(out.correct, true);
  }
  assert.equal(ot.finished, false);
  assert.equal(ot.score, 15);

  // Now fail 3 times to drop trust from 100 to 0
  for (let i = 0; i < 3; i++) {
    const c = ensureOvertimeCase(ot, history);
    const wrong = c.expected === "normal" ? "suspicious" : "normal";
    submitDecision(ot, wrong, { history });
  }
  assert.equal(ot.finished, true);
  assert.equal(ot.trust, 0);
  const g = gradeShift(ot);
  assert.equal(g.badge, "S");
  assert.match(g.rank, /Overtime/i);
});

test("Single-clue, rushed, fixed-answer, and fixed-pair strategies cannot win reliably on fresh seeds", async () => {
  const history = JSON.parse(await readFile(new URL("../data/history.json", import.meta.url), "utf8"));
  const { simulateArchetype } = await import("../src/guard.js");
  const rushed = simulateArchetype(history, "rushed", 400, 7701);
  const single = simulateArchetype(history, "single-clue", 400, 7702);
  const fixedN = simulateArchetype(history, "fixed-normal", 400, 7703);
  const fixedS = simulateArchetype(history, "fixed-suspicious", 400, 7704);
  const fixedU = simulateArchetype(history, "fixed-unknown", 400, 7705);
  const pairRB = simulateArchetype(history, "fixed-pair:receipt+badge", 400, 7706);
  const pairRS = simulateArchetype(history, "fixed-pair:receipt+scale", 400, 7707);

  assert.ok(rushed.winRate < 0.15, `rushed winRate too high: ${rushed.winRate}`);
  assert.equal(single.winRate, 0, `single-clue winRate should be 0, got ${single.winRate}`);
  assert.equal(fixedN.winRate, 0);
  assert.equal(fixedS.winRate, 0);
  assert.equal(fixedU.winRate, 0);
  assert.ok(pairRB.winRate < 0.20, `fixed-pair:receipt+badge too high: ${pairRB.winRate}`);
  assert.ok(pairRS.winRate < 0.20, `fixed-pair:receipt+scale too high: ${pairRS.winRate}`);
});

test("direct station hints appear only on Cases 1-2 and changed fault kinds never repeat back-to-back", () => {
  for (let s = 1; s <= 120; s++) {
    const sh = createShift(history, 5000 + s, { includeTutorial: false });
    let prevChangedKind = null;
    for (const c of sh.cases) {
      if (c.caseNum <= 2) {
        assert.ok(c.roomCue.startsWith("Hint:"), `Case ${c.caseNum} should have a direct hint, got: ${c.roomCue}`);
      } else {
        assert.ok(!c.roomCue.startsWith("Hint:"), `Case ${c.caseNum} must use sensory room cues, not a direct Hint: ${c.roomCue}`);
      }
      if (c.isChanged) {
        assert.notEqual(c.changeKind, prevChangedKind, `Back-to-back repeated fault kind ${c.changeKind} on seed ${5000 + s}`);
        prevChangedKind = c.changeKind;
      }
    }
  }
});

test("shift money values default to 2 decimals unless extra digits are needed and explained", () => {
  let twoDecCases = 0;
  let totalCases = 0;
  for (let s = 1; s <= 60; s++) {
    const sh = createShift(history, 8000 + s, { includeTutorial: false });
    for (const c of sh.cases) {
      totalCases++;
      if (c.precision === 2) {
        twoDecCases++;
      } else {
        assert.match(c.explanation, /sub-cent digits/i, `Case with precision ${c.precision} must explain why extra digits are shown`);
      }
    }
  }
  assert.ok(twoDecCases / totalCases >= 0.95, `Expected >=95% of cases to use 2 decimals, got ${twoDecCases}/${totalCases}`);
});

test("percolator proof notes link to pinned commit 54c7ebe for deposits, withdrawals, and frozen accounts", () => {
  const dep = getPercolatorProofNote({ movementKind: "deposit", direction: "in" });
  assert.match(dep.links[0].url, /54c7ebe\/Percolator\/Core\/Audit\/PayIn\.lean#L110$/);
  const wd = getPercolatorProofNote({ movementKind: "withdraw", direction: "out" });
  assert.match(wd.links[0].url, /54c7ebe\/Percolator\/Core\/Audit\/Never\.lean#L94$/);
  assert.match(wd.links[1].url, /54c7ebe\/Percolator\/Core\/Audit\/WithdrawCollateral\.lean#L123$/);
  const frz = getPercolatorProofNote({ changeKind: "vault-frozen", movementKind: "deposit" });
  assert.match(frz.links[0].url, /54c7ebe\/AUDIT\.md#5-what-is-not-covered$/);
});

test("getPercolatorProofNote matches the decisive clue for every anomaly and real case", () => {
  const seal = getPercolatorProofNote({ changeKind: "seal-broken", movementKind: "pool-deposit" });
  assert.ok(seal.links.some((l) => l.label === "Never.RulesNeverChange" && l.url.includes("54c7ebe/Percolator/Core/Audit/Never.lean")));
  assert.ok(seal.links.some((l) => l.url.includes("54c7ebe/AUDIT.md#4-what-is-assumed-about-solana")));

  const frozen = getPercolatorProofNote({ changeKind: "vault-frozen", movementKind: "deposit" });
  assert.ok(frozen.links.some((l) => l.url.includes("54c7ebe/AUDIT.md#5-what-is-not-covered")));

  for (const ck of ["receipt-math", "scale-mismatch", "order-break"]) {
    const note = getPercolatorProofNote({ changeKind: ck, movementKind: "deposit" });
    assert.ok(note.links.some((l) => l.label === "Never.RecordsFollowTheVault"), ck);
    assert.ok(note.links.some((l) => l.label === "Headline.StaysSane"), ck);
  }

  for (const ck of ["unlisted-badge", "role-mismatch"]) {
    const note = getPercolatorProofNote({ changeKind: ck, movementKind: "withdraw" });
    assert.ok(note.links.some((l) => l.label === "Never.VaultFallsOnlyForSigners"), ck);
  }

  const poolOut = getPercolatorProofNote({ changeKind: null, movementKind: "pool-withdraw" });
  assert.ok(poolOut.links.some((l) => l.url.includes("54c7ebe/Percolator/Core/Audit/Never.lean#L37")));
  assert.ok(poolOut.links.some((l) => l.url.includes("54c7ebe/Percolator/Core/Audit/PotPayout.lean#L116")));

  const traderOut = getPercolatorProofNote({ changeKind: null, movementKind: "withdraw" });
  assert.ok(traderOut.links.some((l) => l.label === "WithdrawCollateral.LeavesTheInitialMargin"));
});

test("Daily Shift is deterministic per UTC day and changes the next day", () => {
  const a = createDailyShift(history, "2026-12-31");
  const b = createDailyShift(history, "2026-12-31");
  const c = createDailyShift(history, "2027-01-01");
  assert.equal(a.cases.length, 12);
  assert.deepEqual(
    a.cases.map((x) => [x.signature, x.expected, x.changeKind, x.amount]),
    b.cases.map((x) => [x.signature, x.expected, x.changeKind, x.amount]),
  );
  assert.notDeepEqual(
    a.cases.map((x) => [x.signature, x.expected, x.changeKind]),
    c.cases.map((x) => [x.signature, x.expected, x.changeKind]),
  );
});

test("buildShiftShareText formats Daily Shift with date, standard Night Shift, and Overtime cleanly", () => {
  const daily = createDailyShift(history, "2026-12-31");
  daily.results = daily.cases.map(() => ({ correct: true }));
  daily.score = 12;
  daily.trust = 100;
  daily.finished = true;
  daily.won = true;
  const dailyText = buildShiftShareText(daily, gradeShift(daily));
  assert.ok(dailyText.includes("I caught 12/12 vault deliveries"));
  assert.ok(dailyText.includes("Daily Shift · 2026-12-31 UTC"));
  assert.ok(dailyText.includes("Can you beat me? No wallet needed → https://beautyofhelin.github.io/percolator-watch/?daily=1"));
  assert.ok(!dailyText.includes("undefined"));

  const std = createShift(history, 42, { includeTutorial: false });
  std.results = std.cases.map((_, i) => ({ correct: i < 10 }));
  std.score = 10;
  std.trust = 32;
  std.finished = true;
  std.won = true;
  const stdText = buildShiftShareText(std, gradeShift(std));
  assert.ok(stdText.includes("I caught 10/12 vault deliveries"));
  assert.ok(stdText.includes("?daily=1"));
  assert.ok(!stdText.includes("Daily Shift"));
  assert.ok(!stdText.includes("undefined"));
});

test("computeVaultBacking verifies vault >= tracked obligations without double-counting and handles bad input", async () => {
  const snap = JSON.parse(await readFile(new URL("../data/snapshot.json", import.meta.url), "utf8"));
  const bk = computeVaultBacking(snap);
  assert.ok(bk);
  assert.equal(bk.portfolioCount, 5);
  assert.equal(bk.marketCount, 2);
  assert.equal(bk.covered, true);
  assert.ok(bk.headroomMicro > 0n);
  assert.equal(computeVaultBacking(null), null);
  assert.equal(computeVaultBacking({ vault: { amount: "bad" }, accounts: [], markets: [] }), null);
});
