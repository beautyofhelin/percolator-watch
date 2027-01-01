import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  seePythPrice,
  quoteOfPyth,
  oracleViewOfText,
  parseDecimalPrice,
  scaleE6Floor,
  toPlainDecimal,
  MAX_PRICE,
} from "../src/quote-of.js";
import { buildSnapshot, compareDecimal, crossCheckBelow } from "../scripts/below-floor.mjs";
import { summarize, shortPrice, log10Decimal, histogram, formatTime } from "../src/below-floor-ui.js";

// Hand-computed values from the Lean definitions:
// scaled = floor(price * 10^(expo + 6)); fresh feeds need 0 < scaled <= 1_000_000_000_000.
const cases = [
  // [price, expo, fresh, status, error, scaled]
  [50n, -8, true, "refused", "PErr.invalidParams", 0n], // $0.00000050, the example in #519
  [5n, -7, true, "refused", "PErr.invalidParams", 0n],
  [999_999n, -12, true, "refused", "PErr.invalidParams", 0n], // $0.000000999999
  [1n, -6, true, "accepted", null, 1n], // exactly $0.000001
  [1_000_000n, -12, true, "accepted", null, 1n],
  [1_000_001n, -12, true, "accepted", null, 1n],
  [1n, -18, true, "refused", "PErr.invalidParams", 0n], // smallest positive Pyth price
  [0n, -8, true, "refused", "OErr.badFeedFormat", 0n], // price = 0 is not formed
  [5n, -19, true, "refused", "OErr.badFeedFormat", 0n], // expo below -18
  [5n, 7, true, "refused", "OErr.badFeedFormat", 0n], // positive expo above 6
  [1n << 63n, -6, true, "refused", "OErr.badFeedFormat", 0n], // price bit 63 set
  [50n, -8, false, "accepted", null, 0n], // not fresh: the price check is skipped
  [1_000_000_000_000n, -6, true, "accepted", null, MAX_PRICE], // exactly $1,000,000
  [1_000_000_000_001n, -6, true, "refused", "PErr.invalidParams", 0n], // above MAX_PRICE reads as 0
  [2_000_000_000_000n, -6, true, "refused", "PErr.invalidParams", 0n], // $2,000,000, the example in #519
  [5n, -2, true, "accepted", null, 50_000n], // $0.05
  [123n, -7, true, "accepted", null, 12n], // $0.0000123 -> 12.3 -> 12
  [7n, 0, true, "accepted", null, 7_000_000n], // $7
];

test("quoteOf port matches hand-computed edge values", () => {
  for (const [price, expo, fresh, status, error, scaled] of cases) {
    const r = quoteOfPyth(price, expo, fresh);
    assert.equal(r.status, status, `${price}e${expo} fresh=${fresh}`);
    assert.equal(r.error, error, `${price}e${expo} fresh=${fresh}`);
    assert.equal(r.scaled, scaled, `${price}e${expo} scaled`);
  }
});

test("scaleE6Floor follows floor(n * 10^(expo + 6))", () => {
  assert.equal(scaleE6Floor(50n, -8), 0n);
  assert.equal(scaleE6Floor(99n, -8), 0n);
  assert.equal(scaleE6Floor(100n, -8), 1n);
  assert.equal(scaleE6Floor(199n, -8), 1n);
  assert.equal(scaleE6Floor(3n, 2), 300_000_000n);
  assert.equal(seePythPrice(50n, -8).formed, true);
});

test("typed prices are parsed exactly and mapped to the same result", () => {
  const expect = (text, status, error, scaled, fresh = true) => {
    const v = oracleViewOfText(text, fresh);
    assert.equal(v.ok, true, text);
    assert.equal(v.status, status, text);
    assert.equal(v.error, error, text);
    assert.equal(v.scaled, scaled, text);
  };
  expect("0.0000005", "refused", "PErr.invalidParams", 0n);
  expect("5e-7", "refused", "PErr.invalidParams", 0n);
  expect("$0.00000050", "refused", "PErr.invalidParams", 0n);
  expect("0.000000999999", "refused", "PErr.invalidParams", 0n);
  expect("0.000001", "accepted", null, 1n);
  expect("1e-6", "accepted", null, 1n);
  expect("0.0000019", "accepted", null, 1n);
  expect("0", "refused", "OErr.badFeedFormat", 0n);
  expect("0.0000005", "accepted", null, 0n, false);
  expect("1000000", "accepted", null, MAX_PRICE);
  expect("1000000.000001", "refused", "PErr.invalidParams", 0n);
  expect("0.05", "accepted", null, 50_000n);
  // Long GeckoTerminal decimals: rounded down into Pyth's exponent range without changing the result.
  expect("0.00000000048922540662225140504116068363608002105109088909010815609401501", "refused", "PErr.invalidParams", 0n);
  expect("27.2668425538391809897260765300830118596425187999379736547617046", "accepted", null, 27_266_842n);
  expect("2e-19", "refused", "OErr.badFeedFormat", 0n);

  assert.equal(oracleViewOfText("0.0000005").belowFloor, true);
  assert.equal(oracleViewOfText("0.000001").belowFloor, false);
  assert.equal(oracleViewOfText("-1").reason, "negative");
  assert.equal(oracleViewOfText("abc").reason, "format");
  assert.equal(oracleViewOfText("1,5").reason, "format");
  assert.equal(oracleViewOfText("").reason, "empty");
  assert.equal(parseDecimalPrice("1,000.50").price, 10005n);
  assert.equal(toPlainDecimal(5n, -7), "0.0000005");
  assert.equal(toPlainDecimal(1n, 6), "1000000");
});

test("decimal comparison is exact", () => {
  assert.equal(compareDecimal("0.000001", "0.0000010"), 0);
  assert.equal(compareDecimal("0.000000999999", "0.000001"), -1);
  assert.equal(compareDecimal("0.0000010000000000001", "0.000001"), 1);
  assert.equal(compareDecimal("10", "9.99"), 1);
});

function pool(mint, price, vol, traders, address, liq = 100) {
  return {
    pool: { attributes: { address, base_token_price_usd: price, volume_usd: { h24: String(vol) }, reserve_in_usd: String(liq), transactions: { h24: { unique_traders: traders, buys: 5, sells: 5 } } }, relationships: { base_token: { data: { id: "solana_" + mint } }, dex: { data: { id: "raydium" } } } },
    inc: { id: "solana_" + mint, attributes: { address: mint, symbol: mint.slice(0, 3), name: mint } },
  };
}

test("snapshot builder applies the activity rules and exact floor test", () => {
  const rows = [
    pool("MintAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA1", "0.0000005", 20000, 50, "PoolA"),
    pool("MintAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA2", "0.000001", 20000, 50, "PoolB"),
    pool("MintAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA3", "0.0000009", 500, 50, "PoolC"),
    pool("MintAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA4", "0.0000009", 50000, 3, "PoolD"),
    pool("MintAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA1", "0.0000006", 30000, 60, "PoolE"),
    pool("MintAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA5", "2.5", 90000, 80, "PoolF"),
  ];
  const json = { data: rows.map((r) => r.pool), included: rows.map((r) => r.inc) };
  const snap = buildSnapshot([{ sourceId: "top", json }], "2027-01-01T00:00:00Z");
  assert.equal(snap.counts.tokensSeen, 5);
  assert.equal(snap.counts.sampled, 3);
  assert.equal(snap.counts.below, 1);
  const a = snap.tokens.find((t) => t.mint.endsWith("1"));
  assert.equal(a.pool, "PoolE");
  assert.equal(a.belowFloor, true);
  assert.equal(snap.tokens.find((t) => t.mint.endsWith("2")).belowFloor, false);
});

test("cross-check labels DexScreener agreement", async () => {
  const snap = { counts: {}, tokens: [
    { pool: "P1", belowFloor: true },
    { pool: "P2", belowFloor: true },
    { pool: "P3", belowFloor: true },
    { pool: "P4", belowFloor: false },
  ] };
  await crossCheckBelow(snap, async () => ({ pairs: [
    { pairAddress: "P1", priceUsd: "0.0000004", liquidity: { usd: 10 } },
    { pairAddress: "P2", priceUsd: "0.001" },
  ] }));
  assert.equal(snap.tokens[0].crossCheck, "agree");
  assert.equal(snap.tokens[1].crossCheck, "disagree");
  assert.equal(snap.tokens[2].crossCheck, "unlisted");
  assert.equal(snap.tokens[3].crossCheck, undefined);
  assert.equal(snap.counts.belowAgree, 1);
  assert.equal(snap.counts.belowDisagree, 1);
  assert.equal(snap.counts.belowUnlisted, 1);
});

test("display helpers", () => {
  assert.equal(shortPrice("0.000000071157765"), "0.00000007115");
  assert.equal(shortPrice("0.0000009999999"), "0.0000009999");
  assert.equal(shortPrice("12.5"), "12.5");
  assert.ok(Math.abs(log10Decimal("0.000001") + 6) < 1e-9);
  assert.ok(Math.abs(log10Decimal("100") - 2) < 1e-9);
  assert.equal(formatTime("2027-01-01T14:49:27.000Z"), "2027-01-01 14:49:27 UTC");
  const bins = histogram([{ price: "0.0000005" }, { price: "0.000001" }, { price: "3" }]);
  assert.equal(bins.reduce((a, b) => a + b.count, 0), 3);
});

test("committed snapshot numbers are consistent with its token list", async () => {
  const snap = JSON.parse(await readFile(new URL("../data/below-floor.json", import.meta.url), "utf8"));
  const s = summarize(snap);
  assert.equal(snap.counts.sampled, s.sampled);
  assert.equal(snap.counts.below, s.below);
  assert.equal(snap.counts.belowAgree, s.agree);
  assert.equal(snap.counts.belowDisagree, s.disagree);
  assert.equal(s.agree + s.disagree + s.unlisted + s.unchecked, s.below);
  const mints = new Set(snap.tokens.map((t) => t.mint));
  assert.equal(mints.size, snap.tokens.length);
  for (const t of snap.tokens) {
    assert.ok(t.volume24h >= snap.rules.minVolume24hUsd);
    assert.ok(t.traders24h >= snap.rules.minTraders24h);
    assert.equal(t.belowFloor, compareDecimal(t.price, "0.000001") < 0);
    const v = oracleViewOfText(t.price, true);
    assert.equal(v.ok, true);
    assert.equal(v.status === "refused", t.belowFloor, `${t.symbol} ${t.price}`);
    assert.equal(t.oracleRefused, t.belowFloor);
  }
  for (const src of snap.bySource) {
    const list = snap.tokens.filter((t) => t.sources.includes(src.id));
    assert.equal(src.sampled, list.length);
    assert.equal(src.below, list.filter((t) => t.belowFloor).length);
  }
});
