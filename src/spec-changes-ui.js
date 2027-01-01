// Spec Changes UI (#changes): daily-driver timeline of how aeyakovenko/percolator-lean changes.
// Data is built from real git history by scripts/spec-changes.mjs -> data/spec-changes.json.

const PAGE_SIZE = 30;
const PROGRAM_ORDER = [
  "Core",
  "Buffer pools",
  "Reward auction",
  "Governance",
  "Incentives",
  "Oracles",
  "Matchers",
  "All programs",
];

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[ch]));
}

function fmtDateDay(iso) {
  if (!iso) return "";
  return iso.slice(0, 10);
}

function fmtDateTime(iso) {
  if (!iso) return "";
  return iso.slice(0, 16).replace("T", " ") + " UTC";
}

function fmtNum(n) {
  return Number(n || 0).toLocaleString("en-US");
}

function blobUrl(source, hash, file, line) {
  return source + "/blob/" + hash + "/" + file + (line ? "#L" + line : "");
}

function commitUrl(source, hash) {
  return source + "/commit/" + hash;
}

function shortFile(file) {
  return String(file || "").replace(/^Percolator\//, "");
}

async function copyText(text) {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {}
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.top = "-9999px";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function initSpecChanges() {
  const section = document.getElementById("changes");
  const host = document.getElementById("sc-stage");
  if (!section || !host) return;

  let data = null;
  let loading = null;
  let started = false;

  const state = {
    program: "all",
    kind: "all",
    day: null,
    q: "",
    selectedId: null,
    limit: PAGE_SIZE,
  };

  function load() {
    if (data) return Promise.resolve(data);
    if (!loading) {
      loading = fetch("./data/spec-changes.json")
        .then((r) => {
          if (!r.ok) throw new Error("HTTP " + r.status);
          return r.json();
        })
        .then((j) => {
          data = j;
          return j;
        })
        .catch((err) => {
          loading = null;
          host.innerHTML =
            '<p class="sc-error">Could not load spec changes data (' + esc(err.message) + ").</p>";
          throw err;
        });
    }
    return loading;
  }

  function extractCommitFromHash() {
    const h = location.hash || "";
    if (!h.startsWith("#changes")) return null;
    const m = h.match(/[&?]commit=([a-f0-9]{6,40})/i);
    return m ? m[1].toLowerCase() : null;
  }

  function writeHash(commitId) {
    const next = commitId ? "#changes&commit=" + encodeURIComponent(commitId) : "#changes";
    try {
      if (location.hash !== next) history.replaceState(null, "", next);
    } catch {}
  }

  function matchesKind(c, kind) {
    const ct = c.counts || {};
    if (kind === "all") return true;
    if (kind === "promises") return (ct.pa || 0) > 0 || (ct.pr || 0) > 0;
    if (kind === "reworded") return (ct.pw || 0) > 0;
    if (kind === "links") return (ct.lg || 0) > 0 || (ct.ll || 0) > 0;
    if (kind === "sorry") return (ct.sd || 0) !== 0 || (ct.ad || 0) !== 0;
    return true;
  }

  function matchesQuery(c, q) {
    if (!q) return true;
    const needle = q.toLowerCase();
    if (c.id.toLowerCase().includes(needle)) return true;
    if ((c.subject || "").toLowerCase().includes(needle)) return true;
    if ((c.summary || "").toLowerCase().includes(needle)) return true;
    if ((c.programs || []).some((p) => p.toLowerCase().includes(needle))) return true;
    for (const key of ["pa", "pr", "pw", "ta", "tr", "lg", "ll"]) {
      const arr = c[key];
      if (!arr) continue;
      for (const item of arr) {
        if ((item.s || "").toLowerCase().includes(needle)) return true;
        if ((item.f || "").toLowerCase().includes(needle)) return true;
      }
    }
    if (c.tn) {
      for (const r of c.tn) {
        if ((r.from || "").toLowerCase().includes(needle) || (r.to || "").toLowerCase().includes(needle)) {
          return true;
        }
      }
    }
    return false;
  }

  function filteredChanges() {
    if (!data) return [];
    return data.changes.filter((c) => {
      if (state.program !== "all" && !(c.programs || []).includes(state.program)) return false;
      if (state.day && fmtDateDay(c.date) !== state.day) return false;
      if (!matchesKind(c, state.kind)) return false;
      if (!matchesQuery(c, state.q)) return false;
      return true;
    });
  }

  function findById(id) {
    if (!data || !id) return null;
    const low = id.toLowerCase();
    return (
      data.changes.find((c) => c.id.toLowerCase() === low) ||
      data.changes.find((c) => c.hash.toLowerCase().startsWith(low)) ||
      null
    );
  }

  function readHash() {
    const req = extractCommitFromHash();
    if (!req || !data) return false;
    const hit = findById(req);
    if (!hit) return false;
    state.selectedId = hit.id;
    if (state.program !== "all" && !(hit.programs || []).includes(state.program)) state.program = "all";
    if (state.day && fmtDateDay(hit.date) !== state.day) state.day = null;
    if (!matchesKind(hit, state.kind)) state.kind = "all";
    if (!matchesQuery(hit, state.q)) state.q = "";
    const idx = data.changes.indexOf(hit);
    if (idx >= state.limit) state.limit = idx + 10;
    return true;
  }

  function buildDailyPulse() {
    const byDay = new Map();
    for (const c of data.changes) {
      if (state.program !== "all" && !(c.programs || []).includes(state.program)) continue;
      const d = fmtDateDay(c.date);
      byDay.set(d, (byDay.get(d) || 0) + 1);
    }
    const days = [...byDay.keys()].sort();
    const max = Math.max(1, ...byDay.values());
    return { days, byDay, max };
  }

  function renderBadges(c) {
    const ct = c.counts || {};
    const out = [];
    if (ct.pa) out.push('<span class="sc-badge is-add">+' + ct.pa + " promise" + (ct.pa === 1 ? "" : "s") + "</span>");
    if (ct.pr) out.push('<span class="sc-badge is-rem">-' + ct.pr + " promise" + (ct.pr === 1 ? "" : "s") + "</span>");
    if (ct.pw) out.push('<span class="sc-badge is-mod">~' + ct.pw + " reworded</span>");
    if (ct.lg) out.push('<span class="sc-badge is-link">+' + ct.lg + " proof link" + (ct.lg === 1 ? "" : "s") + "</span>");
    if (ct.ll) out.push('<span class="sc-badge is-warn">-' + ct.ll + " proof link" + (ct.ll === 1 ? "" : "s") + "</span>");
    if (ct.tn) out.push('<span class="sc-badge is-thm">' + ct.tn + " renamed</span>");
    if (ct.ta) out.push('<span class="sc-badge is-thm">+' + ct.ta + " thm</span>");
    if (ct.tr) out.push('<span class="sc-badge is-thm">-' + ct.tr + " thm</span>");
    if (ct.sd) {
      const sign = ct.sd > 0 ? "+" : "";
      out.push(
        '<span class="sc-badge ' + (ct.sd > 0 ? "is-rem" : "is-add") + '">sorry ' + sign + ct.sd + "</span>"
      );
    }
    if (ct.ad) {
      const sign = ct.ad > 0 ? "+" : "";
      out.push(
        '<span class="sc-badge ' + (ct.ad > 0 ? "is-rem" : "is-add") + '">axiom ' + sign + ct.ad + "</span>"
      );
    }
    return out.join("");
  }

  function renderDetail(c) {
    if (!c) {
      return '<div class="sc-detail-empty"><p>Select a commit from the timeline to inspect every promise, theorem, proof link, and sorry/axiom change.</p></div>';
    }
    const src = data.source;
    const ct = c.counts || {};
    const progs = (c.programs || []).map((p) => '<span class="sc-prog-tag">' + esc(p) + "</span>").join("");

    let sections = "";

    if (c.sorry && c.sorry.delta !== 0) {
      const dir = c.sorry.delta > 0 ? "is-rem" : "is-add";
      sections +=
        '<div class="sc-block">' +
        "<h4>Sorry count</h4>" +
        '<p class="sc-metric-line"><span class="sc-badge ' + dir + '">sorry: ' +
        c.sorry.before + " → " + c.sorry.after +
        " (" + (c.sorry.delta > 0 ? "+" : "") + c.sorry.delta + ")</span></p>" +
        "</div>";
    }

    if (c.axiom && c.axiom.delta !== 0) {
      const dir = c.axiom.delta > 0 ? "is-rem" : "is-add";
      let axList = "";
      for (const a of c.axiom.added || []) {
        axList +=
          '<li><span class="sc-delta-mark is-add">+</span> <a class="mono" href="' +
          esc(blobUrl(src, c.hash, a.f, a.l)) +
          '" target="_blank" rel="noopener">' + esc(a.s) + '</a> <span class="sc-file mono">' +
          esc(shortFile(a.f)) + ":" + a.l + "</span></li>";
      }
      for (const a of c.axiom.removed || []) {
        axList +=
          '<li><span class="sc-delta-mark is-rem">-</span> <a class="mono" href="' +
          esc(blobUrl(src, c.parent || c.hash, a.f, a.l)) +
          '" target="_blank" rel="noopener">' + esc(a.s) + '</a> <span class="sc-file mono">' +
          esc(shortFile(a.f)) + ":" + a.l + "</span></li>";
      }
      sections +=
        '<div class="sc-block">' +
        "<h4>Axiom count</h4>" +
        '<p class="sc-metric-line"><span class="sc-badge ' + dir + '">axioms: ' +
        c.axiom.before + " → " + c.axiom.after + "</span></p>" +
        (axList ? '<ul class="sc-item-list">' + axList + "</ul>" : "") +
        "</div>";
    }

    if (c.pa && c.pa.length) {
      const more = ct.pa - c.pa.length;
      sections +=
        '<div class="sc-block">' +
        '<h4>Audit promises added <span class="mono">(' + ct.pa + ")</span></h4>" +
        '<ul class="sc-item-list">' +
        c.pa
          .map(
            (p) =>
              '<li><div class="sc-item-head"><span class="sc-delta-mark is-add">+</span>' +
              '<a class="sc-item-name mono" href="' + esc(blobUrl(src, c.hash, p.f, p.l)) + '" target="_blank" rel="noopener">' +
              esc(p.s) + "</a>" +
              '<span class="sc-file mono">' + esc(shortFile(p.f)) + ":" + p.l + "</span></div>" +
              (p.d ? '<p class="sc-item-doc">' + esc(p.d) + "</p>" : "") +
              "</li>"
          )
          .join("") +
        "</ul>" +
        (more > 0 ? '<p class="sc-more">+ ' + more + ' more in <a href="' + esc(commitUrl(src, c.hash)) + '" target="_blank" rel="noopener">this commit</a>.</p>' : "") +
        "</div>";
    }

    if (c.pr && c.pr.length) {
      const more = ct.pr - c.pr.length;
      sections +=
        '<div class="sc-block">' +
        '<h4>Audit promises removed <span class="mono">(' + ct.pr + ")</span></h4>" +
        '<ul class="sc-item-list">' +
        c.pr
          .map(
            (p) =>
              '<li><div class="sc-item-head"><span class="sc-delta-mark is-rem">-</span>' +
              '<a class="sc-item-name mono" href="' + esc(blobUrl(src, c.parent || c.hash, p.f, p.l)) + '" target="_blank" rel="noopener">' +
              esc(p.s) + "</a>" +
              '<span class="sc-file mono">' + esc(shortFile(p.f)) + ":" + p.l + "</span></div>" +
              (p.d ? '<p class="sc-item-doc">' + esc(p.d) + "</p>" : "") +
              "</li>"
          )
          .join("") +
        "</ul>" +
        (more > 0 ? '<p class="sc-more">+ ' + more + ' more in <a href="' + esc(commitUrl(src, c.hash)) + '" target="_blank" rel="noopener">this commit</a>.</p>' : "") +
        "</div>";
    }

    if (c.pw && c.pw.length) {
      const more = ct.pw - c.pw.length;
      const kindLabel = { doc: "Wording", statement: "Lean statement", both: "Wording + statement" };
      sections +=
        '<div class="sc-block">' +
        '<h4>Audit promises reworded <span class="mono">(' + ct.pw + ")</span></h4>" +
        '<ul class="sc-item-list">' +
        c.pw
          .map((p) => {
            let diffHtml = "";
            if (p.bd || p.ad) {
              diffHtml +=
                '<div class="sc-diff">' +
                (p.bd ? '<div class="sc-diff-del"><span class="mono">−</span> ' + esc(p.bd) + "</div>" : "") +
                (p.ad ? '<div class="sc-diff-add"><span class="mono">+</span> ' + esc(p.ad) + "</div>" : "") +
                "</div>";
            }
            if (p.bs || p.as) {
              diffHtml +=
                '<div class="sc-diff sc-diff-code mono">' +
                (p.bs ? '<div class="sc-diff-del">− ' + esc(p.bs) + "</div>" : "") +
                (p.as ? '<div class="sc-diff-add">+ ' + esc(p.as) + "</div>" : "") +
                "</div>";
            }
            return (
              '<li><div class="sc-item-head"><span class="sc-delta-mark is-mod">~</span>' +
              '<a class="sc-item-name mono" href="' + esc(blobUrl(src, c.hash, p.f, p.l)) + '" target="_blank" rel="noopener">' +
              esc(p.s) + "</a>" +
              '<span class="sc-kind-pill">' + esc(kindLabel[p.k] || p.k) + "</span>" +
              '<span class="sc-file mono">' + esc(shortFile(p.f)) + ":" + p.l + "</span></div>" +
              diffHtml +
              "</li>"
            );
          })
          .join("") +
        "</ul>" +
        (more > 0 ? '<p class="sc-more">+ ' + more + ' more in <a href="' + esc(commitUrl(src, c.hash)) + '" target="_blank" rel="noopener">this commit</a>.</p>' : "") +
        "</div>";
    }

    if ((c.lg && c.lg.length) || (c.ll && c.ll.length)) {
      let rows = "";
      for (const lk of c.lg || []) {
        rows +=
          '<li><div class="sc-item-head"><span class="sc-delta-mark is-add">+</span>' +
          '<a class="sc-item-name mono" href="' + esc(blobUrl(src, c.hash, lk.f, lk.l)) + '" target="_blank" rel="noopener">' +
          esc(lk.s) + "</a>" +
          '<span class="sc-kind-pill is-add">gained proof</span>' +
          '<span class="sc-file mono">' + esc(shortFile(lk.f)) + ":" + lk.l + "</span></div>" +
          '<p class="sc-item-doc mono">Theorems: ' + esc((lk.t || []).join(", ")) + "</p></li>";
      }
      for (const lk of c.ll || []) {
        rows +=
          '<li><div class="sc-item-head"><span class="sc-delta-mark is-rem">-</span>' +
          '<a class="sc-item-name mono" href="' + esc(blobUrl(src, c.hash, lk.f, lk.l)) + '" target="_blank" rel="noopener">' +
          esc(lk.s) + "</a>" +
          '<span class="sc-kind-pill is-rem">lost proof link</span>' +
          '<span class="sc-file mono">' + esc(shortFile(lk.f)) + ":" + lk.l + "</span></div>" +
          '<p class="sc-item-doc mono">Previous: ' + esc((lk.t || []).join(", ")) + "</p></li>";
      }
      sections +=
        '<div class="sc-block">' +
        "<h4>Proof links changed</h4>" +
        '<ul class="sc-item-list">' + rows + "</ul>" +
        "</div>";
    }

    if (c.tn && c.tn.length) {
      const more = ct.tn - c.tn.length;
      sections +=
        '<div class="sc-block">' +
        '<h4>Theorems renamed <span class="mono">(' + ct.tn + ")</span></h4>" +
        '<ul class="sc-item-list">' +
        c.tn
          .map(
            (r) =>
              '<li><div class="sc-item-head"><span class="sc-delta-mark is-mod">→</span>' +
              '<a class="sc-item-name mono" href="' + esc(blobUrl(src, c.hash, r.f, r.l)) + '" target="_blank" rel="noopener">' +
              esc(r.from) + " → " + esc(r.to) + "</a>" +
              '<span class="sc-file mono">' + esc(shortFile(r.f)) + ":" + r.l + "</span></div></li>"
          )
          .join("") +
        "</ul>" +
        (more > 0 ? '<p class="sc-more">+ ' + more + ' more in <a href="' + esc(commitUrl(src, c.hash)) + '" target="_blank" rel="noopener">this commit</a>.</p>' : "") +
        "</div>";
    }

    if ((c.ta && c.ta.length) || (c.tr && c.tr.length)) {
      let rows = "";
      for (const t of c.ta || []) {
        rows +=
          '<li><div class="sc-item-head"><span class="sc-delta-mark is-add">+</span>' +
          '<a class="sc-item-name mono" href="' + esc(blobUrl(src, c.hash, t.f, t.l)) + '" target="_blank" rel="noopener">' +
          esc(t.s) + "</a>" +
          '<span class="sc-file mono">' + esc(shortFile(t.f)) + ":" + t.l + "</span></div></li>";
      }
      for (const t of c.tr || []) {
        rows +=
          '<li><div class="sc-item-head"><span class="sc-delta-mark is-rem">-</span>' +
          '<a class="sc-item-name mono" href="' + esc(blobUrl(src, c.parent || c.hash, t.f, t.l)) + '" target="_blank" rel="noopener">' +
          esc(t.s) + "</a>" +
          '<span class="sc-file mono">' + esc(shortFile(t.f)) + ":" + t.l + "</span></div></li>";
      }
      const moreA = ct.ta - (c.ta ? c.ta.length : 0);
      const moreR = ct.tr - (c.tr ? c.tr.length : 0);
      const moreParts = [];
      if (moreA > 0) moreParts.push("+" + moreA + " added");
      if (moreR > 0) moreParts.push("-" + moreR + " removed");
      sections +=
        '<div class="sc-block">' +
        '<h4>Theorems added / removed <span class="mono">(+' + ct.ta + " / -" + ct.tr + ")</span></h4>" +
        '<ul class="sc-item-list sc-item-compact">' + rows + "</ul>" +
        (moreParts.length
          ? '<p class="sc-more">And ' + moreParts.join(", ") + ' more in <a href="' + esc(commitUrl(src, c.hash)) + '" target="_blank" rel="noopener">this commit</a>.</p>'
          : "") +
        "</div>";
    }

    return (
      '<div class="sc-detail-head">' +
      '<div class="sc-detail-meta">' +
      '<a class="sc-commit-hash mono" href="' + esc(commitUrl(src, c.hash)) + '" target="_blank" rel="noopener">' + esc(c.id) + " ↗</a>" +
      '<span class="sc-detail-date mono">' + esc(fmtDateTime(c.date)) + "</span>" +
      '<button type="button" class="sc-copy-btn" id="sc-copy-commit" data-commit="' + esc(c.id) + '">Copy link</button>' +
      "</div>" +
      '<h3 class="sc-detail-title">' + esc(c.subject) + "</h3>" +
      '<div class="sc-detail-progs">' + progs + "</div>" +
      '<p class="sc-detail-summary">' + esc(c.summary) + "</p>" +
      "</div>" +
      '<div class="sc-detail-body">' + sections + "</div>"
    );
  }

  function render() {
    if (!data) return;
    const list = filteredChanges();
    let selected = findById(state.selectedId);
    if (!selected || !list.includes(selected)) {
      selected = list[0] || null;
      state.selectedId = selected ? selected.id : null;
    }

    const progCounts = new Map();
    for (const c of data.changes) {
      for (const p of c.programs || []) {
        progCounts.set(p, (progCounts.get(p) || 0) + 1);
      }
    }
    const progs = PROGRAM_ORDER.filter((p) => progCounts.has(p));
    for (const p of progCounts.keys()) {
      if (!progs.includes(p)) progs.push(p);
    }

    const wt = data.windowTotals || {};
    const ct = data.currentTotals || {};
    const sincePinned = data.commitsSincePinned || [];
    const pulse = buildDailyPulse();
    const hasFilter = state.program !== "all" || state.kind !== "all" || !!state.day || !!state.q;

    const sinceHtml = sincePinned.length
      ? '<div class="sc-since">' +
        '<span class="sc-since-label mono">SINCE PROOF EXPLORER PIN ' + esc(data.pinnedShort) + "</span>" +
        '<div class="sc-since-list">' +
        sincePinned
          .map(
            (c) =>
              '<a class="sc-since-item" href="' + esc(commitUrl(data.source, c.hash)) + '" target="_blank" rel="noopener">' +
              '<span class="mono">' + esc(c.short) + "</span> · " +
              esc(c.subject) +
              ' <span class="sc-since-meta mono">(' +
              (c.touchedLean === 0 ? "no Lean files changed" : c.touchedLean + " Lean files") +
              ")</span></a>"
          )
          .join("") +
        "</div></div>"
      : "";

    const pulseHtml = pulse.days.length
      ? '<div class="sc-pulse" aria-label="Daily spec activity">' +
        '<div class="sc-pulse-head">' +
        '<span class="sc-pulse-title mono">DAILY AUDIT ACTIVITY (' + pulse.days.length + " active days)</span>" +
        '<span class="sc-pulse-hint">' +
        (state.day ? "Filtered to " + esc(state.day) + " — click again to clear" : "Click any day bar to filter") +
        "</span></div>" +
        '<div class="sc-pulse-bars">' +
        pulse.days
          .map((d) => {
            const count = pulse.byDay.get(d);
            const pct = Math.max(12, Math.round((count / pulse.max) * 100));
            const on = state.day === d;
            return (
              '<button type="button" class="sc-bar' + (on ? " is-on" : "") + '" data-day="' + esc(d) + '" title="' + esc(d) + ": " + count + " spec commit" + (count === 1 ? "" : "s") + '" aria-label="' + esc(d) + ", " + count + " spec commits" + '" aria-pressed="' + on + '">' +
              '<span class="sc-bar-fill" style="height:' + pct + '%"></span>' +
              "</button>"
            );
          })
          .join("") +
        "</div></div>"
      : "";

    const shown = list.slice(0, state.limit);
    let timelineHtml = "";
    if (!shown.length) {
      timelineHtml = '<p class="sc-empty">No matching spec changes for this filter.</p>';
    } else {
      let lastDay = "";
      for (const c of shown) {
        const day = fmtDateDay(c.date);
        if (day !== lastDay) {
          timelineHtml += '<div class="sc-day-sep mono">' + esc(day) + "</div>";
          lastDay = day;
        }
        const active = selected && selected.id === c.id;
        timelineHtml +=
          '<button type="button" class="sc-row' + (active ? " is-active" : "") + '" data-commit="' + esc(c.id) + '" aria-current="' + (active ? "true" : "false") + '">' +
          '<div class="sc-row-top">' +
          '<span class="sc-row-hash mono">' + esc(c.id) + "</span>" +
          '<span class="sc-row-progs">' + (c.programs || []).map((p) => "<span>" + esc(p) + "</span>").join("") + "</span>" +
          '<span class="sc-row-time mono">' + esc(c.date.slice(11, 16)) + "Z</span>" +
          "</div>" +
          '<div class="sc-row-subject">' + esc(c.subject) + "</div>" +
          '<div class="sc-row-summary">' + esc(c.summary) + "</div>" +
          '<div class="sc-row-badges">' + renderBadges(c) + "</div>" +
          "</button>";
      }
      if (list.length > shown.length) {
        timelineHtml +=
          '<button type="button" class="btn sc-load-more" id="sc-load-more">Show more (' +
          (list.length - shown.length) +
          " remaining)</button>";
      }
    }

    const kindDefs = [
      ["all", "All changes"],
      ["promises", "Promises +/−"],
      ["reworded", "Reworded"],
      ["links", "Proof links"],
      ["sorry", "Sorry / Axiom"],
    ];

    host.innerHTML =
      '<div class="sc-shell">' +
      '<div class="sc-head-bar">' +
      '<div class="sc-head-meta">' +
      '<span class="mono">Tracked repo: <a href="' + esc(data.source) + '" target="_blank" rel="noopener">aeyakovenko/percolator-lean</a></span>' +
      '<span class="mono">HEAD: <a href="' + esc(commitUrl(data.source, data.headCommit)) + '" target="_blank" rel="noopener">' + esc(data.headShort) + "</a> (" + esc(fmtDateTime(data.headDate)) + ")</span>" +
      '<span class="mono">Window: ' + data.windowDays + " days · " + fmtNum(data.commitsScanned) + " commits scanned</span>" +
      "</div>" +
      "</div>" +
      sinceHtml +
      '<div class="sc-kpis">' +
      '<div class="sc-kpi"><span class="sc-kpi-label">Audit promises (HEAD)</span><strong class="mono">' + fmtNum(ct.auditPromises) + '</strong><span class="sc-kpi-sub mono">+' + fmtNum(wt.promisesAdded) + " / -" + fmtNum(wt.promisesRemoved) + " / ~" + fmtNum(wt.promisesReworded) + " (30d)</span></div>" +
      '<div class="sc-kpi"><span class="sc-kpi-label">Theorems (HEAD)</span><strong class="mono">' + fmtNum(ct.theorems) + '</strong><span class="sc-kpi-sub mono">' + fmtNum(wt.theoremsRenamed) + " renamed in 30d</span></div>" +
      '<div class="sc-kpi"><span class="sc-kpi-label">Proof links (30d)</span><strong class="mono">+' + fmtNum(wt.proofLinksGained) + " / -" + fmtNum(wt.proofLinksLost) + '</strong><span class="sc-kpi-sub mono">' + fmtNum(wt.auditChangingCommits) + " audit commits</span></div>" +
      '<button type="button" class="sc-kpi sc-kpi-btn' + (state.kind === "sorry" ? " is-on" : "") + '" id="sc-kpi-sorry" title="Filter timeline to sorry and axiom changes"><span class="sc-kpi-label">Sorry &amp; Axiom (HEAD)</span><strong class="mono">' + ct.sorryCount + " sorry · " + ct.axiomCount + ' axiom</strong><span class="sc-kpi-sub mono">' + fmtNum(wt.sorryChanges) + " sorry changes in 30d ↗</span></button>" +
      "</div>" +
      pulseHtml +
      '<div class="sc-controls">' +
      '<div class="sc-filter-row" role="group" aria-label="Filter by program">' +
      '<button type="button" class="sc-chip' + (state.program === "all" ? " is-on" : "") + '" data-prog="all">All (' + data.changes.length + ")</button>" +
      progs
        .map(
          (p) =>
            '<button type="button" class="sc-chip' +
            (state.program === p ? " is-on" : "") +
            '" data-prog="' + esc(p) + '">' +
            esc(p) + " (" + progCounts.get(p) + ")</button>"
        )
        .join("") +
      "</div>" +
      '<div class="sc-controls-row2">' +
      '<div class="sc-kind-row" role="group" aria-label="Filter by change type">' +
      kindDefs
        .map(
          ([k, label]) =>
            '<button type="button" class="sc-chip sc-chip-sm' +
            (state.kind === k ? " is-on" : "") +
            '" data-kind="' + k + '">' + esc(label) + "</button>"
        )
        .join("") +
      (hasFilter ? '<button type="button" class="sc-chip sc-chip-sm sc-chip-reset" id="sc-reset-filters">Reset filters</button>' : "") +
      "</div>" +
      '<label class="sc-search-wrap"><span class="sr-only">Search spec changes</span>' +
      '<input id="sc-search" class="sc-search" type="search" placeholder="Search commits, promises, theorems, files…" value="' + esc(state.q) + '">' +
      "</label>" +
      "</div>" +
      '<div class="sc-result-meta mono">Showing ' + shown.length + " of " + list.length + " matching spec commits" + (state.day ? " on " + esc(state.day) : "") + "</div>" +
      "</div>" +
      '<div class="sc-grid">' +
      '<div class="sc-timeline" id="sc-timeline" aria-label="Spec change timeline">' + timelineHtml + "</div>" +
      '<aside class="sc-detail" id="sc-detail" aria-label="Selected commit details">' + renderDetail(selected) + "</aside>" +
      "</div>" +
      "</div>";

    host.querySelectorAll("[data-prog]").forEach((b) =>
      b.addEventListener("click", () => {
        state.program = b.dataset.prog;
        state.limit = PAGE_SIZE;
        render();
      })
    );
    host.querySelectorAll("[data-kind]").forEach((b) =>
      b.addEventListener("click", () => {
        state.kind = b.dataset.kind;
        state.limit = PAGE_SIZE;
        render();
      })
    );
    host.querySelectorAll("[data-day]").forEach((b) =>
      b.addEventListener("click", () => {
        state.day = state.day === b.dataset.day ? null : b.dataset.day;
        state.limit = PAGE_SIZE;
        render();
      })
    );
    const kpiSorry = host.querySelector("#sc-kpi-sorry");
    if (kpiSorry) {
      kpiSorry.addEventListener("click", () => {
        state.kind = state.kind === "sorry" ? "all" : "sorry";
        state.limit = PAGE_SIZE;
        render();
      });
    }
    const resetBtn = host.querySelector("#sc-reset-filters");
    if (resetBtn) {
      resetBtn.addEventListener("click", () => {
        state.program = "all";
        state.kind = "all";
        state.day = null;
        state.q = "";
        state.limit = PAGE_SIZE;
        render();
      });
    }
    const searchEl = host.querySelector("#sc-search");
    if (searchEl) {
      searchEl.addEventListener("input", () => {
        const pos = searchEl.selectionStart;
        state.q = searchEl.value;
        state.limit = PAGE_SIZE;
        render();
        const nextInp = host.querySelector("#sc-search");
        if (nextInp) {
          nextInp.focus();
          if (pos !== null) nextInp.setSelectionRange(pos, pos);
        }
      });
    }
    const rows = [...host.querySelectorAll(".sc-row")];
    rows.forEach((b, idx) => {
      b.addEventListener("click", () => {
        state.selectedId = b.dataset.commit;
        writeHash(state.selectedId);
        render();
        if (window.matchMedia("(max-width: 899px)").matches) {
          const det = host.querySelector("#sc-detail");
          det?.scrollIntoView({ block: "start", behavior: "smooth" });
        }
      });
      b.addEventListener("keydown", (e) => {
        if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
        const nextIdx = e.key === "ArrowDown" ? idx + 1 : idx - 1;
        if (nextIdx < 0 || nextIdx >= rows.length) return;
        e.preventDefault();
        const nextId = rows[nextIdx].dataset.commit;
        state.selectedId = nextId;
        writeHash(nextId);
        render();
        const focusRow = host.querySelector('.sc-row[data-commit="' + nextId + '"]');
        focusRow?.focus({ preventScroll: false });
      });
    });
    const moreBtn = host.querySelector("#sc-load-more");
    if (moreBtn) {
      moreBtn.addEventListener("click", () => {
        state.limit += 40;
        render();
      });
    }
    const copyBtn = host.querySelector("#sc-copy-commit");
    if (copyBtn) {
      copyBtn.addEventListener("click", async () => {
        const id = copyBtn.dataset.commit;
        const hash = "#changes&commit=" + encodeURIComponent(id);
        const baseUrl = location.origin && location.origin !== "null"
          ? location.origin + location.pathname + location.search
          : location.href.split("#")[0];
        const ok = await copyText(baseUrl + hash);
        copyBtn.textContent = ok ? "Link copied!" : "Copied hash";
        setTimeout(() => {
          copyBtn.textContent = "Copy link";
        }, 2000);
      });
    }
  }

  function start() {
    if (started) return;
    started = true;
    load().then(() => {
      const linked = readHash();
      render();
      if (location.hash.startsWith("#changes")) {
        const scrollToTarget = () => {
          if (!location.hash.startsWith("#changes")) return;
          const phone = window.matchMedia("(max-width: 899px)").matches;
          const target = phone && linked ? document.getElementById("sc-detail") : section;
          target?.scrollIntoView({ block: "start", behavior: phone && linked ? "instant" : "auto" });
        };
        scrollToTarget();
        if (linked && window.matchMedia("(max-width: 899px)").matches) {
          requestAnimationFrame(() => requestAnimationFrame(scrollToTarget));
        }
      }
    }).catch(() => {});
  }

  if (location.hash.startsWith("#changes") || !("IntersectionObserver" in window)) {
    start();
  } else {
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          io.disconnect();
          start();
        }
      },
      { rootMargin: "600px 0px" }
    );
    io.observe(section);
  }

  window.addEventListener("hashchange", () => {
    if (!location.hash.startsWith("#changes")) return;
    load().then(() => {
      const linked = readHash();
      render();
      if (linked && window.matchMedia("(max-width: 899px)").matches) {
        document.getElementById("sc-detail")?.scrollIntoView({ block: "start" });
      }
    }).catch(() => {});
  });
}

initSpecChanges();
