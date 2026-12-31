import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { createRevealGuard, REVEAL_GUARD_MS } from "../src/reveal-guard.js";

test("next movement stays locked for 700 ms after a reveal and ignores held keys", () => {
  let time = 1000;
  const guard = createRevealGuard(() => time);
  assert.equal(REVEAL_GUARD_MS, 700);
  assert.equal(guard.allows(), false);
  guard.revealed();
  time += 699;
  assert.equal(guard.allows(), false);
  time += 1;
  assert.equal(guard.allows(), true);
  assert.equal(guard.allows(true), false);
  guard.start();
  assert.equal(guard.allows(), false);
});

function section(source, startText, endText) {
  const start = source.indexOf(startText);
  assert.ok(start >= 0, startText);
  const end = source.indexOf(endText, start);
  assert.ok(end > start, endText);
  return source.slice(start, end);
}

function makeApp() {
  const source = fs.readFileSync(path.resolve(import.meta.dirname, "../src/app.js"), "utf8");
  let time = 0;
  let advances = 0;
  let done = null;
  const elements = new Map();
  const $ = (id) => {
    if (!elements.has(id)) {
      const listeners = {};
      elements.set(id, {
        id, hidden: false, textContent: "", className: "", listeners,
        focus() {},
        querySelector(selector) { return selector === '.feedback-scroll' ? this.innerScroll : null; },
        innerScroll: { scrollTop: 20 },
        addEventListener(type, fn) { listeners[type] = fn; },
      });
    }
    return elements.get(id);
  };
  const listeners = {};
  const c = { takeaway: "The delivery matches its receipt.", expected: "normal", direction: "in" };
  const state = { shift: { finished: false, paused: false }, awaitingNext: false, consequenceActive: false };
  state.room = {
    setInspected() {}, setLightingMode() {}, focusOverview() {},
    playConsequence(opts) { done = opts.onDone; },
    skipConsequence() { const cb = done; done = null; if (cb) cb(); },
  };
  const context = {
    $, state, createRevealGuard: () => createRevealGuard(() => time),
    performance: { now: () => time },
    window: { innerWidth: 390, matchMedia: () => ({ matches: false }), addEventListener(type, fn) { listeners[type] = fn; } },
    document: { querySelectorAll: () => [] },
    sound: new Proxy({}, { get: () => () => {} }),
    setTimeout: () => 1, clearTimeout() {},
    updatePlayHud() {}, stopCaseTimer() {}, remainingInspections: () => 3,
    submitDecision: () => ({ caseObj: c, correct: true, chosen: "normal", expected: "normal" }),
    renderActiveCase() { advances++; state.awaitingNext = false; state.lastOutcome = null; },
    STATIONS: { RECEIPT: "receipt", BADGE: "badge", SCALE: "scale", MONITOR: "monitor" },
    VERDICTS: { NORMAL: "normal", SUSPICIOUS: "suspicious", UNKNOWN: "unknown" },
    txLink: String, esc: String, roomCanvasEl: $("room-canvas"),
  };
  vm.createContext(context);
  const code = [
    section(source, 'const revealGuard = createRevealGuard();', 'const EXPLORER ='),
    section(source, 'function handleVerdict(', 'function renderShiftSummary()'),
    section(source, '  if (roomCanvasEl) {', '  $("guard-begin-fast-btn")'),
    section(source, '  let nextPressBlocked = false;', '  const ovBtn ='),
    section(source, '  window.addEventListener("keydown"', 'window.addEventListener("resize"'),
  ].join('\n');
  vm.runInContext(code, context);
  return {
    $, state,
    begin() { context.handleVerdict('normal'); },
    finish() { const cb = done; done = null; if (cb) cb(); },
    tick(ms) { time += ms; },
    advances() { return advances; },
    key(key, repeat = false) { listeners.keydown({ key, repeat, target: { tagName: 'BUTTON' }, preventDefault() {} }); },
    pointer(id, ...types) { for (const type of types) { const fn = $(id).listeners[type]; if (fn) fn({ pointerType: 'touch' }); } },
  };
}

function assertResult(app) {
  assert.equal(app.advances(), 0);
  assert.equal(app.state.consequenceActive, false);
  assert.equal(app.$('case-feedback').hidden, false);
  assert.equal(app.$('feedback-takeaway').textContent, 'The delivery matches its receipt.');
  assert.equal(app.$('case-feedback').scrollTop, 0);
  assert.equal(app.$('case-feedback').innerScroll.scrollTop, 0);
}

for (const key of ['Enter', ' ']) {
  test('rapid ' + JSON.stringify(key) + ' presses show the result without skipping to the next movement', () => {
    const app = makeApp();
    app.begin();
    app.key(key);
    assertResult(app);
    app.key(key);
    app.tick(300);
    app.key(key);
    app.tick(399);
    app.key('Enter');
    assertResult(app);
    app.tick(1);
    app.key(key, true);
    assertResult(app);
    app.key(key);
    assert.equal(app.advances(), 1);
  });
}

test('touch taps on the room and Next button do not skip past a revealed result', () => {
  const app = makeApp();
  app.begin();
  app.pointer('room-canvas', 'pointerdown');
  assertResult(app);
  app.pointer('room-canvas', 'pointerdown');
  app.pointer('next-case-btn', 'pointerdown', 'click');
  assertResult(app);
  app.pointer('next-case-btn', 'pointerdown');
  app.tick(700);
  app.pointer('next-case-btn', 'click');
  assertResult(app);
  app.pointer('next-case-btn', 'pointerdown', 'click');
  assert.equal(app.advances(), 1);
});

test('a naturally finished reveal also waits before advancing', () => {
  const app = makeApp();
  app.begin();
  app.tick(1500);
  app.finish();
  app.key('Enter');
  assertResult(app);
  app.tick(700);
  app.key('Enter');
  assert.equal(app.advances(), 1);
});
