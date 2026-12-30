import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const history = JSON.parse(await readFile(new URL("../data/history.json", import.meta.url), "utf8"));

test("history snapshot reconciles exact vault balance from 0 to latest with zero gaps", () => {
  assert.equal(history.vault, "5fiD8HZDYPCJAzj3uZ4Hqnt4GDV2fGYn4m52GQCj23zz");
  assert.equal(history.summary.reconciledExact, true);
  assert.deepEqual(history.summary.gaps, []);
  assert.ok(history.events.length >= 300);

  let running = 0n;
  for (const ev of history.events) {
    const pre = BigInt(ev.balanceBeforeMicro);
    const delta = BigInt(ev.deltaMicro);
    const post = BigInt(ev.balanceAfterMicro);
    assert.equal(pre, running, "Pre-balance mismatch at " + ev.signature);
    assert.equal(pre + delta, post, "Delta math mismatch at " + ev.signature);
    running = post;
  }
  assert.equal(running.toString(), history.liveBalanceMicro);
});

test("Dec 26 09:51 UTC $1,000 deposits explain BTC and ETH insurance pool jump from 647.40 to 1,647.40", () => {
  const topups = history.summary.dec26InsuranceTopups;
  assert.equal(topups.length, 2);
  for (const t of topups) {
    assert.equal(t.deltaUsd, "1000.000000");
    assert.ok(t.poolProof);
    assert.equal(t.poolProof.poolBeforeMicro, "647400000");
    assert.equal(t.poolProof.poolAfterMicro, "1647400000");
  }
});
