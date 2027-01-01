// Break the Vault UI: an attack lab over the Lean-spec model in attack-model.js.
// Keyboard: R run, S step, Left/Right move through the run, A add the focused instruction,
// Up/Down pick a step, Alt+Up/Down move it, Delete remove it, C clear, N next challenge, ? shortcuts.
import {
  SCENARIOS, INSTRUCTIONS, GROUPS, CHALLENGES, ISSUES, LEAN_COMMIT, LEAN_SHORT,
  instructionsFor, defaultParams, runAttack, checkChallenge, cite, ledger,
} from "./attack-model.js";
import { encodeAttack, decodeAttack, extractAttackToken } from "./attack-share.js";

const SHORT = {
  c1: "Alice's portfolio",
  c2: "Over your balance",
  c3: "Locked margin",
  c4: "Deposit cooldown",
  c5: "Skip the waiting time",
  c6: "Alice's shares",
  c7: "Lent buffer cash",
  c8: "Small pot auction",
  c9: "Unlock after vote",
  c10: "Wild price crank",
  c11: "Mark stuck before #519 fix",
  c12: "Loan vs veto",
};
const GROUP_LABEL = { time: "clock", vault: "vault", acct: "accounts", wallet: "wallets", prop: "proposals" };
const PROGRESS_KEY = "pw-break-vault-solved";
const SITE = "beautyofhelin.github.io/percolator-watch";

function esc(s) {
  return String(s).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
}
function readSolved() {
  try {
    const v = JSON.parse(localStorage.getItem(PROGRESS_KEY) || "[]");
    return new Set(Array.isArray(v) ? v : []);
  } catch {
    return new Set();
  }
}
function saveSolved(set) {
  try {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify([...set]));
  } catch {}
}
const reducedMotion = () => window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function actorName(id) {
  return { you: "You", alice: "Alice", bob: "Bob", carol: "Carol" }[id] || id;
}

function codeText(e) {
  if (e.ok) return "OK";
  return "REFUSED" + (typeof e.code === "number" && e.code !== 0 ? " " + e.code : "");
}

function paramText(ix, p) {
  const def = INSTRUCTIONS[ix];
  if (!def) return "";
  return def.params
    .map((d) => {
      const v = p[d.key] !== undefined ? p[d.key] : d.def;
      if (d.type === "proposal") return "#" + v;
      if (d.type === "actor" || d.type === "choice") {
        const o = d.options.find((x) => String(x.value) === String(v));
        return o ? o.label : String(v);
      }
      if (v === "all") return "ALL";
      return String(v);
    })
    .join(" · ");
}

export function initBreakVault() {
  const root = document.getElementById("break-vault");
  if (!root) return;
  const stage = root.querySelector("#bv-stage");
  const solved = readSolved();

  const st = {
    mode: "challenge",
    challenge: 0,
    scenario: CHALLENGES[0].scenario,
    steps: [],
    selected: -1,
    run: null,
    frame: 0,
    timer: null,
    sandboxScenario: "collateral",
    justSolved: false,
    hintLevel: 0,
    attempts: 0,
  };

  stage.innerHTML =
    '<div class="bv-console">' +
    '<div class="bv-chrome" aria-hidden="true"><span class="bv-lights"><i></i><i></i><i></i></span><span class="bv-chrome-title mono">vault@percolator:~/break-the-vault</span><span class="bv-chrome-meta mono">model · lean ' + esc(LEAN_SHORT) + '</span></div>' +
    '<div class="bv-top">' +
    '<div class="bv-modes" role="tablist" aria-label="Lab mode">' +
    '<button class="bv-mode" role="tab" id="bv-mode-ch" type="button" aria-selected="true">Challenges</button>' +
    '<button class="bv-mode" role="tab" id="bv-mode-sb" type="button" aria-selected="false">Free-build sandbox</button>' +
    "</div>" +
    '<div class="bv-progress mono" id="bv-progress"></div>' +
    '<button class="bv-keys-btn" type="button" id="bv-keys-btn" aria-expanded="false" aria-controls="bv-keys">Shortcuts <kbd>?</kbd></button>' +
    "</div>" +
    '<div class="bv-keys" id="bv-keys" hidden></div>' +
    '<div class="bv-chalbar" id="bv-chalbar" role="list" aria-label="Challenges"></div>' +
    '<div class="bv-brief" id="bv-brief"></div>' +
    '<div class="bv-share-banner" id="bv-share-banner" hidden role="status" aria-live="polite"></div>' +
    '<div class="bv-status" id="bv-status" aria-live="polite"></div>' +
    '<div class="bv-timeline" id="bv-timeline" aria-label="Run timeline"></div>' +
    '<div class="bv-grid">' +
    '<div class="bv-col bv-palette-col"><h4 class="bv-h">Instructions</h4><div class="bv-palette" id="bv-palette"></div></div>' +
    '<div class="bv-col bv-plan-col"><div class="bv-plan-head"><h4 class="bv-h">Your attack <span class="mono" id="bv-count"></span></h4>' +
    '<div class="bv-plan-tools"><button type="button" class="bv-mini bv-copy-link" id="bv-copy-link" title="Copy a shareable link to this attack">Copy link</button><button type="button" class="bv-mini" id="bv-hint" title="Show a hint">Hint</button><button type="button" class="bv-mini" id="bv-load" title="Load a worked attempt" hidden>Show one solution</button><button type="button" class="bv-mini" id="bv-clear" title="Clear (C)">Clear</button></div></div>' +
    '<div class="bv-copy-fallback" id="bv-copy-fallback" hidden></div>' +
    '<p class="bv-hint" id="bv-hintbox" hidden></p>' +
    '<ol class="bv-plan" id="bv-plan" aria-label="Attack steps"></ol>' +
    '<div class="bv-runbar">' +
    '<button type="button" class="btn btn-primary bv-run" id="bv-run">Run attack <kbd>R</kbd></button>' +
    '<button type="button" class="btn bv-step" id="bv-step">Step <kbd>S</kbd></button>' +
    '<div class="bv-scrub"><button type="button" class="bv-mini" id="bv-prev" aria-label="Previous step">◀</button><span class="mono" id="bv-pos">start</span><button type="button" class="bv-mini" id="bv-next" aria-label="Next step">▶</button></div>' +
    "</div></div>" +
    '<div class="bv-col bv-ledger-col"><h4 class="bv-h">Ledger <span class="mono" id="bv-slot"></span></h4><div class="bv-ledger" id="bv-ledger" aria-live="polite"></div>' +
    '<div class="bv-trace" id="bv-trace" aria-live="polite"></div></div>' +
    "</div>" +
    '<div class="bv-verdict" id="bv-verdict" aria-live="polite"></div>' +
    "</div>";

  const $ = (id) => stage.querySelector("#" + id);

  $("bv-keys").innerHTML =
    '<ul class="bv-keys-list">' +
    "<li><kbd>R</kbd> run the attack</li><li><kbd>S</kbd> run one step</li><li><kbd>←</kbd> <kbd>→</kbd> move through the run</li>" +
    "<li><kbd>A</kbd> or <kbd>Enter</kbd> add the focused instruction</li><li><kbd>↑</kbd> <kbd>↓</kbd> pick a step</li>" +
    "<li><kbd>Alt</kbd>+<kbd>↑</kbd>/<kbd>↓</kbd> move a step</li><li><kbd>Delete</kbd> remove a step</li><li><kbd>C</kbd> clear</li><li><kbd>N</kbd> next challenge</li>" +
    "</ul>";

  function challenge() {
    return CHALLENGES[st.challenge];
  }

  function stopPlay() {
    if (st.timer) clearInterval(st.timer);
    st.timer = null;
  }

  function resetRun() {
    stopPlay();
    st.run = null;
    st.frame = 0;
    st.justSolved = false;
    st.hintLevel = 0;
  }

  function setChallenge(i) {
    const sb = $("bv-share-banner"); if (sb) sb.hidden = true;
    st.challenge = Math.max(0, Math.min(CHALLENGES.length - 1, i));
    st.mode = "challenge";
    st.scenario = challenge().scenario;
    st.steps = [];
    st.selected = -1;
    resetRun();
    renderAll();
  }

  function setSandbox(scn) {
    const sb = $("bv-share-banner"); if (sb) sb.hidden = true;
    st.mode = "sandbox";
    st.sandboxScenario = scn || st.sandboxScenario;
    st.scenario = st.sandboxScenario;
    st.steps = [];
    st.selected = -1;
    resetRun();
    renderAll();
  }

  // ------------------------------------------------------------ render

  function renderAll() {
    renderTop();
    renderChalbar();
    renderBrief();
    renderPalette();
    renderPlan();
    renderLedger();
    renderTrace();
    renderVerdict();
    renderStatus();
    const hb = $("bv-hintbox");
    if (hb) hb.hidden = true;
  }

  function renderTop() {
    $("bv-mode-ch").setAttribute("aria-selected", st.mode === "challenge" ? "true" : "false");
    $("bv-mode-sb").setAttribute("aria-selected", st.mode === "sandbox" ? "true" : "false");
    $("bv-progress").textContent = solved.size + "/" + CHALLENGES.length + " solved";
  }

  function renderChalbar() {
    const bar = $("bv-chalbar");
    if (st.mode === "sandbox") {
      bar.innerHTML =
        '<span class="bv-sb-label">Part of the system:</span>' +
        Object.values(SCENARIOS)
          .map((s) => '<button type="button" class="bv-chip' + (s.id === st.scenario ? " is-on" : "") + '" data-scn="' + s.id + '" aria-pressed="' + (s.id === st.scenario) + '">' + esc(s.name) + "</button>")
          .join("");
      bar.querySelectorAll("[data-scn]").forEach((b) => b.addEventListener("click", () => setSandbox(b.dataset.scn)));
      return;
    }
    bar.innerHTML = CHALLENGES.map((c, i) => {
      const done = solved.has(c.id);
      const cls = "bv-cdot" + (i === st.challenge ? " is-on" : "") + (done ? " is-solved" : "") + (c.reported ? " is-reported" : "");
      const kind = c.reported ? "reported #" + c.reported : c.kind === "observe" ? "observe" : "break in";
      return '<button type="button" role="listitem" class="' + cls + '" data-ch="' + i + '" aria-current="' + (i === st.challenge) + '" aria-label="Challenge ' + c.n + ": " + esc(c.title) + (done ? " (solved)" : "") + '">' +
        '<span class="bv-cdot-top mono"><span class="bv-cdot-n">' + String(c.n).padStart(2, "0") + '</span><span class="bv-cdot-state">' + (done ? "✓ solved" : esc(kind)) + "</span></span>" +
        '<span class="bv-cdot-t">' + esc(SHORT[c.id] || c.title) + "</span>" +
        '<span class="bv-cdot-s mono">' + esc(SCENARIOS[c.scenario].name) + "</span></button>";
    }).join("");
    requestAnimationFrame(() => {
      const on = bar.querySelector(".bv-cdot.is-on");
      if (on && bar.scrollWidth > bar.clientWidth + 2) {
        const left = on.offsetLeft - bar.offsetLeft - (bar.clientWidth - on.offsetWidth) / 2;
        bar.scrollTo({ left: Math.max(0, left), behavior: "auto" });
      }
    });
    bar.querySelectorAll("[data-ch]").forEach((b) => b.addEventListener("click", () => setChallenge(Number(b.dataset.ch))));
  }

  function renderBrief() {
    const sc = SCENARIOS[st.scenario];
    const el = $("bv-brief");
    if (st.mode === "sandbox") {
      el.innerHTML = '<p class="bv-kicker mono">SANDBOX · ' + esc(sc.name.toUpperCase()) + "</p><h3>Build any attack</h3><p>" + esc(sc.blurb) + "</p>";
      $("bv-load").hidden = true;
      $("bv-hint").hidden = true;
      $("bv-hintbox").hidden = true;
      return;
    }
    const c = challenge();
    $("bv-load").hidden = true;
    $("bv-hint").hidden = false;
    const tag = c.reported ? '<span class="bv-tag bv-tag-reported">' + esc(ISSUES[c.reported].state) + ": issue #" + c.reported + "</span>" : "";
    el.innerHTML =
      '<p class="bv-kicker mono">CHALLENGE ' + c.n + " / " + CHALLENGES.length + " · " + esc(sc.name.toUpperCase()) + " " + tag + "</p>" +
      "<h3>" + esc(c.title) + "</h3><p>" + esc(c.brief) + "</p>" +
      '<p class="bv-goal"><b>Goal:</b> ' + esc(c.goal) + "</p>" +
      '<p class="bv-scen">' + esc(sc.blurb) + "</p>";
  }

  function renderPalette() {
    const list = instructionsFor(st.scenario);
    const el = $("bv-palette");
    el.innerHTML = GROUPS.map((g) => {
      const items = list.filter((ix) => ix.group === g.id);
      if (!items.length) return "";
      return (
        '<div class="bv-group"><div class="bv-group-name mono">' + esc(g.name) + "</div>" +
        items
          .map(
            (ix) =>
              '<button type="button" class="bv-ix" data-ix="' + ix.id + '" title="' + esc(ix.doc) + '"><span class="bv-ix-prompt mono" aria-hidden="true">$</span><span class="bv-ix-body"><span class="bv-ix-name">' + esc(ix.name) + '</span><span class="bv-ix-op mono">' + esc(ix.op) + '</span></span><span class="bv-ix-add mono" aria-hidden="true">+</span></button>'
          )
          .join("") +
        "</div>"
      );
    }).join("");
    el.querySelectorAll("[data-ix]").forEach((b) =>
      b.addEventListener("click", () => {
        addStep(b.dataset.ix);
        b.classList.remove("is-flash");
        void b.offsetWidth;
        b.classList.add("is-flash");
      })
    );
  }

  function addStep(ix) {
    const params = defaultParams(ix);
    const def = INSTRUCTIONS[ix];
    // Proposal parameters default to the latest proposal opened before this step.
    for (const d of def.params) {
      if (d.type === "proposal") {
        let n = 0;
        for (const s of st.steps) if (s.ix === "propose") n++;
        params[d.key] = Math.max(1, n);
        if (ix === "vetoProposal") params[d.key] = Math.max(1, n);
      }
    }
    const at = st.selected >= 0 && st.selected < st.steps.length - 1 ? st.selected + 1 : st.steps.length;
    st.steps.splice(at, 0, { ix, params });
    st.selected = at;
    resetRun();
    renderPlan();
    renderLedger();
    renderTrace();
    renderVerdict();
    const row = $("bv-plan").querySelector('[data-step="' + at + '"]');
    if (row && window.innerWidth < 700) row.scrollIntoView({ block: "nearest", behavior: reducedMotion() ? "auto" : "smooth" });
  }

  function proposalOptions() {
    const n = st.steps.filter((s) => s.ix === "propose").length;
    const out = [];
    for (let i = 1; i <= Math.max(1, n); i++) out.push({ value: i, label: "#" + i });
    return out;
  }

  function renderPlan() {
    const el = $("bv-plan");
    $("bv-count").textContent = st.steps.length ? st.steps.length + (st.steps.length === 1 ? " step" : " steps") : "";
    if (!st.steps.length) {
      el.innerHTML = '<li class="bv-empty"><span class="bv-empty-line mono"><span class="bv-prompt">vault$</span> <span class="bv-empty-cmd">' + (window.innerWidth < 1080 ? "tap an instruction" : "pick an instruction") + '</span><span class="bv-caret" aria-hidden="true"></span></span><span class="bv-empty-help">Put the steps in order, set the numbers, then run the attack.</span></li>';
      return;
    }
    el.innerHTML = st.steps
      .map((s, i) => {
        const def = INSTRUCTIONS[s.ix];
        const entry = st.run && st.frame > 0 ? st.run.log[i] : null;
        const shown = entry && i < st.frame;
        const status = shown ? (entry.ok ? " is-ok" : " is-refused") : "";
        const current = st.run && i === st.frame - 1 ? " is-current" : "";
        const sel = i === st.selected ? " is-selected" : "";
        const fields = def.params
          .map((d) => {
            const v = s.params[d.key] !== undefined ? s.params[d.key] : d.def;
            const id = "bv-p-" + i + "-" + d.key;
            if (d.type === "number") {
              const all = d.allowAll && v === "all";
              return (
                '<label class="bv-field" for="' + id + '"><span>' + esc(d.label) + "</span>" +
                '<input id="' + id + '" type="' + (all ? "text" : "number") + '" inputmode="numeric" min="' + (d.min ?? 0) + '" step="1" value="' + esc(all ? "ALL" : v) + '" data-i="' + i + '" data-k="' + d.key + '">' +
                (d.allowAll ? '<button type="button" class="bv-mini bv-all' + (all ? " is-on" : "") + '" data-all="' + i + '" aria-pressed="' + all + '" title="ALL takes all the free money">ALL</button>' : "") +
                "</label>"
              );
            }
            const opts = d.type === "proposal" ? proposalOptions() : d.options;
            return (
              '<label class="bv-field" for="' + id + '"><span>' + esc(d.label) + "</span>" +
              '<select id="' + id + '" data-i="' + i + '" data-k="' + d.key + '">' +
              opts.map((o) => '<option value="' + esc(o.value) + '"' + (String(o.value) === String(v) ? " selected" : "") + ">" + esc(o.label) + "</option>").join("") +
              "</select></label>"
            );
          })
          .join("");
        const badge = shown ? '<span class="bv-badge mono">' + codeText(entry) + "</span>" : "";
        return (
          '<li class="bv-step-row' + status + current + sel + '" data-step="' + i + '">' +
          '<div class="bv-step-head" data-pick="' + i + '" tabindex="0" role="button" aria-pressed="' + (i === st.selected) + '">' +
          '<span class="bv-num mono">' + String(i + 1).padStart(2, "0") + "</span>" +
          '<span class="bv-step-name">' + esc(def.name) + '</span><span class="bv-step-op mono">' + esc(def.op) + "</span>" + badge +
          '<span class="bv-step-ctl">' +
          '<button type="button" class="bv-mini" data-up="' + i + '" aria-label="Move step ' + (i + 1) + ' up"' + (i === 0 ? " disabled" : "") + ">↑</button>" +
          '<button type="button" class="bv-mini" data-down="' + i + '" aria-label="Move step ' + (i + 1) + ' down"' + (i === st.steps.length - 1 ? " disabled" : "") + ">↓</button>" +
          '<button type="button" class="bv-mini bv-del" data-del="' + i + '" aria-label="Remove step ' + (i + 1) + '">✕</button>' +
          "</span></div>" +
          (fields ? '<div class="bv-fields">' + fields + "</div>" : "") +
          (shown ? '<p class="bv-step-result">' + esc(entry.text) + "</p>" : "") +
          "</li>"
        );
      })
      .join("");

    el.querySelectorAll("[data-pick]").forEach((h) => {
      const pick = () => {
        st.selected = Number(h.dataset.pick);
        el.querySelectorAll(".bv-step-row").forEach((r) => r.classList.toggle("is-selected", Number(r.dataset.step) === st.selected));
      };
      h.addEventListener("click", pick);
      h.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          pick();
        }
      });
    });
    el.querySelectorAll("[data-up]").forEach((b) => b.addEventListener("click", () => moveStep(Number(b.dataset.up), -1)));
    el.querySelectorAll("[data-down]").forEach((b) => b.addEventListener("click", () => moveStep(Number(b.dataset.down), 1)));
    el.querySelectorAll("[data-del]").forEach((b) => b.addEventListener("click", () => removeStep(Number(b.dataset.del))));
    el.querySelectorAll("[data-all]").forEach((b) =>
      b.addEventListener("click", () => {
        const i = Number(b.dataset.all);
        st.steps[i].params.amount = st.steps[i].params.amount === "all" ? 100 : "all";
        resetRun();
        renderPlan();
        renderLedger();
        renderTrace();
        renderVerdict();
      })
    );
    el.querySelectorAll("input[data-i], select[data-i]").forEach((inp) => {
      inp.addEventListener("change", () => {
        const i = Number(inp.dataset.i);
        const k = inp.dataset.k;
        let v = inp.value;
        if (inp.tagName === "INPUT") {
          if (String(v).trim().toUpperCase() === "ALL") v = "all";
          else v = Math.max(0, Math.floor(Number(v) || 0));
        } else if (/^-?\d+$/.test(v)) v = Number(v);
        st.steps[i].params[k] = v;
        resetRun();
        renderPlan();
        renderLedger();
        renderTrace();
        renderVerdict();
      });
    });
  }

  function moveStep(i, d) {
    const j = i + d;
    if (j < 0 || j >= st.steps.length) return;
    const [s] = st.steps.splice(i, 1);
    st.steps.splice(j, 0, s);
    st.selected = j;
    resetRun();
    renderPlan();
    renderLedger();
    renderTrace();
    renderVerdict();
    const b = $("bv-plan").querySelector('[data-step="' + j + '"] [data-pick]');
    if (b) b.focus({ preventScroll: true });
  }

  function removeStep(i) {
    st.steps.splice(i, 1);
    st.selected = Math.min(st.selected, st.steps.length - 1);
    resetRun();
    renderPlan();
    renderLedger();
    renderTrace();
    renderVerdict();
  }

  function currentFrame() {
    if (st.run) return st.run.frames[st.frame];
    const r = runAttack(st.scenario, []);
    return r.frames[0];
  }

  function renderLedger() {
    const f = currentFrame();
    const prev = st.run && st.frame > 0 ? st.run.frames[st.frame - 1] : null;
    const el = $("bv-ledger");
    let lastGroup = null;
    $("bv-slot").textContent = "slot " + f.state.slot;
    el.innerHTML = f.ledger
      .map((row) => {
        const before = prev ? prev.ledger.find((x) => x.k === row.k) : null;
        const changed = prev && (!before || String(before.v) !== String(row.v));
        const isNew = prev && !before;
        const parts = String(row.v).split(" · ");
        const val = parts.length > 1
          ? '<span class="bv-lv bv-lv-parts">' + parts.map((x) => '<span class="bv-part mono">' + esc(x) + "</span>").join("") + "</span>"
          : '<span class="bv-lv mono">' + esc(row.v) + "</span>";
        const head = row.group !== lastGroup && GROUP_LABEL[row.group] ? '<div class="bv-lgroup mono">' + GROUP_LABEL[row.group] + "</div>" : "";
        lastGroup = row.group;
        return head + '<div class="bv-lrow bv-g-' + row.group + (changed ? " is-changed" : "") + (isNew ? " is-new" : "") + '"><span class="bv-lk">' + esc(row.k) + "</span>" + val + "</div>";
      })
      .join("");
    $("bv-pos").textContent = st.run ? (st.frame === 0 ? "start" : "step " + st.frame + "/" + st.run.log.length) : "start";
    $("bv-prev").disabled = !st.run || st.frame === 0;
    $("bv-next").disabled = !st.run || st.frame >= st.run.log.length;
  }

  function citeLinks(cites) {
    return cites.map((c) => '<a class="bv-cite mono" href="' + c.url + '" target="_blank" rel="noopener">' + esc(c.label).replace(/([./])/g, '$1<wbr>') + "</a>").join(" ");
  }

  function renderTrace() {
    const el = $("bv-trace");
    if (!st.run || st.frame === 0) {
      el.innerHTML = '<p class="bv-trace-idle">Run the attack to see each step here, with the Lean line behind every check.</p>';
      return;
    }
    const e = st.run.log[st.frame - 1];
    el.innerHTML =
      '<div class="bv-trace-card ' + (e.ok ? "is-ok" : "is-refused") + '">' +
      '<div class="bv-trace-head"><span class="mono">' + (e.ok ? "OK" : "REFUSED" + (typeof e.code === "number" && e.code !== 0 ? " · error " + e.code : "")) + "</span><b>" + esc(e.name) + "</b></div>" +
      "<p>" + esc(e.text) + "</p>" +
      (e.cites.length ? '<p class="bv-trace-src">Lean: ' + citeLinks(e.cites) + "</p>" : "") +
      "</div>";
  }

  function verdictData() {
    if (!st.run || st.frame < st.run.log.length) return null;
    const r = st.run;
    if (st.mode === "challenge") {
      const c = challenge();
      const ok = checkChallenge(c, r);
      return { c, ok };
    }
    return { sandbox: true };
  }

  function renderVerdict() {
    const el = $("bv-verdict");
    const v = verdictData();
    if (!v) {
      el.innerHTML = "";
      el.className = "bv-verdict";
      return;
    }
    if (v.sandbox) {
      const guards = st.run.outcome.guards;
      el.className = "bv-verdict is-sandbox";
      el.innerHTML =
        '<div class="bv-verdict-card"><p class="bv-kicker mono">SANDBOX RESULT</p><h3>' + esc(st.run.outcome.headline) + "</h3>" +
        "<p>" + st.run.outcome.refusedSteps + " of " + st.run.log.length + " steps refused.</p>" +
        (guards.length ? '<p class="bv-guards">Checks that refused a step: ' + citeLinks(guards) + "</p>" : "") +
        shareButtons() +
        "</div>";
      bindShare();
      return;
    }
    const c = v.c;
    const guards = st.run.outcome.guards;
    if (v.ok && c.reported) {
      const iss = ISSUES[c.reported];
      el.className = "bv-verdict is-reported";
      el.innerHTML =
        '<div class="bv-verdict-card"><p class="bv-kicker mono">REPRODUCED · ' + esc(iss.state.toUpperCase()) + ': ISSUE #' + iss.n + "</p>" +
        "<h3>" + esc(c.reported === 519 ? "The crank was refused, and the mark stayed at $0.05." : st.run.outcome.headline) + "</h3>" +
        "<p>" + (iss.fixedIn ? "This run follows the steps described in a historical issue, which the maintainer fixed: <a href=\"" : "This run follows the steps described in a public issue that is still open: <a href=\"") + iss.url + "\" target=\"_blank\" rel=\"noopener\">#" + iss.n + " " + esc(iss.title) + "</a>. The model reproduces it from the Lean source at " + LEAN_SHORT + "." + (iss.fixedIn ? " See the fix in <a href=\"" + iss.fixUrl + "\" target=\"_blank\" rel=\"noopener\">PR #527</a>." : "") + "</p>" +
        (guards.length ? '<p class="bv-guards">Checks involved: ' + citeLinks(guards) + "</p>" : "") +
        (c.reported === 519 ? '<p class="bv-guards">What the audit page says: <a class="bv-cite mono" href="' + cite("pennyNote").url + '" target="_blank" rel="noopener">' + cite("pennyNote").label + "</a></p>" : "") +
        '<p class="bv-why"><b>Why:</b> ' + esc(c.why || "") + "</p>" +
        (c.reported === 521 ? '<p class="bv-guards">The warning in the audit page: <a class="bv-cite mono" href="' + cite("twoPeriods").url + '" target="_blank" rel="noopener">' + cite("twoPeriods").label + "</a></p>" : "") +
        nextButtons(c) + shareButtons() + "</div>";
    } else if (v.ok) {
      el.className = "bv-verdict is-held";
      el.innerHTML =
        '<div class="bv-verdict-card"><p class="bv-kicker mono">GOAL REACHED</p><h3>' + esc(c.kind === "blocked" ? "The vault held." : "You saw the rule at work.") + "</h3>" +
        (st.run.outcome.headline && c.kind !== "blocked" ? "<p>" + esc(st.run.outcome.headline) + "</p>" : "") +
        (guards.length ? '<p class="bv-guards">Checks that refused a step: ' + citeLinks(guards) + "</p>" : "") +
        '<p class="bv-why"><b>Why:</b> ' + esc(c.why || "") + "</p>" +
        nextButtons(c) + shareButtons() + "</div>";
    } else {
      el.className = "bv-verdict is-open";
      el.innerHTML =
        '<div class="bv-verdict-card"><p class="bv-kicker mono">NOT YET</p><h3>The goal is not reached yet.</h3>' +
        "<p>" + esc(c.goal) + "</p>" +
        (guards.length ? '<p class="bv-guards">Checks that refused a step: ' + citeLinks(guards) + "</p>" : "") +
        (c.starter.length ? '<button type="button" class="btn" id="bv-example">Load a worked attempt</button>' : "") +
        "</div>";
      const ex = el.querySelector("#bv-example");
      if (ex) ex.addEventListener("click", loadExample);
    }
    bindShare();
    const nx = el.querySelector("#bv-nextch");
    if (nx) nx.addEventListener("click", () => setChallenge(st.challenge + 1));
  }

  function nextButtons(c) {
    return c.n < CHALLENGES.length ? '<button type="button" class="btn btn-primary" id="bv-nextch">Next challenge <kbd>N</kbd></button>' : "";
  }
  function shareButtons() {
    return '<div class="bv-share"><button type="button" class="btn" id="bv-card">Result card</button><button type="button" class="btn" id="bv-copy">Copy result text</button><span class="bv-share-note" id="bv-share-note" role="status"></span></div><div class="bv-card-wrap" id="bv-card-wrap" hidden></div>';
  }
  function bindShare() {
    const b = $("bv-card");
    if (b) b.addEventListener("click", showCard);
    const cp = $("bv-copy");
    if (cp) cp.addEventListener("click", copyText);
  }

  function resultSummary() {
    const r = st.run;
    const lines = [];
    if (st.mode === "challenge") {
      const c = challenge();
      const ok = checkChallenge(c, r);
      lines.push("Break the Vault · Challenge " + c.n + "/" + CHALLENGES.length);
      lines.push(c.title);
      if (ok && c.reported) lines.push("Reproduced · " + ISSUES[c.reported].state + ": issue #" + c.reported);
      else lines.push(ok ? "Goal reached" : "Not yet");
    } else {
      lines.push("Break the Vault · Sandbox · " + SCENARIOS[st.scenario].name);
    }
    lines.push(r.log.length + " steps, " + r.outcome.refusedSteps + " refused");
    lines.push(r.outcome.headline);
    return lines;
  }

  function shareText() {
    const lines = resultSummary();
    const guards = st.run.outcome.guards.map((g) => g.label);
    if (guards.length) lines.push("Lean checks: " + guards.join(", "));
    lines.push("Model of the Lean spec at " + LEAN_SHORT + ", not the deployed program.");
    lines.push("https://" + SITE + "/#break-vault");
    return lines.join("\n");
  }

  async function copyText() {
    const note = $("bv-share-note");
    try {
      await navigator.clipboard.writeText(shareText());
      note.textContent = "Copied.";
    } catch {
      note.textContent = "Copy failed. The text is on the card.";
    }
  }

  function showCard() {
    const wrap = $("bv-card-wrap");
    const cv = document.createElement("canvas");
    cv.width = 1200;
    cv.height = 675;
    cv.className = "bv-card";
    cv.setAttribute("role", "img");
    const lines = resultSummary();
    cv.setAttribute("aria-label", lines.join(". "));
    drawCard(cv, lines);
    wrap.hidden = false;
    wrap.innerHTML = "";
    wrap.appendChild(cv);
    const dl = document.createElement("a");
    dl.className = "btn";
    dl.textContent = "Download card";
    dl.download = "break-the-vault.png";
    dl.href = cv.toDataURL("image/png");
    wrap.appendChild(dl);
  }

  function drawCard(cv, lines) {
    const g = cv.getContext("2d");
    const W = cv.width, H = cv.height;
    const bg = g.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, "#06100d");
    bg.addColorStop(1, "#0b1d1a");
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);
    g.strokeStyle = "rgba(46,242,160,0.08)";
    g.lineWidth = 1;
    for (let x = 0; x < W; x += 40) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
    for (let y = 0; y < H; y += 40) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
    g.strokeStyle = "#2ef2a0";
    g.lineWidth = 3;
    g.strokeRect(28, 28, W - 56, H - 56);
    g.fillStyle = "#2ef2a0";
    g.font = "600 26px ui-monospace, Menlo, monospace";
    g.fillText("PERCOLATOR WATCH · BREAK THE VAULT", 70, 100);
    g.font = "500 28px -apple-system, Segoe UI, Roboto, sans-serif";
    g.fillStyle = "#93aba5";
    g.fillText(lines[1] ? lines[0] : "", 70, 150);
    g.fillStyle = "#eaf3f0";
    g.font = "700 46px -apple-system, Segoe UI, Roboto, sans-serif";
    wrapText(g, lines[1] || lines[0], 70, 210, W - 140, 56, 2);
    let y = 330;
    for (const l of lines.slice(2)) {
      g.fillStyle = /Reproduced/.test(l) ? "#f2b33d" : "#eaf3f0";
      g.font = "600 34px -apple-system, Segoe UI, Roboto, sans-serif";
      y = wrapText(g, l, 70, y, W - 140, 44, 2) + 14;
    }
    // step strip
    const log = st.run.log;
    const bw = Math.min(64, (W - 140) / Math.max(1, log.length) - 8);
    log.forEach((e, i) => {
      const x = 70 + i * (bw + 8);
      g.fillStyle = e.ok ? "rgba(46,242,160,0.85)" : "rgba(255,92,108,0.9)";
      g.fillRect(x, 520, bw, 18);
    });
    g.fillStyle = "#6f8681";
    g.font = "500 22px ui-monospace, Menlo, monospace";
    g.fillText("Model of the Lean spec at " + LEAN_SHORT + " · not the deployed program", 70, 590);
    g.fillStyle = "#2ef2a0";
    g.fillText(SITE + "/#break-vault", 70, 625);
  }

  function wrapText(g, text, x, y, maxW, lh, maxLines) {
    const words = String(text).split(" ");
    let line = "";
    let n = 0;
    for (const w of words) {
      const t = line ? line + " " + w : w;
      if (g.measureText(t).width > maxW && line) {
        g.fillText(line, x, y);
        y += lh;
        n++;
        line = w;
        if (n >= maxLines - 1) break;
      } else line = t;
    }
    g.fillText(line, x, y);
    return y + lh;
  }

  // ------------------------------------------------------------ running

  function runAll() {
    if (!st.steps.length) {
      $("bv-trace").innerHTML = '<p class="bv-trace-idle">Add at least one instruction first.</p>';
      return;
    }
    stopPlay();
    st.run = runAttack(st.scenario, st.steps);
    st.frame = 0;
    const tick = () => {
      if (!st.run) return stopPlay();
      st.frame++;
      afterFrame();
      if (st.frame >= st.run.log.length) stopPlay();
    };
    if (reducedMotion()) {
      st.frame = st.run.log.length;
      afterFrame();
    } else {
      st.timer = setInterval(tick, 520);
      tick();
    }
  }

  function stepOnce() {
    stopPlay();
    if (!st.steps.length) return;
    if (!st.run || st.frame >= st.run.log.length) {
      st.run = runAttack(st.scenario, st.steps);
      st.frame = 0;
    }
    st.frame++;
    afterFrame();
  }

  function followCurrent() {
    if (!st.run || st.frame === 0) return;
    const row = $("bv-plan").querySelector('[data-step="' + (st.frame - 1) + '"]');
    if (!row) return;
    const r = row.getBoundingClientRect();
    const topbar = 72;
    if (r.top < topbar || r.bottom > window.innerHeight - 8) {
      row.scrollIntoView({ block: "center", behavior: reducedMotion() ? "auto" : "smooth" });
    }
  }

  function renderStatus() {
    const el = $("bv-status");
    const tl = $("bv-timeline");
    let cls = "is-idle", label = "READY", text = st.steps.length ? st.steps.length + " step" + (st.steps.length === 1 ? "" : "s") + " armed" : "No steps yet";
    if (st.run) {
      const doneN = st.frame;
      const refused = st.run.log.slice(0, doneN).filter((e) => !e.ok).length;
      if (st.frame < st.run.log.length) {
        cls = "is-running"; label = "RUNNING";
        text = "step " + st.frame + " of " + st.run.log.length + (refused ? " · " + refused + " refused" : "");
      } else {
        const v = verdictData();
        if (v && v.c) {
          if (v.ok && v.c.reported) { cls = "is-reported"; label = "REPRODUCED"; text = ISSUES[v.c.reported].state + ": issue #" + v.c.reported; }
          else if (v.ok) { cls = "is-held"; label = v.c.kind === "blocked" ? "VAULT HELD" : "RULE SEEN"; text = "goal reached"; }
          else { cls = "is-open"; label = "NOT YET"; text = "goal not reached"; }
        } else { cls = "is-held"; label = "FINISHED"; text = st.run.outcome.headline; }
        text += " · " + refused + " of " + st.run.log.length + " refused";
      }
    }
    el.className = "bv-status " + cls;
    el.innerHTML = '<span class="bv-status-dot" aria-hidden="true"></span><span class="bv-status-label mono">' + esc(label) + '</span><span class="bv-status-text">' + esc(text) + "</span>";
    if (!st.run) { tl.innerHTML = ""; tl.hidden = true; return; }
    tl.hidden = false;
    tl.innerHTML = st.run.log.map((e, i) => {
      const state = i < st.frame ? (e.ok ? "ok" : "no") : "todo";
      return '<button type="button" class="bv-tl is-' + state + (i === st.frame - 1 ? " is-cur" : "") + '" data-frame="' + (i + 1) + '" aria-label="Step ' + (i + 1) + ": " + esc(e.name) + (state === "no" ? ", refused" : state === "ok" ? ", ok" : "") + '" title="' + esc(e.name) + '"><span class="mono">' + (i + 1) + "</span></button>";
    }).join("");
    tl.querySelectorAll("[data-frame]").forEach((b) => b.addEventListener("click", () => { stopPlay(); st.frame = Number(b.dataset.frame); afterFrame(); }));
  }

  function afterFrame() {
    if (st.run && st.frame >= st.run.log.length && st.mode === "challenge") {
      const c = challenge();
      if (checkChallenge(c, st.run) && !solved.has(c.id)) {
        solved.add(c.id);
        saveSolved(solved);
        st.justSolved = true;
      }
    }
    renderTop();
    renderChalbar();
    renderPlan();
    renderLedger();
    renderTrace();
    renderVerdict();
    renderStatus();
    followCurrent();
    if (st.mode === "challenge" && st.run && st.frame >= st.run.log.length && checkChallenge(challenge(), st.run)) {
      $("bv-hintbox").hidden = true;
      $("bv-load").hidden = true;
    }
  }

  function loadExample() {
    if (st.mode !== "challenge") return;
    const c = challenge();
    st.steps = c.starter.map((s) => ({ ix: s.ix, params: Object.assign(defaultParams(s.ix), s.params || {}) }));
    st.selected = -1;
    resetRun();
    renderPlan();
    renderLedger();
    renderTrace();
    renderVerdict();
  }

  // ------------------------------------------------------------ events

  $("bv-mode-ch").addEventListener("click", () => setChallenge(st.challenge));
  $("bv-mode-sb").addEventListener("click", () => setSandbox());
  $("bv-run").addEventListener("click", runAll);
  $("bv-step").addEventListener("click", stepOnce);
  $("bv-prev").addEventListener("click", () => { stopPlay(); if (st.run && st.frame > 0) { st.frame--; afterFrame(); } });
  $("bv-next").addEventListener("click", () => { stopPlay(); if (st.run && st.frame < st.run.log.length) { st.frame++; afterFrame(); } });
  $("bv-clear").addEventListener("click", () => { st.steps = []; st.selected = -1; resetRun(); renderPlan(); renderLedger(); renderTrace(); renderVerdict(); });
  $("bv-load").addEventListener("click", loadExample);
  $("bv-hint").addEventListener("click", () => {
    if (st.mode !== "challenge") return;
    const c = challenge();
    const hb = $("bv-hintbox");
    st.hintLevel++;
    hb.hidden = false;
    if (st.hintLevel === 1) {
      const ix = c.starter.find((x) => x.ix !== "wait");
      hb.textContent = "Hint: start with " + (ix ? INSTRUCTIONS[ix.ix].name : "the instructions") + " and watch which check answers.";
    } else {
      hb.textContent = "Still stuck? You can load one solution and change it.";
      $("bv-load").hidden = c.starter.length === 0;
    }
  });
  $("bv-keys-btn").addEventListener("click", () => {
    const k = $("bv-keys");
    k.hidden = !k.hidden;
    $("bv-keys-btn").setAttribute("aria-expanded", String(!k.hidden));
  });

  const onKey = (e) => {
    const t = e.target;
    const typing = t && (t.tagName === "INPUT" || t.tagName === "SELECT" || t.tagName === "TEXTAREA");
    if (e.key === "?" && !typing) {
      e.preventDefault();
      $("bv-keys-btn").click();
      return;
    }
    if (typing || e.ctrlKey || e.metaKey) return;
    const k = e.key;
    if (k === "r" || k === "R") { e.preventDefault(); runAll(); }
    else if (k === "s" || k === "S") { e.preventDefault(); stepOnce(); }
    else if (k === "ArrowRight" && st.run) { e.preventDefault(); stopPlay(); if (st.frame < st.run.log.length) { st.frame++; afterFrame(); } }
    else if (k === "ArrowLeft" && st.run) { e.preventDefault(); stopPlay(); if (st.frame > 0) { st.frame--; afterFrame(); } }
    else if (k === "c" || k === "C") { e.preventDefault(); $("bv-clear").click(); }
    else if (k === "n" || k === "N") { if (st.mode === "challenge") { e.preventDefault(); setChallenge(st.challenge + 1); } }
    else if ((k === "a" || k === "A") && t && t.dataset && t.dataset.ix) { e.preventDefault(); addStep(t.dataset.ix); }
    else if (k === "Delete" || k === "Backspace") { if (st.selected >= 0) { e.preventDefault(); removeStep(st.selected); } }
    else if (k === "ArrowDown" || k === "ArrowUp") {
      if (t && t.closest && t.closest(".bv-palette")) return;
      const d = k === "ArrowDown" ? 1 : -1;
      if (!st.steps.length) return;
      e.preventDefault();
      if (e.altKey && st.selected >= 0) moveStep(st.selected, d);
      else {
        st.selected = st.selected < 0 ? (d > 0 ? 0 : st.steps.length - 1) : Math.max(0, Math.min(st.steps.length - 1, st.selected + d));
        renderPlan();
        const b = $("bv-plan").querySelector('[data-step="' + st.selected + '"] [data-pick]');
        if (b) b.focus({ preventScroll: true });
      }
    }
  };

  root.addEventListener("keydown", onKey);
  // Shortcuts also work when focus fell back to the page (for example after removing a step),
  // as long as the lab is on screen and the key is not meant for another control.
  window.addEventListener("keydown", (e) => {
    const t = e.target;
    if (t && t !== document.body && t !== document.documentElement) return;
    const r = root.getBoundingClientRect();
    if (r.bottom < 80 || r.top > window.innerHeight - 40) return;
    onKey(e);
  });


  let copyTimer = null;

  function showShareBanner(msg, isError) {
    const el = $("bv-share-banner");
    if (!el) return;
    el.hidden = false;
    el.className = "bv-share-banner" + (isError ? " is-error" : " is-ok");
    el.innerHTML =
      '<span class="bv-share-msg">' + esc(msg) + "</span>" +
      '<button type="button" class="bv-mini bv-share-close" aria-label="Dismiss notice">Dismiss</button>';
    el.querySelector(".bv-share-close").addEventListener("click", () => {
      el.hidden = true;
    });
  }

  function hideCopyFallback() {
    const fb = $("bv-copy-fallback");
    if (fb) {
      fb.hidden = true;
      fb.innerHTML = "";
    }
  }

  function showCopyFallback(url) {
    const fb = $("bv-copy-fallback");
    if (!fb) return;
    fb.hidden = false;
    fb.innerHTML =
      '<label class="bv-copy-fb-label" for="bv-copy-fb-input">Copy this attack link:</label>' +
      '<div class="bv-copy-fb-row">' +
      '<input id="bv-copy-fb-input" class="bv-copy-fb-input mono" type="text" readonly value="' + esc(url) + '">' +
      '<button type="button" class="bv-mini" id="bv-copy-fb-close">Close</button>' +
      "</div>";
    const inp = fb.querySelector("#bv-copy-fb-input");
    inp.focus();
    inp.select();
    fb.querySelector("#bv-copy-fb-close").addEventListener("click", hideCopyFallback);
  }

  async function copyTextWithFallback(text) {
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
      ta.setSelectionRange(0, text.length);
      const ok = document.execCommand("copy");
      document.body.removeChild(ta);
      if (ok) return true;
    } catch {}
    return false;
  }

  async function copyAttackLink() {
    const btn = $("bv-copy-link");
    if (!st.steps.length) {
      showShareBanner("Add at least one instruction step before copying a shareable attack link.", true);
      return;
    }
    hideCopyFallback();
    const hash = encodeAttack({
      mode: st.mode,
      challengeId: st.mode === "challenge" ? challenge().id : undefined,
      scenario: st.scenario,
      steps: st.steps,
    });
    const baseUrl = location.origin && location.origin !== "null"
      ? location.origin + location.pathname + location.search
      : location.href.split("#")[0];
    const fullUrl = baseUrl + hash;
    try {
      if (location.hash !== hash) history.replaceState(null, "", hash);
    } catch {}
    const copied = await copyTextWithFallback(fullUrl);
    if (copied) {
      if (copyTimer) clearTimeout(copyTimer);
      btn.textContent = "Link copied!";
      btn.classList.add("is-copied");
      copyTimer = setTimeout(() => {
        btn.textContent = "Copy link";
        btn.classList.remove("is-copied");
      }, 2200);
    } else {
      showCopyFallback(fullUrl);
    }
  }

  function applyHashAttack(scrollIntoView) {
    const token = extractAttackToken(location.hash);
    if (token === null) return false;
    const decoded = decodeAttack(location.hash);
    if (!decoded.ok) {
      setChallenge(0);
      showShareBanner("Could not load shared attack link: " + decoded.error + " Showing Challenge 1 instead.", true);
      if (scrollIntoView) root.scrollIntoView({ block: "start", behavior: "auto" });
      return true;
    }
    if (decoded.mode === "challenge") {
      st.mode = "challenge";
      st.challenge = decoded.challengeIndex;
      st.scenario = decoded.scenario;
    } else {
      st.mode = "sandbox";
      st.sandboxScenario = decoded.scenario;
      st.scenario = decoded.scenario;
    }
    st.steps = decoded.steps;
    st.selected = decoded.steps.length ? 0 : -1;
    resetRun();
    renderAll();
    const label = decoded.mode === "challenge"
      ? "Challenge " + CHALLENGES[decoded.challengeIndex].n
      : "Sandbox (" + SCENARIOS[decoded.scenario].name + ")";
    const stepWord = decoded.steps.length === 1 ? "1 step" : decoded.steps.length + " steps";
    showShareBanner("Loaded shared attack for " + label + " (" + stepWord + "). Press Run attack or Step to play it through.", false);
    if (scrollIntoView) root.scrollIntoView({ block: "start", behavior: "auto" });
    return true;
  }

  $("bv-copy-link").addEventListener("click", copyAttackLink);
  window.addEventListener("hashchange", () => {
    if (location.hash.startsWith("#break-vault") && extractAttackToken(location.hash) !== null) {
      applyHashAttack(true);
    }
  });

  if (!applyHashAttack(true)) {
    setChallenge(0);
  }


  // Debug hook for tests.
  root.__bv = st;
}
