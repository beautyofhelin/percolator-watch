import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { validSnapshot, scanMainnet } from "../src/chain.js";

const load = async (p) => JSON.parse(await readFile(new URL(p, import.meta.url), "utf8"));

test("round data lists the five programs, eight prize accounts and the keeper", async () => {
  const r = await load("../data/round.json");
  assert.equal(r.programs.length, 5);
  assert.equal(r.prizes.length, 8);
  assert.equal(r.vault, "5fiD8HZDYPCJAzj3uZ4Hqnt4GDV2fGYn4m52GQCj23zz");
  assert.equal(r.keeper.address, "5cX3B9HVNdiTViB32JpfVoyWpU9v6gn5MhhbUt5qXeCp");
  const sum = r.prizes.reduce((s, p) => s + Math.round(Number(p.startUsd.replace(",", "")) * 100), 0);
  assert.equal(sum, 650400);
  for (const p of r.programs) assert.match(p.sha256, /^[0-9a-f]{64}$/);
});

test("snapshot is valid and records burned authorities and matching hashes", async () => {
  const s = await load("../data/snapshot.json");
  assert.equal(validSnapshot(s), true);
  assert.equal(s.vault.mint, "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
  assert.ok(BigInt(s.vault.amount) > 0n);
  for (const p of s.programs) {
    assert.equal(p.owner, "BPFLoaderUpgradeab1e11111111111111111111111");
    assert.ok(p.authorityOption === 0 || p.authorityOption === 1);
    assert.equal(p.burned, p.authorityOption === 0);
    assert.equal(p.hashMatches, p.liveSha256 === p.certifiedSha256);
  }
  const ids = s.accounts.map((a) => a.id);
  assert.ok(ids.includes("keeper"));
  for (const a of s.accounts) assert.equal(typeof a.exists, "boolean");
});

test("snapshot check rejects incomplete data", () => {
  assert.equal(validSnapshot(null), false);
  assert.equal(validSnapshot({ slot: 1, vault: { amount: "1" }, programs: [], accounts: [], signatures: [] }), false);
});

test("audit map has proved pages and assumed items with links", async () => {
  const a = await load("../data/audit.json");
  assert.equal(a.proved.length, 7);
  assert.equal(a.assumed.length, 7);
  for (const x of [...a.proved, ...a.assumed]) assert.match(x.url, /^https:\/\/github\.com\/aeyakovenko\//);
});

test("a rate-limited RPC makes the scan fail so the page can fall back", async () => {
  const round = await load("../data/round.json");
  const fetchFn = async () => ({ ok: false, status: 429, json: async () => ({}) });
  await assert.rejects(() => scanMainnet(round, { fetchFn }), /429/);
});
