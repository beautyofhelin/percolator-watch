// Shared parser, classifier, invariant checker, and freshness evaluator for Live Cases.
// Works in both Node (scripts/live-cases.mjs, tests) and the browser (src/live-cases-ui.js).

export const MAX_LIVE_CASES = 100;
export const FEED_STALE_MS = 12 * 60 * 60 * 1000; // 12 hours (2 missed 6-hour heartbeats)
export const FEED_HEARTBEAT_MS = 6 * 60 * 60 * 1000; // refresh checkedAtUtc at most every 6 hours when idle
export const LEAN_COMMIT = "54c7ebe";
export const LEAN_BASE = `https://github.com/aeyakovenko/percolator-lean/blob/${LEAN_COMMIT}`;

export const KNOWN_SYSTEM_PROGRAMS = new Set([
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
  "11111111111111111111111111111111",
  "ComputeBudget111111111111111111111111111111",
  "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL",
]);

// Which Percolator program IDs are authorized to produce each movement kind
const ALLOWED_PROGRAM_BY_KIND = {
  deposit: ["core"],
  withdraw: ["core"],
  "pool-deposit": ["insurance"],
  "pool-withdraw": ["insurance"],
  "pool-other": ["insurance"],
  "reward-auction": ["reward"],
};

// Instruction tags whose first hex argument carries the micro-USDC transfer amount
const AMOUNT_LOG_TAGS = new Set(["0x6", "0x7", "0x34", "0x35", "0x29"]);

export function fmtMicroUsd(micro) {
  const n = typeof micro === "bigint" ? micro : BigInt(String(micro));
  const neg = n < 0n;
  const abs = neg ? -n : n;
  const whole = abs / 1000000n;
  const frac = (abs % 1000000n).toString().padStart(6, "0");
  return (neg ? "-" : "") + whole.toString() + "." + frac;
}

export function fmtSignedUsd(micro) {
  const n = typeof micro === "bigint" ? micro : BigInt(String(micro));
  const base = fmtMicroUsd(n);
  return n > 0n ? "+" + base : base;
}

export function classifyPercolatorMove(percolatorIds, logTags, deltaMicro) {
  const delta = typeof deltaMicro === "bigint" ? deltaMicro : BigInt(String(deltaMicro));
  const has = (t) => logTags.includes(t);

  if (percolatorIds.includes("insurance")) {
    if (has("0x34") && has("0x18")) {
      return { code: "0x34/0x18", type: "Buffer pool deposit", kind: "pool-deposit", category: "deposit" };
    }
    if (has("0x34") && has("0x8")) {
      return { code: "0x34/0x8", type: "Insurance pool deposit", kind: "pool-deposit", category: "deposit" };
    }
    if (has("0x35") && has("0x9")) {
      return { code: "0x35/0x9", type: "Insurance pool withdrawal", kind: "pool-withdraw", category: "withdrawal" };
    }
    return {
      code: logTags.join("/") || "unparsed",
      type: delta > 0n ? "Insurance program deposit" : "Insurance program withdrawal",
      kind: "pool-other",
      category: delta > 0n ? "deposit" : "withdrawal",
    };
  }

  if (percolatorIds.includes("reward")) {
    if (has("0x29") && has("0x15")) {
      return { code: "0x29/0x15", type: "Reward auction fee sweep", kind: "reward-auction", category: "fee" };
    }
    return {
      code: logTags.join("/") || "unparsed",
      type: "Reward auction transfer",
      kind: "reward-auction",
      category: "fee",
    };
  }

  if (percolatorIds.includes("core")) {
    if (delta > 0n && has("0x5") && has("0x6")) {
      return { code: "0x5/0x6", type: "Open portfolio and deposit", kind: "deposit", category: "deposit" };
    }
    if (delta > 0n && has("0x6")) {
      return { code: "0x6", type: "Portfolio collateral deposit", kind: "deposit", category: "deposit" };
    }
    if (delta < 0n && has("0x7") && has("0x13")) {
      return { code: "0x7/0x13", type: "Withdraw and close portfolio", kind: "withdraw", category: "withdrawal" };
    }
    if (delta < 0n && has("0x7")) {
      return { code: "0x7", type: "Portfolio collateral withdrawal", kind: "withdraw", category: "withdrawal" };
    }
  }

  return {
    code: logTags.join("/") || "unparsed",
    type: delta > 0n ? "Unclassified inflow" : "Unclassified outflow",
    kind: "other",
    category: "other",
  };
}

/**
 * Parse structured hex Program log lines such as:
 * "Program log: 0x6, 0x86470, 0x0, 0x0, 0x0"
 * Returns { logTags, parsedLogs, loggedAmountMicro, loggedAmountTag }
 */
const INFLOW_LOG_TAGS = new Set(["0x6", "0x34"]);
const OUTFLOW_LOG_TAGS = new Set(["0x7", "0x35", "0x29"]);

export function parseProgramLogs(logMessages = []) {
  const programLogs = (logMessages || []).filter((l) => typeof l === "string" && l.startsWith("Program log:"));
  const logTags = [];
  const parsedLogs = [];
  const amountLogs = [];
  let loggedAmountMicro = null;
  let loggedAmountTag = null;

  for (const line of programLogs) {
    const body = line.slice("Program log:".length).trim();
    const parts = body.split(",").map((p) => p.trim());
    const tag = parts[0] || "";
    if (/^0x[0-9a-f]+$/i.test(tag)) {
      const normTag = tag.toLowerCase();
      logTags.push(normTag);
      const hexArgs = parts.slice(1).filter((p) => /^0x[0-9a-f]+$/i.test(p));
      parsedLogs.push({ tag: normTag, raw: body, args: hexArgs });
      if (AMOUNT_LOG_TAGS.has(normTag) && hexArgs.length >= 1) {
        try {
          const amt = BigInt(hexArgs[0]).toString();
          amountLogs.push({ tag: normTag, amountMicro: amt });
          if (loggedAmountMicro === null) {
            loggedAmountMicro = amt;
            loggedAmountTag = normTag;
          }
        } catch {
          // ignore unparseable hex
        }
      }
    }
  }

  return { logTags, parsedLogs, amountLogs, loggedAmountMicro, loggedAmountTag };
}

function makeTheorem(name, file, line) {
  return {
    name,
    file,
    line,
    url: `${LEAN_BASE}/${file}#L${line}`,
  };
}

export function leanSpecForKind(kind) {
  switch (kind) {
    case "deposit": {
      const theorems = [makeTheorem("PayIn.TokensArrive", "Percolator/Core/Audit/PayIn.lean", 110)];
      return {
        title: "Deposit Arrival & Conservation",
        summary: "Core proves deposited USDC arrives in the vault account and credits the matching portfolio without draining other traders.",
        file: `${theorems[0].file}#L${theorems[0].line}`,
        url: theorems[0].url,
        theorems,
      };
    }
    case "withdraw": {
      const theorems = [
        makeTheorem("WithdrawCollateral.LeavesTheInitialMargin", "Percolator/Core/Audit/WithdrawCollateral.lean", 123),
        makeTheorem("Never.OnlyMeTakesOutAndNamesAMatcher", "Percolator/Core/Audit/Never.lean", 94),
      ];
      return {
        title: "Signer-Only Withdrawal & Initial Margin",
        summary: "Core proves only the portfolio owner can withdraw free collateral, and enough initial margin stays behind.",
        file: `${theorems[0].file}#L${theorems[0].line}`,
        url: theorems[0].url,
        theorems,
      };
    }
    case "pool-deposit": {
      const theorems = [makeTheorem("PayIn.TokensArrive", "Percolator/Core/Audit/PayIn.lean", 110)];
      return {
        title: "Pool Deposit Arrival",
        summary: "Deposited insurance or buffer USDC arrives in the vault account under pool share accounting.",
        file: `${theorems[0].file}#L${theorems[0].line}`,
        url: theorems[0].url,
        theorems,
      };
    }
    case "pool-withdraw":
    case "pool-other": {
      const theorems = [
        makeTheorem("PotPayout.Promises", "Percolator/Core/Audit/PotPayout.lean", 116),
        makeTheorem("Never.VaultFallsOnlyForSigners", "Percolator/Core/Audit/Never.lean", 37),
      ];
      return {
        title: "Signer-Only Pool Payouts",
        summary: "Pool payouts leave the vault only for the pool key holder and reconcile to the market pot record.",
        file: `${theorems[0].file}#L${theorems[0].line}`,
        url: theorems[0].url,
        theorems,
      };
    }
    case "reward-auction": {
      const theorems = [makeTheorem("EveryBidderPaid.EveryBidderIsPaid", "Percolator/Reward/Audit/EveryBidderPaid.lean", 145)];
      return {
        title: "Reward Auction Payouts",
        summary: "The reward program proves every reward auction bidder is paid under the auction rules.",
        file: `${theorems[0].file}#L${theorems[0].line}`,
        url: theorems[0].url,
        theorems,
      };
    }
    default: {
      const theorems = [makeTheorem("Never.RecordsFollowTheVault", "Percolator/Core/Audit/Never.lean", 115)];
      return {
        title: "Records Follow the Vault",
        summary: "Public logs did not match a standard Percolator transfer tag; inspect the raw transaction on Solana Explorer.",
        file: `${theorems[0].file}#L${theorems[0].line}`,
        url: theorems[0].url,
        theorems,
      };
    }
  }
}

/**
 * Decode, classify, and check invariants for a single Solana jsonParsed transaction.
 */
export function classifyLiveTransaction(tx, sigInfo, ctx) {
  const {
    vault,
    progByAddr,
    acctByAddr,
    prevBalanceMicro,
    prevBlockTime,
    prevSlot,
    caseNumber,
  } = ctx;

  if (!tx || !tx.meta || !tx.transaction?.message) {
    return { status: "missing", signature: sigInfo?.signature || null, slot: sigInfo?.slot ?? null };
  }
  if (tx.meta.err) {
    return { status: "failed", signature: sigInfo?.signature || null, slot: sigInfo?.slot ?? tx.slot ?? null };
  }

  const staticKeys = (tx.transaction.message.accountKeys || []).map((k) => (typeof k === "string" ? k : k.pubkey));
  const loadedWritable = (tx.meta.loadedAddresses?.writable || []).map((k) => (typeof k === "string" ? k : k.pubkey));
  const loadedReadonly = (tx.meta.loadedAddresses?.readonly || []).map((k) => (typeof k === "string" ? k : k.pubkey));
  const keys = [...staticKeys, ...loadedWritable, ...loadedReadonly];
  const vaultIdx = keys.indexOf(vault);
  const preObj = (tx.meta.preTokenBalances || []).find((b) => b.accountIndex === vaultIdx);
  const postObj = (tx.meta.postTokenBalances || []).find((b) => b.accountIndex === vaultIdx);
  if (!preObj && !postObj) {
    return { status: "no-vault-balance", signature: sigInfo?.signature || null, slot: sigInfo?.slot ?? tx.slot ?? null };
  }

  const pre = preObj ? BigInt(preObj.uiTokenAmount.amount) : 0n;
  const post = postObj ? BigInt(postObj.uiTokenAmount.amount) : 0n;
  const delta = post - pre;

  if (delta === 0n) {
    return {
      status: "zero-delta",
      signature: sigInfo?.signature || null,
      slot: sigInfo?.slot ?? tx.slot ?? null,
      beforeMicro: pre.toString(),
      afterMicro: post.toString(),
    };
  }

  const progIds = new Set();
  for (const ix of tx.transaction.message.instructions || []) {
    if (ix.programId) progIds.add(ix.programId);
  }
  for (const g of tx.meta.innerInstructions || []) {
    for (const ix of g.instructions || []) {
      if (ix.programId) progIds.add(ix.programId);
    }
  }

  const percolatorProgs = [...progIds].filter((id) => progByAddr.has(id)).map((id) => progByAddr.get(id));
  const unknownPrograms = [...progIds].filter((id) => !progByAddr.has(id) && !KNOWN_SYSTEM_PROGRAMS.has(id));
  const knownAccounts = keys.filter((k) => acctByAddr.has(k)).map((k) => acctByAddr.get(k).id);

  const { logTags, amountLogs, loggedAmountMicro, loggedAmountTag } = parseProgramLogs(tx.meta.logMessages || []);
  const classified = classifyPercolatorMove(
    percolatorProgs.map((p) => p.id),
    logTags,
    delta
  );

  const topPercolator =
    (tx.transaction.message.instructions || []).map((ix) => progByAddr.get(ix.programId)).find(Boolean) ||
    percolatorProgs[0] ||
    null;

  const slot = sigInfo?.slot ?? tx.slot ?? 0;
  const blockTime = sigInfo?.blockTime ?? tx.blockTime ?? null;
  const signature = sigInfo?.signature || tx.transaction?.signatures?.[0] || "";

  const prevBal = prevBalanceMicro !== null && prevBalanceMicro !== undefined ? BigInt(String(prevBalanceMicro)) : null;
  const chainContinuous = prevBal === null ? true : pre === prevBal;
  const chainGapMicro = prevBal === null ? "0" : (pre - prevBal).toString();

  const orderMonotonic =
    (prevBlockTime == null || blockTime == null || blockTime >= prevBlockTime) &&
    (prevSlot == null || slot >= prevSlot);

  const allowedIds = ALLOWED_PROGRAM_BY_KIND[classified.kind] || [];
  const programAllowed =
    Boolean(topPercolator) &&
    unknownPrograms.length === 0 &&
    (classified.kind === "other" ? false : allowedIds.includes(topPercolator.id));

  const absDelta = delta < 0n ? -delta : delta;
  let logDeltaMatched = null; // null = not logged / cannot check
  let effectiveLoggedMicro = loggedAmountMicro;
  let effectiveLoggedTag = loggedAmountTag;
  if (amountLogs.length === 1) {
    logDeltaMatched = BigInt(amountLogs[0].amountMicro) === absDelta;
  } else if (amountLogs.length > 1) {
    let signedNet = 0n;
    let unsignedSum = 0n;
    for (const entry of amountLogs) {
      const a = BigInt(entry.amountMicro);
      unsignedSum += a;
      if (INFLOW_LOG_TAGS.has(entry.tag)) signedNet += a;
      else if (OUTFLOW_LOG_TAGS.has(entry.tag)) signedNet -= a;
    }
    if (signedNet === delta) {
      logDeltaMatched = true;
      effectiveLoggedMicro = absDelta.toString();
      effectiveLoggedTag = amountLogs.map((e) => e.tag).join("+");
    } else if (unsignedSum === absDelta) {
      logDeltaMatched = true;
      effectiveLoggedMicro = unsignedSum.toString();
      effectiveLoggedTag = amountLogs.map((e) => e.tag).join("+");
    } else {
      logDeltaMatched = false;
    }
  }

  let expectedVerdict = "normal";
  let verdictReason =
    "Vault math connects to the previous balance with zero gap, runs in forward slot order, and comes from a verified Round 17 Percolator program.";

  if (!chainContinuous) {
    expectedVerdict = "suspicious";
    verdictReason = `Vault pre-balance ($${fmtMicroUsd(pre)}) does not match the previous recorded balance ($${fmtMicroUsd(prevBal)}): gap of ${fmtSignedUsd(BigInt(chainGapMicro))} USDC.`;
  } else if (!orderMonotonic) {
    expectedVerdict = "suspicious";
    verdictReason = "Transaction slot or block time is earlier than the previous recorded vault movement.";
  } else if (unknownPrograms.length > 0) {
    expectedVerdict = "suspicious";
    verdictReason = `An unlisted program (${unknownPrograms[0]}) appeared in this vault transaction.`;
  } else if (classified.kind === "other" || !topPercolator) {
    expectedVerdict = "unknown";
    verdictReason = "Public logs did not match a standard Percolator deposit, withdrawal, pool, or reward instruction. Inspect the raw transaction on Solana Explorer.";
  } else if (!programAllowed) {
    expectedVerdict = "suspicious";
    verdictReason = `Program ${topPercolator.name} is not the expected Round 17 program for a ${classified.type.toLowerCase()}.`;
  } else if (logDeltaMatched === false) {
    expectedVerdict = "unknown";
    verdictReason = `Instruction log ${loggedAmountTag} reported $${fmtMicroUsd(loggedAmountMicro)} USDC, which differs from the vault token delta ($${fmtMicroUsd(absDelta)} USDC). Could be a multi-transfer or fee-adjusted call; inspect the raw transaction.`;
  } else if (logDeltaMatched === true) {
    verdictReason = `Reconciles to the exact micro-USDC with zero gap, verified Round 17 program (${topPercolator.name}), and on-chain log ${loggedAmountTag} matches the vault token delta ($${fmtMicroUsd(absDelta)}).`;
  }

  const leanSpec = leanSpecForKind(classified.kind);

  return {
    status: "ok",
    caseData: {
      caseNumber: caseNumber ?? null,
      signature,
      slot,
      blockTime,
      utc: blockTime ? new Date(blockTime * 1000).toISOString() : null,
      direction: delta > 0n ? "in" : "out",
      kind: classified.kind,
      category: classified.category,
      type: classified.type,
      code: classified.code,
      beforeMicro: pre.toString(),
      afterMicro: post.toString(),
      deltaMicro: delta.toString(),
      beforeUsd: fmtMicroUsd(pre),
      afterUsd: fmtMicroUsd(post),
      deltaUsd: fmtSignedUsd(delta),
      prevBalanceMicro: prevBal !== null ? prevBal.toString() : null,
      prevBlockTime: prevBlockTime ?? null,
      prevSlot: prevSlot ?? null,
      gapSec: prevBlockTime != null && blockTime != null ? blockTime - prevBlockTime : null,
      programId: topPercolator ? topPercolator.id : null,
      programName: topPercolator ? topPercolator.name : "Unknown program",
      programAddress: topPercolator ? topPercolator.address : null,
      percolatorPrograms: percolatorProgs.map((p) => p.id),
      unknownPrograms,
      knownAccounts,
      logTags,
      loggedAmountTag: effectiveLoggedTag,
      loggedAmountMicro: effectiveLoggedMicro,
      invariants: {
        chainContinuous,
        chainGapMicro,
        orderMonotonic,
        programAllowed,
        logDeltaMatched,
      },
      expectedVerdict,
      verdictReason,
      leanSpec,
      explorerUrl: `https://explorer.solana.com/tx/${signature}`,
      solscanUrl: `https://solscan.io/tx/${signature}`,
    },
  };
}

export function trimLiveCases(cases, maxCases = MAX_LIVE_CASES) {
  if (!Array.isArray(cases)) return [];
  if (cases.length <= maxCases) return cases.slice();
  return cases.slice(cases.length - maxCases);
}

export function formatRelativeAge(ageMs) {
  if (!Number.isFinite(ageMs) || ageMs < 0) return "just now";
  const sec = Math.floor(ageMs / 1000);
  if (sec < 45) return "just now";
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  const remMin = min % 60;
  if (hr < 24) return remMin > 0 ? `${hr}h ${remMin}m ago` : `${hr}h ago`;
  const days = Math.floor(hr / 24);
  return `${days}d ago`;
}

export function evaluateFeedStatus(feed, nowMs = Date.now()) {
  if (!feed || typeof feed !== "object" || !Array.isArray(feed.cases)) {
    return {
      state: "error",
      isStale: true,
      ageMs: null,
      ageLabel: "unavailable",
      newCount: 0,
      lastCheckedUtc: null,
      message: "Live cases feed could not be loaded. Check your connection or inspect the vault directly on Solana Explorer.",
    };
  }

  const checkedMs = feed.checkedAtUtc ? Date.parse(feed.checkedAtUtc) : NaN;
  const ageMs = Number.isFinite(checkedMs) ? Math.max(0, nowMs - checkedMs) : null;
  const isStale = ageMs === null || ageMs > FEED_STALE_MS;
  const ageLabel = ageMs === null ? "unknown" : formatRelativeAge(ageMs);
  const newCount = feed.cases.length;

  if (newCount === 0) {
    return {
      state: isStale ? "stale" : "empty",
      isStale,
      ageMs,
      ageLabel,
      newCount: 0,
      lastCheckedUtc: feed.checkedAtUtc || null,
      message: isStale
        ? `Automated feed has not updated for ${ageLabel}. No post-snapshot moves were recorded before it paused.`
        : "No new balance-changing vault moves have occurred since the reconciled snapshot.",
    };
  }

  return {
    state: isStale ? "stale" : "ok",
    isStale,
    ageMs,
    ageLabel,
    newCount,
    lastCheckedUtc: feed.checkedAtUtc || null,
    message: isStale
      ? `Showing ${newCount} real post-snapshot ${newCount === 1 ? "move" : "moves"}, but the automated feed has not updated for ${ageLabel}.`
      : `${newCount} real post-snapshot ${newCount === 1 ? "move" : "moves"} synced from Solana mainnet.`,
  };
}

/**
 * Decide whether the new feed should overwrite the existing feed on disk.
 * Always writes when cases, live balance, reconciliation, or anchor changed;
 * also refreshes heartbeat checkedAtUtc at most once per FEED_HEARTBEAT_MS so the staleness indicator stays accurate.
 */
export function shouldWriteFeed(existingFeed, nextFeed, nowMs = Date.now()) {
  if (!existingFeed || typeof existingFeed !== "object") return true;
  const stripVolatile = (f) => ({
    vault: f.vault,
    lastScannedSignature: f.lastScannedSignature,
    snapshotAnchor: f.snapshotAnchor,
    liveBalanceMicro: f.liveBalanceMicro,
    reconciledToLive: f.reconciledToLive,
    totalPostSnapshotCount: f.totalPostSnapshotCount,
    cases: f.cases,
    stats: f.stats,
  });
  if (JSON.stringify(stripVolatile(existingFeed)) !== JSON.stringify(stripVolatile(nextFeed))) {
    return true;
  }
  const prevMs = existingFeed.checkedAtUtc ? Date.parse(existingFeed.checkedAtUtc) : 0;
  if (!Number.isFinite(prevMs) || nowMs - prevMs >= FEED_HEARTBEAT_MS) {
    return true;
  }
  return false;
}

/** Accept a feed only when every case contains the fields the desk needs to render. */
export function isUsableFeed(feed, vault = null) {
  if (!feed || typeof feed !== "object" || feed.schemaVersion !== 1 || !Array.isArray(feed.cases)) return false;
  if (vault && feed.vault !== vault) return false;
  const integer = (v) => typeof v === "string" && /^-?\d+$/.test(v);
  if (!feed.snapshotAnchor || !integer(feed.snapshotAnchor.balanceMicro) || !integer(feed.liveBalanceMicro)) return false;
  const seen = new Set();
  for (const c of feed.cases) {
    if (!c || typeof c !== "object" || typeof c.signature !== "string" || !c.signature || seen.has(c.signature)) return false;
    seen.add(c.signature);
    for (const key of ["beforeMicro", "afterMicro", "deltaMicro"]) {
      if (!integer(c[key])) return false;
    }
    if (c.prevBalanceMicro != null && !integer(c.prevBalanceMicro)) return false;
    if (!c.invariants || typeof c.invariants !== "object") return false;
    if (c.invariants.chainGapMicro != null && !integer(c.invariants.chainGapMicro)) return false;
    if (!["normal", "suspicious", "unknown"].includes(c.expectedVerdict)) return false;
    if (c.logTags != null && !Array.isArray(c.logTags)) return false;
    if (c.unknownPrograms != null && !Array.isArray(c.unknownPrograms)) return false;
  }
  return true;
}
