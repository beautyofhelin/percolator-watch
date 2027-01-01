// Lean spec parser and commit-diff analyzer for aeyakovenko/percolator-lean.
// Parses Audit promises, theorems, proof links, sorry occurrences, and axioms
// directly from Lean source text, without a Lean toolchain at runtime.
//
// Promise counting follows the same rule as the Proof Explorer (scripts/ProofIndex.lean):
// a promise is a sentence on an Audit page, that is a public def, abbrev, structure or
// inductive whose type is exactly Prop once section variables are taken into account,
// plus a parameterized proposition on an Audit page that no other Audit definition uses.
// Helper predicates such as Allowed or WellFormed, which take the call as a parameter
// and are used by the sentences, are not promises.

export const PROGRAMS = [
  ["Percolator/Core/", "Core"],
  ["Percolator/BufferPools/", "Buffer pools"],
  ["Percolator/Insurance/", "Insurance"],
  ["Percolator/Vault/", "Vault"],
  ["Percolator/Reward/", "Reward auction"],
  ["Percolator/Governance/", "Governance"],
  ["Percolator/Incentives/", "Incentives"],
  ["Percolator/Oracles/", "Oracles"],
  ["Percolator/Oracle/", "Oracles"],
  ["Percolator/Matchers/", "Matchers"],
  ["Percolator/Audit/", "All programs"],
  ["Percolator/Proofs/", "All programs"],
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
      if (ch === "/" && next === "-") { blockDepth++; out[i] = " "; out[i + 1] = " "; i += 2; }
      else if (ch === "-" && next === "/") { blockDepth--; out[i] = " "; out[i + 1] = " "; i += 2; }
      else { out[i] = ch === "\n" ? "\n" : " "; i++; }
      continue;
    }
    if (ch === "/" && next === "-") { blockDepth = 1; out[i] = " "; out[i + 1] = " "; i += 2; continue; }
    if (ch === "-" && next === "-") {
      while (i < n && src[i] !== "\n") { out[i] = " "; i++; }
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
      if (i < n) { out[i] = " "; i++; }
      continue;
    }
    out[i] = ch;
    i++;
  }
  return out.join("");
}

// Doc comments (/-- ... -/) keyed by the 1-based line of the declaration they describe.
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
          if (closeIdx !== -1) { text += "\n" + line.slice(0, closeIdx); break; }
          text += "\n" + line;
        }
      }
      let target = j + 1;
      while (target < rawLines.length && (rawLines[target].trim() === "" || /^\s*@\[/.test(rawLines[target]))) target++;
      if (target < rawLines.length) byTargetLine.set(target + 1, cleanDoc(text));
      i = j + 1;
      continue;
    }
    i++;
  }
  return byTargetLine;
}

const EXCL = ["AtLeastThisManyAccounts", "ExactlyThisManyAccounts"];

function binders(text) {
  // names bound in a parameter list like "(d : Withdraw kind) {kind : PoolKind} [inst : Foo] x y"
  const names = [];
  const re = /[\(\{\[⦃]\s*([^:\)\}\]⦄]+?)\s*:/g;
  let m;
  while ((m = re.exec(text))) {
    for (const n of m[1].trim().split(/\s+/)) if (/^[A-Za-z_][\w']*$/.test(n)) names.push(n);
  }
  // bare identifiers between groups
  const stripped = text.replace(/[\(\{\[⦃][^\)\}\]⦄]*[\)\}\]⦄]/g, " ");
  for (const n of stripped.trim().split(/\s+/)) if (/^[A-Za-z_][\w']*$/.test(n)) names.push(n);
  return names;
}

const DECL_RE = /^\s*(?:@\[[^\]]*\]\s*)*(?:(private|protected)\s+)?(?:noncomputable\s+|partial\s+|unsafe\s+)*(def|abbrev|structure|inductive|opaque|theorem|lemma|axiom|instance|class)\s+([A-Za-z_][\w.']*)/;
const START_RE = /^(?:@\[|private |protected |noncomputable |def |abbrev |structure |inductive |opaque |theorem |lemma |axiom |instance |class |namespace |section |end\b|open |variable |universe |#|example |attribute |set_option |mutual|deriving |export |scoped |local )/;

export function parseFile(file, rawText) {
  const raw = String(rawText || "").replace(/\r\n/g, "\n");
  const rawLines = raw.split("\n");
  const cleanLines = stripCommentsAndStrings(raw).split("\n");
  const audit = isAuditFile(file);
  const ns = [];
  const scopes = []; // stack of {kind, vars: [names], text}
  const decls = [];
  const theorems = [];
  const sorryLines = [];
  const axioms = [];
  cleanLines.forEach((l, idx) => { if (/\bsorry\b/.test(l)) sorryLines.push(idx + 1); });
  let i = 0;
  const scopeVars = () => scopes.flatMap((s) => s.vars);
  while (i < cleanLines.length) {
    const line = cleanLines[i];
    const lineNo = i + 1;
    let m;
    if ((m = line.match(/^\s*namespace\s+([A-Za-z_][\w.]*)/))) { ns.push(m[1]); scopes.push({ kind: "ns", vars: [] }); i++; continue; }
    if ((m = line.match(/^\s*section\b\s*([A-Za-z_][\w.']*)?/))) { scopes.push({ kind: "sec", name: m[1] || "", vars: [] }); i++; continue; }
    if ((m = line.match(/^\s*end\b\s*([A-Za-z_][\w.']*)?/))) {
      const nm = m[1];
      if (scopes.length) {
        // pop until matching scope
        if (!nm) scopes.pop();
        else {
          let k = scopes.length - 1;
          while (k >= 0) {
            const s = scopes[k];
            const label = s.kind === "ns" ? ns[ns.length - 1] : s.name;
            scopes.pop();
            if (s.kind === "ns") ns.pop();
            if (!nm || label === nm || (s.kind === "ns" && nm.endsWith(label))) break;
            k--;
          }
        }
      }
      i++; continue;
    }
    if ((m = line.match(/^\s*variable\b(.*)$/))) {
      let text = m[1];
      let k = i + 1;
      while (k < cleanLines.length && cleanLines[k].trim() !== "" && !START_RE.test(cleanLines[k]) && /^\s/.test(cleanLines[k])) { text += " " + cleanLines[k]; k++; }
      if (scopes.length) scopes[scopes.length - 1].vars.push(...binders(text));
      i = k; continue;
    }
    // attributes on their own line(s)
    let attrStart = i;
    let declLine = line;
    if (/^\s*@\[/.test(line) && !DECL_RE.test(line)) {
      let k = i;
      while (k + 1 < cleanLines.length && !/\]/.test(cleanLines[k])) k++;
      // next non-empty
      let j = k + 1;
      while (j < cleanLines.length && cleanLines[j].trim() === "") j++;
      if (j < cleanLines.length && DECL_RE.test(cleanLines[j])) { declLine = cleanLines[j]; }
    }
    const dm = declLine.match(DECL_RE);
    if (dm && (declLine === line || true)) {
      const startIdx = declLine === line ? i : (() => { let j = i + 1; while (j < cleanLines.length && cleanLines[j].trim() === "") j++; return j; })();
      const vis = dm[1] || "";
      const kind = dm[2];
      const rawName = dm[3];
      // collect block
      let text = cleanLines[startIdx];
      let k = startIdx + 1;
      while (k < cleanLines.length) {
        const l = cleanLines[k];
        if (START_RE.test(l) && !/^\s/.test(l)) break;
        if (l.trim() === "") {
          let j = k + 1;
          while (j < cleanLines.length && cleanLines[j].trim() === "") j++;
          if (j >= cleanLines.length || !/^\s/.test(cleanLines[j])) break;
          text += "\n";
          k++;
          continue;
        }
        text += "\n" + l;
        k++;
      }
      const full = ns.length ? ns.join(".") + "." + rawName : rawName;
      if (kind === "theorem" || kind === "lemma") {
        theorems.push({ name: full, short: rawName.split(".").pop(), file, line: startIdx + 1, program: programOf(file), isPrivate: vis === "private", text });
      } else if (kind === "axiom") {
        axioms.push({ name: full, file, line: startIdx + 1 });
      } else if (audit && kind !== "instance") {
        decls.push({ name: full, short: rawName.split(".").pop(), rawName, file, line: startIdx + 1, kind, vis, text, vars: scopeVars(), program: programOf(file) });
      }
      i = k; continue;
    }
    i++;
  }
  return { file, audit, decls, theorems, sorryLines, axioms, rawLines };
}

function splitSig(text) {
  // split at top-level := or ' where'
  let depth = 0;
  for (let i = 0; i < text.length - 1; i++) {
    const ch = text[i];
    if ("([{⟨".includes(ch)) depth++;
    else if (")]}⟩".includes(ch)) depth = Math.max(0, depth - 1);
    else if (depth === 0 && ch === ":" && text[i + 1] === "=") return { header: text.slice(0, i), body: text.slice(i + 2) };
    else if (depth === 0 && /\s/.test(ch) && text.startsWith("where", i + 1) && /\s|$/.test(text[i + 6] || " ")) return { header: text.slice(0, i), body: text.slice(i + 1) };
  }
  return { header: text, body: "" };
}

function headerParts(header) {
  // remove keyword and name
  const m = header.match(/(def|abbrev|structure|inductive|opaque)\s+([A-Za-z_][\w.']*)/);
  const rest = header.slice(m.index + m[0].length);
  // find top-level ':'
  let depth = 0;
  for (let i = 0; i < rest.length; i++) {
    const ch = rest[i];
    if ("([{⟨".includes(ch)) depth++;
    else if (")]}⟩".includes(ch)) depth = Math.max(0, depth - 1);
    else if (depth === 0 && ch === ":" && rest[i + 1] !== "=") return { params: rest.slice(0, i), type: rest.slice(i + 1).trim() };
  }
  return { params: rest, type: "" };
}

function freeUses(text, v) {
  const word = new RegExp("(^|[^\\w.'])" + v.replace(/'/g, "'") + "(?![\\w'])");
  const cuts = [];
  const head = /(∀|∃|fun|λ|let)\s+/g;
  let m;
  while ((m = head.exec(text))) {
    let j = m.index + m[0].length;
    const names = [];
    // read binder groups until , or => or :=
    while (j < text.length) {
      while (j < text.length && /\s/.test(text[j])) j++;
      const ch = text[j];
      if (ch === "(" || ch === "{" || ch === "[" || ch === "⦃") {
        const close = { "(": ")", "{": "}", "[": "]", "⦃": "⦄" }[ch];
        let depth = 0;
        let k = j;
        for (; k < text.length; k++) {
          if (text[k] === ch) depth++;
          else if (text[k] === close) { depth--; if (depth === 0) break; }
        }
        const inner = text.slice(j + 1, k);
        const before = inner.split(":")[0];
        names.push(...before.trim().split(/\s+/));
        j = k + 1;
        continue;
      }
      if (/[A-Za-z_]/.test(ch || "")) {
        let k = j;
        while (k < text.length && /[\w']/.test(text[k])) k++;
        const id = text.slice(j, k);
        // stop if this looks like the body (followed by something that is not a binder)
        names.push(id);
        j = k;
        // if next nonspace is ':' then skip type until , => := or next group
        let q = j;
        while (q < text.length && /\s/.test(text[q])) q++;
        if (text[q] === ":") {
          let depth = 0;
          q++;
          for (; q < text.length; q++) {
            const c = text[q];
            if ("([{⟨".includes(c)) depth++;
            else if (")]}⟩".includes(c)) depth--;
            else if (depth === 0 && (c === "," || text.startsWith("=>", q) || text.startsWith(":=", q))) break;
          }
          j = q;
        }
        continue;
      }
      break;
    }
    if (!names.includes(v)) continue;
    // scope extends to end of enclosing bracket
    let depth = 0;
    let e = j;
    for (; e < text.length; e++) {
      const c = text[e];
      if ("([{⟨".includes(c)) depth++;
      else if (")]}⟩".includes(c)) { if (depth === 0) break; depth--; }
    }
    cuts.push([m.index, e]);
  }
  cuts.sort((a, b) => b[0] - a[0]);
  let t = text;
  for (const [a, b] of cuts) t = t.slice(0, a) + " " + t.slice(b);
  return word.test(t);
}

function ids(text) {
  const out = new Set();
  for (const m of text.matchAll(/[A-Za-z_][\w.']*/g)) {
    out.add(m[0]);
    for (const part of m[0].split(".")) if (part) out.add(part);
  }
  return out;
}
function tokens(text) {
  return [...text.matchAll(/[A-Za-z_][\w.']*/g)].map((m) => m[0]);
}


export function classify(files) {
  const parsed = [...files.values()];
  const auditDecls = parsed.flatMap((p) => p.decls);
  const sentences = [];
  const candidates = [];
  for (const d of auditDecls) {
    if (d.vis === "private") continue;
    if (EXCL.some((s) => d.short === s)) continue;
    const { header, body } = splitSig(d.text);
    const { params, type } = headerParts(header);
    d.body = body; d.params = params; d.type = type.replace(/\s+/g, " ").trim();
    const explicit = binders(params);
    const usedVars = d.vars.filter((v) => freeUses(d.text, v));
    d.allParams = [...explicit, ...usedVars];
    const isPropType = d.type === "Prop";
    const isPropValued = isPropType || /(→|->)\s*Prop$/.test(d.type);
    if (!isPropValued) continue;
    if (d.allParams.length === 0 && isPropType) sentences.push(d);
    else candidates.push(d);
  }
  // used: constants in type/value of non-theorem audit declarations
  const shortIndex = new Map();
  for (const d of auditDecls) {
    if (!shortIndex.has(d.short)) shortIndex.set(d.short, []);
    shortIndex.get(d.short).push(d);
  }
  const used = new Set();
  for (const d of auditDecls) {
    for (const tok of tokens(d.text)) {
      const short = tok.split(".").pop();
      const cands = shortIndex.get(short);
      if (!cands) continue;
      const others = cands.filter((c) => c !== d);
      if (!others.length) continue;
      const nsOf = (n) => n.split(".").slice(0, -1).join(".");
      const progDir = (f) => f.split("/").slice(0, 2).join("/");
      if (tok.includes(".")) {
        const suffix = others.filter((c) => c.name === tok || c.name.endsWith("." + tok));
        if (suffix.length) { for (const c of suffix) used.add(c.name + "@" + c.file); continue; }
      }
      const sameFile = others.filter((c) => c.file === d.file);
      if (sameFile.length) { for (const c of sameFile) used.add(c.name + "@" + c.file); continue; }
      const sameNs = others.filter((c) => d.name.startsWith(nsOf(c.name) + ".") || nsOf(c.name) === nsOf(d.name));
      if (sameNs.length) { for (const c of sameNs) used.add(c.name + "@" + c.file); continue; }
      const sameProg = others.filter((c) => progDir(c.file) === progDir(d.file));
      if (sameProg.length) { for (const c of sameProg) used.add(c.name + "@" + c.file); continue; }
      for (const c of others) used.add(c.name + "@" + c.file);
    }
  }
  const withParams = candidates.filter((d) => !used.has(d.name + "@" + d.file));
  return { sentences, candidates, withParams, promises: [...sentences, ...withParams] };
}

export { freeUses };


// Parse one Lean file. Returns Audit declarations (classified later, across files),
// theorem declarations, sorry lines and axioms.
export function parseLeanFile(file, rawText) {
  const p = parseFile(file, rawText);
  const docs = extractDocComments(p.rawLines);
  for (const d of p.decls) d.doc = docs.get(d.line) || "";
  for (const t of p.theorems) {
    t.doc = docs.get(t.line) || "";
    const { header } = splitSig(t.text);
    // theorem type: text after the top-level ':' in the header
    let depth = 0;
    let type = "";
    const m = header.match(/(theorem|lemma)\s+[A-Za-z_][\w.']*/);
    const rest = m ? header.slice(m.index + m[0].length) : header;
    for (let i = 0; i < rest.length; i++) {
      const ch = rest[i];
      if ("([{⟨".includes(ch)) depth++;
      else if (")]}⟩".includes(ch)) depth = Math.max(0, depth - 1);
      else if (depth === 0 && ch === ":" && rest[i + 1] !== "=") { type = rest.slice(i + 1); break; }
    }
    t.typeText = normalizeLeanExpr(type);
    t.refs = tokens(type);
  }
  return p;
}

function shortSnippet(s, maxLen = 140) {
  const flat = String(s || "").replace(/\s+/g, " ").trim();
  if (flat.length <= maxLen) return flat;
  return flat.slice(0, maxLen - 1).replace(/\s+\S*$/, "") + "…";
}

// Build indexes and promise -> proving theorem links.
export function buildSpecIndex(filesMap) {
  const c = classify(filesMap);
  const promisesByName = new Map();
  const promisesByShort = new Map();
  const theoremsByName = new Map();
  const linksByPromise = new Map();
  const sorryLocations = [];
  const axioms = [];

  for (const d of c.promises) {
    const { body } = splitSig(d.text);
    const p = {
      name: d.name,
      short: d.short,
      file: d.file,
      line: d.line,
      program: d.program,
      kind: d.kind,
      doc: d.doc || "",
      statement: normalizeLeanExpr(body),
    };
    promisesByName.set(p.name, p);
    if (!promisesByShort.has(p.short)) promisesByShort.set(p.short, []);
    promisesByShort.get(p.short).push(p);
    linksByPromise.set(p.name, new Set());
  }
  for (const parsed of filesMap.values()) {
    for (const t of parsed.theorems) theoremsByName.set(t.name, t);
    for (const line of parsed.sorryLines) sorryLocations.push({ file: parsed.file, line, program: parsed.program });
    for (const ax of parsed.axioms) axioms.push({ ...ax, program: parsed.program });
  }

  for (const t of theoremsByName.values()) {
    if (t.isPrivate) continue;
    const tDir = t.file.split("/").slice(0, 2).join("/");
    for (const ref of t.refs) {
      if (promisesByName.has(ref)) { linksByPromise.get(ref).add(t.name); continue; }
      const short = ref.split(".").pop();
      const candidates = promisesByShort.get(short);
      if (!candidates || !candidates.length) continue;
      if (ref.includes(".")) {
        const suffix = "." + ref;
        for (const q of candidates) if (q.name.endsWith(suffix)) linksByPromise.get(q.name).add(t.name);
      } else if (candidates.length === 1) {
        const q = candidates[0];
        const qDir = q.file.split("/").slice(0, 2).join("/");
        if (qDir === tDir || t.file.startsWith("Percolator/Proofs/") || q.file.startsWith("Percolator/Audit/")) linksByPromise.get(q.name).add(t.name);
      } else {
        const sameDir = candidates.filter((q) => q.file.split("/").slice(0, 2).join("/") === tDir);
        if (sameDir.length === 1) linksByPromise.get(sameDir[0].name).add(t.name);
      }
    }
  }
  const linksSorted = new Map();
  for (const [k, set] of linksByPromise.entries()) linksSorted.set(k, [...set].sort());
  return { promisesByName, theoremsByName, linksByPromise: linksSorted, sorryLocations, axioms, sentences: c.sentences.length, withParams: c.withParams.length };
}

// ---------- diff with move/rename detection ----------

function stmtKey(p) {
  return p.statement && p.statement.length >= 12 ? p.statement : null;
}

// Pair removed and added items that are the same thing under another name or in another file.
function pairMoves(removed, added, opts) {
  const pairs = [];
  const usedR = new Set();
  const usedA = new Set();
  const tryPass = (keyOf, unique) => {
    const byKeyA = new Map();
    for (const a of added) {
      if (usedA.has(a)) continue;
      const k = keyOf(a);
      if (!k) continue;
      if (!byKeyA.has(k)) byKeyA.set(k, []);
      byKeyA.get(k).push(a);
    }
    const countR = new Map();
    if (unique) for (const r of removed) { if (usedR.has(r)) continue; const k = keyOf(r); if (k) countR.set(k, (countR.get(k) || 0) + 1); }
    for (const r of removed) {
      if (usedR.has(r)) continue;
      const k = keyOf(r);
      if (!k) continue;
      const cands = (byKeyA.get(k) || []).filter((a) => !usedA.has(a));
      if (!cands.length) continue;
      if (unique && (cands.length > 1 || countR.get(k) > 1)) continue;
      const pick = cands.find((a) => a.file === r.file) || cands[0];
      usedR.add(r);
      usedA.add(pick);
      pairs.push([r, pick]);
    }
  };
  for (const pass of opts) tryPass(pass.keyOf, pass.unique);
  return { pairs, removedLeft: removed.filter((r) => !usedR.has(r)), addedLeft: added.filter((a) => !usedA.has(a)) };
}

// Leading label of a doc comment, such as "4a." or "6.": stable when a promise is renamed and reworded.
export function docLabel(doc) {
  const m = String(doc || "").replace(/^\*+/, "").trim().match(/^(\d+[a-z]?)\.(?=\s|$|\*)/);
  return m ? m[1] : null;
}

function words(s) {
  return new Set(String(s || "").toLowerCase().replace(/[^a-z0-9$. ]+/g, " ").split(/\s+/).filter((w) => w.length > 1));
}

export function similarity(a, b) {
  const A = words(a), B = words(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  return inter / (A.size + B.size - inter);
}

// Later passes for promises whose name and text both changed: same file (or a file git
// reports as renamed) and same doc label, or same place in the same file with similar text.
function pairPromisesLoosely(removed, added, fileRenames) {
  const pairs = [];
  const usedR = new Set();
  const usedA = new Set();
  const samePlace = (r, a) => a.file === r.file || (fileRenames && fileRenames.get(r.file) === a.file);
  const match = (ok) => {
    for (const r of removed) {
      if (usedR.has(r)) continue;
      const cands = added.filter((a) => !usedA.has(a) && samePlace(r, a) && ok(r, a));
      if (cands.length !== 1) continue;
      // the candidate must also have only this one removed partner
      const back = removed.filter((x) => !usedR.has(x) && samePlace(x, cands[0]) && ok(x, cands[0]));
      if (back.length !== 1) continue;
      usedR.add(r);
      usedA.add(cands[0]);
      pairs.push([r, cands[0]]);
    }
  };
  match((r, a) => {
    const lr = docLabel(r.doc), la = docLabel(a.doc);
    return lr && la && lr === la;
  });
  match((r, a) => Math.abs(r.line - a.line) <= 6 && similarity(r.doc || r.statement, a.doc || a.statement) >= 0.5);
  // Same short name in the same file, or in a file git reports as renamed.
  match((r, a) => r.short === a.short);
  // Same line in the same file, only when the names still share a distinctive ending,
  // such as InsuranceChecksInside -> BufferPoolsChecksInside.
  match((r, a) => {
    if (r.line !== a.line || a.file !== r.file) return false;
    const x = r.short || "";
    const y = a.short || "";
    let n = 0;
    while (n < x.length && n < y.length && x[x.length - 1 - n] === y[y.length - 1 - n]) n++;
    return n >= 6;
  });
  return { pairs, removedLeft: removed.filter((r) => !usedR.has(r)), addedLeft: added.filter((a) => !usedA.has(a)) };
}

// Files git lists as deleted and added can still be the same file under a new
// path when the content changed too much for rename detection. Pair them when
// the file name is the same, or when most theorem names in the old file appear
// again in the new file.
export function inferFileRenames(prevFiles, nextFiles, known) {
  const map = new Map(known || []);
  const removedFiles = [...prevFiles].filter((f) => !nextFiles.has(f) && ![...map.keys()].includes(f));
  const addedFiles = [...nextFiles].filter((f) => !prevFiles.has(f) && ![...map.values()].includes(f));
  const base = (f) => f.split("/").pop();
  const usedA = new Set();
  for (const r of removedFiles) {
    const cands = addedFiles.filter((a) => !usedA.has(a) && base(a) === base(r));
    const backs = removedFiles.filter((x) => base(x) === base(r));
    if (cands.length === 1 && backs.length === 1) {
      map.set(r, cands[0]);
      usedA.add(cands[0]);
    }
  }
  return map;
}

function correspondingFile(file, fileRenames) {
  return (fileRenames && fileRenames.get(file)) || file;
}

function nameTokens(s) {
  return String(s || "")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_'.]/g, " ")
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
}

function nameSimilarity(a, b) {
  const A = new Set(nameTokens(a));
  const B = new Set(nameTokens(b));
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  return inter / (A.size + B.size - inter);
}

// Theorems whose name stayed but whose statement was rewritten by a rename
// (Insurance -> BufferPools) are still the same theorem when they sit in the
// same file or in a file git reports as renamed.
function pairTheoremsByPlace(removed, added, fileRenames) {
  const pairs = [];
  const usedR = new Set();
  const usedA = new Set();
  const sameFile = (r, a) => a.file === correspondingFile(r.file, fileRenames) || a.file === r.file;
  const match = (ok) => {
    for (const r of removed) {
      if (usedR.has(r)) continue;
      const cands = added.filter((a) => !usedA.has(a) && sameFile(r, a) && ok(r, a));
      if (cands.length !== 1) continue;
      const back = removed.filter((x) => !usedR.has(x) && sameFile(x, cands[0]) && ok(x, cands[0]));
      if (back.length !== 1) continue;
      usedR.add(r);
      usedA.add(cands[0]);
      pairs.push([r, cands[0]]);
    }
  };
  match((r, a) => r.short === a.short);
  // Same place in the same file or a renamed file, when the names still share an ending.
  // insurance_settled -> crossMarginBuffer_settled, insuranceOps -> bufferPoolsOps.
  match((r, a) => {
    if (Math.abs(r.line - a.line) > 6) return false;
    const x = r.short || "";
    const y = a.short || "";
    let n = 0;
    while (n < x.length && n < y.length && x[x.length - 1 - n] === y[y.length - 1 - n]) n++;
    if (n >= 5 && x !== y) return true;
    const tx = String(r.typeText || "").trim();
    const ty = String(a.typeText || "").trim();
    if (/^[A-Za-z_][A-Za-z0-9_']*$/.test(tx) && /^[A-Za-z_][A-Za-z0-9_']*$/.test(ty)) {
      let m = 0;
      while (m < tx.length && m < ty.length && tx[tx.length - 1 - m] === ty[ty.length - 1 - m]) m++;
      return m >= 3 && tx !== ty;
    }
    return false;
  });
  // Remaining leftovers in one corresponding file, paired in source order when
  // the names or the statements are still recognisably the same theorem.
  const groups = new Map();
  for (const r of removed) {
    if (usedR.has(r)) continue;
    const key = correspondingFile(r.file, fileRenames);
    if (!groups.has(key)) groups.set(key, { r: [], a: [] });
    groups.get(key).r.push(r);
  }
  for (const a of added) {
    if (usedA.has(a)) continue;
    const key = a.file;
    if (!groups.has(key)) groups.set(key, { r: [], a: [] });
    groups.get(key).a.push(a);
  }
  for (const g of groups.values()) {
    const rs = g.r.filter((r) => !usedR.has(r)).sort((x, y) => x.line - y.line);
    const as = g.a.filter((a) => !usedA.has(a)).sort((x, y) => x.line - y.line);
    if (!rs.length || !as.length) continue;
    if (rs.length === as.length) {
      const scored = rs.map((r, i) => {
        const a = as[i];
        return Math.max(nameSimilarity(r.short, a.short), similarity(r.typeText, a.typeText));
      });
      const avg = scored.reduce((s, n) => s + n, 0) / scored.length;
      const renamedFile = rs.some((r) => fileRenames && fileRenames.get(r.file) && fileRenames.get(r.file) !== r.file);
      const linesClose = rs.every((r, i) => Math.abs(r.line - as[i].line) <= 8);
      if (avg >= 0.34 || (renamedFile && linesClose && avg >= 0.2)) {
        for (let i = 0; i < rs.length; i++) {
          usedR.add(rs[i]);
          usedA.add(as[i]);
          pairs.push([rs[i], as[i]]);
        }
        continue;
      }
    }
    // Unequal counts: pair nearest lines when the names look related.
    for (const r of rs) {
      if (usedR.has(r)) continue;
      let best = null;
      let bestScore = 0;
      for (const a of as) {
        if (usedA.has(a)) continue;
        const score = Math.max(nameSimilarity(r.short, a.short), similarity(r.typeText, a.typeText));
        const close = Math.abs(r.line - a.line) <= 12;
        if (score >= 0.45 && close && score > bestScore) { best = a; bestScore = score; }
      }
      if (!best) continue;
      usedR.add(r);
      usedA.add(best);
      pairs.push([r, best]);
    }
  }
  return { pairs, removedLeft: removed.filter((r) => !usedR.has(r)), addedLeft: added.filter((a) => !usedA.has(a)) };
}


function identPieces(s) {
  return String(s || "").match(/[A-Za-z_][A-Za-z0-9_']*/g) || [];
}

function camelWords(s) {
  return String(s || "")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/_/g, " ")
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
}

// Learn identifier renames from promises and theorems that moved or were renamed.
export function learnIdentifierRenames(moves, fileRenames) {
  const votes = new Map();
  const vote = (a, b) => {
    if (!a || !b || a === b || a.length < 2) return;
    if (!votes.has(a)) votes.set(a, new Map());
    votes.get(a).set(b, (votes.get(a).get(b) || 0) + 1);
  };
  for (const m of moves) {
    for (const key of ["short", "typeText", "statement", "name"]) {
      const A = identPieces(m.from[key] || "");
      const B = identPieces(m.to[key] || "");
      if (A.length !== B.length) continue;
      for (let i = 0; i < A.length; i++) if (A[i] !== B[i]) vote(A[i], B[i]);
    }
    if (m.from.short !== m.to.short) vote(m.from.short, m.to.short);
  }
  if (fileRenames) {
    for (const [from, to] of fileRenames.entries()) {
      const A = from.split(/[/_.]/).filter(Boolean);
      const B = to.split(/[/_.]/).filter(Boolean);
      if (A.length === B.length) for (let i = 0; i < A.length; i++) if (A[i] !== B[i]) vote(A[i], B[i]);
    }
  }
  const map = new Map();
  for (const [a, m] of votes) {
    const best = [...m.entries()].sort((x, y) => y[1] - x[1] || y[0].length - x[0].length)[0];
    if (best && best[1] >= 2) map.set(a, best[0]);
  }
  return map;
}

function rewriteIdentifier(id, map) {
  if (map.has(id)) return map.get(id);
  const parts = id.split("_");
  const rewritten = parts.map((part) => {
    const bits = part.replace(/([a-z0-9])([A-Z])/g, "$1\0$2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1\0$2").split("\0");
    return bits.map((bit) => (map.has(bit) ? map.get(bit) : bit)).join("");
  });
  return rewritten.join("_");
}

function normalizeStatement(s, map) {
  return String(s || "")
    .replace(/[A-Za-z_][A-Za-z0-9_']*/g, (id) => rewriteIdentifier(id, map))
    .replace(/\s+/g, " ")
    .replace(/\s*;\s*/g, " ")
    .trim();
}

function normalizeDoc(s, map) {
  const words = String(s || "").toLowerCase().replace(/[-–]/g, " ").split(/[^a-z0-9']+/).filter(Boolean);
  const out = [];
  for (const w of words) {
    let rep = null;
    if (map.has(w)) rep = map.get(w);
    else {
      for (const [a, b] of map) {
        if (a.toLowerCase() === w && a === a.toLowerCase()) { rep = b; break; }
      }
    }
    if (rep) out.push(...camelWords(rep));
    else out.push(w);
  }
  return out.join(" ");
}

function canonDoc(s) {
  return String(s || "")
    .replace(/\b(a|an|the)\b/g, " ")
    .replace(/'s\b/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function markRenameOnlyRewords(reworded, moves, fileRenames) {
  const map = learnIdentifierRenames(moves, fileRenames);
  for (const item of reworded) {
    const beforeStmt = normalizeStatement(item._beforeStmt || "", map);
    const afterStmt = normalizeStatement(item._afterStmt || "", new Map());
    const beforeDoc = canonDoc(normalizeDoc(item._beforeDoc || "", map));
    const afterDoc = canonDoc(normalizeDoc(item._afterDoc || "", new Map()));
    const stmtOk = beforeStmt === afterStmt;
    const docOk = beforeDoc === afterDoc || similarity(beforeDoc, afterDoc) >= 0.96;
    item.renameOnly = Boolean(map.size) && stmtOk && docOk;
    delete item._beforeStmt;
    delete item._afterStmt;
    delete item._beforeDoc;
    delete item._afterDoc;
  }
}

export function diffSpecIndexes(prev, next, options = {}) {
  const fileRenames = options.fileRenames || null;
  const promisesAddedRaw = [];
  const promisesRemovedRaw = [];
  const promisesReworded = [];
  const promisesMoved = [];

  for (const [name, p] of next.promisesByName.entries()) {
    const old = prev.promisesByName.get(name);
    if (!old) { promisesAddedRaw.push(p); continue; }
    if (old.file !== p.file) {
      promisesMoved.push({ kind: "moved", from: old, to: p });
    }
    const docChanged = old.doc !== p.doc;
    const stmtChanged = old.statement !== p.statement;
    if (docChanged || stmtChanged) {
      promisesReworded.push({
        name: p.name, short: p.short, file: p.file, line: p.line, program: p.program,
        kind: docChanged && stmtChanged ? "both" : docChanged ? "doc" : "statement",
        beforeDoc: docChanged ? shortSnippet(old.doc, 140) : "",
        afterDoc: docChanged ? shortSnippet(p.doc, 140) : "",
        beforeStmt: stmtChanged ? shortSnippet(old.statement, 140) : "",
        afterStmt: stmtChanged ? shortSnippet(p.statement, 140) : "",
        _beforeDoc: old.doc || "",
        _afterDoc: p.doc || "",
        _beforeStmt: old.statement || "",
        _afterStmt: p.statement || "",
      });
    }
  }
  for (const [name, p] of prev.promisesByName.entries()) if (!next.promisesByName.has(name)) promisesRemovedRaw.push(p);

  const pp = pairMoves(promisesRemovedRaw, promisesAddedRaw, [
    { keyOf: (p) => (stmtKey(p) ? "s:" + p.short + "|" + p.statement : null), unique: false },
    { keyOf: (p) => (stmtKey(p) ? "s:" + p.statement : null), unique: true },
    { keyOf: (p) => (p.doc && p.doc.length >= 20 ? "d:" + p.short + "|" + p.doc : null), unique: false },
  ]);
  const loose = pairPromisesLoosely(pp.removedLeft, pp.addedLeft, fileRenames);
  for (const [r, a] of [...pp.pairs, ...loose.pairs]) promisesMoved.push({ kind: r.short === a.short ? "moved" : "renamed", from: r, to: a });
  // A moved promise whose text changed is also reworded.
  for (const mv of promisesMoved) {
    const old = mv.from, p = mv.to;
    if (old.name === p.name) continue;
    const docChanged = old.doc !== p.doc;
    const stmtChanged = old.statement !== p.statement;
    if (docChanged || stmtChanged) {
      promisesReworded.push({
        name: p.name, short: p.short, file: p.file, line: p.line, program: p.program,
        kind: docChanged && stmtChanged ? "both" : docChanged ? "doc" : "statement",
        beforeDoc: docChanged ? shortSnippet(old.doc, 140) : "",
        afterDoc: docChanged ? shortSnippet(p.doc, 140) : "",
        beforeStmt: stmtChanged ? shortSnippet(old.statement, 140) : "",
        afterStmt: stmtChanged ? shortSnippet(p.statement, 140) : "",
        _beforeDoc: old.doc || "",
        _afterDoc: p.doc || "",
        _beforeStmt: old.statement || "",
        _afterStmt: p.statement || "",
      });
    }
  }
  const promisesAdded = loose.addedLeft;
  const promisesRemoved = loose.removedLeft;

  // Theorems
  const thmAddedRaw = [];
  const thmRemovedRaw = [];
  const theoremsMoved = [];
  for (const [name, t] of next.theoremsByName.entries()) {
    const old = prev.theoremsByName.get(name);
    if (!old) thmAddedRaw.push(t);
    else if (old.file !== t.file) theoremsMoved.push({ kind: "moved", from: old, to: t });
  }
  for (const [name, t] of prev.theoremsByName.entries()) if (!next.theoremsByName.has(name)) thmRemovedRaw.push(t);

  const tp = pairMoves(thmRemovedRaw, thmAddedRaw, [
    { keyOf: (t) => (t.typeText && t.typeText.length >= 8 ? "n:" + t.short + "|" + t.typeText : null), unique: false },
    { keyOf: (t) => (t.typeText && t.typeText.length >= 8 ? "t:" + t.typeText : null), unique: true },
  ]);
  for (const [r, a] of tp.pairs) theoremsMoved.push({ kind: r.short === a.short ? "moved" : "renamed", from: r, to: a });
  const tloose = pairTheoremsByPlace(tp.removedLeft, tp.addedLeft, fileRenames);
  for (const [r, a] of tloose.pairs) theoremsMoved.push({ kind: r.short === a.short ? "moved" : "renamed", from: r, to: a });
  const theoremsAdded = tloose.addedLeft;
  const theoremsRemoved = tloose.removedLeft;
  markRenameOnlyRewords(promisesReworded, [...promisesMoved, ...theoremsMoved], fileRenames);

  // Proof links, following moved/renamed promises and moved/renamed theorems.
  const renameMap = new Map(); // old promise name -> new promise name
  for (const mv of promisesMoved) if (mv.from.name !== mv.to.name) renameMap.set(mv.from.name, mv.to.name);
  const thmRename = new Map(); // old theorem name -> new theorem name
  for (const mv of theoremsMoved) if (mv.from.name !== mv.to.name) thmRename.set(mv.from.name, mv.to.name);
  const proofLinksGained = [];
  const proofLinksLost = [];
  const prevNameOf = new Map();
  for (const [o, n] of renameMap) prevNameOf.set(n, o);
  for (const [name, p] of next.promisesByName.entries()) {
    const oldName = prev.promisesByName.has(name) ? name : prevNameOf.get(name);
    if (!oldName) continue;
    const before = (prev.linksByPromise.get(oldName) || []).map((x) => thmRename.get(x) || x);
    const beforeSet = new Set(before);
    const afterSet = new Set(next.linksByPromise.get(name) || []);
    const gained = [...afterSet].filter((x) => !beforeSet.has(x)).sort();
    const lost = [...beforeSet].filter((x) => !afterSet.has(x)).sort();
    if (gained.length) proofLinksGained.push({ promise: p.name, promiseShort: p.short, file: p.file, line: p.line, program: p.program, theorems: gained });
    if (lost.length) proofLinksLost.push({ promise: p.name, promiseShort: p.short, file: p.file, line: p.line, program: p.program, theorems: lost });
  }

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
    promisesAdded.length > 0 || promisesRemoved.length > 0 || promisesReworded.length > 0 || promisesMoved.length > 0 ||
    theoremsAdded.length > 0 || theoremsRemoved.length > 0 || theoremsMoved.length > 0 ||
    proofLinksGained.length > 0 || proofLinksLost.length > 0 || sorryDelta !== 0 || axiomDelta !== 0;

  const programSet = new Set();
  for (const x of [...promisesAdded, ...promisesRemoved, ...promisesReworded, ...theoremsAdded, ...theoremsRemoved, ...proofLinksGained, ...proofLinksLost, ...axiomsAdded, ...axiomsRemoved]) {
    if (x.program) programSet.add(x.program);
  }
  for (const mv of [...promisesMoved, ...theoremsMoved]) {
    if (mv.to.program) programSet.add(mv.to.program);
    if (mv.from.program) programSet.add(mv.from.program);
  }
  if (sorryDelta !== 0) {
    for (const s of next.sorryLocations) if (s.program) programSet.add(s.program);
    for (const s of prev.sorryLocations) if (s.program) programSet.add(s.program);
  }

  const summary = buildPlainSummary({
    promisesAdded, promisesRemoved, promisesReworded, promisesMoved,
    theoremsAdded, theoremsRemoved, theoremsMoved,
    proofLinksGained, proofLinksLost, sorryDelta, nextSorry, axiomDelta, nextAxiom,
  });

  return {
    hasChanges,
    programs: [...programSet].sort(),
    summary,
    promisesAdded, promisesRemoved, promisesReworded, promisesMoved,
    theoremsAdded, theoremsRemoved, theoremsMoved,
    proofLinksGained, proofLinksLost,
    sorry: { before: prevSorry, after: nextSorry, delta: sorryDelta },
    axiom: { before: prevAxiom, after: nextAxiom, delta: axiomDelta, added: axiomsAdded, removed: axiomsRemoved },
  };
}

function plural(n, one, many) {
  return n + " " + (n === 1 ? one : many);
}

export function buildPlainSummary(d) {
  const parts = [];
  const moved = d.promisesMoved || [];
  const tmoved = d.theoremsMoved || [];
  if (d.promisesAdded.length) parts.push("added " + plural(d.promisesAdded.length, "Audit promise", "Audit promises"));
  if (d.promisesRemoved.length) parts.push("removed " + plural(d.promisesRemoved.length, "Audit promise", "Audit promises"));
  if (moved.length) {
    const renamed = moved.filter((m) => m.kind === "renamed").length;
    const onlyMoved = moved.length - renamed;
    const bits = [];
    if (onlyMoved) bits.push("moved " + plural(onlyMoved, "Audit promise", "Audit promises") + " to another file or namespace");
    if (renamed) bits.push("renamed " + plural(renamed, "Audit promise", "Audit promises"));
    parts.push(...bits);
  }
  if (d.promisesReworded.length) {
    const renameOnly = d.promisesReworded.filter((x) => x.renameOnly).length;
    const real = d.promisesReworded.length - renameOnly;
    if (real) parts.push("reworded " + plural(real, "Audit promise", "Audit promises"));
    if (renameOnly) parts.push(plural(renameOnly, "Audit promise", "Audit promises") + " changed only by renaming");
  }
  if (tmoved.length) {
    const renamed = tmoved.filter((m) => m.kind === "renamed").length;
    const onlyMoved = tmoved.length - renamed;
    if (onlyMoved) parts.push("moved " + plural(onlyMoved, "theorem", "theorems"));
    if (renamed) parts.push("renamed " + plural(renamed, "theorem", "theorems"));
  }
  if (d.theoremsAdded.length) parts.push("added " + plural(d.theoremsAdded.length, "theorem", "theorems"));
  if (d.theoremsRemoved.length) parts.push("removed " + plural(d.theoremsRemoved.length, "theorem", "theorems"));
  if (d.proofLinksGained.length) parts.push(plural(d.proofLinksGained.length, "promise", "promises") + " gained proof links");
  if (d.proofLinksLost.length) parts.push(plural(d.proofLinksLost.length, "promise", "promises") + " lost proof links");
  if (d.sorryDelta !== 0) {
    parts.push(d.sorryDelta > 0
      ? "sorry count rose by " + d.sorryDelta + " (to " + d.nextSorry + ")"
      : "sorry count dropped by " + Math.abs(d.sorryDelta) + " (to " + d.nextSorry + ")");
  }
  if (d.axiomDelta !== 0) {
    parts.push(d.axiomDelta > 0
      ? "axiom count rose by " + d.axiomDelta + " (to " + d.nextAxiom + ")"
      : "axiom count dropped by " + Math.abs(d.axiomDelta) + " (to " + d.nextAxiom + ")");
  }
  if (!parts.length) return "No Audit promise, theorem, or sorry/axiom changes.";
  const joined = parts.join("; ");
  return joined.charAt(0).toUpperCase() + joined.slice(1) + ".";
}
