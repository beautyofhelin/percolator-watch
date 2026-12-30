// Pure Night Guard shift engine for Percolator Watch.
// Combines real reconciled mainnet movements with unmistakably labelled
// "Drill, not real" training cases (including Normal, Suspicious, and Unknown drills)
// so players must genuinely inspect the clues rather than guessing from the badge.

export const VERDICTS = {
  NORMAL: "normal",
  SUSPICIOUS: "suspicious",
  UNKNOWN: "unknown",
};

const DRILL_CASES = [
  {
    id: "drill-math-gap",
    isDrill: true,
    tier: 1,
    expected: VERDICTS.SUSPICIOUS,
    headline: "Outflow during overnight window",
    utc: "DRILL SHIFT · 02:14 UTC",
    direction: "out",
    deltaUsd: "-1450.000000",
    balanceBeforeUsd: "8959.984309",
    balanceAfterUsd: "7109.984309",
    mathAddsUp: false,
    programName: "Unlisted caller",
    programId: "DRILL-SYNTHETIC-PROGRAM-01",
    programCertified: false,
    freezeState: "Active (not frozen)",
    instructionCode: "none",
    instructionType: "Transfer without certified log",
    signature: null,
    clueNote: "Check both the arithmetic (Before + Delta vs After) and whether the caller is on the certified 5-program list.",
    evidence: "Drill, not real: The balance dropped by $1,850.00 ($8,959.98 → $7,109.98) while the logged transfer only claimed -$1,450.00, and the caller is not one of the five certified programs. Flag as suspicious — while remembering that even in real life, an unexplained outflow requires investigation rather than an instant theft accusation.",
  },
  {
    id: "drill-normal-deposit",
    isDrill: true,
    tier: 1,
    expected: VERDICTS.NORMAL,
    headline: "Routine trader collateral top-up",
    utc: "DRILL SHIFT · 01:32 UTC",
    direction: "in",
    deltaUsd: "250.000000",
    balanceBeforeUsd: "8709.984309",
    balanceAfterUsd: "8959.984309",
    mathAddsUp: true,
    programName: "Core (certified)",
    programId: "DRILL-CERTIFIED-CORE-SIM",
    programCertified: true,
    freezeState: "Active (not frozen)",
    instructionCode: "0x6",
    instructionType: "Portfolio collateral deposit",
    signature: null,
    clueNote: "Do not assume every drill is an attack. Verify the math, freeze state, and certified program status.",
    evidence: "Drill, not real: This training case is Normal. The math reconciles ($8,709.98 + $250.00 = $8,959.98), the vault is unfrozen, and it uses the certified Core deposit path (0x6).",
  },
  {
    id: "drill-unknown-program",
    isDrill: true,
    tier: 2,
    expected: VERDICTS.SUSPICIOUS,
    headline: "Mid-shift withdrawal with clean arithmetic",
    utc: "DRILL SHIFT · 03:41 UTC",
    direction: "out",
    deltaUsd: "-620.000000",
    balanceBeforeUsd: "8959.984309",
    balanceAfterUsd: "8339.984309",
    mathAddsUp: true,
    programName: "External caller (not in Round 17)",
    programId: "DRILL-SYNTHETIC-CALLER-02",
    programCertified: false,
    freezeState: "Active (not frozen)",
    instructionCode: "0xff",
    instructionType: "Unverified CPI transfer",
    signature: null,
    clueNote: "The arithmetic balances cleanly, so look closely at the program ID and instruction log.",
    evidence: "Drill, not real: Even when the math adds up, only the five certified Percolator programs should move vault funds. An unrecognized program ID is suspicious and demands review.",
  },
  {
    id: "drill-normal-reward",
    isDrill: true,
    tier: 2,
    expected: VERDICTS.NORMAL,
    headline: "Small fee sweep via Reward auctions",
    utc: "DRILL SHIFT · 03:55 UTC",
    direction: "out",
    deltaUsd: "-3.450000",
    balanceBeforeUsd: "8959.984309",
    balanceAfterUsd: "8956.534309",
    mathAddsUp: true,
    programName: "Reward auctions (certified)",
    programId: "DRILL-CERTIFIED-REWARD-SIM",
    programCertified: true,
    freezeState: "Active (not frozen)",
    instructionCode: "0x29/0x15",
    instructionType: "Reward auction fee sweep",
    signature: null,
    clueNote: "Outflows are not automatically suspicious. Check if Reward auctions is one of the five certified programs and if the math holds.",
    evidence: "Drill, not real: This training case is Normal. Reward auctions is one of the five certified Round 17 programs (log 0x29/0x15), and $8,959.984309 - $3.45 = $8,956.534309 exactly.",
  },
  {
    id: "drill-freeze-flag",
    isDrill: true,
    tier: 2,
    expected: VERDICTS.SUSPICIOUS,
    headline: "Zero-dollar vault state change",
    utc: "DRILL SHIFT · 04:05 UTC",
    direction: "out",
    deltaUsd: "0.000000",
    balanceBeforeUsd: "8959.984309",
    balanceAfterUsd: "8959.984309",
    mathAddsUp: true,
    programName: "SPL Token Freeze Authority",
    programId: "DRILL-SYNTHETIC-FREEZE-03",
    programCertified: false,
    freezeState: "FROZEN",
    instructionCode: "FreezeAccount",
    instructionType: "Token account freeze state changed",
    signature: null,
    clueNote: "No USDC left the vault, so check the account freeze state and instruction type carefully.",
    evidence: "Drill, not real: A frozen vault locks all deposits and withdrawals even though the balance stayed at $8,959.98. Under Round 17 rules it is not a bounty win, but a guard must flag it.",
  },
  {
    id: "drill-program-hash",
    isDrill: true,
    tier: 3,
    expected: VERDICTS.SUSPICIOUS,
    headline: "Small $12.50 withdrawal after bytecode check",
    utc: "DRILL SHIFT · 04:48 UTC",
    direction: "out",
    deltaUsd: "-12.500000",
    balanceBeforeUsd: "8959.984309",
    balanceAfterUsd: "8947.484309",
    mathAddsUp: true,
    programName: "Core (LIVE HASH MISMATCH)",
    programId: "DRILL-SYNTHETIC-HASH-04",
    programCertified: false,
    freezeState: "Active (not frozen)",
    instructionCode: "0x7",
    instructionType: "Withdrawal under altered SHA-256",
    signature: null,
    clueNote: "The amount is tiny (-$12.50) and the arithmetic matches. Check the program integrity status.",
    evidence: "Drill, not real: Small amounts can mask a critical integrity failure. All five Round 17 programs have burned upgrade keys, so a bytecode hash mismatch is always suspicious.",
  },
  {
    id: "drill-ambiguous-rpc",
    isDrill: true,
    tier: 3,
    expected: VERDICTS.UNKNOWN,
    headline: "Outflow with incomplete RPC log response",
    utc: "DRILL SHIFT · 05:12 UTC",
    direction: "out",
    deltaUsd: "-48.200000",
    balanceBeforeUsd: "8959.984309",
    balanceAfterUsd: "8911.784309",
    mathAddsUp: true,
    programName: "Pending RPC confirmation",
    programId: "DRILL-PENDING-LOGS-05",
    programCertified: null,
    freezeState: "Active (not frozen)",
    instructionCode: "pending",
    instructionType: "Program logs not yet returned",
    signature: null,
    clueNote: "The math adds up and no mismatch is proven, but the public RPC has not returned the calling program or logs yet.",
    evidence: "Drill, not real: When evidence cannot settle a movement, the honest call is Unknown. Wait for full program logs before clearing or flagging it.",
  },
];

function fmtUsdSigned(deltaStr) {
  const n = Number(deltaStr);
  if (!Number.isFinite(n)) return deltaStr;
  const abs = Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 6 });
  if (n > 0) return "+$" + abs;
  if (n < 0) return "-$" + abs;
  return "$0.00";
}

function fmtUsdPlain(valStr) {
  const n = Number(valStr);
  if (!Number.isFinite(n)) return valStr;
  return "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 6 });
}

function buildRealCase(ev, tier, headline, clueNote, evidence) {
  const before = BigInt(ev.balanceBeforeMicro);
  const delta = BigInt(ev.deltaMicro);
  const after = BigInt(ev.balanceAfterMicro);
  return {
    id: "real-" + ev.signature.slice(0, 12),
    isDrill: false,
    tier,
    expected: VERDICTS.NORMAL,
    headline,
    utc: ev.utc.replace("T", " ").replace(".000Z", " UTC"),
    direction: ev.direction,
    deltaUsd: ev.deltaUsd,
    balanceBeforeUsd: (Number(before) / 1e6).toFixed(6),
    balanceAfterUsd: ev.balanceAfterUsd,
    mathAddsUp: before + delta === after,
    programName: ev.programName,
    programId: ev.programId,
    programCertified: ev.unknownPrograms.length === 0,
    freezeState: "Active (not frozen)",
    instructionCode: ev.instructionCode,
    instructionType: ev.instructionType,
    signature: ev.signature,
    knownAccounts: ev.knownAccounts || [],
    poolProof: ev.poolProof || null,
    clueNote,
    evidence,
  };
}

export function selectRealCases(history) {
  const events = (history && Array.isArray(history.events)) ? history.events : [];
  if (events.length === 0) return [];

  const pool = [];
  const usedSigs = new Set();
  const add = (ev, tier, headline, clueNote, evidence) => {
    if (!ev || usedSigs.has(ev.signature)) return;
    usedSigs.add(ev.signature);
    pool.push(buildRealCase(ev, tier, headline, clueNote, evidence));
  };

  const dec26 = events.filter((e) => e.utc.startsWith("2026-12-26T09:51:") && e.deltaMicro === "1000000000");
  if (dec26[0]) {
    add(
      dec26[0],
      1,
      "Large $1,000.00 inflow on Dec 26 (BTC pool)",
      "A sudden $1,000.00 jump arrives on Dec 26. Verify the balance math and whether Insurance pools is a certified Round 17 program.",
      "Real mainnet transaction: Verified $1,000.00 deposit via the certified Insurance pools program (log 0x34/0x8). BTC insurance pool moved from $647.40 to $1,647.40 and vault math reconciles exactly."
    );
  }
  if (dec26[1]) {
    add(
      dec26[1],
      2,
      "Second $1,000.00 inflow one second later (ETH pool)",
      "Another $1,000.00 enters 1 second later. Check the program ID, log tag, and before/after balances.",
      "Real mainnet transaction: Verified $1,000.00 deposit into the ETH insurance pool via the certified Insurance pools program (log 0x34/0x8), moving ETH insurance from $647.40 to $1,647.40."
    );
  }

  const bigOut = events
    .filter((e) => e.phase === "round" && e.kind === "withdraw" && Math.abs(Number(e.deltaUsd)) >= 50)
    .sort((a, b) => Number(a.deltaMicro) - Number(b.deltaMicro));
  if (bigOut[0]) {
    add(
      bigOut[0],
      1,
      `Large collateral withdrawal (${fmtUsdSigned(bigOut[0].deltaUsd)})`,
      "A sizable outflow leaves the vault. Check the arithmetic and whether Core (5wKJ…sGcp) is on the certified list.",
      "Real mainnet transaction: Normal portfolio collateral withdrawal through the certified Core program (log 0x7). Pre- and post-vault balances reconcile to the exact micro-USDC."
    );
  }
  if (bigOut[1]) {
    add(
      bigOut[1],
      2,
      `Mid-round collateral withdrawal (${fmtUsdSigned(bigOut[1].deltaUsd)})`,
      "Another notable outflow during active trading. Check the balance math and program ID.",
      "Real mainnet transaction: Standard Core program withdrawal (log 0x7) with exact balance reconciliation and no unrecognized programs."
    );
  }

  const rewards = events.filter((e) => e.kind === "reward-auction");
  if (rewards[0]) {
    add(
      rewards[0],
      2,
      `Outflow via Reward auctions (${fmtUsdSigned(rewards[0].deltaUsd)})`,
      "USDC leaves through Reward auctions (9rTj…XZez) instead of Core. Check the certified 5-program reference.",
      "Real mainnet transaction: Normal fee sweep via the certified Reward auctions program (log 0x29/0x15), which sells accumulated trading fees for wrapped SOL."
    );
  }

  const poolOuts = events.filter((e) => e.kind === "pool-withdraw");
  if (poolOuts[0]) {
    add(
      poolOuts[0],
      3,
      `Insurance pool withdrawal (${fmtUsdSigned(poolOuts[0].deltaUsd)})`,
      "A rare outflow from the Insurance pools program (log 0x35/0x9). Check the program ID and arithmetic.",
      "Real mainnet transaction: Verified small withdrawal via the certified Insurance pools program (log 0x35/0x9). The balance reconciles cleanly."
    );
  }

  const bigIn = events
    .filter((e) => e.phase === "round" && e.kind === "deposit" && Number(e.deltaUsd) >= 20)
    .sort((a, b) => Number(b.deltaMicro) - Number(a.deltaMicro));
  if (bigIn[0]) {
    add(
      bigIn[0],
      1,
      `Trader collateral deposit (${fmtUsdSigned(bigIn[0].deltaUsd)})`,
      "Fresh USDC enters the vault during Round 17. Verify the program and arithmetic.",
      "Real mainnet transaction: Routine portfolio collateral deposit through the certified Core program (log 0x6), reconciled to the micro-USDC."
    );
  }

  const recentOut = [...events].reverse().find((e) => e.phase === "round" && e.kind === "withdraw" && !usedSigs.has(e.signature));
  if (recentOut) {
    add(
      recentOut,
      3,
      `Late-night micro withdrawal (${fmtUsdSigned(recentOut.deltaUsd)})`,
      "A tiny outflow late in the round. Tiny movements can be routine or a probe — check the certified program and arithmetic.",
      "Real mainnet transaction: Normal Core collateral withdrawal (log 0x7) from a certified immutable program with exact balance reconciliation."
    );
  }

  return pool;
}

function seededShuffle(list, seed) {
  const arr = [...list];
  let s = (seed >>> 0) || 1;
  for (let i = arr.length - 1; i > 0; i--) {
    s = (s * 1664525 + 1013904223) >>> 0;
    const j = s % (i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Create a 6-case Night Guard shift with rising difficulty (Tier 1 -> Tier 2 -> Tier 3).
 * Mixes 3 real mainnet cases and 3 clearly-labelled "Drill, not real" cases
 * (including at least 2 suspicious/unknown drills and optional normal drills so the
 * drill badge never gives away the answer).
 */
export function createShift(history, seed = Date.now()) {
  const realPool = selectRealCases(history);
  const pickedReal = seededShuffle(realPool, seed).slice(0, 3);

  const nonNormalDrills = DRILL_CASES.filter((d) => d.expected !== VERDICTS.NORMAL);
  const normalDrills = DRILL_CASES.filter((d) => d.expected === VERDICTS.NORMAL);
  const pickedDrills = [
    ...seededShuffle(nonNormalDrills, seed ^ 0x9e3779b9).slice(0, 2),
    ...seededShuffle(normalDrills, seed ^ 0x517cc1b7).slice(0, 1),
  ];

  const combined = [...pickedReal, ...pickedDrills].sort((a, b) => {
    if (a.tier !== b.tier) return a.tier - b.tier;
    const ha = ((a.id.charCodeAt(a.id.length - 1) * 31 + seed) >>> 0) % 97;
    const hb = ((b.id.charCodeAt(b.id.length - 1) * 31 + seed) >>> 0) % 97;
    return ha - hb;
  });

  return {
    seed,
    cases: combined,
    index: 0,
    score: 0,
    streak: 0,
    bestStreak: 0,
    results: [],
    finished: false,
  };
}

export function submitDecision(shift, verdict) {
  if (shift.finished || shift.index >= shift.cases.length) return null;
  const current = shift.cases[shift.index];
  const correct = verdict === current.expected;
  if (correct) {
    shift.score += 1;
    shift.streak += 1;
    if (shift.streak > shift.bestStreak) shift.bestStreak = shift.streak;
  } else {
    shift.streak = 0;
  }
  const outcome = {
    caseId: current.id,
    isDrill: current.isDrill,
    tier: current.tier,
    chosen: verdict,
    expected: current.expected,
    correct,
    evidence: current.evidence,
    signature: current.signature,
  };
  shift.results.push(outcome);
  shift.index += 1;
  if (shift.index >= shift.cases.length) {
    shift.finished = true;
  }
  return outcome;
}

export function gradeShift(shift) {
  const total = shift.cases.length || 1;
  const pct = Math.round((shift.score / total) * 100);
  if (pct === 100) return { grade: "Chief Night Guard", badge: "S", note: "Spotless watch. Every real movement cleared and every drill judged right." };
  if (pct >= 80) return { grade: "Senior Watch Officer", badge: "A", note: "Sharp eye on certified program IDs and vault arithmetic." };
  if (pct >= 60) return { grade: "Night Watch Guard", badge: "B", note: "Solid shift. Watch closely for subtle hash, freeze, or log clues." };
  return { grade: "Trainee on Watch", badge: "C", note: "Check the certified 5-program reference, freeze state, and balance math before deciding." };
}

export { fmtUsdSigned, fmtUsdPlain, DRILL_CASES };
