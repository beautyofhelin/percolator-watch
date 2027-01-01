import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  programOf,
  isAuditFile,
  stripCommentsAndStrings,
  parseLeanFile,
  buildSpecIndex,
  diffSpecIndexes,
} from "../src/spec-parser.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");

test("stripCommentsAndStrings ignores sorry and axiom inside comments and strings while keeping line numbers", () => {
  const src = [
    "-- sorry in line comment",
    "/- outer /- nested sorry axiom foo -/ still comment -/",
    'def msg : String := "sorry axiom bar"',
    "theorem real_one : True := by sorry",
    "axiom real_ax : Prop",
  ].join("\n");
  const clean = stripCommentsAndStrings(src);
  assert.equal(clean.split("\n").length, src.split("\n").length);
  const parsed = parseLeanFile("Percolator/Core/Proofs/Demo.lean", src);
  assert.deepEqual(parsed.sorryLines, [4]);
  assert.equal(parsed.axioms.length, 1);
  assert.equal(parsed.axioms[0].name, "real_ax");
  assert.equal(parsed.axioms[0].line, 5);
});

test("programOf and isAuditFile classify Percolator paths accurately", () => {
  assert.equal(programOf("Percolator/Core/Audit/NoRug.lean"), "Core");
  assert.equal(programOf("Percolator/Reward/Audit/StartEpoch.lean"), "Reward auction");
  assert.equal(programOf("Percolator/BufferPools/Audit/ShareValue.lean"), "Buffer pools");
  assert.equal(programOf("Percolator/Oracles/Audit/EwmaCrank.lean"), "Oracles");
  assert.equal(isAuditFile("Percolator/Reward/Audit/StartEpoch.lean"), true);
  assert.equal(isAuditFile("Percolator/Audit/ChecksInside.lean"), true);
  assert.equal(isAuditFile("Percolator/Core/Proofs/NoRug.lean"), false);
});

test("diffSpecIndexes detects added, removed, reworded promises, theorem renames, proof link shifts, and sorry/axiom deltas", () => {
  const prevAudit = [
    "namespace Percolator.Reward.Audit.Demo",
    "/-- Old promise wording. -/",
    "def KeepMe : Prop := True",
    "/-- Removed promise. -/",
    "def DropMe : Prop := True",
    "end Percolator.Reward.Audit.Demo",
  ].join("\n");

  const nextAudit = [
    "namespace Percolator.Reward.Audit.Demo",
    "/-- Tighter promise wording. -/",
    "def KeepMe : Prop := True ∧ True",
    "/-- Brand new promise. -/",
    "def BrandNew : Prop := True",
    "end Percolator.Reward.Audit.Demo",
  ].join("\n");

  const prevProof = [
    "namespace Percolator.Reward.Proofs.Demo",
    "theorem old_name : Percolator.Reward.Audit.Demo.KeepMe := by sorry",
    "theorem drop_thm : Percolator.Reward.Audit.Demo.DropMe := by trivial",
    "axiom temp_ax : Prop",
    "end Percolator.Reward.Proofs.Demo",
  ].join("\n");

  const nextProof = [
    "namespace Percolator.Reward.Proofs.Demo",
    "theorem new_name : Percolator.Reward.Audit.Demo.KeepMe := by trivial",
    "theorem brand_new_thm : Percolator.Reward.Audit.Demo.BrandNew := by trivial",
    "end Percolator.Reward.Proofs.Demo",
  ].join("\n");

  const prevMap = new Map([
    ["Percolator/Reward/Audit/Demo.lean", parseLeanFile("Percolator/Reward/Audit/Demo.lean", prevAudit)],
    ["Percolator/Reward/Proofs/Demo.lean", parseLeanFile("Percolator/Reward/Proofs/Demo.lean", prevProof)],
  ]);
  const nextMap = new Map([
    ["Percolator/Reward/Audit/Demo.lean", parseLeanFile("Percolator/Reward/Audit/Demo.lean", nextAudit)],
    ["Percolator/Reward/Proofs/Demo.lean", parseLeanFile("Percolator/Reward/Proofs/Demo.lean", nextProof)],
  ]);

  const diff = diffSpecIndexes(buildSpecIndex(prevMap), buildSpecIndex(nextMap));
  assert.equal(diff.hasChanges, true);
  assert.deepEqual(diff.promisesAdded.map((p) => p.short), ["BrandNew"]);
  assert.deepEqual(diff.promisesRemoved.map((p) => p.short), ["DropMe"]);
  assert.equal(diff.promisesReworded.length, 1);
  assert.equal(diff.promisesReworded[0].short, "KeepMe");
  assert.equal(diff.promisesReworded[0].kind, "both");
  const renamedTheorems = diff.theoremsMoved.filter((m) => m.kind === "renamed");
  assert.equal(renamedTheorems.length, 1);
  assert.equal(renamedTheorems[0].from.short, "old_name");
  assert.equal(renamedTheorems[0].to.short, "new_name");
  assert.deepEqual(diff.theoremsAdded.map((t) => t.short), ["brand_new_thm"]);
  assert.deepEqual(diff.theoremsRemoved.map((t) => t.short), ["drop_thm"]);
  // old_name was renamed to new_name, so the proof link is the same link under a new theorem name.
  assert.equal(diff.proofLinksGained.length, 0);
  assert.equal(diff.proofLinksLost.length, 0);
  assert.equal(diff.sorry.before, 1);
  assert.equal(diff.sorry.after, 0);
  assert.equal(diff.sorry.delta, -1);
  assert.equal(diff.axiom.before, 1);
  assert.equal(diff.axiom.after, 0);
  assert.equal(diff.axiom.delta, -1);
  assert.match(diff.summary, /Added 1 Audit promise/);
  assert.match(diff.summary, /sorry count dropped by 1/);
  assert.match(diff.summary, /axiom count dropped by 1/);
});

test("data/spec-changes.json is valid, non-empty, and uses real git hashes", () => {
  const raw = fs.readFileSync(path.join(root, "data/spec-changes.json"), "utf8");
  const d = JSON.parse(raw);
  assert.match(d.pinnedCommit, /^[0-9a-f]{40}$/);
  assert.match(d.headCommit, /^[0-9a-f]{40}$/);
  assert.ok(d.commitsScanned > 0);
  assert.ok(Array.isArray(d.changes) && d.changes.length > 0);
  assert.ok(d.currentTotals.auditPromises > 0);
  assert.ok(d.currentTotals.theorems > 0);
  for (const c of d.changes.slice(0, 30)) {
    assert.match(c.hash, /^[0-9a-f]{40}$/);
    assert.equal(c.id, c.hash.slice(0, 8));
    assert.ok(Date.parse(c.date) > 0);
    assert.ok(typeof c.summary === "string" && c.summary.length > 0);
    assert.ok(Array.isArray(c.programs) && c.programs.length > 0);
  }
});

test("a renamed promise with the same statement is moved/renamed, not added and removed", () => {
  const prev = [
    "namespace Percolator.Core.Audit.Demo",
    "/-- 1. The buffer stays. -/",
    "def BufferStays : Prop := True",
    "end Percolator.Core.Audit.Demo",
  ].join("\n");
  const next = [
    "namespace Percolator.Core.Audit.Demo",
    "/-- 1. The buffer stays. -/",
    "def BankruptcyBufferStays : Prop := True",
    "end Percolator.Core.Audit.Demo",
  ].join("\n");
  const diff = diffSpecIndexes(
    buildSpecIndex(new Map([["Percolator/Core/Audit/Demo.lean", parseLeanFile("Percolator/Core/Audit/Demo.lean", prev)]])),
    buildSpecIndex(new Map([["Percolator/Core/Audit/Demo.lean", parseLeanFile("Percolator/Core/Audit/Demo.lean", next)]]))
  );
  assert.equal(diff.promisesAdded.length, 0);
  assert.equal(diff.promisesRemoved.length, 0);
  assert.equal(diff.promisesMoved.length, 1);
  assert.equal(diff.promisesMoved[0].kind, "renamed");
  assert.equal(diff.promisesMoved[0].from.short, "BufferStays");
  assert.equal(diff.promisesMoved[0].to.short, "BankruptcyBufferStays");
});

test("programOf names the old Insurance and Vault folders", () => {
  assert.equal(programOf("Percolator/Insurance/Audit/ShareValue.lean"), "Insurance");
  assert.equal(programOf("Percolator/Vault/Audit/Vault.lean"), "Vault");
});
