import test from "node:test";
import assert from "node:assert/strict";
import { createTimerPreference, TIMER_PREF_KEY } from "../src/timer-pref.js";

function fakeStorage(initial = {}) {
  const data = { ...initial };
  return {
    data,
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => { data[k] = String(v); },
  };
}
function blockedStorage() {
  return {
    getItem() { throw new Error("blocked"); },
    setItem() { throw new Error("blocked"); },
  };
}

test("timer choice defaults to Timed when nothing was saved", () => {
  const pref = createTimerPreference(() => fakeStorage());
  assert.equal(pref.isUntimed(), false);
});

test("Untimed choice survives a reload through storage", () => {
  const store = fakeStorage();
  const first = createTimerPreference(() => store);
  assert.equal(first.setUntimed(true), true);
  assert.equal(store.data[TIMER_PREF_KEY], "1");
  const afterReload = createTimerPreference(() => store);
  assert.equal(afterReload.isUntimed(), true);
  afterReload.setUntimed(false);
  assert.equal(createTimerPreference(() => store).isUntimed(), false);
});

test("choice stays in memory when storage is blocked or missing", () => {
  for (const getStorage of [() => blockedStorage(), () => null, () => { throw new Error("no storage"); }]) {
    const pref = createTimerPreference(getStorage);
    assert.equal(pref.isUntimed(), false);
    assert.equal(pref.setUntimed(true), false);
    assert.equal(pref.isUntimed(), true);
    pref.setUntimed(false);
    assert.equal(pref.isUntimed(), false);
  }
});

test("unexpected stored values fall back to Timed", () => {
  const pref = createTimerPreference(() => fakeStorage({ [TIMER_PREF_KEY]: "yes" }));
  assert.equal(pref.isUntimed(), false);
});
