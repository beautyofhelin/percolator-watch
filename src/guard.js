// Procedural Night Guard shift engine for Percolator Watch (Round 2).
// Draws real movements across all 308 Round 17 transactions and procedurally
// generates fair, independent, plain-English training changes.
// Changed cases NEVER expose real signatures, real addresses, or explorer links.

export const VERDICTS = {
  NORMAL: "normal",
  SUSPICIOUS: "suspicious",
  UNKNOWN: "unknown",
};

export const STATIONS = {
  RECEIPT: "receipt",
  BADGE: "badge",
  SCALE: "scale",
  CAMERA: "camera",
};

export const TRAINING_NOTICE =
  "Training shift. Some records were changed on purpose. After each call you see which.";

export const APPROVED_BADGES = [
  { id: "core", name: "Core", role: "Main vault & trader accounts", tag: "BADGE-01" },
  { id: "insurance", name: "Insurance pools", role: "Safety & buffer reserves", tag: "BADGE-02" },
  { id: "reward", name: "Reward auctions", role: "Fee auction desk", tag: "BADGE-03" },
  { id: "oracle", name: "Oracle adapter", role: "Price feed bridge", tag: "BADGE-04" },
  { id: "propamm", name: "PropAMM", role: "Market maker desk", tag: "BADGE-05" },
];

const APPROVED_NAMES = new Set(APPROVED_BADGES.map((b) => b.name));

const SYNTHETIC_BADGES = [
  { name: "Shadow Router", tag: "TRN-901", role: "Not on the approved 5-badge list" },
  { name: "QuickSwap Relay", tag: "TRN-904", role: "Not on the approved 5-badge list" },
  { name: "Bridge Proxy", tag: "TRN-908", role: "Not on the approved 5-badge list" },
  { name: "Night Courier", tag: "TRN-912", role: "Not on the approved 5-badge list" },
  { name: "Side Vault Desk", tag: "TRN-917", role: "Not on the approved 5-badge list" },
  { name: "External Sweeper", tag: "TRN-923", role: "Not on the approved 5-badge list" },
];

export const CHANGE_KINDS = [
  "math-mismatch",
  "scale-discrepancy",
  "unlisted-badge",
  "seal-broken",
  "vault-frozen",
  "missing-evidence",
];

// Deterministic PRNG (Mulberry32)
function makeRng(seed) {
  let a = (seed >>> 0) || 1;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick(arr, rng) {
  return arr[Math.floor(rng() * arr.length)];
}

function shuffle(arr, rng) {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function fmtMoney(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return "$0.00";
  return "$" + Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function fmtSignedMoney(val) {
  const n = Number(val);
  if (!Number.isFinite(n) || Math.abs(n) < 0.0000005) return "$0.00";
  const decimals = Math.abs(n) < 1 ? 4 : 2;
  const body = Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  return (n > 0 ? "+$" : "-$") + body;
}

function plainMovementTitle(ev) {
  const amt = Math.abs(Number(ev.deltaUsd));
  if (ev.kind === "pool-deposit") return amt >= 500 ? "Big safety-pool deposit" : "Safety-pool deposit";
  if (ev.kind === "pool-withdraw") return "Safety-pool payout";
  if (ev.kind === "reward-auction") return "Fee auction payout";
  if (ev.direction === "in") return amt >= 50 ? "Large trader deposit" : "Trader deposit";
  return amt >= 50 ? "Large trader withdrawal" : "Trader withdrawal";
}

function hourConfig(caseNum) {
  // 12 cases: Hour 1 (1-4), Hour 2 (5-8), Hour 3 (9-12)
  if (caseNum <= 4) {
    return { hour: 1, hourLabel: "01:00 AM · Hour 1", timeLimitSec: 36, inspectionBudget: 3, overlapping: false };
  }
  if (caseNum <= 8) {
    return { hour: 2, hourLabel: "02:00 AM · Hour 2", timeLimitSec: 27, inspectionBudget: 3, overlapping: caseNum >= 6 };
  }
  return { hour: 3, hourLabel: "03:00 AM · Hour 3", timeLimitSec: 21, inspectionBudget: 2, overlapping: true };
}

function shortTime(utcStr) {
  if (!utcStr) return "01:15 UTC";
  const m = utcStr.match(/(d{4})-(d{2})-(d{2})T(d{2}:d{2}:d{2})/);
  if (!m) return utcStr;
  return `Dec ${Number(m[3])}, ${m[4]} UTC`;
}

/**
 * Interactive Case 0 tutorial: teaches the player to inspect a station and make a call.
 */
export function createTutorialCase() {
  return {
    id: "tutorial-0",
    caseNum: 0,
    isTutorial: true,
    hour: 0,
    hourLabel: "Practice · How to play",
    timeLimitSec: 0,
    inspectionBudget: 3,
    overlapping: false,
    isChanged: true,
    changeKind: "unlisted-badge",
    expected: VERDICTS.SUSPICIOUS,
    headline: "Practice delivery at the vault door",
    timeLabel: "Practice · 12:00 AM",
    direction: "out",
    beforeUsd: 8959.98,
    deltaUsd: -120.00,
    afterUsd: 8839.98,
    receiptAddsUp: true,
    badgeName: "Shadow Router",
    badgeApproved: false,
    badgeCode: "TRN-PRACTICE",
    scaleUsd: 8839.98,
    scaleMatches: true,
    vaultFrozen: false,
    sealIntact: true,
    cameraClear: true,
    cameraNote: "Clear video feed · movement logged at vault door",
    roomTell: STATIONS.BADGE,
    signature: null,
    explorerUrl: null,
    changeSummary: "The program badge was swapped to 'Shadow Router', which is NOT on the 5-badge approved list.",
    clueShort: "Unlisted badge (practice)",
    explanation: "The receipt math adds up ($8,959.98 - $120.00 = $8,839.98), and the tank scale matches. Checking the Badge Scanner reveals 'Shadow Router' — not one of the 5 approved badges. So the right call is Suspicious!",
    techDetail: "Practice case (synthetic). Real cases in your shift link directly to Solana Explorer after your call.",
  };
}

/**
 * Build a REAL, unchanged case from a real Round 17 mainnet event.
 */
function buildRealCase(ev, caseNum, cfg) {
  const beforeUsd = Number(ev.balanceBeforeMicro) / 1e6;
  const deltaUsd = Number(ev.deltaMicro) / 1e6;
  const afterUsd = Number(ev.balanceAfterMicro) / 1e6;
  const badgeObj = APPROVED_BADGES.find((b) => b.name === ev.programName) || APPROVED_BADGES[0];

  return {
    id: `c${caseNum}-real-${ev.index}`,
    sourceIndex: ev.index,
    caseNum,
    isTutorial: false,
    ...cfg,
    isChanged: false,
    changeKind: null,
    expected: VERDICTS.NORMAL,
    headline: plainMovementTitle(ev),
    timeLabel: shortTime(ev.utc),
    direction: ev.direction,
    beforeUsd,
    deltaUsd,
    afterUsd,
    receiptAddsUp: true,
    badgeName: badgeObj.name,
    badgeApproved: true,
    badgeCode: badgeObj.tag,
    scaleUsd: afterUsd,
    scaleMatches: true,
    vaultFrozen: false,
    sealIntact: true,
    cameraClear: true,
    cameraNote: "Clear video feed · timestamp & badge confirmed",
    roomTell: null,
    signature: ev.signature,
    explorerUrl: "https://explorer.solana.com/tx/" + ev.signature,
    changeSummary: null,
    clueShort: "Cleared a normal real movement",
    explanation: `REAL, unchanged mainnet movement. Before (${fmtMoney(beforeUsd)}) ${deltaUsd >= 0 ? "+" : "-"} ${fmtMoney(Math.abs(deltaUsd))} = ${fmtMoney(afterUsd)}, the tank scale matches, the lock is open with seal intact, and '${badgeObj.name}' is on the approved 5-badge list.`,
    techDetail: `Mainnet slot ${ev.slot} · Program ${ev.programName} (${ev.programId.slice(0, 6)}…${ev.programId.slice(-4)}) · ${ev.instructionType} (${ev.instructionCode})`,
  };
}

/**
 * Procedurally build a CHANGED FOR TRAINING case based on a real event's amounts,
 * stripping ALL real signatures, real addresses, and explorer links.
 */
function buildChangedCase(ev, caseNum, cfg, kind, rng) {
  const beforeUsd = Math.round((Number(ev.balanceBeforeMicro) / 1e6) * 100) / 100;
  const rawDelta = Math.round((Number(ev.deltaMicro) / 1e6) * 100) / 100;
  // Ensure delta is visibly non-zero (at least $2.50) so math & direction feel tangible
  const deltaUsd = Math.abs(rawDelta) >= 2.5 ? rawDelta : (ev.direction === "in" ? 18.5 : -24.0);
  const trueAfter = Math.round((beforeUsd + deltaUsd) * 100) / 100;
  const badgeObj = APPROVED_BADGES.find((b) => b.name === ev.programName) || APPROVED_BADGES[0];

  // Shift timestamp slightly so it doesn't map 1:1 to a real tx
  const syntheticMin = String(Math.floor(rng() * 60)).padStart(2, "0");
  const syntheticSec = String(Math.floor(rng() * 60)).padStart(2, "0");
  const timeLabel = `0${cfg.hour}:${syntheticMin}:${syntheticSec} UTC`;

  const base = {
    id: `c${caseNum}-chg-${kind}-${ev.index}`,
    sourceIndex: ev.index,
    caseNum,
    isTutorial: false,
    ...cfg,
    isChanged: true,
    changeKind: kind,
    expected: VERDICTS.SUSPICIOUS,
    headline: plainMovementTitle({ ...ev, deltaUsd: String(deltaUsd) }),
    timeLabel,
    direction: deltaUsd >= 0 ? "in" : "out",
    beforeUsd,
    deltaUsd,
    afterUsd: trueAfter,
    receiptAddsUp: true,
    badgeName: badgeObj.name,
    badgeApproved: true,
    badgeCode: badgeObj.tag,
    scaleUsd: trueAfter,
    scaleMatches: true,
    vaultFrozen: false,
    sealIntact: true,
    cameraClear: true,
    cameraNote: "Clear video feed · timestamp & badge confirmed",
    roomTell: null,
    signature: null,
    explorerUrl: null,
    changeSummary: "",
    clueShort: "",
    explanation: "",
    techDetail: "Training record modified from real vault scale — no real address, wallet, or signature is involved.",
  };

  if (kind === "math-mismatch") {
    // Harder (smaller) error in later hours, always clearly solvable at 2 decimals
    const offsets = cfg.hour === 1 ? [140, 220, 350, -180] : (cfg.hour === 2 ? [15, 28, -32, 45] : [3, 6, -8, 11]);
    const err = pick(offsets, rng);
    const fakeAfter = Math.max(10, Math.round((trueAfter + err) * 100) / 100);
    base.afterUsd = fakeAfter;
    base.scaleUsd = fakeAfter;
    base.receiptAddsUp = false;
    base.roomTell = STATIONS.RECEIPT;
    base.changeSummary = `Receipt After balance was altered by ${fmtSignedMoney(err)} (${fmtMoney(beforeUsd)} ${deltaUsd >= 0 ? "+" : "-"} ${fmtMoney(Math.abs(deltaUsd))} should be ${fmtMoney(trueAfter)}, not ${fmtMoney(fakeAfter)}).`;
    base.clueShort = `Receipt math mismatch (Hour ${cfg.hour})`;
    base.explanation = `CHANGED FOR TRAINING: ${base.changeSummary} Always check Before + money in/out = After.`;
    return base;
  }

  if (kind === "scale-discrepancy") {
    const offsets = cfg.hour === 1 ? [-180, -260, 190] : (cfg.hour === 2 ? [-42, -68, 55] : [-14, -22, 19]);
    const drift = pick(offsets, rng);
    const wrongScale = Math.max(10, Math.round((trueAfter + drift) * 100) / 100);
    base.scaleUsd = wrongScale;
    base.scaleMatches = false;
    base.roomTell = STATIONS.SCALE;
    base.changeSummary = `The receipt math added up (${fmtMoney(trueAfter)}), but the physical Vault Scale tank read ${fmtMoney(wrongScale)} (${fmtSignedMoney(drift)} off).`;
    base.clueShort = `Tank scale mismatch (Hour ${cfg.hour})`;
    base.explanation = `CHANGED FOR TRAINING: ${base.changeSummary} Even when the paper receipt looks clean, the vault tank must match it.`;
    return base;
  }

  if (kind === "unlisted-badge") {
    const fake = pick(SYNTHETIC_BADGES, rng);
    base.badgeName = fake.name;
    base.badgeApproved = false;
    base.badgeCode = fake.tag;
    base.roomTell = STATIONS.BADGE;
    base.changeSummary = `The program badge was replaced with '${fake.name}' (${fake.tag}), which is not on the 5-badge approved list.`;
    base.clueShort = `Unlisted badge '${fake.name}' (Hour ${cfg.hour})`;
    base.explanation = `CHANGED FOR TRAINING: ${base.changeSummary} Only the five approved badges are allowed to move vault money.`;
    return base;
  }

  if (kind === "seal-broken") {
    base.sealIntact = false;
    base.roomTell = STATIONS.SCALE;
    base.changeSummary = "The Vault Lock seal stamp was flipped to SEAL BROKEN (code altered since Round 17 start).";
    base.clueShort = `Broken vault seal (Hour ${cfg.hour})`;
    base.explanation = `CHANGED FOR TRAINING: ${base.changeSummary} All five Round 17 programs are locked forever, so a broken seal is always suspicious.`;
    return base;
  }

  if (kind === "vault-frozen") {
    base.vaultFrozen = true;
    base.roomTell = STATIONS.SCALE;
    base.changeSummary = "The Vault Door lock lever was flipped to FROZEN (all transfers blocked).";
    base.clueShort = `Frozen vault lock (Hour ${cfg.hour})`;
    base.explanation = `CHANGED FOR TRAINING: ${base.changeSummary} Even if no money leaves, a frozen vault must be flagged immediately.`;
    return base;
  }

  // missing-evidence -> UNKNOWN
  base.expected = VERDICTS.UNKNOWN;
  base.badgeName = "Pending — waiting for log";
  base.badgeApproved = null;
  base.badgeCode = "LOG-PENDING";
  base.cameraClear = false;
  base.cameraNote = "FEED CUT — camera log unavailable and badge unconfirmed";
  base.roomTell = STATIONS.CAMERA;
  base.changeSummary = "Camera feed was cut and the badge record was withheld so the evidence cannot settle whether this movement is normal or suspicious.";
  base.clueShort = `Missing camera evidence (Hour ${cfg.hour})`;
  base.explanation = `CHANGED FOR TRAINING: ${base.changeSummary} When key evidence is truly missing and no rule violation is proven, the honest call is Unknown.`;
  return base;
}

/**
 * Pure deterministic solver using ONLY the visible clues available to the player.
 * Used in unit tests over 10,000 simulated shifts to guarantee every case is 100% solvable.
 */
export function solveCaseFromVisibleClues(c) {
  // 1. Receipt is always visible on the desk (0 inspections)
  if (!c.receiptAddsUp) return VERDICTS.SUSPICIOUS;
  const expectedAfter = Math.round((c.beforeUsd + c.deltaUsd) * 100) / 100;
  if (Math.abs(expectedAfter - c.afterUsd) > 0.015) return VERDICTS.SUSPICIOUS;

  // 2. Determine which stations can be inspected within budget (prioritizing ambient roomTell if budget < 3)
  const allStations = [STATIONS.BADGE, STATIONS.SCALE, STATIONS.CAMERA];
  const ordered = c.roomTell && allStations.includes(c.roomTell)
    ? [c.roomTell, ...allStations.filter((s) => s !== c.roomTell)]
    : allStations;
  const inspected = new Set(ordered.slice(0, c.inspectionBudget));

  if (inspected.has(STATIONS.BADGE) && c.badgeApproved === false) return VERDICTS.SUSPICIOUS;
  if (inspected.has(STATIONS.SCALE) && (!c.scaleMatches || c.vaultFrozen || !c.sealIntact)) return VERDICTS.SUSPICIOUS;
  if (inspected.has(STATIONS.CAMERA) && !c.cameraClear) return VERDICTS.UNKNOWN;
  if (inspected.has(STATIONS.BADGE) && c.badgeApproved === null) return VERDICTS.UNKNOWN;

  return VERDICTS.NORMAL;
}

/**
 * Generate a 12-case Night Guard shift across 3 escalating hours.
 * Picks distinct real events across the entire 308 Round 17 movements,
 * mixes 6 real unchanged cases and 6 procedurally changed cases (always including
 * varied kinds across all 3 hours, with zero duplicates).
 */
export function createShift(history, seed = Date.now(), options = {}) {
  const rng = makeRng(seed);
  const allEvents = (history && Array.isArray(history.events)) ? history.events : [];
  const roundEvents = allEvents.filter((e) => e.phase === "round");
  const sourcePool = roundEvents.length >= 12 ? roundEvents : allEvents;

  // Sample 12 unique source events stratified across early/mid/late round so shifts vary hugely
  const third = Math.max(1, Math.floor(sourcePool.length / 3));
  const early = shuffle(sourcePool.slice(0, third), rng);
  const mid = shuffle(sourcePool.slice(third, third * 2), rng);
  const late = shuffle(sourcePool.slice(third * 2), rng);

  const chosenEvents = [];
  const usedIdx = new Set();
  for (const bucket of [early, mid, late]) {
    let added = 0;
    for (const ev of bucket) {
      if (!usedIdx.has(ev.index)) {
        usedIdx.add(ev.index);
        chosenEvents.push(ev);
        added++;
        if (added === 4) break;
      }
    }
  }
  // Fill any remainder if sourcePool was small
  for (const ev of shuffle(sourcePool, rng)) {
    if (chosenEvents.length >= 12) break;
    if (!usedIdx.has(ev.index)) {
      usedIdx.add(ev.index);
      chosenEvents.push(ev);
    }
  }

  // Decide which 6 slots are changed (2 per hour, shuffled within each 4-case hour)
  const slotIsChanged = [
    ...shuffle([true, true, false, false], rng),
    ...shuffle([true, true, false, false], rng),
    ...shuffle([true, true, false, false], rng),
  ];

  // Pick 6 distinct change kinds so every shift tests all 6 anomaly skills!
  // Hour 1 gets clearer kinds first; Hour 2 & 3 get subtler kinds + missing-evidence
  const h1Kinds = shuffle(["math-mismatch", "unlisted-badge", "vault-frozen"], rng).slice(0, 2);
  const remainingKinds = shuffle(CHANGE_KINDS.filter((k) => !h1Kinds.includes(k)), rng);
  const changedKinds = [...h1Kinds, ...remainingKinds];
  let kindIndex = 0;

  const cases = [];
  for (let i = 0; i < 12; i++) {
    const caseNum = i + 1;
    const cfg = hourConfig(caseNum);
    const ev = chosenEvents[i];
    if (slotIsChanged[i]) {
      const kind = changedKinds[kindIndex++ % changedKinds.length];
      cases.push(buildChangedCase(ev, caseNum, cfg, kind, rng));
    } else {
      cases.push(buildRealCase(ev, caseNum, cfg));
    }
  }

  return {
    seed,
    timedMode: options.timedMode !== false,
    includeTutorial: Boolean(options.includeTutorial),
    tutorialDone: !options.includeTutorial,
    tutorialCase: options.includeTutorial ? createTutorialCase() : null,
    cases,
    index: 0,
    trust: 100,
    score: 0,
    streak: 0,
    bestStreak: 0,
    inspected: new Set(),
    results: [],
    missedClues: [],
    finished: false,
    won: false,
    paused: false,
    startedAtMs: Date.now(),
  };
}

export function getActiveCase(shift) {
  if (!shift || shift.finished) return null;
  if (!shift.tutorialDone && shift.tutorialCase) return shift.tutorialCase;
  return shift.cases[shift.index] || null;
}

export function inspectStation(shift, station) {
  const c = getActiveCase(shift);
  if (!c) return { ok: false, reason: "no-case" };
  if (station === STATIONS.RECEIPT) {
    shift.inspected.add(STATIONS.RECEIPT);
    return { ok: true, free: true, remaining: remainingInspections(shift) };
  }
  if (shift.inspected.has(station)) {
    return { ok: true, already: true, remaining: remainingInspections(shift) };
  }
  const rem = remainingInspections(shift);
  if (rem <= 0) {
    return { ok: false, reason: "budget-exhausted", remaining: 0 };
  }
  shift.inspected.add(station);
  return { ok: true, remaining: remainingInspections(shift) };
}

export function remainingInspections(shift) {
  const c = getActiveCase(shift);
  if (!c) return 0;
  let spent = 0;
  for (const s of shift.inspected) {
    if (s !== STATIONS.RECEIPT) spent++;
  }
  return Math.max(0, c.inspectionBudget - spent);
}

export function submitDecision(shift, verdict, timedOut = false) {
  const c = getActiveCase(shift);
  if (!c || shift.finished) return null;

  const correct = !timedOut && verdict === c.expected;

  if (c.isTutorial) {
    shift.tutorialDone = true;
    shift.inspected = new Set();
    return {
      isTutorial: true,
      correct,
      timedOut,
      chosen: verdict,
      expected: c.expected,
      caseObj: c,
    };
  }

  if (correct) {
    shift.score += 1;
    shift.streak += 1;
    if (shift.streak > shift.bestStreak) shift.bestStreak = shift.streak;
  } else {
    shift.streak = 0;
    shift.trust = Math.max(0, shift.trust - 34);
    shift.missedClues.push(timedOut ? `Ran out of time (Hour ${c.hour})` : c.clueShort);
  }

  const outcome = {
    isTutorial: false,
    caseId: c.id,
    caseNum: c.caseNum,
    hour: c.hour,
    isChanged: c.isChanged,
    changeKind: c.changeKind,
    chosen: timedOut ? "timeout" : verdict,
    expected: c.expected,
    correct,
    timedOut,
    trustAfter: shift.trust,
    caseObj: c,
  };

  shift.results.push(outcome);
  shift.index += 1;
  shift.inspected = new Set();

  if (shift.trust <= 0) {
    shift.finished = true;
    shift.won = false;
  } else if (shift.index >= shift.cases.length) {
    shift.finished = true;
    shift.won = true;
  }

  return outcome;
}

export function gradeShift(shift) {
  if (!shift.won) {
    return {
      rank: "Relieved of Duty",
      badge: "F",
      note: "Trust hit zero before sunrise. Check the scale and badge list next shift.",
    };
  }
  const total = shift.cases.length || 12;
  const pct = Math.round((shift.score / total) * 100);
  if (pct === 100) {
    return {
      rank: "Chief Night Guard",
      badge: "S",
      note: "Spotless 3-hour watch. Every real tx cleared and every tamper caught.",
    };
  }
  if (pct >= 85) {
    return {
      rank: "Senior Watch Officer",
      badge: "A",
      note: "Sharp eyes across all three hours. Vault stayed safe until sunrise.",
    };
  }
  return {
    rank: "Night Watch Guard",
    badge: "B",
    note: "Made it to sunrise with trust intact. One cleaner check for Chief rank.",
  };
}

export { APPROVED_NAMES, SYNTHETIC_BADGES };
