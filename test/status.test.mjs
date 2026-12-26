import test from "node:test";
import assert from "node:assert/strict";
import { formatElapsed, vaultStatus, countdownLabel, ROUND_START_UTC, START_PRIZE_MICRO } from "../src/status.js";

const start = Date.parse(ROUND_START_UTC);

test("round start is 2026-12-25 04:59 UTC", () => {
  assert.equal(ROUND_START_UTC, "2026-12-25T04:59:00Z");
  assert.equal(new Date(start).toISOString(), "2026-12-25T04:59:00.000Z");
});

test("elapsed time formats days, hours, minutes and seconds", () => {
  assert.equal(formatElapsed(start), "0d 00h 00m 00s");
  assert.equal(formatElapsed(start + 1000), "0d 00h 00m 01s");
  assert.equal(formatElapsed(start + 59_000), "0d 00h 00m 59s");
  assert.equal(formatElapsed(start + 3_661_000), "0d 01h 01m 01s");
  const span = ((2 * 24 + 17) * 3600 + 24 * 60 + 5) * 1000;
  assert.equal(formatElapsed(start + span), "2d 17h 24m 05s");
  assert.equal(formatElapsed(start + 12 * 86400_000 + 999), "12d 00h 00m 00s");
});

test("elapsed time never goes negative and ignores partial seconds", () => {
  assert.equal(formatElapsed(start - 5000), "0d 00h 00m 00s");
  assert.equal(formatElapsed(start + 1999), "0d 00h 00m 01s");
});

test("elapsed strings keep the same width within a day count", () => {
  const a = formatElapsed(start + 1000);
  const b = formatElapsed(start + 86_399_000);
  assert.equal(a.length, b.length);
});

test("vault status compares the vault with the start prize", () => {
  assert.equal(START_PRIZE_MICRO, 6504000000n);
  assert.deepEqual(vaultStatus("8944543348"), { kind: "above", label: "VAULT ABOVE $6,504 START PRIZE" });
  assert.deepEqual(vaultStatus(6504000000n), { kind: "equal", label: "VAULT EQUALS $6,504 START PRIZE" });
  assert.deepEqual(vaultStatus("6503999999"), { kind: "below", label: "VAULT BELOW $6,504 START PRIZE" });
  assert.equal(vaultStatus(0).kind, "below");
});

test("vault status text does not claim the prize is unclaimed", () => {
  for (const v of ["0", "6504000000", "8944543348"]) assert.doesNotMatch(vaultStatus(v).label, /unclaimed|claimed/i);
});

test("countdown label", () => {
  assert.equal(countdownLabel(59), "Next scan in 59s");
  assert.equal(countdownLabel(0.2), "Next scan in 1s");
  assert.equal(countdownLabel(-3), "Next scan in 0s");
});
