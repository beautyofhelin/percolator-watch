#!/usr/bin/env node
// Builds data/spec-changes.json for the Spec Changes timeline (#changes).
//
// Usage:
//   node scripts/spec-changes.mjs [path-to-percolator-lean-checkout] [--days=30]
//
// When no path is passed, clones aeyakovenko/percolator-lean into a temporary
// directory (shallow-since days+10 ago) so it can run cleanly in GitHub Actions.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseLeanFile, buildSpecIndex, diffSpecIndexes } from "../src/spec-parser.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const REPO_URL = "https://github.com/aeyakovenko/percolator-lean";
const PINNED_COMMIT = "01a93dd3c529a0e342ade84b0f5f1d5e8ed68d4f";
const MAX_PROMISE_ITEMS = 16;
const MAX_THEOREM_ITEMS = 12;

let leanDir = null;
let days = 30;
for (const arg of process.argv.slice(2)) {
  if (arg.startsWith("--days=")) days = Math.max(1, Number(arg.slice(7)) || 30);
  else if (!arg.startsWith("--")) leanDir = path.resolve(arg);
}

let tempDir = null;
if (!leanDir) {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "percolator-lean-"));
  const sinceDate = new Date(Date.now() - (days + 10) * 86400 * 1000).toISOString().slice(0, 10);
  execFileSync(
    "git",
    ["clone", "--no-checkout", "--shallow-since=" + sinceDate, REPO_URL + ".git", tempDir],
    { stdio: "inherit" }
  );
  leanDir = tempDir;
}

function git(args, opts = {}) {
  return execFileSync("git", ["-C", leanDir, ...args], {
    maxBuffer: 128 * 1024 * 1024,
    encoding: "utf8",
    ...opts,
  });
}

function readBlobsBatch(oids) {
  const unique = [...new Set(oids.filter((o) => o && !/^0+$/.test(o)))];
  const result = new Map();
  const CHUNK = 400;
  for (let start = 0; start < unique.length; start += CHUNK) {
    const slice = unique.slice(start, start + CHUNK);
    const proc = spawnSync("git", ["-C", leanDir, "cat-file", "--batch"], {
      input: slice.join("\n") + "\n",
      maxBuffer: 256 * 1024 * 1024,
    });
    if (proc.status !== 0) {
      throw new Error(
        "git cat-file --batch failed: " +
          (proc.error ? proc.error.message : "") +
          " " +
          (proc.stderr ? proc.stderr.toString("utf8") : "")
      );
    }
    const buf = proc.stdout;
    let offset = 0;
    for (const oid of slice) {
      const nl = buf.indexOf(10, offset);
      if (nl === -1) break;
      const header = buf.subarray(offset, nl).toString("utf8");
      offset = nl + 1;
      if (header.endsWith(" missing")) continue;
      const parts = header.split(" ");
      const size = Number(parts[2]);
      const content = buf.subarray(offset, offset + size).toString("utf8");
      result.set(oid, content);
      offset += size + 1;
    }
  }
  return result;
}

function listTreeBlobs(commit) {
  const out = git(["ls-tree", "-r", commit, "Percolator"]);
  const map = new Map();
  for (const line of out.split("\n")) {
    if (!line) continue;
    const tab = line.indexOf("\t");
    if (tab === -1) continue;
    const meta = line.slice(0, tab).split(" ");
    const file = line.slice(tab + 1);
    if (!file.endsWith(".lean")) continue;
    map.set(file, meta[2]);
  }
  return map;
}

function listFileRenames(parentCommit, commit) {
  const out = git(["diff-tree", "-r", "-M20%", "--name-status", parentCommit, commit, "--", "Percolator"]);
  const map = new Map();
  for (const line of out.split("\n")) {
    const parts = line.split("\t");
    if (parts.length === 3 && parts[0].startsWith("R")) map.set(parts[1], parts[2]);
  }
  return map;
}

function listDiffEntries(parentCommit, commit) {
  const out = git(["diff-tree", "-r", "--no-renames", "--raw", parentCommit, commit, "--", "Percolator"]);
  const changes = [];
  for (const line of out.split("\n")) {
    if (!line || !line.startsWith(":")) continue;
    const tab = line.indexOf("\t");
    if (tab === -1) continue;
    const meta = line.slice(1, tab).split(" ");
    const file = line.slice(tab + 1);
    if (!file.endsWith(".lean")) continue;
    const newOid = meta[3];
    const status = meta[4];
    changes.push({ file, newOid, status });
  }
  return changes;
}

function slimPromise(p) {
  const o = { s: p.short, f: p.file, l: p.line, p: p.program };
  if (p.doc) o.d = p.doc;
  return o;
}

function slimReworded(p) {
  const o = { s: p.short, f: p.file, l: p.line, p: p.program, k: p.kind };
  if (p.beforeDoc) o.bd = p.beforeDoc;
  if (p.afterDoc) o.ad = p.afterDoc;
  if (p.beforeStmt) o.bs = p.beforeStmt;
  if (p.afterStmt) o.as = p.afterStmt;
  if (p.renameOnly) o.ro = 1;
  return o;
}

function slimTheorem(t) {
  return { s: t.short, f: t.file, l: t.line, p: t.program };
}

function slimMove(mv, parent) {
  return {
    k: mv.kind,
    fs: mv.from.short,
    ts: mv.to.short,
    ff: mv.from.file,
    fl: mv.from.line,
    tf: mv.to.file,
    tl: mv.to.line,
    p: mv.to.program,
    fp: mv.from.program,
  };
}

function slimLink(lk) {
  return {
    s: lk.promiseShort,
    f: lk.file,
    l: lk.line,
    p: lk.program,
    t: lk.theorems.map((n) => n.split(".").pop()),
  };
}


function substanceOf(c) {
  const ct = c.counts;
  const realReword = Math.max(0, (ct.pw || 0) - (ct.pwn || 0));
  return (ct.pa || 0) + (ct.pr || 0) + realReword + (ct.lg || 0) + (ct.ll || 0) + Math.abs(ct.sd || 0);
}

function buildRecent(events, headDate) {
  const headMs = Date.parse(headDate);
  const startMs = headMs - 7 * 86400 * 1000;
  const inWeek = events.filter((e) => Date.parse(e.date) > startMs && Date.parse(e.date) <= headMs);
  const totals = { commits: inWeek.length, pa: 0, pr: 0, pw: 0, pwn: 0, pmv: 0, prn: 0, ta: 0, tr: 0, tm: 0, tn: 0, lg: 0, ll: 0, sd: 0 };
  const programs = new Map();
  for (const e of inWeek) {
    for (const k of Object.keys(totals)) if (k !== "commits") totals[k] += e.counts[k] || 0;
    for (const p of e.promisePrograms) {
      if (!p) continue;
      programs.set(p, (programs.get(p) || 0) + 1);
    }
  }
  const biggest = [...inWeek]
    .filter((e) => substanceOf(e) > 0)
    .sort((a, b) => substanceOf(b) - substanceOf(a) || b.date.localeCompare(a.date))
    .slice(0, 5)
    .map((e) => ({ id: e.id, hash: e.hash, date: e.date, subject: e.subject, programs: e.programs, counts: e.counts, substance: substanceOf(e) }));
  const programList = [...programs.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([name, n]) => ({ name, changes: n }));
  return {
    days: 7,
    start: new Date(startMs).toISOString(),
    end: headDate,
    totals,
    biggest,
    programs: programList,
    note: "Promise changes count added, removed, reworded, and proof-link changes. Moves and renames are listed separately and are not counted as additions or removals.",
  };
}

function main() {
  const headCommit = git(["rev-parse", "HEAD"]).trim();
  const headInfo = git(["show", "-s", "--format=%cI%x1f%s", headCommit]).trim().split("\x1f");
  const headDate = headInfo[0];
  const headSubject = headInfo[1] || "";

  const headMs = Date.parse(headDate);
  const cutoffIso = new Date(headMs - days * 86400 * 1000).toISOString();

  const rawLog = git([
    "log",
    "--first-parent",
    "--since=" + cutoffIso,
    "--format=%H%x1f%P%x1f%cI%x1f%an%x1f%s",
    "HEAD",
  ]).trim();

  const commits = rawLog
    ? rawLog
        .split("\n")
        .map((line) => {
          const [hash, parents, date, author, subject] = line.split("\x1f");
          const firstParent = (parents || "").split(" ").filter(Boolean)[0] || null;
          return { hash, short: hash.slice(0, 8), parent: firstParent, date, author, subject };
        })
        .reverse()
    : [];

  if (!commits.length) throw new Error("No commits found in window.");

  const baseCommit = commits[0].parent || commits[0].hash;
  const startIndex = commits[0].parent ? 0 : 1;

  const initialTree = listTreeBlobs(baseCommit);
  const initialBlobs = readBlobsBatch([...initialTree.values()]);
  const filesMap = new Map();
  for (const [file, oid] of initialTree.entries()) {
    const text = initialBlobs.get(oid);
    if (text !== undefined) filesMap.set(file, parseLeanFile(file, text));
  }

  let prevIndex = buildSpecIndex(filesMap);
  const windowStartTotals = { auditPromises: prevIndex.promisesByName.size, theorems: prevIndex.theoremsByName.size };
  let pinnedTotals = null;
  if (baseCommit === PINNED_COMMIT) pinnedTotals = { ...windowStartTotals };

  const commitDiffs = [];
  const allNewOids = [];
  for (let i = startIndex; i < commits.length; i++) {
    const c = commits[i];
    const diffs = listDiffEntries(c.parent, c.hash);
    const renames = diffs.length ? listFileRenames(c.parent, c.hash) : new Map();
    commitDiffs.push({ commit: c, diffs, renames });
    for (const d of diffs) {
      if (d.status !== "D") allNewOids.push(d.newOid);
    }
  }
  const diffBlobs = readBlobsBatch(allNewOids);

  const changes = [];
  const recentEvents = [];
  const commitsSincePinned = [];
  let passedPinned = false;

  const windowTotals = {
    specChangingCommits: 0,
    auditChangingCommits: 0,
    theoremOnlyCommits: 0,
    promisesAdded: 0,
    promisesRemoved: 0,
    promisesReworded: 0,
    promisesRewordedByRename: 0,
    promisesMoved: 0,
    promisesRenamed: 0,
    theoremsAdded: 0,
    theoremsRemoved: 0,
    theoremsMoved: 0,
    theoremsRenamed: 0,
    proofLinksGained: 0,
    proofLinksLost: 0,
    sorryChanges: 0,
    axiomChanges: 0,
  };

  for (const { commit, diffs, renames } of commitDiffs) {
    if (passedPinned) {
      commitsSincePinned.push({
        hash: commit.hash,
        short: commit.short,
        date: commit.date,
        subject: commit.subject,
        touchedLean: diffs.length,
      });
    }
    if (commit.hash === PINNED_COMMIT) {
      passedPinned = true;
    }

    if (!diffs.length) {
      if (commit.hash === PINNED_COMMIT) pinnedTotals = { auditPromises: prevIndex.promisesByName.size, theorems: prevIndex.theoremsByName.size };
      continue;
    }

    for (const d of diffs) {
      if (d.status === "D") {
        filesMap.delete(d.file);
      } else {
        const text = diffBlobs.get(d.newOid);
        if (text !== undefined) filesMap.set(d.file, parseLeanFile(d.file, text));
      }
    }

    const nextIndex = buildSpecIndex(filesMap);
    if (commit.hash === PINNED_COMMIT) pinnedTotals = { auditPromises: nextIndex.promisesByName.size, theorems: nextIndex.theoremsByName.size };
    const diff = diffSpecIndexes(prevIndex, nextIndex, { fileRenames: renames });
    prevIndex = nextIndex;

    if (!diff.hasChanges) continue;
    recentEvents.push({
      id: commit.short,
      hash: commit.hash,
      date: commit.date,
      subject: commit.subject,
      programs: diff.programs,
      counts: {
        pa: diff.promisesAdded.length,
        pr: diff.promisesRemoved.length,
        pw: diff.promisesReworded.length,
        pwn: diff.promisesReworded.filter((x) => x.renameOnly).length,
        pmv: diff.promisesMoved.filter((m) => m.kind === "moved").length,
        prn: diff.promisesMoved.filter((m) => m.kind === "renamed").length,
        ta: diff.theoremsAdded.length,
        tr: diff.theoremsRemoved.length,
        tm: diff.theoremsMoved.filter((m) => m.kind === "moved").length,
        tn: diff.theoremsMoved.filter((m) => m.kind === "renamed").length,
        lg: diff.proofLinksGained.length,
        ll: diff.proofLinksLost.length,
        sd: diff.sorry.delta,
      },
      promisePrograms: [
        ...diff.promisesAdded.map((x) => x.program),
        ...diff.promisesRemoved.map((x) => x.program),
        ...diff.promisesReworded.map((x) => x.program),
        ...diff.proofLinksGained.map((x) => x.program),
        ...diff.proofLinksLost.map((x) => x.program),
      ],
    });

    windowTotals.specChangingCommits++;
    windowTotals.promisesAdded += diff.promisesAdded.length;
    windowTotals.promisesRemoved += diff.promisesRemoved.length;
    windowTotals.promisesReworded += diff.promisesReworded.length;
    windowTotals.promisesRewordedByRename += diff.promisesReworded.filter((x) => x.renameOnly).length;
    windowTotals.promisesMoved += diff.promisesMoved.filter((m) => m.kind === "moved").length;
    windowTotals.promisesRenamed += diff.promisesMoved.filter((m) => m.kind === "renamed").length;
    windowTotals.theoremsAdded += diff.theoremsAdded.length;
    windowTotals.theoremsRemoved += diff.theoremsRemoved.length;
    windowTotals.theoremsMoved += diff.theoremsMoved.filter((m) => m.kind === "moved").length;
    windowTotals.theoremsRenamed += diff.theoremsMoved.filter((m) => m.kind === "renamed").length;
    windowTotals.proofLinksGained += diff.proofLinksGained.length;
    windowTotals.proofLinksLost += diff.proofLinksLost.length;
    if (diff.sorry.delta !== 0) windowTotals.sorryChanges++;
    if (diff.axiom.delta !== 0) windowTotals.axiomChanges++;

    const isAuditLevel =
      diff.promisesAdded.length > 0 ||
      diff.promisesRemoved.length > 0 ||
      diff.promisesReworded.length > 0 ||
      diff.promisesMoved.length > 0 ||
      diff.proofLinksGained.length > 0 ||
      diff.proofLinksLost.length > 0 ||
      diff.sorry.delta !== 0 ||
      diff.axiom.delta !== 0;

    if (!isAuditLevel) {
      windowTotals.theoremOnlyCommits++;
      // Still include theorem-only commits that occurred AFTER pinnedCommit
      if (!passedPinned) continue;
    } else {
      windowTotals.auditChangingCommits++;
    }

    const entry = {
      id: commit.short,
      hash: commit.hash,
      parent: commit.parent,
      date: commit.date,
      author: commit.author,
      subject: commit.subject,
      programs: diff.programs,
      summary: diff.summary,
      counts: {
        pa: diff.promisesAdded.length,
        pr: diff.promisesRemoved.length,
        pw: diff.promisesReworded.length,
        pwn: diff.promisesReworded.filter((x) => x.renameOnly).length,
        ta: diff.theoremsAdded.length,
        tr: diff.theoremsRemoved.length,
        tn: diff.theoremsMoved.filter((m) => m.kind === "renamed").length,
        tm: diff.theoremsMoved.filter((m) => m.kind === "moved").length,
        pm: diff.promisesMoved.length,
        pmv: diff.promisesMoved.filter((m) => m.kind === "moved").length,
        prn: diff.promisesMoved.filter((m) => m.kind === "renamed").length,
        lg: diff.proofLinksGained.length,
        ll: diff.proofLinksLost.length,
        sd: diff.sorry.delta,
        ad: diff.axiom.delta,
      },
    };

    if (diff.promisesAdded.length) entry.pa = diff.promisesAdded.slice(0, MAX_PROMISE_ITEMS).map(slimPromise);
    if (diff.promisesRemoved.length) entry.pr = diff.promisesRemoved.slice(0, MAX_PROMISE_ITEMS).map(slimPromise);
    if (diff.promisesReworded.length) entry.pw = diff.promisesReworded.slice(0, MAX_PROMISE_ITEMS).map(slimReworded);
    if (diff.promisesMoved.length) entry.pm = diff.promisesMoved.slice(0, MAX_PROMISE_ITEMS).map(slimMove);
    if (diff.theoremsMoved.length) entry.tm = diff.theoremsMoved.slice(0, MAX_THEOREM_ITEMS).map(slimMove);
    if (diff.theoremsAdded.length) entry.ta = diff.theoremsAdded.slice(0, MAX_THEOREM_ITEMS).map(slimTheorem);
    if (diff.theoremsRemoved.length) entry.tr = diff.theoremsRemoved.slice(0, MAX_THEOREM_ITEMS).map(slimTheorem);
    if (diff.proofLinksGained.length) entry.lg = diff.proofLinksGained.map(slimLink);
    if (diff.proofLinksLost.length) entry.ll = diff.proofLinksLost.map(slimLink);
    if (diff.sorry.delta !== 0) entry.sorry = diff.sorry;
    if (diff.axiom.delta !== 0) {
      entry.axiom = {
        before: diff.axiom.before,
        after: diff.axiom.after,
        delta: diff.axiom.delta,
        added: diff.axiom.added.map((a) => ({ s: a.name, f: a.file, l: a.line })),
        removed: diff.axiom.removed.map((a) => ({ s: a.name, f: a.file, l: a.line })),
      };
    }

    changes.push(entry);
  }

  changes.reverse();

  const out = {
    source: REPO_URL,
    generatedBy: "scripts/spec-changes.mjs",
    pinnedCommit: PINNED_COMMIT,
    pinnedShort: PINNED_COMMIT.slice(0, 8),
    headCommit,
    headShort: headCommit.slice(0, 8),
    headDate,
    headSubject,
    windowDays: days,
    windowStart: commits[0].date,
    windowEnd: headDate,
    commitsScanned: commits.length,
    commitsSincePinned,
    currentTotals: {
      auditPromises: prevIndex.promisesByName.size,
      theorems: prevIndex.theoremsByName.size,
      sorryCount: prevIndex.sorryLocations.length,
      axiomCount: prevIndex.axioms.length,
    },
    pinnedTotals,
    windowStartTotals,
    promiseRule: "Same rule as the Proof Explorer: sentences on the Audit pages, plus parameterized propositions that no other Audit definition uses.",
    theoremRule: "theorem and lemma declarations written in Percolator/*.lean, counted from the source text.",
    windowTotals,
    recent: buildRecent(recentEvents, headDate),
    changes,
  };

  const outPath = path.join(root, "data/spec-changes.json");
  fs.writeFileSync(outPath, JSON.stringify(out) + "\n");
  console.log(
    "Wrote " +
      path.relative(root, outPath) +
      " (" +
      changes.length +
      " timeline commits out of " +
      commits.length +
      " scanned, head " +
      out.headShort +
      ", " +
      Math.round(fs.statSync(outPath).size / 1024) +
      " KB)"
  );
}

try {
  main();
} finally {
  if (tempDir) fs.rmSync(tempDir, { recursive: true, force: true });
}
