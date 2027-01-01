// Pure-JS Lean spec parser and commit-diff analyzer for aeyakovenko/percolator-lean.
// Parses Audit promises, theorems, proof links, sorry occurrences, and axioms
// directly from Lean source text without requiring a Lean toolchain at runtime.

export const PROGRAMS = [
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

const EXCLUDED_PROMISE_SUFFIXES = [
  "AtLeastThisManyAccounts",
  "ExactlyThisManyAccounts",
];

export function programOf(file) {
  for (const [prefix, name] of PROGRAMS) {
    if (file.startsWith(prefix)) return name;
  }
  return "Other";
}

export function isAuditFile(file) {
  if (!file.startsWith("Percolator/") || !file.endsWith(".lean")) return false;
  return /(^|\/)Audit(\/|\.lean$)/.test(file);
}

export function cleanDoc(s) {
  return String(s || "")
    .replace(/\r/g, "")
    .split("\n")
    .map((l) => l.trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function normalizeLeanExpr(s) {
  return String(s || "")
    .replace(/\r/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

// Replace Lean comments (nested /- ... -/ and -- ...) and string literals with spaces
// while preserving exact newline positions so line numbers stay accurate.
export function stripCommentsAndStrings(src) {
  const n = src.length;
  const out = new Array(n);
  let i = 0;
  let blockDepth = 0;

  while (i < n) {
    const ch = src[i];
    const next = i + 1 < n ? src[i + 1] : "";

    if (blockDepth > 0) {
      if (ch === "/" && next === "-") {
        blockDepth++;
        out[i] = " ";
        out[i + 1] = " ";
        i += 2;
      } else if (ch === "-" && next === "/") {
        blockDepth--;
        out[i] = " ";
        out[i + 1] = " ";
        i += 2;
      } else {
        out[i] = ch === "\n" ? "\n" : " ";
        i++;
      }
      continue;
    }

    if (ch === "/" && next === "-") {
      blockDepth = 1;
      out[i] = " ";
      out[i + 1] = " ";
      i += 2;
      continue;
    }

    if (ch === "-" && next === "-") {
      while (i < n && src[i] !== "\n") {
        out[i] = " ";
        i++;
      }
      continue;
    }

    if (ch === '"') {
      out[i] = " ";
      i++;
      while (i < n && src[i] !== '"') {
        if (src[i] === "\\" && i + 1 < n) {
          out[i] = " ";
          out[i + 1] = src[i + 1] === "\n" ? "\n" : " ";
          i += 2;
        } else {
          out[i] = src[i] === "\n" ? "\n" : " ";
          i++;
        }
      }
      if (i < n) {
        out[i] = " ";
        i++;
      }
      continue;
    }

    out[i] = ch;
    i++;
  }

  return out.join("");
}

// Extract doc comments (/-- ... -/) keyed by the 1-based line immediately following them
// (skipping blank lines and @[...] attribute lines).
function extractDocComments(rawLines) {
  const byTargetLine = new Map();
  let i = 0;
  while (i < rawLines.length) {
    const trimmed = rawLines[i].trimStart();
    if (trimmed.startsWith("/--")) {
      let text = trimmed.slice(3);
      let j = i;
      if (text.includes("-/")) {
        text = text.slice(0, text.indexOf("-/"));
      } else {
        while (j + 1 < rawLines.length) {
          j++;
          const line = rawLines[j];
          const closeIdx = line.indexOf("-/");
          if (closeIdx !== -1) {
            text += "\n" + line.slice(0, closeIdx);
            break;
          }
          text += "\n" + line;
        }
      }
      let target = j + 1;
      while (
        target < rawLines.length &&
        (rawLines[target].trim() === "" || /^\s*@\[/.test(rawLines[target]))
      ) {
        target++;
      }
      if (target < rawLines.length) {
        byTargetLine.set(target + 1, cleanDoc(text));
      }
      i = j + 1;
      continue;
    }
    i++;
  }
  return byTargetLine;
}

const TOP_DECL_RE =
  /^(?:@\[[^\]]*\]\s*)*(?:private\s+|protected\s+|noncomputable\s+|partial\s+|unsafe\s+)*(?:def|theorem|lemma|structure|inductive|abbrev|axiom|class|instance|example|namespace|section|end|open|variable|universe|#)/;

function collectBlock(cleanLines, startIdx, maxLines = 40) {
  let text = cleanLines[startIdx] || "";
  let k = startIdx + 1;
  while (k < cleanLines.length && k < startIdx + maxLines) {
    const line = cleanLines[k];
    if (line.trim() === "") break;
    if (TOP_DECL_RE.test(line)) break;
    text += "\n" + line;
    k++;
  }
  return text;
}

function splitHeaderAndBody(declText) {
  // Find first top-level ":=" (not inside parentheses/brackets/braces).
  let depth = 0;
  for (let i = 0; i < declText.length - 1; i++) {
    const ch = declText[i];
    if (ch === "(" || ch === "[" || ch === "{") depth++;
    else if (ch === ")" || ch === "]" || ch === "}") depth = Math.max(0, depth - 1);
    else if (depth === 0 && ch === ":" && declText[i + 1] === "=") {
      return {
        header: declText.slice(0, i),
        body: declText.slice(i + 2),
      };
    }
  }
  return { header: declText, body: "" };
}

function extractReturnType(header) {
  // Find the top-level ":" after the declaration name and parameters.
  let depth = 0;
  for (let i = 0; i < header.length; i++) {
    const ch = header[i];
    if (ch === "(" || ch === "[" || ch === "{") depth++;
    else if (ch === ")" || ch === "]" || ch === "}") depth = Math.max(0, depth - 1);
    else if (depth === 0 && ch === ":" && header[i + 1] !== "=") {
      return header.slice(i + 1).trim();
    }
  }
  return "";
}

function extractIdentifiers(text) {
  const out = new Set();
  for (const m of text.matchAll(/\b([A-Za-z_][\w.']*)\b/g)) {
    const tok = m[1];
    if (tok.length >= 2) out.add(tok);
  }
  return [...out];
}

export function parseLeanFile(file, rawText) {
  const raw = String(rawText || "").replace(/\r\n/g, "\n");
  const rawLines = raw.split("\n");
  const clean = stripCommentsAndStrings(raw);
  const cleanLines = clean.split("\n");
  const docs = extractDocComments(rawLines);
  const program = programOf(file);
  const audit = isAuditFile(file);

  const promises = [];
  const theorems = [];
  const sorryLines = [];
  const axioms = [];
  const imports = [];
  const nsStack = [];

  for (let i = 0; i < cleanLines.length; i++) {
    const line = cleanLines[i];
    const lineNo = i + 1;

    // Imports
    const mImp = line.match(/^\s*import\s+([A-Za-z_][\w.]*)/);
    if (mImp) {
      imports.push(mImp[1]);
      continue;
    }

    // Track sorry in code
    if (/\bsorry\b/.test(line)) {
      sorryLines.push(lineNo);
    }

    // Namespace tracking (top-level or indented)
    const mNs = line.match(/^\s*namespace\s+([A-Za-z_][\w.]*)/);
    if (mNs) {
      nsStack.push(mNs[1]);
      continue;
    }
    const mEnd = line.match(/^\s*end\s+([A-Za-z_][\w.]*)/);
    if (mEnd) {
      if (nsStack.length && nsStack[nsStack.length - 1] === mEnd[1]) {
        nsStack.pop();
      }
      continue;
    }

    // Axiom declarations
    const mAx = line.match(
      /^\s*(?:@\[[^\]]*\]\s*)*(?:private\s+|protected\s+|noncomputable\s+)?axiom\s+([A-Za-z_][\w.']*)/
    );
    if (mAx) {
      const rawName = mAx[1];
      const fullName = nsStack.length ? nsStack.join(".") + "." + rawName : rawName;
      axioms.push({ name: fullName, short: rawName.split(".").pop(), file, line: lineNo, program });
      continue;
    }

    // Theorem / lemma declarations
    const mThm = line.match(
      /^\s*(?:@\[[^\]]*\]\s*)*(?:(private|protected)\s+)?(?:noncomputable\s+)?(?:theorem|lemma)\s+([A-Za-z_][\w.']*)/
    );
    if (mThm) {
      const visibility = mThm[1] || "";
      const rawName = mThm[2];
      const fullName = nsStack.length ? nsStack.join(".") + "." + rawName : rawName;
      const short = rawName.split(".").pop();
      const block = collectBlock(cleanLines, i, 25);
      const { header } = splitHeaderAndBody(block);
      const typeText = normalizeLeanExpr(extractReturnType(header));
      theorems.push({
        name: fullName,
        short,
        file,
        line: lineNo,
        program,
        isPrivate: visibility === "private",
        doc: docs.get(lineNo) || "",
        typeText,
        refs: extractIdentifiers(typeText),
      });
      continue;
    }

    // Audit promises: public def / abbrev / structure of type Prop on Audit pages
    if (audit) {
      const mDef = line.match(
        /^\s*(?:@\[[^\]]*\]\s*)*(?:(private|protected)\s+)?(?:noncomputable\s+)?(def|abbrev|structure)\s+([A-Za-z_][\w.']*)/
      );
      if (mDef) {
        const visibility = mDef[1] || "";
        const kind = mDef[2];
        const rawName = mDef[3];
        if (visibility === "private") continue;
        if (EXCLUDED_PROMISE_SUFFIXES.some((suf) => rawName === suf || rawName.endsWith("." + suf))) {
          continue;
        }
        const block = collectBlock(cleanLines, i, 45);
        const { header, body } = splitHeaderAndBody(block);
        const retType = normalizeLeanExpr(extractReturnType(header));
        const isProp = retType === "Prop" || /(?:→|->)\s*Prop$/.test(retType);
        if (!isProp) continue;

        const fullName = nsStack.length ? nsStack.join(".") + "." + rawName : rawName;
        const short = rawName.split(".").pop();
        promises.push({
          name: fullName,
          short,
          file,
          line: lineNo,
          program,
          kind,
          doc: docs.get(lineNo) || "",
          statement: normalizeLeanExpr(body),
          signature: normalizeLeanExpr(header),
        });
      }
    }
  }

  return {
    file,
    program,
    isAudit: audit,
    imports,
    promises,
    theorems,
    sorryLines,
    axioms,
  };
}

// Build indexes and promise -> proving theorems links across a map of parsed files.
export function buildSpecIndex(filesMap) {
  const promisesByName = new Map();
  const promisesByShort = new Map();
  const theoremsByName = new Map();
  const linksByPromise = new Map();
  const sorryLocations = [];
  const axioms = [];

  for (const parsed of filesMap.values()) {
    for (const p of parsed.promises) {
      promisesByName.set(p.name, p);
      if (!promisesByShort.has(p.short)) promisesByShort.set(p.short, []);
      promisesByShort.get(p.short).push(p);
      linksByPromise.set(p.name, new Set());
    }
    for (const t of parsed.theorems) {
      theoremsByName.set(t.name, t);
    }
    for (const line of parsed.sorryLines) {
      sorryLocations.push({ file: parsed.file, line, program: parsed.program });
    }
    for (const ax of parsed.axioms) {
      axioms.push(ax);
    }
  }

  // Link theorems to Audit promises referenced in their type signature.
  for (const t of theoremsByName.values()) {
    if (t.isPrivate) continue;
    const tDir = t.file.split("/").slice(0, 2).join("/");
    for (const ref of t.refs) {
      // 1. Exact full name match
      if (promisesByName.has(ref)) {
        linksByPromise.get(ref).add(t.name);
        continue;
      }
      // 2. Suffix match (e.g. StartEpoch.NoReserveOnlyWhenOver or NoReserveOnlyWhenOver)
      const short = ref.split(".").pop();
      const candidates = promisesByShort.get(short);
      if (!candidates || !candidates.length) continue;

      if (ref.includes(".")) {
        const suffix = "." + ref;
        for (const c of candidates) {
          if (c.name.endsWith(suffix)) {
            linksByPromise.get(c.name).add(t.name);
          }
        }
      } else if (candidates.length === 1) {
        const c = candidates[0];
        // Require same top-level program directory or Audit/Proofs file to avoid accidental name collisions
        const cDir = c.file.split("/").slice(0, 2).join("/");
        if (cDir === tDir || t.file.startsWith("Percolator/Proofs/") || c.file.startsWith("Percolator/Audit/")) {
          linksByPromise.get(c.name).add(t.name);
        }
      } else {
        // Multiple promises share the short name; match by same program directory or same namespace prefix
        const sameDir = candidates.filter((c) => c.file.split("/").slice(0, 2).join("/") === tDir);
        if (sameDir.length === 1) {
          linksByPromise.get(sameDir[0].name).add(t.name);
        }
      }
    }
  }

  const linksSorted = new Map();
  for (const [k, set] of linksByPromise.entries()) {
    linksSorted.set(k, [...set].sort());
  }

  return {
    promisesByName,
    theoremsByName,
    linksByPromise: linksSorted,
    sorryLocations,
    axioms,
  };
}

function shortSnippet(s, maxLen = 140) {
  const flat = String(s || "").replace(/\s+/g, " ").trim();
  if (flat.length <= maxLen) return flat;
  return flat.slice(0, maxLen - 1).replace(/\s+\S*$/, "") + "…";
}

export function diffSpecIndexes(prev, next) {
  const promisesAdded = [];
  const promisesRemoved = [];
  const promisesReworded = [];

  for (const [name, p] of next.promisesByName.entries()) {
    if (!prev.promisesByName.has(name)) {
      promisesAdded.push({
        name: p.name,
        short: p.short,
        file: p.file,
        line: p.line,
        program: p.program,
        doc: shortSnippet(p.doc, 160),
      });
    } else {
      const old = prev.promisesByName.get(name);
      const docChanged = old.doc !== p.doc;
      const stmtChanged = old.statement !== p.statement;
      if (docChanged || stmtChanged) {
        promisesReworded.push({
          name: p.name,
          short: p.short,
          file: p.file,
          line: p.line,
          program: p.program,
          kind: docChanged && stmtChanged ? "both" : docChanged ? "doc" : "statement",
          beforeDoc: docChanged ? shortSnippet(old.doc, 140) : "",
          afterDoc: docChanged ? shortSnippet(p.doc, 140) : "",
          beforeStmt: stmtChanged ? shortSnippet(old.statement, 140) : "",
          afterStmt: stmtChanged ? shortSnippet(p.statement, 140) : "",
        });
      }
    }
  }

  for (const [name, p] of prev.promisesByName.entries()) {
    if (!next.promisesByName.has(name)) {
      promisesRemoved.push({
        name: p.name,
        short: p.short,
        file: p.file,
        line: p.line,
        program: p.program,
        doc: shortSnippet(p.doc, 160),
      });
    }
  }

  // Theorems added / removed / renamed
  const rawAdded = [];
  const rawRemoved = [];
  for (const [name, t] of next.theoremsByName.entries()) {
    if (!prev.theoremsByName.has(name)) rawAdded.push(t);
  }
  for (const [name, t] of prev.theoremsByName.entries()) {
    if (!next.theoremsByName.has(name)) rawRemoved.push(t);
  }

  // Match renames: same non-empty typeText within the same program (prefer same file)
  const theoremsRenamed = [];
  const matchedRemoved = new Set();
  const matchedAdded = new Set();

  const addedByType = new Map();
  for (const t of rawAdded) {
    if (!t.typeText || t.typeText.length < 8) continue;
    const key = t.program + "::" + t.typeText;
    if (!addedByType.has(key)) addedByType.set(key, []);
    addedByType.get(key).push(t);
  }

  for (const old of rawRemoved) {
    if (!old.typeText || old.typeText.length < 8) continue;
    const key = old.program + "::" + old.typeText;
    const cands = (addedByType.get(key) || []).filter((t) => !matchedAdded.has(t.name));
    if (!cands.length) continue;
    const pick = cands.find((t) => t.file === old.file) || cands[0];
    matchedRemoved.add(old.name);
    matchedAdded.add(pick.name);
    theoremsRenamed.push({
      from: old.name,
      to: pick.name,
      fromShort: old.short,
      toShort: pick.short,
      file: pick.file,
      line: pick.line,
      program: pick.program,
    });
  }

  const theoremsAdded = rawAdded
    .filter((t) => !matchedAdded.has(t.name))
    .map((t) => ({ name: t.name, short: t.short, file: t.file, line: t.line, program: t.program }));

  const theoremsRemoved = rawRemoved
    .filter((t) => !matchedRemoved.has(t.name))
    .map((t) => ({ name: t.name, short: t.short, file: t.file, line: t.line, program: t.program }));

  // Proof links gained / lost on surviving promises
  const proofLinksGained = [];
  const proofLinksLost = [];
  for (const [name, p] of next.promisesByName.entries()) {
    if (!prev.promisesByName.has(name)) continue;
    const beforeSet = new Set(prev.linksByPromise.get(name) || []);
    const afterSet = new Set(next.linksByPromise.get(name) || []);
    const gained = [...afterSet].filter((x) => !beforeSet.has(x)).sort();
    const lost = [...beforeSet].filter((x) => !afterSet.has(x)).sort();
    if (gained.length) {
      proofLinksGained.push({
        promise: p.name,
        promiseShort: p.short,
        file: p.file,
        line: p.line,
        program: p.program,
        theorems: gained,
      });
    }
    if (lost.length) {
      proofLinksLost.push({
        promise: p.name,
        promiseShort: p.short,
        file: p.file,
        line: p.line,
        program: p.program,
        theorems: lost,
      });
    }
  }

  // Sorry and axiom deltas
  const prevSorry = prev.sorryLocations.length;
  const nextSorry = next.sorryLocations.length;
  const prevAxiom = prev.axioms.length;
  const nextAxiom = next.axioms.length;

  const prevAxiomNames = new Set(prev.axioms.map((a) => a.name));
  const nextAxiomNames = new Set(next.axioms.map((a) => a.name));
  const axiomsAdded = next.axioms.filter((a) => !prevAxiomNames.has(a.name));
  const axiomsRemoved = prev.axioms.filter((a) => !nextAxiomNames.has(a.name));

  const sorryDelta = nextSorry - prevSorry;
  const axiomDelta = nextAxiom - prevAxiom;

  const hasChanges =
    promisesAdded.length > 0 ||
    promisesRemoved.length > 0 ||
    promisesReworded.length > 0 ||
    theoremsAdded.length > 0 ||
    theoremsRemoved.length > 0 ||
    theoremsRenamed.length > 0 ||
    proofLinksGained.length > 0 ||
    proofLinksLost.length > 0 ||
    sorryDelta !== 0 ||
    axiomDelta !== 0;

  const programSet = new Set();
  for (const x of [
    ...promisesAdded,
    ...promisesRemoved,
    ...promisesReworded,
    ...theoremsAdded,
    ...theoremsRemoved,
    ...theoremsRenamed,
    ...proofLinksGained,
    ...proofLinksLost,
    ...axiomsAdded,
    ...axiomsRemoved,
  ]) {
    if (x.program) programSet.add(x.program);
  }
  if (sorryDelta !== 0) {
    for (const s of next.sorryLocations) programSet.add(s.program);
    for (const s of prev.sorryLocations) programSet.add(s.program);
  }

  const summary = buildPlainSummary({
    promisesAdded,
    promisesRemoved,
    promisesReworded,
    theoremsAdded,
    theoremsRemoved,
    theoremsRenamed,
    proofLinksGained,
    proofLinksLost,
    sorryDelta,
    nextSorry,
    axiomDelta,
    nextAxiom,
  });

  return {
    hasChanges,
    programs: [...programSet].sort(),
    summary,
    promisesAdded,
    promisesRemoved,
    promisesReworded,
    theoremsAdded,
    theoremsRemoved,
    theoremsRenamed,
    proofLinksGained,
    proofLinksLost,
    sorry: { before: prevSorry, after: nextSorry, delta: sorryDelta },
    axiom: {
      before: prevAxiom,
      after: nextAxiom,
      delta: axiomDelta,
      added: axiomsAdded.map((a) => ({ name: a.name, file: a.file, line: a.line, program: a.program })),
      removed: axiomsRemoved.map((a) => ({ name: a.name, file: a.file, line: a.line, program: a.program })),
    },
  };
}

function plural(n, one, many) {
  return n + " " + (n === 1 ? one : many);
}

export function buildPlainSummary(d) {
  const parts = [];
  if (d.promisesAdded.length) {
    parts.push("Added " + plural(d.promisesAdded.length, "Audit promise", "Audit promises"));
  }
  if (d.promisesRemoved.length) {
    parts.push("removed " + plural(d.promisesRemoved.length, "Audit promise", "Audit promises"));
  }
  if (d.promisesReworded.length) {
    parts.push("reworded " + plural(d.promisesReworded.length, "Audit promise", "Audit promises"));
  }
  if (d.theoremsRenamed.length) {
    parts.push("renamed " + plural(d.theoremsRenamed.length, "theorem", "theorems"));
  }
  if (d.theoremsAdded.length) {
    parts.push("added " + plural(d.theoremsAdded.length, "theorem", "theorems"));
  }
  if (d.theoremsRemoved.length) {
    parts.push("removed " + plural(d.theoremsRemoved.length, "theorem", "theorems"));
  }
  if (d.proofLinksGained.length) {
    parts.push(plural(d.proofLinksGained.length, "promise", "promises") + " gained proof links");
  }
  if (d.proofLinksLost.length) {
    parts.push(plural(d.proofLinksLost.length, "promise", "promises") + " lost proof links");
  }
  if (d.sorryDelta !== 0) {
    parts.push(
      d.sorryDelta > 0
        ? "sorry count rose by " + d.sorryDelta + " (to " + d.nextSorry + ")"
        : "sorry count dropped by " + Math.abs(d.sorryDelta) + " (to " + d.nextSorry + ")"
    );
  }
  if (d.axiomDelta !== 0) {
    parts.push(
      d.axiomDelta > 0
        ? "axiom count rose by " + d.axiomDelta + " (to " + d.nextAxiom + ")"
        : "axiom count dropped by " + Math.abs(d.axiomDelta) + " (to " + d.nextAxiom + ")"
    );
  }
  if (!parts.length) return "No Audit promise, theorem, or sorry/axiom changes.";
  const joined = parts.join("; ");
  return joined.charAt(0).toUpperCase() + joined.slice(1) + ".";
}
