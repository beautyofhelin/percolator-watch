// Fetches real post-snapshot Solana mainnet moves for the Round 17 vault and writes data/live-cases.json.
// Read-only RPC calls only; no API keys required; never corrupts existing data/live-cases.json on RPC failure.
// The scan itself lives in src/live-scan.js and is shared with the browser.
import { readFile, writeFile, rename } from "node:fs/promises";
import { existsSync } from "node:fs";
import { shouldWriteFeed } from "../src/live-feed.js";
import { scanLiveCases } from "../src/live-scan.js";

const RPCS = [
  "https://api.mainnet-beta.solana.com",
  "https://solana-rpc.publicnode.com",
];

const DATA_DIR = new URL("../data/", import.meta.url);
const FEED_URL = new URL("../data/live-cases.json", import.meta.url);

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function rpcCall(url, method, params) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.status === 429 || res.status >= 500) {
        await sleep(Math.min(8000, 900 * Math.pow(1.7, attempt)));
        continue;
      }
      if (!res.ok) throw new Error(`${url} HTTP ${res.status}`);
      const j = await res.json();
      if (j.error) {
        if (j.error.code === 429 || String(j.error.message || "").includes("Too many")) {
          await sleep(1200 * (attempt + 1));
          continue;
        }
        throw new Error(`${url} RPC error: ${JSON.stringify(j.error)}`);
      }
      return j.result;
    } catch (err) {
      clearTimeout(timer);
      if (attempt === 4) throw err;
      await sleep(Math.min(6000, 800 * (attempt + 1)));
    }
  }
  throw new Error(`${url} retries exhausted for ${method}`);
}

async function rpcWithFallback(method, params) {
  let lastErr;
  for (const url of RPCS) {
    try {
      const result = await rpcCall(url, method, params);
      return { url, result };
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error(`All RPCs failed for ${method}`);
}

// If one RPC answers getTransaction with null, ask the other before treating it as missing.
async function rpc(method, params) {
  const first = await rpcWithFallback(method, params);
  if (method === "getTransaction" && (!first.result || !first.result.meta || !first.result.transaction?.message)) {
    for (const fallback of RPCS.filter((candidate) => candidate !== first.url)) {
      try {
        const other = await rpcCall(fallback, method, params);
        if (other?.meta && other.transaction?.message) return { url: fallback, result: other };
      } catch {
        // Keep the missing transaction pending if every RPC is unavailable.
      }
    }
  }
  return first;
}

async function main() {
  const forceWrite = process.argv.includes("--force");
  const rebuild = process.argv.includes("--rebuild");
  const round = JSON.parse(await readFile(new URL("round.json", DATA_DIR), "utf8"));
  const history = JSON.parse(await readFile(new URL("history.json", DATA_DIR), "utf8"));

  let existingFeed = null;
  if (!rebuild && existsSync(FEED_URL)) {
    try {
      existingFeed = JSON.parse(await readFile(FEED_URL, "utf8"));
    } catch {
      existingFeed = null;
    }
  }

  const scan = await scanLiveCases({
    round,
    history,
    existingFeed,
    rpc,
    sleep,
    txDelayMs: 180,
    pageDelayMs: 250,
    maxNewTransactions: 1000,
  });
  if (!scan.feed) {
    throw new Error(scan.gap
      ? "Recent vault history from the RPCs does not connect to the last recorded move"
      : "Too many new vault transactions to scan in one run");
  }
  const nextFeed = scan.feed;
  const allCases = nextFeed.cases;

  if (!forceWrite && !shouldWriteFeed(existingFeed, nextFeed, Date.now())) {
    console.log(`No material change (${allCases.length} live cases, balance $${nextFeed.liveBalanceUsd}). Skipping write.`);
    return;
  }

  const tmpUrl = new URL("../data/live-cases.json.tmp", import.meta.url);
  await writeFile(tmpUrl, JSON.stringify(nextFeed, null, 2) + "\n", "utf8");
  await rename(tmpUrl, FEED_URL);
  console.log(`Updated data/live-cases.json: ${allCases.length} live cases (+${scan.appendedCases.length} new), balance $${nextFeed.liveBalanceUsd}, reconciled=${nextFeed.reconciledToLive}`);
}

main().catch((err) => {
  console.error("Live cases sync failed (existing feed preserved):", err.message || err);
  process.exit(1);
});
