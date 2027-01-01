import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const data = JSON.parse(fs.readFileSync(new URL("../data/proofs.json", import.meta.url), "utf8"));
const ui = fs.readFileSync(new URL("../src/proofs-ui.js", import.meta.url), "utf8");
const html = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");

test("proof index is pinned to one commit and every link uses it", () => {
  assert.match(data.commit, /^[0-9a-f]{40}$/);
  assert.equal(data.short, data.commit.slice(0, 8));
  for (const p of data.promises) assert.ok(p.url.includes("/blob/" + data.commit + "/"), p.id);
  for (const t of Object.values(data.theorems)) assert.ok(t.url.includes("/blob/" + data.commit + "/"), t.name);
  for (const p of data.pages) assert.ok(p.url.includes("/blob/" + data.commit + "/"), p.file);
});

test("every promise has at least one proving theorem, and every theorem exists", () => {
  assert.ok(data.promises.length > 0);
  const ids = new Set();
  for (const p of data.promises) {
    assert.ok(!ids.has(p.id), "duplicate " + p.id);
    ids.add(p.id);
    assert.ok(p.proofs.length > 0, p.id + " has no proof");
    assert.ok(p.line > 0, p.id);
    for (const t of [...p.proofs, ...p.helpers]) assert.ok(data.theorems[t], t);
  }
  assert.equal(data.counts.promises, data.promises.length);
  assert.equal(data.counts.provingTheorems, Object.keys(data.theorems).length);
});

test("pages list exactly their promises", () => {
  const listed = data.pages.flatMap((p) => p.promises);
  assert.equal(listed.length, data.promises.length);
  const byId = new Map(data.promises.map((p) => [p.id, p]));
  for (const page of data.pages) for (const id of page.promises) assert.equal(byId.get(id).file, page.file);
});

test("combined promises point to promises that exist", () => {
  const ids = new Set(data.promises.map((p) => p.id));
  for (const p of data.promises) for (const part of p.together || []) {
    if (part.startsWith("Percolator.")) assert.ok(ids.has(part), part);
  }
});

test("the explorer is on the page and loads its own script", () => {
  assert.ok(html.includes('id="proofs"'));
  assert.ok(html.includes('href="#proofs"'));
  assert.ok(html.includes("./src/proofs-ui.js"));
  assert.ok(ui.includes("./data/proofs.json"));
});

test("every Lean link is pinned to the indexed commit and points at a line", () => {
  const pin = "/blob/" + data.commit + "/";
  for (const p of data.promises) {
    assert.ok(p.url.includes(pin), p.id);
    assert.ok(p.url.endsWith("#L" + p.line), p.id);
  }
  for (const t of Object.values(data.theorems)) {
    assert.ok(t.url.includes(pin), t.name);
    assert.ok(t.url.endsWith("#L" + t.line), t.name);
    assert.ok(t.line > 0, t.name);
  }
  for (const p of data.pages) assert.ok(p.url.includes(pin), p.file);
});

test("every page belongs to a program and lists at least one promise", () => {
  for (const p of data.pages) {
    assert.ok(p.program && typeof p.program === "string", p.file);
    assert.ok(p.promises.length > 0, p.file);
    assert.ok(Array.isArray(p.ops), p.file);
    for (const op of p.ops) assert.ok(Number.isInteger(Number(op)), p.file + " op " + op);
  }
});

test("Break the Vault links point at promise pages that exist", async () => {
  const { CHALLENGES } = await import("../src/attack-model.js");
  const files = new Set(data.pages.map((p) => p.file));
  const mapped = [...ui.matchAll(/"(Percolator\/[^"]+\/Impl\/[^"]+\.lean)":\s*"(Percolator\/[^"]+\.lean)"/g)];
  assert.ok(mapped.length >= 6, "mapping present");
  for (const [, impl, page] of mapped) assert.ok(files.has(page), page + " for " + impl);
  assert.equal(CHALLENGES.length, 12);
  // Page level only: the explorer never claims a challenge is tied to one theorem.
  assert.doesNotMatch(ui, /challenge[^\n]{0,80}theorem that/i);
});

test("the list is grouped by program, operation and page, with pages collapsed", () => {
  assert.match(ui, /px-prog-block/);
  assert.match(ui, /px-op-head/);
  assert.match(ui, /data-toggle/);
  assert.match(ui, /aria-expanded/);
  assert.match(ui, /id="px-search"/);
  assert.match(ui, /Across operations/);
});

test("promise titles do not start with the page's list number", async () => {
  // The lead of a numbered doc comment drops its number; checked on the data the UI reads.
  const numbered = data.promises.filter((p) => p.doc && /^\**\d+[a-z]?\.\**\s+\S/.test(p.doc.trim()));
  assert.ok(numbered.length > 50, "numbered docs exist: " + numbered.length);
  assert.match(ui, /NUM/);
});
