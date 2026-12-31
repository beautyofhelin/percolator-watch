// Procedural Night Guard shift engine for Percolator Watch (Round 3).
// Draws real movements across all 308 Round 17 mainnet movements and procedurally
// builds fair, plain-English training shifts where every station matters.
// Real unchanged cases contain ONLY real Solana mainnet facts; changed training
// cases NEVER expose real signatures, real addresses, or explorer links.

export const VERDICTS = {
  NORMAL: "normal",
  SUSPICIOUS: "suspicious",
  UNKNOWN: "unknown",
};

export const STATIONS = {
  RECEIPT: "receipt",
  BADGE: "badge",
  SCALE: "scale",
  MONITOR: "monitor",
};

export const STATION_LIST = [
  STATIONS.RECEIPT,
  STATIONS.BADGE,
  STATIONS.SCALE,
  STATIONS.MONITOR,
];

export const TRAINING_NOTICE =
  "Training: some records altered. Real cases show only Solana facts; after each call you see which.";

export const APPROVED_BADGES = [
  { id: "core", name: "Main Vault Desk", techName: "Core", role: "Core vault accounting: trader deposits, withdrawals, and settlement", tag: "PROG-01", allowedKinds: ["deposit", "withdraw", "pool-deposit", "pool-withdraw", "reward-auction"] },
  { id: "insurance", name: "Backup Pool Desk", techName: "Insurance pools", role: "Handles insurance and buffer pool moves", tag: "PROG-02", allowedKinds: ["pool-deposit", "pool-withdraw"] },
  { id: "reward", name: "Fee Auction Desk", techName: "Reward auctions", role: "Handles fee auction payouts", tag: "PROG-03", allowedKinds: ["reward-auction"] },
  { id: "oracle", name: "Price Feed Desk", techName: "Oracle adapter", role: "Records prices only — never moves vault USDC", tag: "PROG-04", allowedKinds: [] },
  { id: "propamm", name: "Quote Desk", techName: "PropAMM", role: "Quotes trades only — never moves vault USDC", tag: "PROG-05", allowedKinds: [] },
];

export const APPROVED_NAMES = new Set(APPROVED_BADGES.map((b) => b.name));

// Clearly invented training badge names verified not to match real companies or protocols.
export const SYNTHETIC_BADGES = [
  { name: "Drill Courier 01", tag: "TRN-901", role: "Not one of the 5 verified Percolator programs" },
  { name: "Practice Desk West", tag: "TRN-904", role: "Not one of the 5 verified Percolator programs" },
  { name: "Training Gate 08", tag: "TRN-908", role: "Not one of the 5 verified Percolator programs" },
  { name: "Mock Teller North", tag: "TRN-912", role: "Not one of the 5 verified Percolator programs" },
  { name: "Test Counter 17", tag: "TRN-917", role: "Not one of the 5 verified Percolator programs" },
  { name: "Sample Pass South", tag: "TRN-923", role: "Not one of the 5 verified Percolator programs" },
];

export const CHANGE_KINDS = [
  "receipt-math",      // Receipt alone: Before + Change != After
  "scale-mismatch",    // Combined (Receipt + Scale): Receipt adds up, Scale balance disagrees
  "unlisted-badge",    // Badge alone: Clearly invented training badge not on approved list
  "role-mismatch",     // Combined (Receipt + Badge): Approved badge whose role cannot make this movement
  "vault-frozen",      // Scale alone: Vault account freeze lock active
  "seal-broken",       // Scale alone: Program upgrade key unlocked instead of burned
  "order-break",       // Combined (Receipt + Monitor): Previous balance or time order disagrees with Chain Log
  "log-gap",           // Monitor alone: Missing Chain Log record -> Unknown
  "badge-unreadable",  // Badge alone: Badge scanner read failed -> Unknown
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

/**
 * Exact half-away-from-zero rounding of an integer micro-USDC value to d decimals (2..6).
 * Returns an integer scaled by 10^d.
 */
function roundMicroToScale(microInt, decimals) {
  const factor = Math.pow(10, 6 - decimals);
  if (factor === 1) return microInt;
  const sign = microInt < 0 ? -1 : 1;
  const abs = Math.abs(microInt);
  const rounded = Math.floor((abs + factor / 2) / factor);
  return sign * rounded;
}

/**
 * Pick the smallest decimal count d in [2..6] so that:
 * - A non-zero movement never rounds to $0.00
 * - True math (before + delta === after) ALSO adds up visually at d decimals
 * - Intentional math error (before + delta !== after) ALSO disagrees visually at d decimals
 * - Scale match/mismatch is preserved visually at d decimals
 * - Previous balance match/mismatch (for Chain Log) is preserved visually at d decimals
 */
export function pickDisplayPrecision({
  beforeMicro,
  deltaMicro,
  afterMicro,
  scaleMicro = afterMicro,
  prevAfterMicro = beforeMicro,
}) {
  const b = Math.round(Number(beforeMicro));
  const dl = Math.round(Number(deltaMicro));
  const a = Math.round(Number(afterMicro));
  const sc = Math.round(Number(scaleMicro));
  const pr = Math.round(Number(prevAfterMicro));

  const trueMath = (b + dl === a);
  const trueScaleMatch = (sc === a);
  const truePrevMatch = (pr === b);

  for (let d = 2; d <= 6; d++) {
    const rb = roundMicroToScale(b, d);
    const rd = roundMicroToScale(dl, d);
    const ra = roundMicroToScale(a, d);
    const rsc = roundMicroToScale(sc, d);
    const rpr = roundMicroToScale(pr, d);

    if (dl !== 0 && rd === 0) continue;
    if (trueMath && (rb + rd !== ra)) continue;
    if (!trueMath && (rb + rd === ra)) continue;
    if (trueScaleMatch && (rsc !== ra)) continue;
    if (!trueScaleMatch && (rsc === ra)) continue;
    if (truePrevMatch && (rpr !== rb)) continue;
    if (!truePrevMatch && (rpr === rb)) continue;
    return d;
  }
  return 6;
}

export function fmtMoneyAt(valUsd, decimals = 2) {
  const n = Number(valUsd);
  if (!Number.isFinite(n)) return "$0.00";
  const d = Math.max(2, Math.min(6, decimals));
  return "$" + Math.abs(n).toLocaleString("en-US", {
    minimumFractionDigits: d,
    maximumFractionDigits: d,
  });
}

export function fmtSignedMoneyAt(valUsd, decimals = 2) {
  const n = Number(valUsd);
  if (!Number.isFinite(n) || Math.abs(n) < 0.0000005) return "$0.00";
  const d = Math.max(2, Math.min(6, decimals));
  const body = Math.abs(n).toLocaleString("en-US", {
    minimumFractionDigits: d,
    maximumFractionDigits: d,
  });
  return (n > 0 ? "+$" : "-$") + body;
}

export function fmtMoney(val) {
  return fmtMoneyAt(val, 2);
}

export function fmtSignedMoney(val) {
  const n = Number(val);
  if (!Number.isFinite(n) || Math.abs(n) < 0.0000005) return "$0.00";
  const d = Math.abs(n) < 0.01 ? 6 : Math.abs(n) < 1 ? 4 : 2;
  return fmtSignedMoneyAt(n, d);
}

export function fmtEquation(beforeText, deltaUsd, precision, afterText) {
  const op = Number(deltaUsd) < 0 ? "minus" : "plus";
  const absText = fmtMoneyAt(Math.abs(Number(deltaUsd) || 0), precision);
  return `${beforeText} ${op} ${absText} equals ${afterText}`;
}

function plainMovementTitle(ev) {
  const amt = Math.abs(Number(ev.deltaUsd));
  if (ev.kind === "pool-deposit") return amt >= 500 ? "Big backup pool deposit" : "Backup pool deposit";
  if (ev.kind === "pool-withdraw") return "Backup pool withdrawal";
  if (ev.kind === "reward-auction") return "Fee auction payout";
  if (ev.direction === "in") return amt >= 50 ? "Large trader deposit" : "Trader deposit";
  return amt >= 50 ? "Large trader withdrawal" : "Trader withdrawal";
}

function plainKindRole(kind) {
  if (kind === "pool-deposit") return "Backup pool deposit";
  if (kind === "pool-withdraw") return "Backup pool withdrawal";
  if (kind === "reward-auction") return "Fee auction payout";
  if (kind === "deposit") return "Trader deposit";
  return "Trader withdrawal";
}

function shortTime(utcStr) {
  if (!utcStr) return "Dec 25, 04:59 UTC";
  const m = String(utcStr).match(/(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2}:\d{2})/);
  if (!m) return String(utcStr);
  const months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  const mon = months[Math.max(0, Math.min(11, Number(m[2]) - 1))];
  return `${mon} ${Number(m[3])}, ${m[4]} UTC`;
}

function formatGapSec(sec) {
  if (!Number.isFinite(sec)) return "first record";
  if (sec < 0) return `${Math.abs(Math.round(sec))}s BEFORE previous record`;
  if (sec < 60) return `+${Math.round(sec)}s after previous`;
  if (sec < 3600) {
    const m = Math.floor(sec / 60);
    const s = Math.round(sec % 60);
    return `+${m}m ${s}s after previous`;
  }
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return `+${h}h ${m}m after previous`;
}

function hourConfig(caseNum) {
  // 12 cases across 3 escalating hours:
  // Hour 1 (1-4): 3 checks, 40s, explicit station hints in dispatch note
  // Hour 2 (5-8): 2 checks, 32s, natural room cues (must choose your 2 checks wisely)
  // Hour 3 (9-12): 2 checks, 26s, combined clues + unusual real movements + judgment calls
  if (caseNum <= 4) {
    return { hour: 1, hourLabel: "03:00 AM · Hour 1", timeLimitSec: 40, inspectionBudget: 3, overlapping: false, blackout: false };
  }
  if (caseNum <= 8) {
    return { hour: 2, hourLabel: "04:00 AM · Hour 2", timeLimitSec: 32, inspectionBudget: 2, overlapping: caseNum >= 6, blackout: false };
  }
  return { hour: 3, hourLabel: "05:00 AM · Hour 3", timeLimitSec: 28, inspectionBudget: 2, overlapping: true, blackout: true };
}

// Natural room cues mapped to each 2-station focus pair.
// Used identically for BOTH Normal real cases and Changed training cases,
// so the cue tells you WHICH instruments are relevant to check, NEVER the verdict.
const FOCUS_PAIR_CUES = {
  "receipt+scale": {
    hour1: "Hint: Check the Receipt and Scale & Lock to see if their totals match.",
    late: "The glass tank sloshed hard as the paper slip landed on the clipboard.",
  },
  "badge+receipt": {
    hour1: "Hint: Check the Badge and the Receipt to see if this desk is allowed to do this job.",
    late: "The delivery unit tapped its card at the desk right as the paper slip printed.",
  },
  "monitor+receipt": {
    hour1: "Hint: Check the Receipt and the Chain Log to see if the starting total and time connect.",
    late: "The wall screen chimed out of step right as the paper slip printed.",
  },
  "badge+scale": {
    hour1: "Hint: Check the Badge program and Scale & Lock.",
    late: "The heavy vault latch rattled right after the delivery unit tapped its card.",
  },
  "monitor+scale": {
    hour1: "Hint: Check the Chain Log and Scale & Lock.",
    late: "The wall screen flickered while the glass tank level settled.",
  },
  "badge+monitor": {
    hour1: "Hint: Check the Badge program and the Chain Log.",
    late: "The desk card reader and the wall screen both pinged on arrival.",
  },
};

function pairKey(a, b) {
  return [a, b].sort().join("+");
}

function getCueText(focusStations, caseNum, isOvertime = false) {
  const key = pairKey(focusStations[0], focusStations[1]);
  const entry = FOCUS_PAIR_CUES[key] || FOCUS_PAIR_CUES["receipt+scale"];
  return !isOvertime && caseNum <= 2 ? entry.hour1 : entry.late;
}

/**
 * Interactive Case 0 practice guide: teaches inspecting stations in the 3D room.
 */
export function createTutorialCase() {
  const precision = 2;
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
    headline: "Practice withdrawal at the vault door",
    movementKind: "withdraw",
    movementRole: "Trader withdrawal",
    timeLabel: "Practice · 12:00 AM",
    direction: "out",
    precision,
    beforeUsd: 8959.98,
    deltaUsd: -120.00,
    afterUsd: 8839.98,
    beforeText: fmtMoneyAt(8959.98, 2),
    deltaText: fmtSignedMoneyAt(-120.00, 2),
    afterText: fmtMoneyAt(8839.98, 2),
    receiptAddsUp: true,
    receiptSlotLabel: "Practice slot",
    badgeName: "Practice Badge 00",
    badgeApproved: false,
    badgeRoleMatches: false,
    badgeReadable: true,
    badgeCode: "Practice pass",
    badgeRole: "Not one of the 5 verified Percolator programs",
    scaleUsd: 8839.98,
    scaleText: fmtMoneyAt(8839.98, 2),
    scaleMatches: true,
    vaultFrozen: false,
    sealIntact: true,
    monitorAvailable: true,
    monitorOrderOk: true,
    monitorSeqLabel: "Practice record",
    monitorSlotLabel: "Practice slot",
    monitorTimeLabel: "Practice · 12:00 AM",
    monitorPrevLabel: "Previous ended at $8,959.98",
    monitorGapLabel: "+42s after previous",
    monitorNote: "Practice log matches receipt order and balance.",
    focusStations: [STATIONS.BADGE, STATIONS.RECEIPT],
    roomCue: "Guide: Tap the Badge Scanner to see which program handled this delivery.",
    roomTell: STATIONS.BADGE,
    signature: null,
    explorerUrl: null,
    changeSummary: "The program badge was replaced with 'Practice Badge 00', which is not one of the 5 verified Percolator programs.",
    clueShort: "Unlisted training badge (practice)",
    takeaway: "What gave it away: 'Practice Badge 00' is not one of the 5 verified Percolator programs.",
    explanation: "The receipt math adds up ($8,959.98 - $120.00 = $8,839.98), but the badge shows 'Practice Badge 00', which is not one of the 5 verified Percolator programs.",
    solanaFacts: [],
    techDetail: "Practice drill only — not a real Solana record. Real movements in your shift list exact Solana facts and Explorer links after your call.",
  };
}

/**
 * Build a REAL, unchanged case from a real Round 17 mainnet event.
 * Contains ZERO invented evidence: every single station fact comes directly from Solana mainnet.
 */
function buildRealCase(ev, prevEv, totalCount, caseNum, cfg, rng) {
  const beforeMicro = Number(ev.balanceBeforeMicro);
  const deltaMicro = Number(ev.deltaMicro);
  const afterMicro = Number(ev.balanceAfterMicro);
  const prevAfterMicro = prevEv ? Number(prevEv.balanceAfterMicro) : beforeMicro;

  const precision = pickDisplayPrecision({
    beforeMicro,
    deltaMicro,
    afterMicro,
    scaleMicro: afterMicro,
    prevAfterMicro,
  });

  const beforeUsd = beforeMicro / 1e6;
  const deltaUsd = deltaMicro / 1e6;
  const afterUsd = afterMicro / 1e6;
  const prevAfterUsd = prevAfterMicro / 1e6;

  const badgeObj = APPROVED_BADGES.find((b) => b.techName === ev.programName || b.name === ev.programName) || APPROVED_BADGES[0];
  const gapSec = prevEv ? (Number(ev.blockTime) - Number(prevEv.blockTime)) : null;

  // Pick a natural 2-station focus pair evenly across all 4 stations so cues never leak the verdict
  const normalPairs = [
    [STATIONS.RECEIPT, STATIONS.SCALE],
    [STATIONS.RECEIPT, STATIONS.BADGE],
    [STATIONS.RECEIPT, STATIONS.MONITOR],
    [STATIONS.BADGE, STATIONS.SCALE],
    [STATIONS.MONITOR, STATIONS.SCALE],
    [STATIONS.BADGE, STATIONS.MONITOR],
  ];
  const focusStations = pick(normalPairs, rng);

  const beforeText = fmtMoneyAt(beforeUsd, precision);
  const deltaText = fmtSignedMoneyAt(deltaUsd, precision);
  const afterText = fmtMoneyAt(afterUsd, precision);
  const prevAfterText = fmtMoneyAt(prevAfterUsd, precision);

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
    movementKind: ev.kind,
    movementRole: plainKindRole(ev.kind),
    timeLabel: shortTime(ev.utc),
    direction: ev.direction,
    precision,
    beforeUsd,
    deltaUsd,
    afterUsd,
    beforeText,
    deltaText,
    afterText,
    receiptAddsUp: true,
    receiptSlotLabel: `Slot ${Number(ev.slot).toLocaleString("en-US")}`,
    badgeName: badgeObj.name,
    badgeApproved: true,
    badgeRoleMatches: true,
    badgeReadable: true,
    badgeCode: badgeObj.tag,
    badgeRole: badgeObj.role,
    scaleUsd: afterUsd,
    scaleText: afterText,
    scaleMatches: true,
    vaultFrozen: false,
    sealIntact: true,
    monitorAvailable: true,
    monitorOrderOk: true,
    monitorSeqLabel: `Movement #${ev.index} of ${totalCount}`,
    monitorSlotLabel: `Slot ${Number(ev.slot).toLocaleString("en-US")}`,
    monitorTimeLabel: shortTime(ev.utc),
    monitorPrevLabel: prevEv
      ? `Prev #${prevEv.index} ended at ${prevAfterText}`
      : `Opening balance ${beforeText}`,
    monitorGapLabel: gapSec === null ? "First recorded movement" : formatGapSec(gapSec),
    monitorNote: `Arrived cleanly after delivery #${prevEv ? prevEv.index : 0}.`,
    focusStations,
    roomCue: getCueText(focusStations, caseNum, Boolean(cfg.isOvertime)),
    roomTell: null,
    signature: ev.signature,
    explorerUrl: "https://explorer.solana.com/tx/" + ev.signature,
    changeSummary: null,
    clueShort: "Cleared a normal real movement",
    takeaway: `What confirmed it: Every number matched Solana, '${badgeObj.name}' is approved for this job, and the vault stayed open and sealed.`,
    explanation: `Real, pre-verified Round 17 Solana movement. ${fmtEquation(beforeText, deltaUsd, precision, afterText)}, and the recorded post-balance on Scale & Lock matches. The vault is open with its program code locked, '${badgeObj.name}' (${badgeObj.techName}) is one of the 5 verified Percolator programs approved for a ${plainKindRole(ev.kind).toLowerCase()}, and the chain order lines up.${precision > 2 ? " Extra digits are shown here to keep the amounts exact." : ""}`,
    solanaFacts: [
      `Recorded delivery #${ev.index} of ${totalCount} on Solana`,
      `Time: ${shortTime(ev.utc)}`,
      `Vault balance: ${beforeText} ${deltaText} → ${afterText}`,
      `Approved desk: ${badgeObj.name} (${plainKindRole(ev.kind)})`,
      `Vault door: Open · All 5 vault code locks permanently sealed`,
    ],
    techDetail: `Mainnet slot ${ev.slot} · Program ${ev.programName} (${ev.programId.slice(0, 6)}…${ev.programId.slice(-4)}) · ${ev.instructionType}`,
  };
}

/**
 * Procedurally build a CHANGED FOR TRAINING case.
 * Strips ALL real signatures, real addresses, and explorer links.
 * Focus stations always include the exact station(s) needed to prove the verdict within budget.
 */
function buildChangedCase(ev, prevEv, totalCount, caseNum, cfg, kind, rng) {
  const realBeforeMicro = Number(ev.balanceBeforeMicro);
  const realDeltaMicro = Number(ev.deltaMicro);
  const realAfterMicro = Number(ev.balanceAfterMicro);
  const realPrevAfterMicro = prevEv ? Number(prevEv.balanceAfterMicro) : realBeforeMicro;

  const badgeObj = APPROVED_BADGES.find((b) => b.techName === ev.programName || b.name === ev.programName) || APPROVED_BADGES[0];
  const gapSec = prevEv ? (Number(ev.blockTime) - Number(prevEv.blockTime)) : 300;

  let beforeMicro = realBeforeMicro;
  let deltaMicro = realDeltaMicro;
  let afterMicro = realAfterMicro;
  let scaleMicro = realAfterMicro;
  let prevAfterMicro = realPrevAfterMicro;

  let receiptAddsUp = true;
  let badgeName = badgeObj.name;
  let badgeApproved = true;
  let badgeRoleMatches = true;
  let badgeReadable = true;
  let badgeCode = badgeObj.tag;
  let badgeRole = badgeObj.role;

  let scaleMatches = true;
  let vaultFrozen = false;
  let sealIntact = true;

  let monitorAvailable = true;
  let monitorOrderOk = true;
  let monitorGapOverride = null;
  let monitorNote = "Chain order matches previous movement.";

  let expected = VERDICTS.SUSPICIOUS;
  let focusStations = [STATIONS.RECEIPT, STATIONS.SCALE];
  let roomTell = STATIONS.RECEIPT;
  let changeSummary = "";
  let clueShort = "";
  let explanation = "";

  const offsetsMicro = [15_000_000, 40_000_000, 85_000_000, 125_000_000, 210_000_000];

  if (kind === "receipt-math") {
    const errMicro = pick(offsetsMicro, rng) * (rng() < 0.5 ? 1 : -1);
    afterMicro = Math.max(10_000_000, realAfterMicro + errMicro);
    scaleMicro = afterMicro;
    receiptAddsUp = false;
    focusStations = [STATIONS.RECEIPT, rng() < 0.5 ? STATIONS.SCALE : STATIONS.MONITOR];
    roomTell = STATIONS.RECEIPT;
  } else if (kind === "scale-mismatch") {
    const errMicro = pick(offsetsMicro, rng) * (rng() < 0.5 ? 1 : -1);
    scaleMicro = Math.max(10_000_000, realAfterMicro + errMicro);
    scaleMatches = false;
    focusStations = [STATIONS.RECEIPT, STATIONS.SCALE];
    roomTell = STATIONS.SCALE;
  } else if (kind === "unlisted-badge") {
    const fake = pick(SYNTHETIC_BADGES, rng);
    badgeName = fake.name;
    badgeCode = fake.tag;
    badgeRole = fake.role;
    badgeApproved = false;
    badgeRoleMatches = false;
    focusStations = [STATIONS.BADGE, rng() < 0.5 ? STATIONS.RECEIPT : STATIONS.SCALE];
    roomTell = STATIONS.BADGE;
  } else if (kind === "role-mismatch") {
    // Approved badge whose role cannot perform this movement!
    const wrongRoleBadges = APPROVED_BADGES.filter((b) => !b.allowedKinds.includes(ev.kind));
    const wrongBadge = pick(wrongRoleBadges, rng);
    badgeName = wrongBadge.name;
    badgeCode = wrongBadge.tag;
    badgeRole = wrongBadge.role;
    badgeApproved = true;
    badgeRoleMatches = false;
    focusStations = [STATIONS.RECEIPT, STATIONS.BADGE];
    roomTell = STATIONS.BADGE;
  } else if (kind === "vault-frozen") {
    vaultFrozen = true;
    focusStations = [STATIONS.SCALE, rng() < 0.5 ? STATIONS.RECEIPT : STATIONS.BADGE];
    roomTell = STATIONS.SCALE;
  } else if (kind === "seal-broken") {
    sealIntact = false;
    focusStations = [STATIONS.SCALE, rng() < 0.5 ? STATIONS.BADGE : STATIONS.MONITOR];
    roomTell = STATIONS.SCALE;
  } else if (kind === "order-break") {
    // Combined Receipt + Chain Log clue: either previous ending balance doesn't match Receipt's Before,
    // or the timestamp went backwards before the previous movement!
    monitorOrderOk = false;
    if (rng() < 0.55) {
      const errMicro = pick(offsetsMicro, rng) * (rng() < 0.5 ? 1 : -1);
      prevAfterMicro = Math.max(10_000_000, realBeforeMicro + errMicro);
      monitorNote = "Chain Log previous ending balance does NOT match this receipt's starting balance.";
    } else {
      const backSec = 90 + Math.floor(rng() * 480);
      monitorGapOverride = `-${backSec}s (timestamp is earlier than previous record)`;
      monitorNote = "Chain Log timestamp went backwards before the previous movement.";
    }
    focusStations = [STATIONS.RECEIPT, STATIONS.MONITOR];
    roomTell = STATIONS.MONITOR;
  } else if (kind === "log-gap") {
    monitorAvailable = false;
    monitorOrderOk = false;
    expected = VERDICTS.UNKNOWN;
    focusStations = [STATIONS.MONITOR, rng() < 0.5 ? STATIONS.RECEIPT : STATIONS.SCALE];
    roomTell = STATIONS.MONITOR;
    monitorNote = "Chain Log offline — slot, time, and previous balance missing (training gap).";
  } else if (kind === "badge-unreadable") {
    badgeReadable = false;
    badgeName = "Unreadable";
    badgeCode = "NO-READ";
    badgeRole = "Scanner could not read badge chip (training gap)";
    expected = VERDICTS.UNKNOWN;
    focusStations = [STATIONS.BADGE, rng() < 0.5 ? STATIONS.RECEIPT : STATIONS.MONITOR];
    roomTell = STATIONS.BADGE;
  }

  const precision = pickDisplayPrecision({
    beforeMicro,
    deltaMicro,
    afterMicro,
    scaleMicro,
    prevAfterMicro,
  });

  const beforeUsd = beforeMicro / 1e6;
  const deltaUsd = deltaMicro / 1e6;
  const afterUsd = afterMicro / 1e6;
  const scaleUsd = scaleMicro / 1e6;
  const prevAfterUsd = prevAfterMicro / 1e6;

  const beforeText = fmtMoneyAt(beforeUsd, precision);
  const deltaText = fmtSignedMoneyAt(deltaUsd, precision);
  const afterText = fmtMoneyAt(afterUsd, precision);
  const scaleText = fmtMoneyAt(scaleUsd, precision);
  const prevAfterText = fmtMoneyAt(prevAfterUsd, precision);
  const expectedAfterText = fmtMoneyAt((beforeMicro + deltaMicro) / 1e6, precision);

  let takeaway = "";
  if (kind === "receipt-math") {
    takeaway = `What gave it away: ${fmtEquation(beforeText, deltaUsd, precision, expectedAfterText)}, not ${afterText}.`;
    changeSummary = `Receipt math was changed: ${beforeText} ${deltaText} should equal ${expectedAfterText}, not ${afterText}.`;
    clueShort = "Receipt math did not add up";
    explanation = `Changed for training. The numbers on the receipt do not add up to the printed final balance.`;
  } else if (kind === "scale-mismatch") {
    takeaway = `What gave it away: Scale & Lock showed ${scaleText}, while the receipt said ${afterText}.`;
    changeSummary = `Scale & Lock was set to ${scaleText}, disagreeing with the receipt's ${afterText}.`;
    clueShort = "Scale disagreed with receipt";
    explanation = `Changed for training. The paper receipt adds up on its own, but the real tank balance does not match it.`;
  } else if (kind === "unlisted-badge") {
    takeaway = `What gave it away: '${badgeName}' is not one of the 5 verified Percolator programs.`;
    changeSummary = `Program badge was swapped to an invented training name ('${badgeName}') outside the 5 verified Percolator programs.`;
    clueShort = `Unverified program (${badgeName})`;
    explanation = `Changed for training. Percolator is permissionless (anyone can trade), and an unlisted wrapper is not necessarily an attack; this drill only treats unlisted programs as a reason to investigate because '${badgeName}' is not one of the 5 verified Round 17 programs.`;
  } else if (kind === "role-mismatch") {
    takeaway = `What gave it away: '${badgeName}' is a verified Percolator program, but this delivery is outside its role. Role: ${badgeRole}.`;
    changeSummary = `'${badgeName}' was shown on a ${plainKindRole(ev.kind).toLowerCase()}, which is outside its program role.`;
    clueShort = `Wrong program role (${badgeName})`;
    explanation = `Changed for training. Even a badge for one of the 5 Percolator programs is suspicious if that program is handling a delivery outside its role.`;
  } else if (kind === "vault-frozen") {
    takeaway = "What gave it away: The USDC vault account showed FROZEN instead of Open.";
    changeSummary = "Vault freeze state was switched to FROZEN for training.";
    clueShort = "USDC vault showed FROZEN";
    explanation = "Changed for training. Circle (the USDC issuer) can freeze a USDC account. A freeze is not protocol fraud or a bounty win, but it blocks normal transfers.";
  } else if (kind === "seal-broken") {
    takeaway = "What gave it away: The program code lock showed UNLOCKED instead of Sealed.";
    changeSummary = "Program upgrade lock was switched to UNLOCKED for training.";
    clueShort = "Program code lock unlocked";
    explanation = "Changed for training. This checks program-level immutability (separate from an individual transfer's math): all 5 Round 17 programs have burned upgrade authorities, so an unlocked seal is suspicious.";
  } else if (kind === "order-break") {
    if (monitorGapOverride) {
      takeaway = "What gave it away: The Chain Log timestamp is BEFORE the previous delivery's timestamp.";
      changeSummary = "Chain Log time was set earlier than the previous delivery for training.";
      clueShort = "Chain Log time went backwards";
      explanation = "Changed for training. A real delivery never has an earlier timestamp than the previous one.";
    } else {
      takeaway = `What gave it away: The previous delivery ended at ${prevAfterText}, but this receipt started at ${beforeText}.`;
      changeSummary = `Chain Log previous total (${prevAfterText}) disagreed with the receipt's starting total (${beforeText}).`;
      clueShort = "Chain Log starting total did not connect";
      explanation = "Changed for training. Each delivery must start at the exact balance where the previous one ended.";
    }
  } else if (kind === "log-gap") {
    takeaway = "Why it was Unknown: The Chain Log feed was offline, so order and timing could not be checked.";
    changeSummary = "Chain Log record was hidden for training so timing and order could not be checked.";
    clueShort = "Chain Log offline (Unknown)";
    explanation = "Changed for training. Nothing proved foul play, but key proof was missing — so Unknown is the fair call.";
  } else if (kind === "badge-unreadable") {
    takeaway = "Why it was Unknown: The badge reader could not read which program handled this delivery.";
    changeSummary = "Badge scanner read was blanked out for training so the program could not be checked.";
    clueShort = "Badge unreadable (Unknown)";
    explanation = "Changed for training. The badge does not show which program handled the delivery, and no other clue shows a mismatch, so Unknown is the right call.";
  }

  return {
    id: `c${caseNum}-chg-${ev.index}-${kind}`,
    sourceIndex: ev.index,
    caseNum,
    isTutorial: false,
    ...cfg,
    isChanged: true,
    changeKind: kind,
    expected,
    headline: plainMovementTitle(ev),
    movementKind: ev.kind,
    movementRole: plainKindRole(ev.kind),
    timeLabel: shortTime(ev.utc),
    direction: ev.direction,
    precision,
    beforeUsd,
    deltaUsd,
    afterUsd,
    beforeText,
    deltaText,
    afterText,
    receiptAddsUp,
    receiptSlotLabel: "Training drill record",
    badgeName,
    badgeApproved,
    badgeRoleMatches,
    badgeReadable,
    badgeCode,
    badgeRole,
    scaleUsd,
    scaleText,
    scaleMatches,
    vaultFrozen,
    sealIntact,
    monitorAvailable,
    monitorOrderOk,
    monitorSeqLabel: monitorAvailable ? `Training drill #${caseNum} of 12` : "Log offline",
    monitorSlotLabel: monitorAvailable ? "Training drill slot" : "Unavailable",
    monitorTimeLabel: monitorAvailable ? shortTime(ev.utc) : "Missing",
    monitorPrevLabel: monitorAvailable
      ? `Previous ended at ${prevAfterText}`
      : "Previous balance unavailable",
    monitorGapLabel: monitorAvailable
      ? (monitorGapOverride || formatGapSec(gapSec))
      : "Gap unknown",
    monitorNote,
    focusStations,
    roomCue: getCueText(focusStations, caseNum, Boolean(cfg.isOvertime)),
    roomTell,
    signature: null,
    explorerUrl: null,
    changeSummary,
    clueShort,
    takeaway,
    explanation: precision > 2 ? `${explanation} Extra sub-cent digits are shown here because the clue difference is smaller than one cent.` : explanation,
    solanaFacts: [],
    techDetail: "Training drill case — real Solana signatures and addresses are stripped.",
  };
}

/**
 * Deterministically solve a case strictly from inspecting its focusStations
 * (which always cost <= inspectionBudget). Proves 100% fairness.
 */
export function solveCaseFromVisibleClues(c, inspectedStations = null) {
  const seen = new Set(inspectedStations || c.focusStations);
  const hasReceipt = seen.has(STATIONS.RECEIPT);
  const hasBadge = seen.has(STATIONS.BADGE);
  const hasScale = seen.has(STATIONS.SCALE);
  const hasMonitor = seen.has(STATIONS.MONITOR);

  // Check for proven contradictions first -> Suspicious
  if (hasReceipt && !c.receiptAddsUp) return VERDICTS.SUSPICIOUS;
  if (hasBadge && c.badgeReadable && !c.badgeApproved) return VERDICTS.SUSPICIOUS;
  if (hasBadge && c.badgeReadable && hasReceipt && !c.badgeRoleMatches) return VERDICTS.SUSPICIOUS;
  if (hasScale && (c.vaultFrozen || !c.sealIntact)) return VERDICTS.SUSPICIOUS;
  if (hasScale && hasReceipt && !c.scaleMatches) return VERDICTS.SUSPICIOUS;
  if (hasMonitor && c.monitorAvailable && hasReceipt && !c.monitorOrderOk) return VERDICTS.SUSPICIOUS;

  // Check for missing evidence -> Unknown
  if (hasMonitor && !c.monitorAvailable) return VERDICTS.UNKNOWN;
  if (hasBadge && !c.badgeReadable) return VERDICTS.UNKNOWN;

  return VERDICTS.NORMAL;
}

/**
 * Create a brand-new 12-case shift from history.json.
 * 6 real unchanged movements + 6 changed training cases (including at least 1 Unknown
 * and at least 2 combined two-station clues), shuffled across 3 escalating hours.
 */
const historyIndexCache = new WeakMap();

function getHistoryPool(history) {
  if (history && typeof history === "object" && historyIndexCache.has(history)) {
    return historyIndexCache.get(history);
  }
  const allEvents = Array.isArray(history?.events) ? history.events : [];
  const prevByIndex = new Map();
  const nearIds = new Set();
  for (let i = 0; i < allEvents.length; i++) {
    prevByIndex.set(allEvents[i].index, i > 0 ? allEvents[i - 1] : null);
    if (i > 0) {
      const dt = Math.abs((allEvents[i].blockTime || 0) - (allEvents[i - 1].blockTime || 0));
      const d1 = Math.abs(Number(allEvents[i].deltaUsd) || 0);
      const d0 = Math.abs(Number(allEvents[i - 1].deltaUsd) || 0);
      if (dt <= 5 && d1 >= 10 && d0 >= 10) {
        nearIds.add(allEvents[i].index);
        nearIds.add(allEvents[i - 1].index);
      }
    }
  }
  const roundEvents = allEvents.filter((e) => e.phase === "round");
  const pool = roundEvents.length >= 12 ? roundEvents : allEvents;
  const isTwoDecClean = (e) => {
    const prev = prevByIndex.get(e.index) || null;
    const bMicro = Number(e.balanceBeforeMicro);
    const dMicro = Number(e.deltaMicro);
    const aMicro = Number(e.balanceAfterMicro);
    const pMicro = prev ? Number(prev.balanceAfterMicro) : bMicro;
    return pickDisplayPrecision({
      beforeMicro: bMicro,
      deltaMicro: dMicro,
      afterMicro: aMicro,
      scaleMicro: aMicro,
      prevAfterMicro: pMicro,
    }) === 2;
  };
  const cleanPool = pool.filter(isTwoDecClean);
  const workPool = cleanPool.length >= 24 ? cleanPool : pool;
  const highlights = workPool.filter((e) => Math.abs(Number(e.deltaUsd) || 0) >= 50 || nearIds.has(e.index));
  const bigWithdrawals = workPool.filter((e) => e.direction === "out" && Math.abs(Number(e.deltaUsd) || 0) >= 5 && !highlights.includes(e));
  const smallWithdrawals = workPool.filter((e) => e.direction === "out" && Math.abs(Number(e.deltaUsd) || 0) < 5 && !highlights.includes(e));
  const notable = workPool.filter((e) => Math.abs(Number(e.deltaUsd) || 0) >= 5 && !highlights.includes(e));
  const medium = workPool.filter((e) => Math.abs(Number(e.deltaUsd) || 0) >= 1 && Math.abs(Number(e.deltaUsd) || 0) < 5);
  const cached = { totalCount: allEvents.length, prevByIndex, pool, workPool, highlights, bigWithdrawals, smallWithdrawals, notable, medium, nearIds };
  if (history && typeof history === "object") historyIndexCache.set(history, cached);
  return cached;
}

function sampleWithoutReplacement(arr, count, rng, excludeSet = null) {
  const avail = excludeSet ? arr.filter((item) => !excludeSet.has(item.index)) : arr;
  const n = avail.length;
  const out = [];
  const used = new Set();
  while (out.length < count && out.length < n) {
    const idx = Math.floor(rng() * n);
    if (!used.has(idx)) {
      used.add(idx);
      out.push(avail[idx]);
      if (excludeSet) excludeSet.add(avail[idx].index);
    }
  }
  return out;
}

function selectInterestingShiftEvents(cached, count, rng) {
  const used = new Set();
  // Opening half: clear >= $5 moves (highlights + notable withdrawals + deposits). Second half: broader pool including smaller real withdrawals.
  const firstHalfCount = Math.min(6, count);
  const hiTarget = Math.min(3, cached.highlights.length, firstHalfCount);
  const hi = sampleWithoutReplacement(cached.highlights, hiTarget, rng, used);
  const bigWdTarget = Math.min(Math.max(0, 3 - hi.filter((e) => e.direction === "out").length), cached.bigWithdrawals.length, firstHalfCount - hi.length);
  const bigWd = sampleWithoutReplacement(cached.bigWithdrawals, bigWdTarget, rng, used);
  const firstFill = sampleWithoutReplacement(cached.notable, firstHalfCount - hi.length - bigWd.length, rng, used);
  const firstHalf = shuffle([...hi, ...bigWd, ...firstFill], rng);
  const firstHiIdx = firstHalf.findIndex((e) => cached.highlights.includes(e) && Math.abs(Number(e.deltaUsd) || 0) >= 5);
  if (firstHiIdx > 0) {
    const tmp = firstHalf[0];
    firstHalf[0] = firstHalf[firstHiIdx];
    firstHalf[firstHiIdx] = tmp;
  }

  const restCount = Math.max(0, count - firstHalf.length);
  const smWdTarget = Math.min(Math.ceil(restCount * 0.5), cached.smallWithdrawals.length);
  const smWd = sampleWithoutReplacement(cached.smallWithdrawals, smWdTarget, rng, used);
  const restMid = sampleWithoutReplacement(cached.notable, Math.max(0, Math.floor((restCount - smWd.length) * 0.5)), rng, used);
  const secondHalf = [...smWd, ...restMid];
  if (secondHalf.length < restCount) {
    secondHalf.push(...sampleWithoutReplacement(cached.workPool || cached.medium, restCount - secondHalf.length, rng, used));
  }
  if (secondHalf.length < restCount) {
    secondHalf.push(...sampleWithoutReplacement(cached.pool, restCount - secondHalf.length, rng, used));
  }
  return [...firstHalf, ...shuffle(secondHalf, rng)];
}

export function getUtcDateKey(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function dailySeedFromDate(dateKey = getUtcDateKey()) {
  const str = `percolator-daily:${String(dateKey)}`;
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return (h >>> 0) || 1;
}

export function createShift(history, seed = Date.now(), options = {}) {
  const rng = makeRng(seed);
  const cached = getHistoryPool(history);
  const { totalCount, prevByIndex } = cached;
  const chosenEvents = selectInterestingShiftEvents(cached, 12, rng);

  // 6 real, 6 changed — balanced across all 3 hours (2 changed per hour)
  const hourPatterns = [
    shuffle([true, true, false, false], rng),
    shuffle([true, true, false, false], rng),
    shuffle([true, true, false, false], rng),
  ];
  const slotIsChanged = [...hourPatterns[0], ...hourPatterns[1], ...hourPatterns[2]];

  // Escalating reasoning difficulty (most faults require comparing 2 stations; no back-to-back repeats):
  // Hour 1: 1 two-station comparison + 1 non-receipt/single-station check (3 checks; direct hints only on Cases 1-2)
  // Hour 2: 1 two-station comparison + 1 missing-evidence Unknown (2 checks; sensory room cues only)
  // Hour 3: 2 two-station comparisons under blackout (2 checks; sensory room cues only)
  const unknownKinds = shuffle(["log-gap", "badge-unreadable"], rng);
  const combinedKinds = shuffle(["scale-mismatch", "role-mismatch", "order-break"], rng);
  const nonReceiptSingle = shuffle(["unlisted-badge", "vault-frozen", "seal-broken"], rng);
  const h1Single = rng() < 0.28 ? "receipt-math" : nonReceiptSingle[0];

  const hour1Kinds = shuffle([combinedKinds[0], h1Single], rng);
  const hour2Kinds = shuffle([combinedKinds[1], unknownKinds[0]], rng);
  // Pick a second distinct combined/unknown kind for Hour 3 without repeating hour2's last kind
  const h3Second = combinedKinds[0] !== hour2Kinds[1] ? combinedKinds[0] : unknownKinds[1];
  const hour3Kinds = shuffle([combinedKinds[2], h3Second], rng);
  const orderedKinds = [...hour1Kinds, ...hour2Kinds, ...hour3Kinds];
  // Guarantee no two consecutive changed cases share the same fault kind
  for (let k = 1; k < orderedKinds.length; k++) {
    if (orderedKinds[k] === orderedKinds[k - 1]) {
      const alt = ["scale-mismatch", "role-mismatch", "order-break", "log-gap", "badge-unreadable", "unlisted-badge"]
        .find((cand) => cand !== orderedKinds[k - 1] && cand !== orderedKinds[k + 1]);
      if (alt) orderedKinds[k] = alt;
    }
  }

  let kindIdx = 0;
  const cases = [];
  for (let i = 0; i < 12; i++) {
    const caseNum = i + 1;
    const cfg = hourConfig(caseNum);
    const ev = chosenEvents[i];
    const prevEv = prevByIndex.get(ev.index) || null;
    if (slotIsChanged[i]) {
      const kind = orderedKinds[kindIdx++ % orderedKinds.length];
      cases.push(buildChangedCase(ev, prevEv, totalCount, caseNum, cfg, kind, rng));
    } else {
      cases.push(buildRealCase(ev, prevEv, totalCount, caseNum, cfg, rng));
    }
  }

  return {
    seed,
    mode: options.mode || "standard",
    dailyDate: options.dailyDate || null,
    overtime: false,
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

export function createDailyShift(history, dateKey = getUtcDateKey(), options = {}) {
  const cleanDate = String(dateKey || getUtcDateKey());
  return createShift(history, dailySeedFromDate(cleanDate), {
    ...options,
    mode: "daily",
    dailyDate: cleanDate,
    includeTutorial: false,
  });
}

function overtimeConfig(caseNum) {
  const timeLimitSec = Math.max(16, 24 - Math.floor((caseNum - 1) / 3));
  return {
    hour: 3,
    hourLabel: `OVERTIME · Case #${caseNum}`,
    timeLimitSec,
    inspectionBudget: 2,
    overlapping: true,
    blackout: true,
    isOvertime: true,
  };
}

function generateOvertimeCase(shift, history) {
  const cached = getHistoryPool(history);
  const { totalCount, prevByIndex } = cached;
  const caseNum = shift.cases.length + 1;
  const rng = makeRng((shift.seed ^ Math.imul(caseNum + 17, 2654435761)) >>> 0);
  const pool = cached.highlights.length + cached.notable.length >= 12
    ? [...cached.highlights, ...cached.notable]
    : cached.pool;
  const ev = pool[Math.floor(rng() * pool.length)];
  const prevEv = prevByIndex.get(ev.index) || null;
  const cfg = overtimeConfig(caseNum);
  const isChanged = rng() < 0.56;
  if (isChanged) {
    const overtimeKinds = [
      "scale-mismatch",
      "role-mismatch",
      "order-break",
      "scale-mismatch",
      "role-mismatch",
      "order-break",
      "log-gap",
      "badge-unreadable",
      "unlisted-badge",
      "receipt-math",
      "seal-broken",
    ];
    const prevChanged = [...shift.cases].reverse().find((c) => c.isChanged);
    const filteredKinds = prevChanged
      ? overtimeKinds.filter((k) => k !== prevChanged.changeKind)
      : overtimeKinds;
    const kind = pick(filteredKinds.length ? filteredKinds : overtimeKinds, rng);
    return buildChangedCase(ev, prevEv, totalCount, caseNum, cfg, kind, rng);
  }
  return buildRealCase(ev, prevEv, totalCount, caseNum, cfg, rng);
}

export function createOvertimeShift(history, seed = Date.now(), options = {}) {
  const shift = {
    seed,
    mode: "overtime",
    dailyDate: null,
    overtime: true,
    timedMode: options.timedMode !== false,
    includeTutorial: false,
    tutorialDone: true,
    tutorialCase: null,
    cases: [],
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
  shift.cases.push(generateOvertimeCase(shift, history));
  return shift;
}

export function ensureOvertimeCase(shift, history) {
  if (!shift || !shift.overtime || shift.finished) return null;
  while (shift.cases.length <= shift.index) {
    shift.cases.push(generateOvertimeCase(shift, history));
  }
  return shift.cases[shift.index];
}

export function getActiveCase(shift) {
  if (!shift || shift.finished) return null;
  if (!shift.tutorialDone && shift.tutorialCase) return shift.tutorialCase;
  return shift.cases[shift.index] || null;
}

export function remainingInspections(shift) {
  const c = getActiveCase(shift);
  if (!c) return 0;
  return Math.max(0, c.inspectionBudget - shift.inspected.size);
}

export function inspectStation(shift, station) {
  const c = getActiveCase(shift);
  if (!c) return { ok: false, reason: "no-case" };
  if (!STATION_LIST.includes(station)) return { ok: false, reason: "unknown-station" };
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

export function submitDecision(shift, verdict, { timedOut = false, history = null } = {}) {
  const c = getActiveCase(shift);
  if (!c) return null;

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
    shift.missedClues.push(timedOut
      ? (c.retrain ? "Ran out of time (Drill case " + c.caseNum + ")" : "Ran out of time (Hour " + c.hour + ")")
      : (!c.isChanged ? "Unchanged real movement (Normal)" : c.clueShort));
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
    inspectedStations: [...shift.inspected],
    caseObj: c,
  };

  shift.results.push(outcome);
  shift.index += 1;
  shift.inspected = new Set();

  if (shift.trust <= 0) {
    shift.finished = true;
    shift.won = false;
  } else if (shift.overtime) {
    if (history) ensureOvertimeCase(shift, history);
  } else if (shift.index >= shift.cases.length) {
    shift.finished = true;
    shift.won = true;
  }

  return outcome;
}

export function gradeShift(shift) {
  if (shift.mode === "retrain") return gradeRetrain(shift);
  if (shift.overtime) {
    if (shift.score >= 15) {
      return {
        rank: "Overtime Iron Watch",
        badge: "S",
        note: `Cleared ${shift.score} blackout cases in endless Overtime before trust gave out.`,
      };
    }
    if (shift.score >= 8) {
      return {
        rank: "Overtime Specialist",
        badge: "A",
        note: `Held the blackout room for ${shift.score} cases in Overtime.`,
      };
    }
    if (shift.score >= 1) {
      return {
        rank: "Overtime Guard",
        badge: "B",
        note: `Cleared ${shift.score} case${shift.score === 1 ? "" : "s"} in Overtime before trust hit zero.`,
      };
    }
    return {
      rank: "Overtime Relieved",
      badge: "F",
      note: "Trust hit zero right away in Overtime. Compare both cued stations under the flashlight.",
    };
  }
  if (!shift.won) {
    return {
      rank: "Relieved of Duty",
      badge: "F",
      note: "Trust hit zero before sunrise. Follow the room cues and compare both stations next shift.",
    };
  }
  const total = shift.cases.length || 12;
  const pct = Math.round((shift.score / total) * 100);
  if (pct === 100) {
    return {
      rank: "Chief Night Guard",
      badge: "S",
      note: "Spotless 3-hour watch. Every real movement cleared and every planted fault caught.",
    };
  }
  if (pct >= 85) {
    return {
      rank: "Senior Watch Officer",
      badge: "A",
      note: "Sharp eyes across all three hours. You made it to sunrise with one mistake.",
    };
  }
  return {
    rank: "Night Watch Guard",
    badge: "B",
    note: "Made it to sunrise with trust left. Get all 12 right to earn the Chief rank.",
  };
}

/**
 * Simulate player archetypes across N shifts on fresh seeds to verify difficulty balance.
 * Archetypes:
 *  - "optimal", "careful", "average", "rushed", "careless", "single-clue"
 *  - "fixed-normal", "fixed-suspicious", "fixed-unknown"
 *  - "fixed-pair:receipt+badge", "fixed-pair:receipt+scale", etc.
 *  - "single-station:receipt", "single-station:badge", etc.
 */
export function simulateArchetype(history, archetype, numShifts = 2000, baseSeed = 1000) {
  let wins = 0;
  let totalScore = 0;
  let totalCases = 0;
  const rng = makeRng(baseSeed * 31 + archetype.length * 997);

  for (let i = 0; i < numShifts; i++) {
    const shift = createShift(history, (baseSeed + i) * 7919 + 13, { includeTutorial: false });
    while (!shift.finished) {
      const c = getActiveCase(shift);
      let stationsToCheck = [];
      let forcedVerdict = null;

      if (archetype === "optimal") {
        stationsToCheck = [...c.focusStations];
      } else if (archetype === "careful") {
        const cueAcc = c.hour <= 1 ? 0.96 : c.hour === 2 ? 0.80 : 0.75;
        if (rng() < cueAcc) {
          stationsToCheck = [...c.focusStations];
        } else {
          stationsToCheck = shuffle(STATION_LIST, rng).slice(0, c.inspectionBudget);
        }
      } else if (archetype === "average") {
        if (rng() < 0.62) {
          stationsToCheck = [...c.focusStations];
        } else {
          stationsToCheck = [STATIONS.RECEIPT, STATIONS.BADGE];
        }
      } else if (archetype === "rushed") {
        // Rushed player checks only 1 station (or random 2 in H1) and often misses combined clues
        if (c.hour <= 1 && rng() < 0.45) {
          stationsToCheck = shuffle(STATION_LIST, rng).slice(0, 2);
        } else {
          stationsToCheck = [pick(STATION_LIST, rng)];
        }
      } else if (archetype === "single-clue") {
        // Checks only 1 station from focusStations (never combines two clues)
        stationsToCheck = [c.focusStations[0]];
      } else if (archetype === "fixed-normal") {
        forcedVerdict = VERDICTS.NORMAL;
      } else if (archetype === "fixed-suspicious") {
        forcedVerdict = VERDICTS.SUSPICIOUS;
      } else if (archetype === "fixed-unknown") {
        forcedVerdict = VERDICTS.UNKNOWN;
      } else if (archetype.startsWith("fixed-pair:")) {
        stationsToCheck = archetype.slice("fixed-pair:".length).split("+");
      } else if (archetype.startsWith("single-station:")) {
        stationsToCheck = [archetype.slice("single-station:".length)];
      } else {
        // careless
        if (rng() < 0.6) {
          stationsToCheck = [STATIONS.RECEIPT, STATIONS.BADGE];
        } else {
          stationsToCheck = shuffle(STATION_LIST, rng).slice(0, 1 + Math.floor(rng() * 2));
        }
      }

      for (const st of stationsToCheck) {
        inspectStation(shift, st);
      }

      let verdict = forcedVerdict || solveCaseFromVisibleClues(c, shift.inspected);

      if (!forcedVerdict) {
        if (archetype === "careful" && c.hour >= 2 && rng() < (c.hour === 3 ? 0.11 : 0.06)) {
          verdict = verdict === VERDICTS.NORMAL ? VERDICTS.SUSPICIOUS : VERDICTS.NORMAL;
        } else if (archetype === "average") {
          const isCombined = c.changeKind === "scale-mismatch" || c.changeKind === "role-mismatch" || c.changeKind === "order-break";
          if (verdict === VERDICTS.UNKNOWN && rng() < 0.35) verdict = VERDICTS.SUSPICIOUS;
          else if (isCombined && rng() < 0.28) verdict = VERDICTS.NORMAL;
          else if (!c.isChanged && Math.abs(c.deltaUsd) >= 100 && rng() < 0.14) verdict = VERDICTS.SUSPICIOUS;
          else if (c.hour >= 2 && rng() < 0.10) verdict = verdict === VERDICTS.NORMAL ? VERDICTS.SUSPICIOUS : VERDICTS.NORMAL;
        } else if (archetype === "rushed") {
          if (verdict === VERDICTS.UNKNOWN && rng() < 0.5) verdict = VERDICTS.SUSPICIOUS;
          else if (rng() < 0.15) verdict = pick([VERDICTS.NORMAL, VERDICTS.SUSPICIOUS, VERDICTS.UNKNOWN], rng);
        } else if (archetype === "careless") {
          if (verdict === VERDICTS.UNKNOWN && rng() < 0.5) verdict = VERDICTS.SUSPICIOUS;
          else if (rng() < 0.12) verdict = pick([VERDICTS.NORMAL, VERDICTS.SUSPICIOUS, VERDICTS.UNKNOWN], rng);
        }
      }

      submitDecision(shift, verdict);
    }

    if (shift.won) wins++;
    totalScore += shift.score;
    totalCases += shift.cases.length;
  }

  return {
    archetype,
    shifts: numShifts,
    wins,
    winRate: +(wins / numShifts).toFixed(4),
    avgScore: +(totalScore / numShifts).toFixed(2),
  };
}

const LEAN_PIN = "https://github.com/aeyakovenko/percolator-lean/blob/54c7ebe";

export function getPercolatorProofNote(caseObj) {
  if (!caseObj) return null;
  const ck = caseObj.changeKind || null;

  // Match the decisive clue first so a code-lock, freeze, badge, or math drill never cites an unrelated theorem.
  if (ck === "seal-broken") {
    return {
      text: "AUDIT.md lists it as an assumption that nobody can upgrade a deployed program (burned upgrade authority). Separately, Never.RulesNeverChange proves a market's rules never change.",
      links: [
        { label: "AUDIT.md (No program upgrades)", url: `${LEAN_PIN}/AUDIT.md#4-what-is-assumed-about-solana` },
        { label: "Never.RulesNeverChange", url: `${LEAN_PIN}/Percolator/Core/Audit/Never.lean#L56` },
      ],
    };
  }
  if (ck === "vault-frozen") {
    return {
      text: "Real Percolator note: Lean proofs assume nobody freezes the USDC token account — Circle's freeze authority is outside the proof.",
      links: [{ label: "AUDIT.md (Frozen token accounts)", url: `${LEAN_PIN}/AUDIT.md#5-what-is-not-covered` }],
    };
  }
  if (ck === "receipt-math" || ck === "scale-mismatch" || ck === "order-break") {
    return {
      text: "Real Percolator guarantee: program records follow the vault (rising by at most what arrived, falling by at least what left) and the vault stays backed.",
      links: [
        { label: "Never.RecordsFollowTheVault", url: `${LEAN_PIN}/Percolator/Core/Audit/Never.lean#L115` },
        { label: "Headline.StaysSane", url: `${LEAN_PIN}/Percolator/Core/Audit/Headline.lean#L132` },
      ],
    };
  }
  if (ck === "unlisted-badge" || ck === "role-mismatch") {
    return {
      text: "Real Percolator guarantee: tokens leave the vault only for signers whose Core records give them up, via the deployed programs.",
      links: [
        { label: "Never.VaultFallsOnlyForSigners", url: `${LEAN_PIN}/Percolator/Core/Audit/Never.lean#L37` },
        { label: "AUDIT.md (The programs)", url: `${LEAN_PIN}/AUDIT.md#1-the-programs` },
      ],
    };
  }
  if (ck === "log-gap" || ck === "badge-unreadable") {
    return {
      text: "Real Percolator note: on-chain records follow the vault on every step, so when a local log or scanner read is missing, call Unknown instead of guessing.",
      links: [{ label: "Never.RecordsFollowTheVault", url: `${LEAN_PIN}/Percolator/Core/Audit/Never.lean#L115` }],
    };
  }

  // Real (Normal) Solana movements: point to the exact theorem line at commit 54c7ebe.
  const kind = caseObj.movementKind || (caseObj.direction === "in" ? "deposit" : "withdraw");
  if (kind === "deposit" || kind === "pool-deposit") {
    return {
      text: "Real Percolator promise: deposited USDC arrives in the vault account.",
      links: [{ label: "PayIn.TokensArrive", url: `${LEAN_PIN}/Percolator/Core/Audit/PayIn.lean#L110` }],
    };
  }
  if (kind === "pool-withdraw") {
    return {
      text: "Real Percolator promise: pool payouts leave the vault only for the pool's key holder and match the market pot record.",
      links: [
        { label: "Never.VaultFallsOnlyForSigners", url: `${LEAN_PIN}/Percolator/Core/Audit/Never.lean#L37` },
        { label: "PotPayout.Promises", url: `${LEAN_PIN}/Percolator/Core/Audit/PotPayout.lean#L116` },
      ],
    };
  }
  if (kind === "withdraw") {
    return {
      text: "Real Percolator promise: only the owner can withdraw, and enough initial margin stays behind.",
      links: [
        { label: "Never.OnlyMeTakesOutAndNamesAMatcher", url: `${LEAN_PIN}/Percolator/Core/Audit/Never.lean#L94` },
        { label: "WithdrawCollateral.LeavesTheInitialMargin", url: `${LEAN_PIN}/Percolator/Core/Audit/WithdrawCollateral.lean#L123` },
      ],
    };
  }
  if (kind === "reward-auction") {
    return {
      text: "Real Percolator note: Core keeps the vault capital, isolation, and pools accounted for. This movement is a reward-auction fee sweep.",
      links: [{ label: "Headline.StaysSane", url: `${LEAN_PIN}/Percolator/Core/Audit/Headline.lean#L132` }],
    };
  }
  return {
    text: "Real Percolator promise: Core keeps vault capital, isolation, and pools accounted for.",
    links: [{ label: "Headline.StaysSane", url: `${LEAN_PIN}/Percolator/Core/Audit/Headline.lean#L132` }],
  };
}

export function buildShiftGrid(sh) {
  if (!sh || !Array.isArray(sh.results)) return "";
  const cells = sh.results.map((r) => (r.correct ? "🟩" : "🟥"));
  const groups = [];
  for (let i = 0; i < cells.length; i += 4) groups.push(cells.slice(i, i + 4).join(""));
  return groups.join(" ");
}

export function buildShiftShareText(sh, g) {
  if (!sh || !g) return "";
  const total = sh.mode === "overtime" ? sh.results.length : sh.cases.length;
  const grid = buildShiftGrid(sh);
  const dailyUrl = "https://beautyofhelin.github.io/percolator-watch/?daily=1";
  const headline = sh.mode === "retrain"
    ? "I retrained on the traps that beat me: " + sh.score + "/" + total + " right on Percolator Watch (" + g.rank + ")"
    : sh.mode === "daily"
    ? `I caught ${sh.score}/${total} vault deliveries on Percolator Watch (Daily Shift · ${sh.dailyDate || "UTC"} UTC)`
    : sh.mode === "overtime"
      ? `I cleared ${sh.score} vault deliveries in Overtime on Percolator Watch (${g.rank})`
      : `I caught ${sh.score}/${total} vault deliveries on Percolator Watch (${g.rank})`;
  return [
    headline,
    grid,
    `Can you beat me? No wallet needed → ${dailyUrl}`,
  ].filter(Boolean).join("\n");
}


// ---------------------------------------------------------------------------
// Mistake review + Retrain drill
// After a shift, every wrong call becomes a review card (what you checked,
// which two stations decided it, the rule behind it). The Retrain drill then
// deals fresh cases of the SAME fault kinds, built from different real vault
// movements, mixed with real unchanged decoys so "always Suspicious" fails.
// No dispatcher hints, 2 checks per case, shorter clock.
// ---------------------------------------------------------------------------

export const STATION_LABELS = {
  receipt: "Receipt",
  badge: "Badge",
  scale: "Scale & Lock",
  monitor: "Chain Log",
};

const RETRAIN_LESSONS = {
  "receipt-math": "Before + change must equal after on the Receipt itself. If the slip's own math is off, it is Suspicious even when everything else looks calm.",
  "scale-mismatch": "Compare the Receipt's after total with the Scale & Lock reading. The program's records may never claim more than the vault really holds.",
  "role-mismatch": "A known program can still be on the wrong job. Read the Badge role, then check that the Receipt's action matches that role.",
  "unlisted-badge": "Only programs on the approved list may move vault funds. An unlisted name on a readable Badge is Suspicious on its own.",
  "vault-frozen": "A FROZEN USDC account is outside what the Lean proofs cover. Scale & Lock showing FROZEN is always Suspicious.",
  "seal-broken": "Deployed code must stay locked (no upgrades). An open code lock on Scale & Lock is Suspicious on its own.",
  "order-break": "The Chain Log must connect: this movement's starting total equals the last one's ending total, and time only moves forward.",
  "log-gap": "If the Chain Log is offline you cannot confirm the order. Missing evidence is Unknown, not Normal and not Suspicious.",
  "badge-unreadable": "If the Badge cannot be read you cannot confirm who acted. Missing evidence is Unknown.",
  real: "This was a real, unchanged Solana movement. When the deciding stations agree and nothing is missing, the right call is Normal.",
};

export function getRetrainLesson(changeKind) {
  return RETRAIN_LESSONS[changeKind || "real"] || RETRAIN_LESSONS.real;
}

/** Turn a finished shift's wrong calls into review entries (pure, testable). */
export function buildMistakeReview(shift) {
  if (!shift || !Array.isArray(shift.results)) return [];
  return shift.results
    .filter((r) => r && !r.isTutorial && !r.correct)
    .map((r) => {
      const c = r.caseObj || {};
      const decisive = Array.isArray(c.focusStations) ? c.focusStations : [];
      const checked = Array.isArray(r.inspectedStations) ? r.inspectedStations : [];
      const missedStations = decisive.filter((s) => !checked.includes(s));
      return {
        caseNum: r.caseNum,
        hour: r.hour,
        headline: c.headline || "Delivery",
        isChanged: Boolean(c.isChanged),
        changeKind: c.changeKind || null,
        chosen: r.chosen,
        expected: r.expected,
        timedOut: Boolean(r.timedOut),
        checked: checked.map((s) => STATION_LABELS[s] || s),
        decisive: decisive.map((s) => STATION_LABELS[s] || s),
        missed: missedStations.map((s) => STATION_LABELS[s] || s),
        clue: c.clueShort || "",
        lesson: getRetrainLesson(c.isChanged ? c.changeKind : "real"),
        proof: getPercolatorProofNote(c),
        signature: !c.isChanged && c.signature ? c.signature : null,
      };
    });
}

function retrainConfig(caseNum, level) {
  return {
    hour: 3,
    hourLabel: `RETRAIN · Case ${caseNum}`,
    timeLimitSec: Math.max(18, 30 - level * 3),
    inspectionBudget: 2,
    overlapping: true,
    blackout: level >= 2,
    isOvertime: true, // no dispatcher hints in Retrain
  };
}

/**
 * Build a Retrain drill from a finished shift's mistakes.
 * Each missed fault kind gets a fresh case built from a different real movement;
 * an equal number of real unchanged decoys is mixed in. Size 4-8.
 * level (0-3) tightens the clock and adds blackout from level 2.
 */
export function createRetrainShift(history, prevShift, seed = Date.now(), options = {}) {
  const review = buildMistakeReview(prevShift);
  if (review.length === 0) return null;
  if (!history || !Array.isArray(history.events) || history.events.length === 0) return null;
  const level = Math.max(0, Math.min(3, Number(options.level) || 0));
  const rng = makeRng(seed >>> 0);
  const cached = getHistoryPool(history);
  const { totalCount, prevByIndex } = cached;
  const usedIdx = new Set();
  for (const r of prevShift.results || []) {
    const c = r && r.caseObj;
    if (c && Number.isInteger(c.sourceIndex)) usedIdx.add(c.sourceIndex);
  }
  const kinds = review.map((m) => (m.isChanged ? m.changeKind : "real"));
  // Changed fault kinds to drill (each at least once); real misses become extra decoys.
  const faultKinds = [...new Set(kinds.filter((k) => k && k !== "real"))];
  const realMisses = kinds.filter((k) => k === "real").length;
  let changedCount = Math.max(faultKinds.length, 2);
  let realCount = Math.max(changedCount, realMisses + 1, 2);
  const total = Math.min(8, Math.max(4, changedCount + realCount));
  changedCount = Math.min(changedCount, Math.ceil(total / 2) + (faultKinds.length > total / 2 ? 1 : 0));
  realCount = total - changedCount;
  const fallbackKinds = ["scale-mismatch", "role-mismatch", "order-break", "log-gap", "badge-unreadable"];
  const drillKinds = [];
  for (let i = 0; i < changedCount; i++) {
    drillKinds.push(faultKinds.length ? faultKinds[i % faultKinds.length] : pick(fallbackKinds, rng));
  }
  const basePool = (cached.workPool && cached.workPool.length >= total ? cached.workPool : cached.pool)
    .filter((e) => !usedIdx.has(e.index));
  let events = sampleWithoutReplacement(basePool, total, rng, new Set());
  if (events.length < total) {
    const selected = new Set(events.map((e) => e.index));
    const remaining = cached.pool.filter((e) => !selected.has(e.index));
    remaining.sort((a, b) => Number(usedIdx.has(a.index)) - Number(usedIdx.has(b.index)));
    events = events.concat(remaining.slice(0, total - events.length));
  }
  if (events.length === 0) return null;
  let slots = shuffle([...drillKinds, ...Array(realCount).fill(null)], rng);
  // Avoid identical changed kinds back-to-back where possible.
  for (let k = 1; k < slots.length; k++) {
    if (slots[k] && slots[k] === slots[k - 1]) {
      const swap = slots.findIndex((s, j) => j > k && s !== slots[k]);
      if (swap > 0) { const t = slots[k]; slots[k] = slots[swap]; slots[swap] = t; }
    }
  }
  const cases = slots.map((kind, i) => {
    const caseNum = i + 1;
    const ev = events[i % events.length];
    const prevEv = prevByIndex.get(ev.index) || null;
    const cfg = retrainConfig(caseNum, level);
    const c = kind
      ? buildChangedCase(ev, prevEv, totalCount, caseNum, cfg, kind, rng)
      : buildRealCase(ev, prevEv, totalCount, caseNum, cfg, rng);
    if (kind && c.monitorAvailable) c.monitorSeqLabel = 'Training drill #' + caseNum + ' of ' + total;
    c.retrain = true;
    return c;
  });
  return {
    seed,
    mode: "retrain",
    retrainLevel: level,
    retrainKinds: [...new Set(kinds)],
    dailyDate: null,
    overtime: false,
    timedMode: options.timedMode !== false,
    includeTutorial: false,
    tutorialDone: true,
    tutorialCase: null,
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

export function gradeRetrain(shift) {
  const total = shift.cases.length;
  const misses = shift.results.filter((r) => !r.correct).length;
  if (shift.won && misses === 0) {
    return { rank: "Retrain Cleared", badge: "S", note: `All ${total} drill cases right. The traps that caught you before did not work twice.` };
  }
  if (shift.won) {
    return { rank: "Retrain Passed", badge: "A", note: `${shift.score}/${total} right. Review the cards below, then run a tighter drill.` };
  }
  return { rank: "Retrain Failed", badge: "F", note: `Trust ran out at ${shift.score}/${shift.results.length}. Read the review cards and try this level again.` };
}
