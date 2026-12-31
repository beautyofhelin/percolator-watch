import test from "node:test";
import assert from "node:assert/strict";
import { evaluateAlarm, ALARM_STATES, ALARM_FIXTURES } from "../src/alarm.js";

const cleanData = {
  vault: { frozen: false, amount: "8959984309" },
  programs: [
    { name: "Core", burned: true, hashMatches: true },
    { name: "Insurance pools", burned: true, hashMatches: true },
  ],
};
const cleanHistory = { summary: { balanceChangingCount: 317, gaps: [] }, events: [] };

test("clean live state evaluates to clear with no alarm", () => {
  const res = evaluateAlarm({ mode: "live", data: cleanData, history: cleanHistory });
  assert.equal(res.state, ALARM_STATES.CLEAR);
  assert.equal(res.isAlarm, false);
  assert.match(res.summary, /does not guarantee/i);
});

test("network failure never raises a false vault alarm", () => {
  const res = evaluateAlarm({ mode: "offline", data: null, history: cleanHistory });
  assert.equal(res.state, ALARM_STATES.NETWORK_UNREACHABLE);
  assert.equal(res.isAlarm, false);
  assert.equal(res.severity, "offline");
  assert.match(res.title, /cannot reach the network/i);
});

test("frozen vault triggers frozen alarm", () => {
  const res = evaluateAlarm({
    mode: "live",
    data: { ...cleanData, vault: { ...cleanData.vault, frozen: true } },
    history: cleanHistory,
  });
  assert.equal(res.state, ALARM_STATES.FROZEN);
  assert.equal(res.isAlarm, true);
});

test("changed program hash or active upgrade authority triggers program-changed alarm", () => {
  const res = evaluateAlarm({
    mode: "live",
    data: { ...cleanData, programs: [{ name: "Core", burned: false, hashMatches: true }] },
    history: cleanHistory,
  });
  assert.equal(res.state, ALARM_STATES.PROGRAM_CHANGED);
  assert.equal(res.isAlarm, true);
});

test("unexplained outflow triggers warning and explicitly says not proof of theft", () => {
  const res = evaluateAlarm({
    mode: "live",
    data: cleanData,
    history: { summary: { balanceChangingCount: 318, gaps: [{ reason: "gap" }] }, events: [] },
  });
  assert.equal(res.state, ALARM_STATES.UNEXPLAINED_OUTFLOW);
  assert.equal(res.isAlarm, true);
  assert.match(res.summary, /not proof of theft/i);
});

test("all labelled alarm fixtures evaluate to their expected states", () => {
  for (const fx of ALARM_FIXTURES) {
    if (!fx.simulated) continue;
    const res = evaluateAlarm(fx.override);
    assert.equal(res.state, fx.id);
  }
});

test("forced $0 live balance never shows ALL CLEAR and triggers NEEDS_REVIEW outflow alarm", () => {
  const histWithFinal = {
    summary: { balanceChangingCount: 317, finalBalanceMicro: "8959984309", gaps: [] },
    events: [],
  };
  const zeroVault = {
    ...cleanData,
    vault: { frozen: false, amount: "0" },
  };
  const res = evaluateAlarm({ mode: "live", data: zeroVault, history: histWithFinal });
  assert.notEqual(res.state, ALARM_STATES.CLEAR);
  assert.equal(res.state, ALARM_STATES.NEEDS_REVIEW);
  assert.equal(res.isAlarm, true);
  assert.match(res.shortLabel, /NEEDS REVIEW/i);
});

test("live balance above reconciled snapshot shows NEEDS_REVIEW instead of ALL CLEAR", () => {
  const histWithFinal = {
    summary: { balanceChangingCount: 317, finalBalanceMicro: "8959984309", gaps: [] },
    events: [],
  };
  const higherVault = {
    ...cleanData,
    vault: { frozen: false, amount: "8960050000" },
  };
  const res = evaluateAlarm({ mode: "live", data: higherVault, history: histWithFinal });
  assert.equal(res.state, ALARM_STATES.NEEDS_REVIEW);
  assert.equal(res.isAlarm, false);
  assert.match(res.shortLabel, /BALANCE UP SINCE SNAPSHOT/i);
  assert.equal(res.severity, "info");
});

test("live balance matching reconciled snapshot evaluates to ALL CLEAR", () => {
  const histWithFinal = {
    summary: { balanceChangingCount: 317, finalBalanceMicro: "8959984309", gaps: [] },
    events: [],
  };
  const res = evaluateAlarm({ mode: "live", data: cleanData, history: histWithFinal });
  assert.equal(res.state, ALARM_STATES.CLEAR);
  assert.equal(res.isAlarm, false);
});

test("live balance below reconciled snapshot keeps the strong warning", () => {
  const histWithFinal = { summary: { balanceChangingCount: 317, finalBalanceMicro: "8959984309", gaps: [] }, events: [] };
  const res = evaluateAlarm({ mode: "live", data: { ...cleanData, vault: { frozen: false, amount: "8959900000" } }, history: histWithFinal });
  assert.equal(res.state, ALARM_STATES.NEEDS_REVIEW);
  assert.equal(res.severity, "warn");
  assert.equal(res.isAlarm, true);
});

