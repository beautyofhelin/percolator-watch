import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

function loadGuard() {
  const source = fs.readFileSync(path.resolve(import.meta.dirname, "../src/app.js"), "utf8");
  const start = source.indexOf("const VERDICT_GUARD_MS");
  const end = source.indexOf("// Practice round only");
  assert.ok(start > 0 && end > start);
  let time = 1000;
  const context = { performance: { now: () => time }, console };
  vm.createContext(context);
  vm.runInContext(source.slice(start, end) + "\nthis.api = { markCaseRendered, verdictInputAllowed, setPress(t) { verdictPressStartedAt = t; verdictPressFromPointer = true; }, clearPress() { verdictPressFromPointer = false; } };", context);
  return {
    api: context.api,
    set(t) { time = t; },
    now() { return time; },
  };
}

test("verdict input is ignored for 400 ms after a new case renders", () => {
  const g = loadGuard();
  g.api.markCaseRendered();
  g.set(1399);
  assert.equal(g.api.verdictInputAllowed(false), false);
  g.set(1400);
  assert.equal(g.api.verdictInputAllowed(false), true);
});

test("a pointer press that began inside the guard window stays ignored even if the click arrives later", () => {
  const g = loadGuard();
  g.api.markCaseRendered();
  g.api.setPress(1120);
  g.set(1600);
  assert.equal(g.api.verdictInputAllowed(false), false);
});

test("rendering a new case clears a pointer press that began before it", () => {
  const g = loadGuard();
  g.api.setPress(900);
  g.api.markCaseRendered();
  g.set(1800);
  assert.equal(g.api.verdictInputAllowed(false), true);
});

test("a pointer press that began after the guard window is accepted", () => {
  const g = loadGuard();
  g.api.markCaseRendered();
  g.api.setPress(1450);
  g.set(1500);
  assert.equal(g.api.verdictInputAllowed(false), true);
});

test("keyboard repeats never submit a verdict", () => {
  const g = loadGuard();
  g.api.markCaseRendered();
  g.set(2000);
  assert.equal(g.api.verdictInputAllowed(true), false);
});
