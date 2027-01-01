#!/usr/bin/env node
// Builds data/proofs.json, the data behind the Proof Explorer.
//
// Usage: node scripts/proofs.mjs <path to a percolator-lean checkout> [commit]
//
// The checkout must be built (lake build Percolator). The script copies
// scripts/ProofIndex.lean into it, runs it with Lean, and reads the result.
// Lean itself decides which declarations are promises (the sentences of the
// Audit pages, as scripts/AxiomAudit.lean defines them) and which theorems
// state each promise. Everything else here (page titles, section headings,
// the operation table of AUDIT.md, doc comments) is read from the source text.

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const leanDir = process.argv[2];
if (!leanDir) {
  console.error("usage: node scripts/proofs.mjs <percolator-lean checkout> [commit]");
  process.exit(1);
}
const commit = process.argv[3] || execFileSync("git", ["-C", leanDir, "rev-parse", "HEAD"]).toString().trim();
const repo = "https://github.com/aeyakovenko/percolator-lean/blob/" + commit + "/";

fs.copyFileSync(path.join(here, "ProofIndex.lean"), path.join(leanDir, "ProofIndex.lean"));
execFileSync(process.env.LAKE || "lake", ["env", "lean", "ProofIndex.lean"], { cwd: leanDir, stdio: "inherit" });
const index = JSON.parse(fs.readFileSync(path.join(leanDir, "proof-index.json"), "utf8"));
fs.rmSync(path.join(leanDir, "ProofIndex.lean"));
fs.rmSync(path.join(leanDir, "proof-index.json"));

const read = (f) => fs.readFileSync(path.join(leanDir, f), "utf8");
const lines = (f) => read(f).split("\n");

// ---------- doc comment cleanup ----------
function cleanDoc(s) {
  return String(s || "")
    .replace(/\r/g, "")
    .split("\n")
    .map((l) => l.trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// ---------- page titles and section headings ----------
const fileCache = new Map();
function fileLines(f) {
  if (!fileCache.has(f)) fileCache.set(f, lines(f));
  return fileCache.get(f);
}

function moduleDocBlocks(f) {
  const L = fileLines(f);
  const blocks = [];
  for (let i = 0; i < L.length; i++) {
    if (/^\/-!/.test(L[i])) {
      let text = L[i].replace(/^\/-!/, "");
      let j = i;
      while (!/\-\//.test(L[j]) && j < L.length - 1) { j++; text += "\n" + L[j]; }
      text = text.replace(/-\/\s*$/, "");
      blocks.push({ start: i + 1, end: j + 1, text });
      i = j;
    }
  }
  return blocks;
}

function pageDoc(f) {
  return moduleDocBlocks(f).map((b) => b.text).join("\n");
}

function pageTitle(f) {
  const blocks = moduleDocBlocks(f);
  for (const b of blocks) {
    const m = b.text.match(/^\s*#+\s+(.+)$/m);
    if (m) {
      const h = m[1].trim();
      // A heading that only repeats the module name says nothing: use the first sentence under it.
      if (/^Percolator\.[\w.]+$/.test(h)) {
        const rest = b.text.slice(m.index + m[0].length).trim();
        const para = rest.split(/\n\s*\n/)[0].replace(/\s+/g, " ").trim();
        const sent = para.match(/^.*?[.!?](?=\s|$)/);
        const bold = para.match(/^\*\*(.+?)\*\*/);
        if (bold) return bold[1].trim();
        if (sent) return sent[0].trim();
      }
      return h.replace(/\*\*/g, "");
    }
  }
  if (blocks.length) {
    const first = blocks[0].text.trim().split("\n")[0].trim();
    if (first) return first.replace(/:$/, "").replace(/\*\*/g, "");
  }
  return null;
}

// Nearest module doc heading ("/-! ### ...", "/-! ## ...") above a line.
function sectionAbove(f, line) {
  const blocks = moduleDocBlocks(f).filter((b) => b.end < line);
  for (let k = blocks.length - 1; k >= 0; k--) {
    const heads = [...blocks[k].text.matchAll(/^\s*(#+)\s+(.+)$/gm)];
    if (heads.length) return heads[heads.length - 1][2].trim();
  }
  return null;
}

// ---------- statement text of a promise ----------
function statementOf(f, line) {
  const L = fileLines(f);
  let t = L[line - 1] || "";
  let k = line;
  while (!/:=/.test(t) && k < L.length && k < line + 6) { t += " " + L[k]; k++; }
  let body = t.split(":=").slice(1).join(":=");
  while (k < L.length && L[k].trim() !== "" && !/^\s*(@\[|private |protected |def |theorem |end |\/-|namespace |structure |abbrev |inductive |#)/.test(L[k])) {
    body += "\n" + L[k];
    k++;
  }
  return body.replace(/\s+$/, "");
}

function conjunctsOf(body) {
  const flat = body.replace(/\s+/g, " ").trim();
  if (!flat.includes("∧")) return null;
  if (/[∀∃]|→|↔/.test(flat)) return null;
  const parts = flat.split("∧").map((s) => s.trim()).filter(Boolean);
  if (!parts.every((p) => /^[A-Za-z_][\w.']*$/.test(p))) return null;
  return parts;
}

// ---------- programs ----------
const PROGRAMS = [
  ["Percolator/Core/", "Core"],
  ["Percolator/BufferPools/", "Buffer pools"],
  ["Percolator/Reward/", "Reward auction"],
  ["Percolator/Governance/", "Governance"],
  ["Percolator/Incentives/", "Incentives"],
  ["Percolator/Oracles/", "Oracles"],
  ["Percolator/Oracle/", "Oracles"],
  ["Percolator/Matchers/", "Matchers"],
  ["Percolator/Audit/", "All programs"],
  ["Percolator/Proofs/", "All programs"],
];
function programOf(file) {
  for (const [p, name] of PROGRAMS) if (file.startsWith(p)) return name;
  return "Other";
}

// ---------- AUDIT.md part 3: Core operations and their promise pages ----------
const audit = read("AUDIT.md");
const opsByPage = {};
{
  const part = audit.split("## 3. Core, one operation at a time")[1] || "";
  for (const row of part.split("\n")) {
    const m = row.match(/^\|\s*(\d+(?:\s*,\s*\d+)*)\s+(.+?)\s*\|\s*(.+?)\s*\|/);
    if (!m) continue;
    const ops = m[1].split(",").map((s) => s.trim()).filter(Boolean);
    for (const link of m[3].matchAll(/\]\((Percolator\/[^)#]+\.lean)\)/g)) {
      const page = link[1];
      opsByPage[page] = opsByPage[page] || { ops: [], label: m[2].trim() };
      for (const o of ops) if (!opsByPage[page].ops.includes(o)) opsByPage[page].ops.push(o);
    }
  }
}

// Operations named in a page title, for programs other than Core.
function opsFromTitle(title) {
  if (!title) return [];
  const out = [];
  const re = /\b[Oo]ps?\.?\s+(\d+(?:\s*(?:,|and)\s*\d+)*)/g;
  for (const m of title.matchAll(re)) for (const n of m[1].match(/\d+/g)) if (!out.includes(n)) out.push(n);
  return out;
}

// ---------- promises ----------
const promises = index.promises.slice().sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line).map((p) => {
  const doc = cleanDoc(p.doc);
  const body = statementOf(p.file, p.line);
  const parts = doc ? null : conjunctsOf(body);
  return {
    id: p.name,
    name: p.name.split(".").slice(-1)[0] === p.name ? p.name : p.name,
    short: p.name.replace(/^Percolator\./, ""),
    file: p.file,
    line: p.line,
    url: repo + p.file + "#L" + p.line,
    program: programOf(p.file),
    doc,
    section: doc ? null : sectionAbove(p.file, p.line),
    together: parts,
    statement: doc ? null : body.trim().split("\n").slice(0, 8).join("\n"),
    proofs: [],
    helpers: [],
  };
});
const byId = new Map(promises.map((p) => [p.id, p]));

// Resolve "together" parts to full promise ids on the same page or by suffix.
for (const p of promises) {
  if (!p.together) continue;
  p.together = p.together.map((part) => {
    const same = promises.find((q) => q.file === p.file && (q.id === p.id.split(".").slice(0, -1).join(".") + "." + part || q.id.endsWith("." + part) && q.file === p.file));
    if (same) return same.id;
    const any = promises.filter((q) => q.id.endsWith("." + part));
    return any.length === 1 ? any[0].id : part;
  });
}

const theorems = {};
for (const t of index.proofs) {
  const key = t.name;
  theorems[key] = {
    name: t.name,
    short: t.name.replace(/^Percolator\./, ""),
    file: t.file,
    line: t.line,
    url: repo + t.file + "#L" + t.line,
    doc: cleanDoc(t.doc),
  };
  const closed = !t.underPremises;
  for (const s of t.states) {
    const p = byId.get(s);
    if (!p) continue;
    (closed ? p.proofs : p.helpers).push(key);
  }
  for (const s of t.statesForAll || []) {
    const p = byId.get(s);
    if (p && !p.proofs.includes(key) && !p.helpers.includes(key)) (closed ? p.proofs : p.helpers).push(key);
  }
}
// A promise whose only stating theorems have premises keeps them as proofs, marked.
for (const p of promises) {
  p.onlyWithPremises = p.proofs.length === 0 && p.helpers.length > 0;
  if (p.onlyWithPremises) { p.proofs = p.helpers; p.helpers = []; }
}

// ---------- pages ----------
const pageMap = new Map();
for (const p of promises) {
  if (!pageMap.has(p.file)) {
    const title = pageTitle(p.file);
    const fromAudit = opsByPage[p.file];
    // The page title is the most specific source; AUDIT.md part 3 lists the Core pages per operation.
    let ops = opsFromTitle(title);
    let opsFrom = ops.length ? "page title" : null;
    if (!ops.length && fromAudit) { ops = fromAudit.ops; opsFrom = "AUDIT.md, part 3"; }
    if (!ops.length) {
      const intro = pageDoc(p.file).replace(/\s+/g, " ");
      const m = intro.match(/promises of ops?\s+\d+(?:\s*(?:,|and)\s*\d+)*/i);
      if (m) { ops = opsFromTitle(m[0].replace(/promises of/i, "")); opsFrom = "page introduction"; }
    }
    pageMap.set(p.file, {
      file: p.file,
      url: repo + p.file,
      title: title || p.file.split("/").pop(),
      program: programOf(p.file),
      ops,
      opsFrom,
      opLabel: fromAudit ? fromAudit.label : null,
      promises: [],
    });
  }
  pageMap.get(p.file).promises.push(p.id);
}
const pages = [...pageMap.values()].sort((a, b) => a.program.localeCompare(b.program) || a.file.localeCompare(b.file));

// ---------- module counts ----------
const modules = index.modules
  .filter((m) => m.theorems > 0)
  .map((m) => ({ module: m.module, file: m.file, program: programOf(m.file), theorems: m.theorems, proofs: /\/Proofs\//.test(m.file) || /\.Proofs\./.test(m.module) }))
  .sort((a, b) => b.theorems - a.theorems);

const out = {
  source: "https://github.com/aeyakovenko/percolator-lean",
  commit,
  short: commit.slice(0, 8),
  generatedBy: "scripts/proofs.mjs with scripts/ProofIndex.lean",
  counts: {
    promises: promises.length,
    withDoc: promises.filter((p) => p.doc).length,
    provingTheorems: Object.keys(theorems).length,
    theorems: index.modules.reduce((s, m) => s + m.theorems, 0),
    pages: pages.length,
  },
  pages,
  promises,
  theorems,
  modules,
};
fs.writeFileSync(path.join(root, "data", "proofs.json"), JSON.stringify(out) + "\n");
console.log(JSON.stringify(out.counts));
