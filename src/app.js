import { scanMainnet, validSnapshot } from "./chain.js";
import { formatElapsed, vaultStatus, countdownLabel } from "./status.js";
import { evaluateAlarm, ALARM_FIXTURES } from "./alarm.js";
import { createShift, submitDecision, gradeShift, fmtUsdSigned, fmtUsdPlain, VERDICTS } from "./guard.js";
import { VaultScene, drawReplayChart, drawShiftCard } from "./vault-scene.js";
import { sound } from "./sound.js";

const $ = (id) => document.getElementById(id);
const EXPLORER = "https://explorer.solana.com";

const state = {
  round: null,
  audit: null,
  data: null,
  history: null,
  mode: "loading",
  customRpc: null,
  filter: "all",
  failures: [],
  alarmFixtureId: "live",
  shift: null,
  awaitingNext: false,
  replayIndex: 0,
  replayPlaying: false,
  replaySpeed: 1,
  replayTimer: null,
  scene: null,
};

const short = (s, a = 4, b = 4) => (s && s.length > a + b + 1 ? s.slice(0, a) + "…" + s.slice(-b) : s || "—");
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const utc = (t) => (t ? new Date(t * 1000).toISOString().replace("T", " ").replace(/\.\d{3}Z$/, " UTC") : "—");
const addrLink = (a, label) => '<a class="addr" href="' + EXPLORER + "/address/" + esc(a) + '" target="_blank" rel="noopener" title="' + esc(a) + '">' + esc(label || a) + "</a>";
const txLink = (sig, label) => '<a class="addr" href="' + EXPLORER + "/tx/" + esc(sig) + '" target="_blank" rel="noopener" title="' + esc(sig) + '">' + esc(label || short(sig, 8, 6)) + "</a>";

function grouped(amountText) {
  const [w, f] = String(amountText).split(".");
  return Number(w).toLocaleString("en-US") + (f ? "." + f : "");
}

function setBanner(text, kind) {
  const b = $("banner");
  if (!b) return;
  if (!text) {
    b.hidden = true;
    b.textContent = "";
    b.className = "banner";
    return;
  }
  b.hidden = false;
  b.textContent = text;
  b.className = "banner" + (kind ? " " + kind : "");
}

function updateElapsed() {
  const el = $("elapsed");
  if (el) el.textContent = formatElapsed(Date.now());
}

/* ==================== ALARM ENGINE ==================== */
function currentAlarm() {
  const fx = ALARM_FIXTURES.find((f) => f.id === state.alarmFixtureId);
  if (fx && fx.simulated && fx.override) {
    return { ...evaluateAlarm(fx.override), simulated: true, fixtureLabel: fx.label };
  }
  const effectiveMode = state.mode === "snapshot" && state.failures.length > 0 ? "offline" : state.mode;
  const evalInput = effectiveMode === "offline"
    ? { mode: "offline", data: null, history: state.history }
    : { mode: state.mode, data: state.data, history: state.history };
  return { ...evaluateAlarm(evalInput), simulated: false, fixtureLabel: "Live status" };
}

function renderAlarm() {
  const al = currentAlarm();
  const pill = $("alarm-pill");
  const panel = $("alarm-panel");
  const tag = $("alarm-state-tag");
  const banner = $("alarm-fixture-banner");

  if (pill) {
    pill.textContent = al.simulated ? ("TEST: " + al.shortLabel) : al.shortLabel;
    pill.dataset.severity = al.severity;
  }
  if (panel) panel.dataset.severity = al.severity;
  if (tag) {
    tag.textContent = al.shortLabel;
    tag.dataset.severity = al.severity;
  }
  if (banner) banner.hidden = !al.simulated;

  const heading = $("alarm-heading");
  const summary = $("alarm-summary");
  const details = $("alarm-details");
  if (heading) heading.textContent = al.title;
  if (summary) summary.textContent = al.summary;
  if (details) {
    details.innerHTML = (al.details || []).map((d) => "<li>" + esc(d) + "</li>").join("");
  }

  // Update fixture button states
  document.querySelectorAll(".fixture-btn").forEach((b) => {
    const on = b.dataset.fixture === state.alarmFixtureId;
    b.classList.toggle("active", on);
    b.setAttribute("aria-pressed", String(on));
  });

  // Update vault scene visual state
  if (state.scene) {
    state.scene.setAlarmState(al.state, al.simulated);
    if (al.simulated && al.state === "unexplained-outflow") {
      state.scene.setBalance(7509.98, -1450);
    } else if (state.data && state.data.vault) {
      state.scene.setBalance(Number(state.data.vault.amountText), 0);
    }
  }
}

function initAlarmFixtures() {
  const wrap = $("fixture-buttons");
  if (!wrap) return;
  wrap.innerHTML = ALARM_FIXTURES.map((f) =>
    '<button class="btn btn-chip fixture-btn' + (f.id === "live" ? " active" : "") + '" type="button" data-fixture="' + esc(f.id) + '" aria-pressed="' + (f.id === "live") + '">' + esc(f.label) + "</button>"
  ).join("");
  wrap.addEventListener("click", (e) => {
    const btn = e.target.closest(".fixture-btn");
    if (!btn) return;
    state.alarmFixtureId = btn.dataset.fixture;
    renderAlarm();
    const al = currentAlarm();
    if (al.isAlarm) sound.playAlarm();
    else sound.playTick();
  });
  const resetBtn = $("alarm-reset-live");
  if (resetBtn) {
    resetBtn.addEventListener("click", () => {
      state.alarmFixtureId = "live";
      renderAlarm();
      sound.playTick();
    });
  }
}

/* ==================== LIVE STATUS & EXISTING SECTIONS ==================== */
function renderStatus() {
  const d = state.data;
  if (!d) return;
  const burned = d.programs.filter((p) => p.burned).length;
  const matched = d.programs.filter((p) => p.hashMatches).length;
  const vs = vaultStatus(d.vault.amount);
  const balGrouped = grouped(d.vault.amountText);
  const shortBal = "$" + Number(d.vault.amountText).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const heroBal = $("hero-balance");
  if (heroBal) heroBal.textContent = shortBal;
  const heroLabel = $("hero-vault-label");
  if (heroLabel) heroLabel.textContent = state.mode === "live" ? "Live vault balance" : "Last verified snapshot";

  const vb = $("vault-balance");
  if (vb) vb.textContent = "$" + balGrouped;
  const vl = $("vault-label");
  if (vl) vl.textContent = state.mode === "live" ? "DEX USDC vault, live" : "DEX USDC vault, last verified snapshot";
  const vf = $("vault-frozen");
  if (vf) vf.textContent = d.vault.frozen ? "FROZEN" : "not frozen";

  const bc = $("burn-count");
  if (bc) bc.textContent = burned + " / " + d.programs.length + " burned · " + matched + " / " + d.programs.length + " hashes match";

  const slotStr = Number(d.slot).toLocaleString("en-US");
  const sv = $("slot-value");
  if (sv) sv.textContent = "Slot " + slotStr;
  const vss = $("vault-scene-slot");
  if (vss) vss.textContent = "Slot " + slotStr;

  const tv = $("time-value");
  if (tv) tv.textContent = d.blockTime ? utc(d.blockTime) : (d.capturedAtUtc || "—");

  const pill = $("vault-status");
  if (pill) {
    pill.textContent = vs.label;
    pill.dataset.kind = vs.kind;
  }

  const dot = $("net-dot");
  const netLabel = $("net-label");
  if (dot && netLabel) {
    if (state.mode === "live") {
      dot.className = "dot";
      netLabel.textContent = "MAINNET LIVE";
    } else {
      dot.className = "dot warn";
      netLabel.textContent = "SNAPSHOT";
    }
  }

  const cap = $("vault-scene-caption");
  if (cap) {
    cap.textContent = state.mode === "live"
      ? `Live chamber view · ${burned}/${d.programs.length} programs burned & matched`
      : "Offline snapshot view · Public RPC unreachable";
  }

  if (state.scene && state.alarmFixtureId === "live") {
    state.scene.setBalance(Number(d.vault.amountText), 0);
  }
}

function renderPrograms() {
  const d = state.data;
  const wrap = $("program-list");
  if (!d || !wrap) return;
  wrap.innerHTML = d.programs.map((p) => {
    const badge = p.burned
      ? '<span class="badge ok">BURNED</span>'
      : '<span class="badge bad">UPGRADEABLE</span>';
    const hashLine = p.hashMatches
      ? '<span style="color:var(--green)">SHA-256 matches certified commit</span>'
      : '<span style="color:var(--red)">SHA-256 MISMATCH</span>';
    return '<article class="prog">'
      + '<div class="prog-head"><span class="prog-name">' + esc(p.name) + "</span>" + badge + "</div>"
      + '<p class="prog-role">' + esc(p.role) + "</p>"
      + '<div class="prog-meta">'
      + "<div>Program: " + addrLink(p.address, short(p.address, 6, 6)) + "</div>"
      + "<div>ProgramData: " + addrLink(p.programData, short(p.programData, 6, 6)) + "</div>"
      + "<div>" + hashLine + "</div>"
      + "<div>Live hash: " + esc(short(p.liveSha256, 10, 8)) + "</div>"
      + "</div></article>";
  }).join("");
}

function liveCell(entry, row) {
  if (!row || !row.exists) return '<span style="color:var(--red)">Account missing</span>';
  const ownerName = state.round.programs.find((p) => p.address === row.owner);
  const status = "Exists · owner " + (ownerName ? ownerName.name : short(row.owner)) + " · " + row.dataSize + " bytes";
  if (entry.kind === "portfolio") {
    return "<strong>$" + esc(grouped(row.capitalText || "0.000000")) + "</strong><br><span class='fine'>" + esc(status) + "</span>";
  }
  return "<strong>$" + esc(grouped(row.marketRecordedText || "0.000000")) + "</strong><br><span class='fine'>" + esc(status) + "</span>";
}

function renderAccounts() {
  const d = state.data;
  const tbody = $("accounts-body");
  if (!d || !tbody) return;
  const rows = state.round.prizes.map((p) => ({ entry: p, keeper: false }))
    .concat([{ entry: { ...state.round.keeper, kind: "portfolio" }, keeper: true }]);

  tbody.innerHTML = rows.map(({ entry, keeper }) => {
    const row = d.accounts.find((a) => a.id === entry.id);
    const roleText = keeper ? entry.role + " (not a prize)" : entry.role;
    return "<tr>"
      + "<td><strong>" + esc(roleText) + "</strong><br><span class='fine'>" + esc(entry.detail || "") + "</span></td>"
      + '<td class="num">$' + esc(entry.startUsd) + "</td>"
      + "<td>" + liveCell(entry, row) + "</td>"
      + "<td>" + addrLink(entry.address, short(entry.address, 6, 6)) + "</td>"
      + "</tr>";
  }).join("");
}

function renderAudit() {
  const a = state.audit;
  if (!a) return;
  const renderList = (items) => items.map((item) =>
    '<li class="card"><h4>' + esc(item.title) + "</h4><p>" + esc(item.text) + "</p>"
    + (item.link ? '<p style="margin-top:6px"><a href="' + esc(item.link) + '" target="_blank" rel="noopener">Read source →</a></p>' : "")
    + "</li>"
  ).join("");
  const pl = $("proved-list");
  const al = $("assumed-list");
  if (pl) pl.innerHTML = renderList(a.proved || []);
  if (al) al.innerHTML = renderList(a.assumed || []);
}

function applyFilter(f) {
  state.filter = f;
  document.querySelectorAll(".filter").forEach((b) => {
    const on = b.dataset.filter === f;
    b.classList.toggle("active", on);
    b.setAttribute("aria-pressed", String(on));
  });
  const grid = $("audit-grid");
  if (!grid) return;
  grid.querySelectorAll(".audit-col").forEach((col) => {
    const kind = col.dataset.col;
    col.hidden = f !== "all" && f !== kind;
  });
}

function renderSigs() {
  const d = state.data;
  const tbody = $("sig-body");
  if (!d || !tbody) return;
  tbody.innerHTML = (d.signatures || []).slice(0, 15).map((s) =>
    "<tr>"
    + '<td class="mono">' + esc(utc(s.blockTime)) + "</td>"
    + '<td class="mono">' + esc(Number(s.slot).toLocaleString("en-US")) + "</td>"
    + "<td>" + (s.err ? '<span class="badge bad">ERR</span>' : '<span class="badge ok">OK</span>') + "</td>"
    + "<td>" + txLink(s.signature, short(s.signature, 10, 8)) + "</td>"
    + "</tr>"
  ).join("");
}

function renderAll() {
  renderStatus();
  renderPrograms();
  renderAccounts();
  renderSigs();
  renderAlarm();
}

/* ==================== NIGHT GUARD SHIFT ==================== */
function updateShiftHud() {
  const sh = state.shift;
  const prog = $("shift-progress");
  const sc = $("shift-score");
  const st = $("shift-streak");
  const tr = $("shift-tier");
  if (!sh) {
    if (prog) prog.textContent = "0 / 6";
    if (sc) sc.textContent = "0";
    if (st) st.textContent = "0";
    if (tr) tr.textContent = "—";
    return;
  }
  const curIdx = Math.min(sh.index + (sh.finished ? 0 : 1), sh.cases.length);
  if (prog) prog.textContent = `${curIdx} / ${sh.cases.length}`;
  if (sc) sc.textContent = String(sh.score);
  if (st) st.textContent = String(sh.streak);
  const currentCase = sh.cases[Math.min(sh.index, sh.cases.length - 1)];
  if (tr) tr.textContent = currentCase ? "Tier " + currentCase.tier : "—";
}

function renderCurrentCase() {
  const sh = state.shift;
  if (!sh) return;
  $("guard-idle").hidden = true;
  if (sh.finished) {
    $("guard-active").hidden = true;
    renderShiftSummary();
    return;
  }

  $("guard-summary").hidden = true;
  $("guard-active").hidden = false;
  $("case-feedback").hidden = true;
  state.awaitingNext = false;

  const c = sh.cases[sh.index];
  updateShiftHud();

  const srcBadge = $("case-source-badge");
  srcBadge.textContent = c.isDrill ? "DRILL, NOT REAL" : "REAL MAINNET TX";
  srcBadge.className = "source-badge " + (c.isDrill ? "drill" : "real");

  $("case-tier-badge").textContent = "Tier " + c.tier;
  $("case-utc").textContent = c.utc;
  $("drill-warning-bar").hidden = !c.isDrill;
  $("case-headline").textContent = c.headline;
  $("case-clue-note").textContent = c.clueNote;

  const deltaEl = $("clue-delta");
  deltaEl.textContent = fmtUsdSigned(c.deltaUsd);
  deltaEl.className = "clue-val mono " + (Number(c.deltaUsd) > 0 ? "in" : "out");
  $("clue-direction").textContent = Number(c.deltaUsd) > 0 ? "Inflow into vault" : (Number(c.deltaUsd) < 0 ? "Outflow from vault" : "Zero balance change");

  // Show neutral raw clues so the guard investigates rather than reading color giveaways
  const mathEl = $("clue-math");
  mathEl.textContent = fmtUsdPlain(c.balanceBeforeUsd) + " → " + fmtUsdPlain(c.balanceAfterUsd);
  mathEl.className = "clue-val mono";
  $("clue-before-after").textContent = "Freeze state: " + (c.freezeState || "Active (not frozen)");

  const progEl = $("clue-program");
  progEl.textContent = c.programName;
  progEl.className = "clue-val";
  $("clue-program-id").textContent = c.isDrill ? c.programId : short(c.programId, 8, 6);

  $("clue-ix-type").textContent = c.instructionType;
  $("clue-ix-code").textContent = "Log tag: " + c.instructionCode;

  // Enable verdict buttons
  document.querySelectorAll(".verdict-btn").forEach((b) => { b.disabled = false; });

  // Animate vault scene for this movement
  if (state.scene && state.alarmFixtureId === "live") {
    state.scene.setBalance(Number(c.balanceAfterUsd), Number(c.deltaUsd));
  }
  if (Number(c.deltaUsd) > 0) sound.playInflow();
  else sound.playOutflow();
}

function handleVerdict(verdict) {
  const sh = state.shift;
  if (!sh || sh.finished || state.awaitingNext) return;
  const current = sh.cases[sh.index];
  const out = submitDecision(sh, verdict);
  if (!out) return;

  state.awaitingNext = true;
  document.querySelectorAll(".verdict-btn").forEach((b) => { b.disabled = true; });
  updateShiftHud();

  const fb = $("case-feedback");
  fb.hidden = false;
  fb.className = "case-feedback " + (out.correct ? "correct" : "wrong");

  $("feedback-verdict").textContent = out.correct
    ? `Correct — ${out.expected.toUpperCase()}`
    : `Not quite — Expected ${out.expected.toUpperCase()} (you chose ${out.chosen.toUpperCase()})`;

  const fbadge = $("feedback-source-badge");
  fbadge.textContent = current.isDrill ? "DRILL, NOT REAL" : "REAL MAINNET TX";
  fbadge.className = "source-badge " + (current.isDrill ? "drill" : "real");

  $("feedback-evidence").textContent = current.evidence;
  $("feedback-explorer").innerHTML = current.signature
    ? "Verify on chain: " + txLink(current.signature, "Open in Solana Explorer →")
    : '<span class="fine">Drill, not real — synthetic training scenario (no mainnet transaction).</span>';

  const nextBtn = $("next-case-btn");
  nextBtn.textContent = sh.finished ? "View shift report →" : "Next movement →";
  nextBtn.focus();

  if (out.correct) sound.playCorrect();
  else sound.playWrong();
}

function renderShiftSummary() {
  const sh = state.shift;
  if (!sh) return;
  const info = gradeShift(sh);
  $("guard-summary").hidden = false;
  $("summary-badge").textContent = info.badge;
  $("summary-grade").textContent = info.grade;
  $("summary-note").textContent = info.note;

  const realHits = sh.results.filter((r) => !r.isDrill && r.correct).length;
  const realTot = sh.results.filter((r) => !r.isDrill).length;
  const drillHits = sh.results.filter((r) => r.isDrill && r.correct).length;
  const drillTot = sh.results.filter((r) => r.isDrill).length;

  $("summary-score").textContent = `${sh.score} / ${sh.cases.length}`;
  $("summary-streak").textContent = String(sh.bestStreak);
  $("summary-real").textContent = `${realHits} / ${realTot}`;
  $("summary-drills").textContent = `${drillHits} / ${drillTot}`;

  $("summary-log").innerHTML = sh.results.map((r, idx) => {
    const c = sh.cases[idx];
    const badge = c.isDrill
      ? '<span class="source-badge drill">DRILL, NOT REAL</span>'
      : '<span class="source-badge real">REAL TX</span>';
    const mark = r.correct ? '<span style="color:var(--green)">✓ Correct</span>' : '<span style="color:var(--red)">✗ Expected ' + esc(r.expected) + "</span>";
    const link = c.signature ? " · " + txLink(c.signature, "Explorer") : "";
    return '<div class="summary-row"><span>' + badge + " " + esc(c.headline) + link + "</span><span>" + mark + "</span></div>";
  }).join("");

  // Restore live vault balance on scene
  if (state.scene && state.data && state.alarmFixtureId === "live") {
    state.scene.setBalance(Number(state.data.vault.amountText), 0);
  }
}

function startNewShift(scrollToGuard = false) {
  if (!state.history) return;
  state.shift = createShift(state.history, Date.now() ^ Math.floor(Math.random() * 1e9));
  renderCurrentCase();
  if (scrollToGuard) {
    $("guard").scrollIntoView({ behavior: "smooth", block: "start" });
  }
}

/* ==================== TIME REPLAY ==================== */
function renderReplayAt(idx, animateVault = true) {
  if (!state.history || !state.history.events.length) return;
  const events = state.history.events;
  const safe = Math.max(0, Math.min(events.length - 1, idx));
  state.replayIndex = safe;

  const ev = events[safe];
  const slider = $("replay-slider");
  if (slider) {
    slider.max = String(events.length - 1);
    slider.value = String(safe);
  }
  const pos = $("replay-pos");
  if (pos) pos.textContent = `${safe + 1} / ${events.length}`;

  $("rp-utc").textContent = ev.utc.replace("T", " ").replace(".000Z", " UTC");
  $("rp-phase").textContent = ev.phase === "setup" ? "Pre-round setup deposit" : "Round 17 live movement";

  const deltaEl = $("rp-delta");
  deltaEl.textContent = fmtUsdSigned(ev.deltaUsd);
  deltaEl.style.color = ev.direction === "in" ? "var(--green)" : "var(--amber)";
  $("rp-balance").textContent = "Balance: $" + grouped(ev.balanceAfterUsd);

  $("rp-program").textContent = ev.programName;
  $("rp-ix").textContent = ev.instructionType + " (" + ev.instructionCode + ")";
  $("rp-sig").innerHTML = txLink(ev.signature, short(ev.signature, 10, 8));

  let note = ev.knownAccounts && ev.knownAccounts.length
    ? "Accounts: " + ev.knownAccounts.join(", ")
    : "Certified Percolator program";
  if (ev.poolProof) {
    const before = (Number(ev.poolProof.poolBeforeMicro) / 1e6).toFixed(2);
    const after = (Number(ev.poolProof.poolAfterMicro) / 1e6).toFixed(2);
    note = `Pool proof (0x34/0x35): $${before} → $${after}`;
  }
  $("rp-note").textContent = note;

  drawReplayChart($("replay-canvas"), events, safe);

  // Sync integrated Replay Vault Fill Meter
  const fillBar = $("replay-fill-bar");
  const fillVal = $("replay-fill-val");
  const deltaPill = $("replay-delta-pill");
  const pct = Math.max(2, Math.min(100, (Number(ev.balanceAfterUsd) / 10000) * 100));
  if (fillBar) fillBar.style.setProperty("--fill", pct.toFixed(1) + "%");
  if (fillVal) fillVal.textContent = "$" + Number(ev.balanceAfterUsd).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (deltaPill) {
    deltaPill.textContent = fmtUsdSigned(ev.deltaUsd);
    deltaPill.style.color = ev.direction === "in" ? "var(--green)" : "var(--amber)";
  }

  if (animateVault && state.scene && state.alarmFixtureId === "live") {
    state.scene.setBalance(Number(ev.balanceAfterUsd), Number(ev.deltaUsd));
  }
}

function stopReplay() {
  state.replayPlaying = false;
  if (state.replayTimer) {
    clearInterval(state.replayTimer);
    state.replayTimer = null;
  }
  const btn = $("replay-play");
  if (btn) {
    btn.textContent = "Play";
    btn.setAttribute("aria-pressed", "false");
  }
}

function startReplay() {
  if (!state.history || !state.history.events.length) return;
  if (state.replayIndex >= state.history.events.length - 1) {
    renderReplayAt(0, true);
  }
  state.replayPlaying = true;
  const btn = $("replay-play");
  if (btn) {
    btn.textContent = "Pause";
    btn.setAttribute("aria-pressed", "true");
  }
  const stepMs = state.replaySpeed === 12 ? 45 : (state.replaySpeed === 4 ? 130 : 380);
  if (state.replayTimer) clearInterval(state.replayTimer);
  state.replayTimer = setInterval(() => {
    if (state.replayIndex >= state.history.events.length - 1) {
      stopReplay();
      return;
    }
    renderReplayAt(state.replayIndex + 1, true);
  }, stepMs);
}

function initReplay() {
  if (!state.history || !state.history.events.length) return;
  const events = state.history.events;

  const sub = $("replay-subtitle");
  if (sub) {
    sub.textContent = `All ${events.length} real balance-changing mainnet transactions (${state.history.summary.setupCount} setup + ${state.history.summary.roundCount} Round 17), reconciled from $0.00 to $${grouped(state.history.liveBalanceUsd)} with ${state.history.summary.gaps.length} gaps.`;
  }
  const heroRec = $("hero-reconciled");
  if (heroRec) {
    heroRec.textContent = `${events.length} real movements reconciled · 0 gaps`;
  }

  const slider = $("replay-slider");
  slider.addEventListener("input", () => {
    stopReplay();
    renderReplayAt(Number(slider.value), true);
  });

  $("replay-play").addEventListener("click", () => {
    if (state.replayPlaying) stopReplay();
    else startReplay();
    sound.playTick();
  });

  $("replay-prev").addEventListener("click", () => {
    stopReplay();
    renderReplayAt(state.replayIndex - 1, true);
    sound.playTick();
  });

  $("replay-next").addEventListener("click", () => {
    stopReplay();
    renderReplayAt(state.replayIndex + 1, true);
    sound.playTick();
  });

  document.querySelectorAll(".speed-btn").forEach((b) => {
    b.addEventListener("click", () => {
      state.replaySpeed = Number(b.dataset.speed) || 1;
      document.querySelectorAll(".speed-btn").forEach((x) => {
        const on = x === b;
        x.classList.toggle("active", on);
        x.setAttribute("aria-pressed", String(on));
      });
      if (state.replayPlaying) startReplay();
    });
  });

  // Milestones
  const findMilestone = (name) => {
    if (name === "setup") return Math.max(0, state.history.summary.setupCount - 1);
    if (name === "round-start") return Math.max(0, events.findIndex((e) => e.phase === "round"));
    if (name === "dec26-topup") return Math.max(0, events.findIndex((e) => e.utc.startsWith("2026-12-26T09:51:")));
    if (name === "reward") return Math.max(0, events.findIndex((e) => e.kind === "reward-auction"));
    return events.length - 1;
  };
  document.querySelectorAll(".milestone-btn").forEach((b) => {
    b.addEventListener("click", () => {
      stopReplay();
      renderReplayAt(findMilestone(b.dataset.milestone), true);
      sound.playTick();
    });
  });

  // Direct pointer drag & keyboard scrubbing on chart canvas
  const canvas = $("replay-canvas");
  let dragging = false;
  const scrubFromClientX = (clientX) => {
    const rect = canvas.getBoundingClientRect();
    const padL = 54;
    const padR = 16;
    const rel = Math.max(0, Math.min(1, (clientX - rect.left - padL) / Math.max(1, rect.width - padL - padR)));
    const idx = Math.round(rel * (events.length - 1));
    stopReplay();
    renderReplayAt(idx, true);
  };
  canvas.addEventListener("pointerdown", (e) => {
    dragging = true;
    canvas.setPointerCapture(e.pointerId);
    scrubFromClientX(e.clientX);
  });
  canvas.addEventListener("pointermove", (e) => {
    if (dragging) scrubFromClientX(e.clientX);
  });
  canvas.addEventListener("pointerup", () => { dragging = false; });
  canvas.addEventListener("pointercancel", () => { dragging = false; });
  canvas.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft") { e.preventDefault(); stopReplay(); renderReplayAt(state.replayIndex - 1, true); }
    else if (e.key === "ArrowRight") { e.preventDefault(); stopReplay(); renderReplayAt(state.replayIndex + 1, true); }
    else if (e.key === "Home") { e.preventDefault(); stopReplay(); renderReplayAt(0, true); }
    else if (e.key === "End") { e.preventDefault(); stopReplay(); renderReplayAt(events.length - 1, true); }
    else if (e.key === " ") { e.preventDefault(); if (state.replayPlaying) stopReplay(); else startReplay(); }
  });

  renderReplayAt(events.length - 1, false);
}

/* ==================== SNAPSHOT EXPORT & SHAREABLE CARDS ==================== */
function exportJson() {
  const d = state.data;
  if (!d) return "{}";
  return JSON.stringify({
    mode: state.mode,
    slot: d.slot,
    blockTime: d.blockTime,
    vault: d.vault,
    programs: d.programs.map((p) => ({ name: p.name, address: p.address, burned: p.burned, hashMatches: p.hashMatches })),
    historySummary: state.history ? state.history.summary : null,
  }, null, 2);
}

async function copyText(text, noteEl, label) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
  if (noteEl) {
    noteEl.textContent = label;
    setTimeout(() => { if (noteEl.textContent === label) noteEl.textContent = ""; }, 2600);
  }
}

function downloadCanvasPng(canvas, filename, noteEl) {
  const url = canvas.toDataURL("image/png");
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  if (noteEl) {
    noteEl.textContent = "Saved " + filename;
    setTimeout(() => { noteEl.textContent = ""; }, 2600);
  }
}

function drawSnapshotCard() {
  const d = state.data;
  const c = document.createElement("canvas");
  c.width = 1200;
  c.height = 630;
  const g = c.getContext("2d");
  const mono = "ui-monospace, Menlo, Consolas, monospace";
  const sans = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  g.fillStyle = "#080f12";
  g.fillRect(0, 0, 1200, 630);
  g.strokeStyle = "#1f3238";
  g.lineWidth = 2;
  g.strokeRect(24, 24, 1152, 582);

  g.fillStyle = "#2ef2a0";
  g.font = "700 18px " + mono;
  g.fillText("PERCOLATOR WATCH · SOLANA MAINNET ROUND 17", 64, 86);
  g.fillStyle = "#edf4f2";
  g.font = "800 72px " + mono;
  g.fillText("$" + grouped(d.vault.amountText), 64, 190);
  g.fillStyle = "#93aba5";
  g.font = "500 24px " + sans;
  g.fillText("DEX USDC Vault · Start prize $6,504.00 · Read-only watch", 64, 240);

  const burned = d.programs.filter((p) => p.burned).length;
  const matched = d.programs.filter((p) => p.hashMatches).length;
  g.fillStyle = "#2ef2a0";
  g.font = "600 26px " + mono;
  g.fillText(`Programs: ${burned}/${d.programs.length} burned · ${matched}/${d.programs.length} hashes match`, 64, 340);
  g.fillStyle = "#edf4f2";
  g.font = "500 22px " + mono;
  g.fillText("Slot " + Number(d.slot).toLocaleString("en-US") + " · " + (d.blockTime ? utc(d.blockTime) : d.capturedAtUtc), 64, 400);
  g.fillStyle = "#6f8681";
  g.font = "500 16px " + mono;
  g.fillText("beautyofhelin.github.io/percolator-watch · No wallet connection · No tracking", 64, 566);
  return c;
}

/* ==================== LIVE RPC SCAN & AUTO-REFRESH ==================== */
let autoTimer = null;
let autoSeconds = 60;

async function scanLive() {
  const rescanBtn = $("rescan");
  if (rescanBtn) rescanBtn.disabled = true;
  state.failures = [];
  try {
    const liveRes = await scanMainnet(state.round, state.customRpc ? { rpcUrl: state.customRpc } : {});
    const live = liveRes && liveRes.snapshot ? liveRes.snapshot : liveRes;
    state.data = live;
    state.mode = "live";
    setBanner("", "");
  } catch (e) {
    state.failures.push(String(e && e.message ? e.message : e));
    state.mode = "snapshot";
    setBanner("Cannot reach public Solana mainnet RPC right now. Showing last verified snapshot instead (no false vault alarm).", "warn");
  } finally {
    if (rescanBtn) rescanBtn.disabled = false;
    renderAll();
  }
}

function toggleAuto() {
  const btn = $("auto");
  const cd = $("countdown");
  if (autoTimer) {
    clearInterval(autoTimer);
    autoTimer = null;
    btn.textContent = "Auto-refresh: Off";
    btn.setAttribute("aria-pressed", "false");
    cd.hidden = true;
    return;
  }
  autoSeconds = 60;
  btn.textContent = "Auto-refresh: On";
  btn.setAttribute("aria-pressed", "true");
  cd.hidden = false;
  cd.textContent = countdownLabel(autoSeconds);
  autoTimer = setInterval(() => {
    autoSeconds -= 1;
    if (autoSeconds <= 0) {
      autoSeconds = 60;
      scanLive();
    }
    cd.textContent = countdownLabel(autoSeconds);
  }, 1000);
}

/* ==================== GLOBAL KEYBOARD & BOOTSTRAP ==================== */
function bindEvents() {
  // Sound toggle (OFF by default)
  const soundBtn = $("sound-toggle");
  const toggleSound = () => {
    sound.setEnabled(!sound.enabled);
    soundBtn.setAttribute("aria-pressed", String(sound.enabled));
    $("sound-label").textContent = sound.enabled ? "Sound: On" : "Sound: Off";
    if (sound.enabled) sound.playTick();
  };
  soundBtn.addEventListener("click", toggleSound);

  // Hero CTAs
  $("start-shift-btn").addEventListener("click", () => {
    sound.playTick();
    startNewShift(true);
  });
  $("jump-replay-btn").addEventListener("click", () => {
    sound.playTick();
    $("replay").scrollIntoView({ behavior: "smooth", block: "start" });
  });

  // Guard shift buttons
  $("guard-begin-btn").addEventListener("click", () => {
    sound.playTick();
    startNewShift(false);
  });
  $("new-shift-btn").addEventListener("click", () => {
    sound.playTick();
    startNewShift(false);
  });
  document.querySelectorAll(".verdict-btn").forEach((b) => {
    b.addEventListener("click", () => handleVerdict(b.dataset.verdict));
  });
  $("next-case-btn").addEventListener("click", () => {
    sound.playTick();
    renderCurrentCase();
  });
  $("download-shift-card").addEventListener("click", () => {
    if (!state.shift || !state.data) return;
    const canvas = drawShiftCard({
      shift: state.shift,
      gradeInfo: gradeShift(state.shift),
      vaultText: grouped(state.data.vault.amountText),
      slotText: Number(state.data.slot).toLocaleString("en-US"),
    });
    downloadCanvasPng(canvas, "percolator-night-guard-shift.png", $("shift-card-note"));
  });

  // Existing controls
  $("rescan").addEventListener("click", scanLive);
  $("auto").addEventListener("click", toggleAuto);
  $("copy-json").addEventListener("click", () => copyText(exportJson(), $("action-note"), "JSON copied"));
  $("png").addEventListener("click", () => {
    if (!state.data) return;
    downloadCanvasPng(drawSnapshotCard(), "percolator-watch-snapshot.png", $("action-note"));
  });

  // Custom RPC toggle
  const rpcToggle = $("rpc-toggle");
  const rpcBox = $("rpc-box");
  rpcToggle.addEventListener("click", () => {
    const open = rpcBox.hidden;
    rpcBox.hidden = !open;
    rpcToggle.setAttribute("aria-expanded", String(open));
    if (open) $("rpc-input").focus();
  });
  rpcBox.addEventListener("submit", (e) => {
    e.preventDefault();
    const val = $("rpc-input").value.trim();
    if (!val) return;
    state.customRpc = val;
    scanLive();
  });
  $("rpc-clear").addEventListener("click", () => {
    state.customRpc = null;
    $("rpc-input").value = "";
    scanLive();
  });

  // Audit filters
  document.querySelectorAll(".filter").forEach((b) => {
    b.addEventListener("click", () => applyFilter(b.dataset.filter));
  });

  // Community token copy button (preserved verbatim)
  const copyCaBtn = $("copy-ca");
  if (copyCaBtn) {
    copyCaBtn.addEventListener("click", () => {
      const ca = $("token-ca").textContent.trim();
      copyText(ca, $("copy-ca-note"), "Copied");
    });
  }

  // Global keyboard shortcuts (ignore when typing in an input)
  window.addEventListener("keydown", (e) => {
    const tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : "";
    if (tag === "input" || tag === "textarea" || tag === "select") return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    const k = e.key.toLowerCase();
    if (k === "m") {
      toggleSound();
      return;
    }

    // Active Guard Shift shortcuts
    if (state.shift && !state.shift.finished && !$("guard-active").hidden) {
      if (!state.awaitingNext) {
        if (k === "1" || k === "n") { e.preventDefault(); handleVerdict(VERDICTS.NORMAL); }
        else if (k === "2" || k === "s") { e.preventDefault(); handleVerdict(VERDICTS.SUSPICIOUS); }
        else if (k === "3" || k === "u") { e.preventDefault(); handleVerdict(VERDICTS.UNKNOWN); }
      } else if (e.key === "Enter") {
        e.preventDefault();
        renderCurrentCase();
      }
    }
  });

  // Responsive canvas redraw on resize
  window.addEventListener("resize", () => {
    if (state.scene) state.scene.render();
    if (state.history) drawReplayChart($("replay-canvas"), state.history.events, state.replayIndex);
  });
}

async function boot() {
  updateElapsed();
  setInterval(updateElapsed, 1000);

  state.scene = new VaultScene($("vault-canvas"));
  state.scene.start();

  initAlarmFixtures();
  bindEvents();

  const [round, audit, snapshot, history] = await Promise.all([
    fetch("./data/round.json").then((r) => r.json()),
    fetch("./data/audit.json").then((r) => r.json()),
    fetch("./data/snapshot.json").then((r) => r.json()),
    fetch("./data/history.json").then((r) => r.json()),
  ]);

  state.round = round;
  state.audit = audit;
  state.history = history;

  if (validSnapshot(snapshot)) {
    state.data = snapshot;
    state.mode = "snapshot";
  }

  renderAudit();
  renderAll();
  initReplay();

  // Attempt live mainnet RPC read on load
  scanLive();
}

boot().catch((err) => {
  console.error("Boot failed:", err);
  setBanner("Failed to load local vault data.", "bad");
});
