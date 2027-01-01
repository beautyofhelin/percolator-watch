import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  mergeLiveCases,
  mergeBrowserScan,
  listSignaturesSince,
  scanLiveCases,
  createBrowserRpc,
} from "../src/live-scan.js";
import { isUsableFeed } from "../src/live-feed.js";

const read = (f) => JSON.parse(readFileSync(new URL("../data/" + f, import.meta.url), "utf8"));
const round = read("round.json");
const history = read("history.json");
const feed = read("live-cases.json");

const c = (signature, slot, extra = {}) => ({ signature, slot, blockTime: slot, afterMicro: "1", ...extra });

test("mergeLiveCases drops duplicate signatures and keeps slot order", () => {
  const merged = mergeLiveCases([c("a", 1), c("b", 3)], [c("b", 3), c("c", 2), c("d", 4)]);
  assert.deepEqual(merged.map((x) => x.signature), ["a", "c", "b", "d"]);
});

test("mergeLiveCases prefers the committed copy of a duplicate", () => {
  const merged = mergeLiveCases([c("a", 1, { type: "committed" })], [c("a", 1, { type: "live" })]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].type, "committed");
});

test("mergeLiveCases ignores malformed entries", () => {
  assert.deepEqual(mergeLiveCases([null, {}, c("a", 1)], undefined).map((x) => x.signature), ["a"]);
});

test("mergeBrowserScan marks new cases and records both check times", () => {
  const last = feed.cases[feed.cases.length - 1];
  const fresh = { ...last, signature: "newsig", slot: last.slot + 10, afterMicro: "5" };
  const scan = { feed: { ...feed, cases: [...feed.cases, fresh], liveBalanceMicro: "5" } };
  const now = Date.parse("2027-01-01T12:00:00.000Z");
  const m = mergeBrowserScan(feed, scan, now);
  assert.equal(m.checked, true);
  assert.deepEqual(m.addedSignatures, ["newsig"]);
  assert.equal(m.feed.cases.length, feed.cases.length + 1);
  assert.equal(m.feed.cases.at(-1).foundInBrowser, true);
  assert.equal(m.feed.cases[0].foundInBrowser, undefined);
  assert.equal(m.feed.publishedCheckedAtUtc, feed.checkedAtUtc);
  assert.equal(m.feed.liveCheckedAtUtc, "2027-01-01T12:00:00.000Z");
  assert.equal(m.feed.reconciledToLive, true);
  assert.equal(m.feed.browserAddedCount, 1);
  assert.ok(isUsableFeed(m.feed, round.vault));
});

test("mergeBrowserScan with no new moves keeps the published cases", () => {
  const m = mergeBrowserScan(feed, { feed: { ...feed } }, Date.now());
  assert.equal(m.addedSignatures.length, 0);
  assert.deepEqual(m.feed.cases.map((x) => x.signature), feed.cases.map((x) => x.signature));
});

test("mergeBrowserScan keeps the committed feed when the scan failed", () => {
  const m = mergeBrowserScan(feed, { feed: null, gap: true });
  assert.equal(m.checked, false);
  assert.equal(m.feed, feed);
});

test("mergeBrowserScan does not duplicate a case the published feed already has", () => {
  const dup = { ...feed.cases[0] };
  const m = mergeBrowserScan(feed, { feed: { ...feed, cases: [...feed.cases, dup] } });
  assert.equal(m.feed.cases.length, feed.cases.length);
  assert.equal(m.addedSignatures.length, 0);
});

test("listSignaturesSince falls back when the RPC does not know the until signature", async () => {
  const calls = [];
  const rpc = async (method, params) => {
    calls.push(params[1]);
    if (params[1].until) throw new Error("RPC error Transaction x not found");
    return { url: "rpc", result: [
      { signature: "n2", slot: 30 },
      { signature: "n1", slot: 20 },
      { signature: "anchor", slot: 10 },
    ] };
  };
  const r = await listSignaturesSince(rpc, "vault", "anchor", 10);
  assert.equal(r.complete, true);
  assert.equal(r.fallback, true);
  assert.deepEqual(r.sigs.map((s) => s.signature), ["n1", "n2"]);
  assert.equal(calls.length, 2);
});

test("listSignaturesSince reports an incomplete short index", async () => {
  const rpc = async (method, params) => {
    if (params[1].until) throw new Error("not found");
    return { url: "rpc", result: [{ signature: "newest", slot: 50 }] };
  };
  const r = await listSignaturesSince(rpc, "vault", "anchor", 10);
  assert.equal(r.complete, false);
  assert.deepEqual(r.sigs.map((s) => s.signature), ["newest"]);
});

test("listSignaturesSince uses until when the RPC supports it", async () => {
  const rpc = async (method, params) => {
    assert.equal(params[1].until, "anchor");
    return { url: "rpc", result: [{ signature: "n1", slot: 20 }] };
  };
  const r = await listSignaturesSince(rpc, "vault", "anchor", 10);
  assert.equal(r.complete, true);
  assert.deepEqual(r.sigs.map((s) => s.signature), ["n1"]);
});

test("scanLiveCases throws when every RPC fails, so callers keep the published feed", async () => {
  const rpc = async () => { throw new Error("offline"); };
  await assert.rejects(scanLiveCases({ round, history, existingFeed: feed, rpc }));
});

test("browser RPC skips api.mainnet-beta after a 403 and does not retry it", async () => {
  const hits = [];
  const fetchFn = async (url) => {
    hits.push(url);
    if (url.includes("mainnet-beta")) return { ok: false, status: 403, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => ({ result: [] }) };
  };
  const rpc = createBrowserRpc({
    fetchFn,
    urls: ["https://api.mainnet-beta.solana.com", "https://solana-rpc.publicnode.com"],
  });
  // Force mainnet first by making publicnode fail once? Here mainnet is first and returns 403.
  await rpc("getSlot", []);
  await rpc("getSlot", []);
  assert.equal(hits.filter((u) => u.includes("mainnet-beta")).length, 1);
});
