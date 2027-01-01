// Builds data/below-floor.json: a snapshot of actively traded Solana tokens and how many
// of them trade below $0.000001. Before the #519 fix (2305864f), EwmaOracle.quoteOf refused fresh prices there.
// Source: GeckoTerminal public API (no key). If too many requests fail, the previous
// snapshot file is left untouched.

import { readFile, writeFile, rename } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { oracleViewOfText } from "../src/quote-of.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "data", "below-floor.json");
const API = process.env.BELOW_FLOOR_API ?? "https://api.geckoterminal.com/api/v2";
const PAGES = 10;
const MIN_VOLUME_USD = 10_000;
const MIN_TRADERS_24H = 10;
const LOW_LIQUIDITY_USD = 1_000;
const FLOOR = "0.000001";
const WRAPPED_SOL = "So11111111111111111111111111111111111111112";
const REQUEST_GAP_MS = Number(process.env.BELOW_FLOOR_GAP_MS ?? 2300);
const MAX_FAILED_REQUESTS = 7; // more than 10% of the 70 requests: keep the old snapshot

export const SOURCES = [
  { id: "top", label: "Top Solana pools by 24h volume", path: "/networks/solana/pools" },
  { id: "trending", label: "Trending Solana pools", path: "/networks/solana/trending_pools" },
  { id: "new", label: "Newest Solana pools", path: "/networks/solana/new_pools" },
  { id: "pumpswap", label: "Top PumpSwap pools", path: "/networks/solana/dexes/pumpswap/pools" },
  { id: "pumpfun", label: "Top Pump.fun pools", path: "/networks/solana/dexes/pump-fun/pools" },
  { id: "raydium", label: "Top Raydium pools", path: "/networks/solana/dexes/raydium/pools" },
  { id: "meteora", label: "Top Meteora pools", path: "/networks/solana/dexes/meteora/pools" },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJson(url, tries = 3) {
  let lastErr;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(12_000),
      });
      if (res.status === 429 || res.status >= 500) {
        lastErr = new Error("HTTP " + res.status);
        await sleep(2500 * (i + 1));
        continue;
      }
      if (!res.ok) throw new Error("HTTP " + res.status);
      return await res.json();
    } catch (err) {
      lastErr = err;
      await sleep(1500 * (i + 1));
    }
  }
  throw lastErr ?? new Error("request failed");
}

const num = (v) => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** Exact decimal compare of two non-negative plain decimal strings. Returns -1, 0, 1. */
export function compareDecimal(a, b) {
  const norm = (s) => {
    s = String(s).trim();
    const m = /^(\d*)(?:\.(\d*))?$/.exec(s);
    if (!m || (m[1] === "" && (m[2] ?? "") === "")) throw new Error("bad decimal " + s);
    const int = (m[1] || "0").replace(/^0+(?=\d)/, "");
    const frac = (m[2] || "").replace(/0+$/, "");
    return [int, frac];
  };
  const [ai, af] = norm(a);
  const [bi, bf] = norm(b);
  if (ai.length !== bi.length) return ai.length < bi.length ? -1 : 1;
  if (ai !== bi) return ai < bi ? -1 : 1;
  const len = Math.max(af.length, bf.length);
  const ap = af.padEnd(len, "0");
  const bp = bf.padEnd(len, "0");
  return ap === bp ? 0 : ap < bp ? -1 : 1;
}

export function isPlainDecimal(s) {
  return typeof s === "string" && /^\d+(\.\d+)?$/.test(s);
}

function poolRecord(pool, included, sourceId) {
  const a = pool.attributes ?? {};
  const baseId = pool.relationships?.base_token?.data?.id;
  const base = included.get(baseId)?.attributes ?? {};
  const mint = base.address ?? (baseId ? baseId.replace(/^solana_/, "") : null);
  const price = a.base_token_price_usd;
  if (!mint || !isPlainDecimal(price)) return null;
  const tx = a.transactions?.h24 ?? {};
  return {
    mint,
    symbol: String(base.symbol ?? "").slice(0, 24),
    name: String(base.name ?? "").slice(0, 48),
    price,
    volume24h: num(a.volume_usd?.h24) ?? 0,
    liquidityUsd: num(a.reserve_in_usd) ?? 0,
    traders24h: num(tx.unique_traders) ?? 0,
    trades24h: (num(tx.buys) ?? 0) + (num(tx.sells) ?? 0),
    pool: a.address,
    dex: pool.relationships?.dex?.data?.id ?? null,
    sources: [sourceId],
  };
}

// Token names come from public listings and can contain words this site does not print.
const BLOCKED_WORDS = new RegExp(["gr" + "ok", "cur" + "sor", "ag" + "ent", "assist" + "ant"].join("|"), "i");
export function safeLabel(text, mint) {
  const s = String(text ?? "");
  return BLOCKED_WORDS.test(s) ? `${mint.slice(0, 4)}…${mint.slice(-4)}` : s;
}

export function buildSnapshot(pages, fetchedAt) {
  const tokens = new Map();
  let poolsSeen = 0;
  for (const { sourceId, json } of pages) {
    const included = new Map((json.included ?? []).map((i) => [i.id, i]));
    for (const pool of json.data ?? []) {
      poolsSeen++;
      const rec = poolRecord(pool, included, sourceId);
      if (!rec || rec.mint === WRAPPED_SOL) continue;
      const prev = tokens.get(rec.mint);
      if (!prev) {
        tokens.set(rec.mint, rec);
      } else {
        if (!prev.sources.includes(sourceId)) prev.sources.push(sourceId);
        if (rec.volume24h > prev.volume24h) {
          const sources = prev.sources;
          tokens.set(rec.mint, { ...rec, sources });
        }
      }
    }
  }
  const all = [...tokens.values()];
  const priced = all.filter((t) => compareDecimal(t.price, "0") > 0);
  const active = priced.filter((t) => t.volume24h >= MIN_VOLUME_USD && t.traders24h >= MIN_TRADERS_24H);
  for (const t of active) {
    t.belowFloor = compareDecimal(t.price, FLOOR) < 0;
    t.lowLiquidity = t.liquidityUsd < LOW_LIQUIDITY_USD;
    const view = oracleViewOfText(t.price, true);
    t.oracleE6 = view.ok ? view.scaled.toString() : null;
    t.oracleRefused = view.ok ? view.status === "refused" : null;
    t.volume24h = Math.round(t.volume24h * 100) / 100;
    t.liquidityUsd = Math.round(t.liquidityUsd * 100) / 100;
  }
  active.sort((x, y) => compareDecimal(x.price, y.price) || y.volume24h - x.volume24h);
  const below = active.filter((t) => t.belowFloor);
  const bySource = SOURCES.map((s) => {
    const list = active.filter((t) => t.sources.includes(s.id));
    return { id: s.id, label: s.label, sampled: list.length, below: list.filter((t) => t.belowFloor).length };
  });
  return {
    schema: 1,
    fetchedAt,
    floorUsd: FLOOR,
    source: {
      name: "GeckoTerminal public API",
      base: API,
      lists: SOURCES.map((s) => ({ id: s.id, label: s.label, path: s.path, pages: PAGES })),
    },
    rules: {
      minVolume24hUsd: MIN_VOLUME_USD,
      minTraders24h: MIN_TRADERS_24H,
      lowLiquidityUsd: LOW_LIQUIDITY_USD,
      dedupe: "One entry per token mint, from the pool with the highest 24h volume.",
    },
    counts: {
      poolsSeen,
      tokensSeen: all.length,
      sampled: active.length,
      below: below.length,
      belowLowLiquidity: below.filter((t) => t.lowLiquidity).length,
      belowWithLiquidity: below.filter((t) => !t.lowLiquidity).length,
    },
    bySource,
    tokens: active.map((t) => ({
      mint: t.mint,
      symbol: t.symbol,
      name: t.name,
      price: t.price,
      volume24h: t.volume24h,
      liquidityUsd: t.liquidityUsd,
      traders24h: t.traders24h,
      trades24h: t.trades24h,
      pool: t.pool,
      dex: t.dex,
      sources: t.sources,
      belowFloor: t.belowFloor,
      lowLiquidity: t.lowLiquidity,
      oracleE6: t.oracleE6,
      oracleRefused: t.oracleRefused,
    })),
  };
}


const DS_PAIRS = "https://api.dexscreener.com/latest/dex/pairs/solana/";

/**
 * Second source for tokens under the floor: DexScreener, same pool.
 * check = "agree" (DexScreener also below), "disagree" (DexScreener at or above the floor),
 * "unlisted" (DexScreener has no price for that pool), "unavailable" (request failed).
 */
export async function crossCheckBelow(snapshot, fetcher = getJson) {
  const below = snapshot.tokens.filter((t) => t.belowFloor);
  const found = new Map();
  let failed = false;
  for (let i = 0; i < below.length; i += 30) {
    const chunk = below.slice(i, i + 30);
    try {
      const json = await fetcher(DS_PAIRS + chunk.map((t) => t.pool).join(","));
      for (const p of json.pairs ?? []) {
        if (p.pairAddress) found.set(p.pairAddress, p);
      }
    } catch (err) {
      failed = true;
      console.log("DexScreener cross-check failed: " + err.message);
    }
    if (i + 30 < below.length) await sleep(1200);
  }
  for (const t of below) {
    const p = found.get(t.pool);
    const price = p && typeof p.priceUsd === "string" && isPlainDecimal(p.priceUsd) ? p.priceUsd : null;
    t.crossPrice = price;
    t.crossLiquidityUsd = p && p.liquidity && Number.isFinite(Number(p.liquidity.usd)) ? Math.round(Number(p.liquidity.usd) * 100) / 100 : null;
    if (failed && !p) t.crossCheck = "unavailable";
    else if (price === null) t.crossCheck = "unlisted";
    else t.crossCheck = compareDecimal(price, FLOOR) < 0 ? "agree" : "disagree";
  }
  const count = (k) => below.filter((t) => t.crossCheck === k).length;
  snapshot.counts.belowAgree = count("agree");
  snapshot.counts.belowDisagree = count("disagree");
  snapshot.counts.belowUnlisted = count("unlisted");
  snapshot.counts.belowUnchecked = count("unavailable");
  snapshot.crossCheck = { name: "DexScreener public API", endpoint: DS_PAIRS + "{pool addresses}", failed };
  return snapshot;
}

function stable(snapshot) {
  const { fetchedAt, ...rest } = snapshot;
  return JSON.stringify(rest);
}

async function main() {
  const pages = [];
  let failed = 0;
  const requests = [];
  for (const s of SOURCES) for (let p = 1; p <= PAGES; p++) requests.push({ s, p });
  for (let i = 0; i < requests.length; i++) {
    const { s, p } = requests[i];
    const url = `${API}${s.path}?page=${p}&include=base_token`;
    try {
      const json = await getJson(url);
      if (!Array.isArray(json.data)) throw new Error("no data array");
      pages.push({ sourceId: s.id, json });
    } catch (err) {
      failed++;
      console.log(`Request failed: ${s.id} page ${p}: ${err.message}`);
    }
    if (failed > MAX_FAILED_REQUESTS) break; // no point continuing; the old snapshot stays
    if (i < requests.length - 1) await sleep(REQUEST_GAP_MS);
  }
  if (failed > MAX_FAILED_REQUESTS || pages.length === 0) {
    console.log(`${failed} of ${requests.length} requests failed; keeping the last good snapshot.`);
    if (!existsSync(OUT)) process.exitCode = 1;
    return;
  }
  const snapshot = buildSnapshot(pages, new Date().toISOString().replace(/\.\d{3}Z$/, "Z"));
  await crossCheckBelow(snapshot);
  snapshot.counts.requests = requests.length;
  snapshot.counts.requestsFailed = failed;
  if (snapshot.counts.sampled < 50) {
    console.log(`Only ${snapshot.counts.sampled} sampled tokens; keeping the last good snapshot.`);
    return;
  }
  if (existsSync(OUT)) {
    const prev = JSON.parse(await readFile(OUT, "utf8"));
    if (stable(prev) === stable(snapshot)) {
      console.log("Snapshot unchanged.");
      return;
    }
  }
  const tmp = OUT + ".tmp";
  await writeFile(tmp, JSON.stringify(snapshot, null, 1) + "\n");
  await rename(tmp, OUT);
  console.log(`Wrote ${OUT}: ${snapshot.counts.below} of ${snapshot.counts.sampled} sampled tokens below $${FLOOR}.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.log("Snapshot failed: " + err.message + "; keeping the last good snapshot.");
    if (!existsSync(OUT)) process.exitCode = 1;
  });
}
