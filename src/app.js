import { scanMainnet, validSnapshot } from "./chain.js";
import { formatElapsed, vaultStatus, countdownLabel, computeVaultBacking, activeDailyStreak } from "./status.js";
import { evaluateAlarm, ALARM_FIXTURES } from "./alarm.js";
import {
  createShift,
  createDailyShift,
  createOvertimeShift,
  ensureOvertimeCase,
  getUtcDateKey,
  getActiveCase,
  inspectStation,
  remainingInspections,
  submitDecision,
  gradeShift,
  buildMistakeReview,
  createRetrainShift,
  getPercolatorProofNote,
  buildShiftGrid,
  buildShiftShareText,
  fmtMoney,
  fmtSignedMoney,
  VERDICTS,
  STATIONS,
  APPROVED_BADGES,
} from "./guard.js";
import { VaultScene, drawReplayChart, drawShiftCard } from "./vault-scene.js";
import { VaultRoomStage, HeroVault3D } from "./vault-room.js";
import { sound } from "./sound.js";
import { createRevealGuard } from "./reveal-guard.js";
import { initLiveCases } from "./live-cases-ui.js";
import { initLastPot } from "./last-pot-ui.js";
import { initBreakVault } from "./break-vault-ui.js";
import { isUsableFeed } from "./live-feed.js";
import { scanLiveCases, createBrowserRpc, mergeBrowserScan } from "./live-scan.js";
import { createTimerPreference } from "./timer-pref.js";

const $ = (id) => document.getElementById(id);
/* Keep homepage space stable by reserving room for the longest status text. */
const HERO_RESERVED_TEXT = {
  "alarm-pill": ["LIVE · BALANCE UP SINCE SNAPSHOT"],
  "hero-vault-label": ["Last verified snapshot"],
  "vault-status": ["ABOVE $6,504 START"],
  "vault-backing-text": ["Backing check (partial, snapshot): Vault $8,960.05 ≥ $8,660.53 tracked (5 portfolios + 2 market pools; +$299.52 headroom)"],
  "vault-scene-caption": ["Live 3D vault · All 5 vault locks sealed & verified"],
  "vault-scene-slot": ["Verified snapshot"],
};

function setHeroText(id, text) {
  const el = $(id);
  if (!el) return;
  let current = el.querySelector(":scope > .hero-text-current");
  if (!current) {
    el.textContent = "";
    el.classList.add("hero-stable-text");
    current = document.createElement("span");
    current.className = "hero-text-current";
    el.appendChild(current);
    for (const variant of HERO_RESERVED_TEXT[id]) {
      const ghost = document.createElement("span");
      ghost.className = "hero-text-ghost";
      ghost.setAttribute("aria-hidden", "true");
      ghost.dataset.reserve = variant;
      el.appendChild(ghost);
    }
  }
  if (current.textContent !== text) current.textContent = text;
}

for (const id of Object.keys(HERO_RESERVED_TEXT)) {
  const el = $(id);
  if (el) setHeroText(id, el.textContent);
}


const revealGuard = createRevealGuard();

// Verdict input guard: after a transition (Next, Start Hour 1, new shift) the second click/tap of a
// double-click can land on a verdict button that appears in the same spot. Ignore verdict input for
// 400 ms after the new case renders, and require a pointer press that started after it rendered.
const VERDICT_GUARD_MS = 400;
let caseRenderedAt = -Infinity;
let verdictPressStartedAt = -Infinity;
let verdictPressFromPointer = false;
let lastPointerDownAt = -Infinity;

// Event time stamps share the performance.now() clock, so they record when the input happened
// even if a busy main thread delivers the event later.
function pointerEventTime(e) {
  return e && Number.isFinite(e.timeStamp) && e.timeStamp > 0 ? e.timeStamp : performance.now();
}

function markCaseRendered() {
  caseRenderedAt = performance.now();
  verdictPressFromPointer = false;
}

function verdictInputAllowed(repeat = false) {
  if (repeat) return false;
  // Judge a pointer verdict by when the press started, not when the click arrives.
  // Touch clicks can be delivered hundreds of ms after pointerdown, so a second tap
  // that began inside the guard window must still be ignored.
  if (verdictPressFromPointer) {
    if (verdictPressStartedAt < caseRenderedAt) return false;
    if (verdictPressStartedAt - caseRenderedAt < VERDICT_GUARD_MS) return false;
    return true;
  }
  if (performance.now() - caseRenderedAt < VERDICT_GUARD_MS) return false;
  return true;
}



// Practice round only: make the next thing to tap glow, so a first-time player sees where to go.
function setGuidePointer(step) {
  if (typeof document === "undefined" || !document.querySelectorAll) return;
  document.querySelectorAll(".station-tab").forEach((b) => {
    if (b.classList) b.classList.toggle("guide-point", step === "badge" && b.dataset.station === "badge");
  });
  const sus = $("btn-suspicious");
  if (sus && sus.classList) sus.classList.toggle("guide-point", step === "answer");
}

function updateGuideCoach() {
  const sh = state.shift;
  const el = $("tutorial-text");
  if (!sh || !el) return;
  const c = getActiveCase(sh);
  if (!c || !c.isTutorial) { setGuidePointer(null); return; }
  const seenBadge = sh.inspected.has(STATIONS.BADGE);
  setGuidePointer(seenBadge ? "answer" : "badge");
  if (!seenBadge) {
    el.innerHTML = "<strong>Guide 1/3:</strong> Tap the glowing <strong>Badge</strong> button to see which program handled this delivery.";
  } else if (c.badgeReadable && !c.badgeApproved) {
    el.innerHTML = "<strong>Guide 2/3:</strong> The badge is <strong>UNVERIFIED PROGRAM</strong> (not one of the 5 Percolator programs). <strong>Guide 3/3:</strong> Tap <strong>Suspicious</strong>.";
  } else {
    el.innerHTML = "<strong>Guide 2/3:</strong> Read the clues, then choose <strong>Normal</strong>, <strong>Suspicious</strong>, or <strong>Unknown</strong>.";
  }
}

function setTutorialVisible(visible) {
  if (!visible) setGuidePointer(null);
  $("tutorial-banner").hidden = !visible;
  const landscapeSkip = $("skip-tutorial-landscape");
  if (landscapeSkip) landscapeSkip.hidden = !visible;
}

/** If the result panel is too short to show Next, scroll just enough to bring Next into view. */
function keepNextInView(panel, btn) {
  if (!panel || !btn || panel.hidden || typeof panel.getBoundingClientRect !== "function") return;
  if (btn.parentElement === panel) {
    panel.scrollTop = 0;
    return;
  }
  const pr = panel.getBoundingClientRect();
  const br = btn.getBoundingClientRect();
  if (br.bottom > pr.bottom - 2) panel.scrollTop += br.bottom - pr.bottom + 6;
  else if (br.top < pr.top + 2) panel.scrollTop -= pr.top - br.top + 6;
}

function advanceAfterReveal(repeat = false) {
  if (!state.awaitingNext || state.consequenceActive || !revealGuard.allows(repeat)) return;
  state.awaitingNext = false;
  revealGuard.start();
  sound.playTick();
  renderActiveCase();
}

function skipToResult() {
  if (!state.consequenceActive) return;
  if (state.room) state.room.skipConsequence();
  if (state.consequenceActive && state.finishReveal) state.finishReveal();
}
const EXPLORER = "https://explorer.solana.com";
const APPROVED_LIST_TEXT = APPROVED_BADGES.map((b) => b.name).join(", ");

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
  activeStation: STATIONS.RECEIPT,
  awaitingNext: false,
  caseSecondsLeft: 0,
  caseTimer: null,
  replayIndex: 0,
  replayPlaying: false,
  replaySpeed: 1,
  replayTimer: null,
  scene: null,
  room: null,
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
    setHeroText("alarm-pill", al.simulated ? ("TEST: " + al.shortLabel) : al.shortLabel);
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

  document.querySelectorAll(".fixture-btn").forEach((b) => {
    const on = b.dataset.fixture === state.alarmFixtureId;
    b.classList.toggle("active", on);
    b.setAttribute("aria-pressed", String(on));
  });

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
  setHeroText("hero-vault-label", state.mode === "live" ? "Live vault balance" : "Last verified snapshot");

  const vb = $("vault-balance");
  if (vb) vb.textContent = "$" + balGrouped;
  const vl = $("vault-label");
  if (vl) vl.textContent = state.mode === "live" ? "DEX USDC vault, live" : "DEX USDC vault, last verified snapshot";
  const vf = $("vault-frozen");
  if (vf) vf.textContent = d.vault.frozen ? "FROZEN" : "not frozen";

  const bc = $("burn-count");
  if (bc) bc.textContent = burned + " / " + d.programs.length + " burned · " + matched + " / " + d.programs.length + " hashes match";

  const backingWrap = $("vault-backing-check");
  const backingText = $("vault-backing-text");
  if (backingWrap && backingText) {
    const bk = computeVaultBacking(d);
    if (bk) {
      const fmt2 = (micro) => "$" + (Number(micro) / 1e6).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      const srcTag = state.mode === "live" ? "live" : "snapshot";
      backingWrap.hidden = false;
      backingWrap.classList.toggle("is-short", !bk.covered);
      if (bk.covered) {
        setHeroText("vault-backing-text", `Backing check (partial, ${srcTag}): Vault ${fmt2(bk.vaultMicro)} ≥ ${fmt2(bk.trackedMicro)} tracked (${bk.portfolioCount} portfolios + ${bk.marketCount} market pools; +${fmt2(bk.headroomMicro)} headroom)`);
      } else {
        setHeroText("vault-backing-text", `Backing check (partial, ${srcTag}): Vault ${fmt2(bk.vaultMicro)} < ${fmt2(bk.trackedMicro)} tracked (${bk.portfolioCount} portfolios + ${bk.marketCount} market pools)`);
      }
    } else {
      backingWrap.hidden = true;
    }
  }

  const slotStr = Number(d.slot).toLocaleString("en-US");
  const sv = $("slot-value");
  if (sv) sv.textContent = "Slot " + slotStr;
  const vss = $("vault-scene-slot");
  if (vss) setHeroText("vault-scene-slot", state.mode === "live" ? "Live from Solana" : "Verified snapshot");

  const tv = $("time-value");
  if (tv) tv.textContent = d.blockTime ? utc(d.blockTime) : (d.capturedAtUtc || "—");

  const pill = $("vault-status");
  if (pill) {
    setHeroText("vault-status", vs.label);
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
    const allSealed = d.programs.length > 0 && d.programs.every((p) => p.burned && p.hashMatches);
    setHeroText("vault-scene-caption", state.mode === "live"
      ? (allSealed
        ? `Live 3D vault · All ${d.programs.length} vault locks sealed & verified`
        : "Live 3D vault · Program check needs attention")
      : "Saved snapshot · live check paused");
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
    const badge = p.burned ? '<span class="badge badge-proved">BURNED</span>' : '<span class="badge badge-bad">UPGRADEABLE</span>';
    const hashLine = p.hashMatches
      ? '<span class="hash-ok">SHA-256 matches certified commit</span>'
      : '<span class="badge badge-bad">SHA-256 MISMATCH</span>';
    return '<article class="prog" id="program-' + esc(p.id || p.name.toLowerCase()) + '">'
      + '<div class="prog-top"><h3>' + esc(p.name) + "</h3>" + badge + "</div>"
      + '<p class="prog-role">' + esc(p.role) + "</p>"
      + '<div class="kv"><span>Program</span>' + addrLink(p.address, short(p.address, 6, 6)) + "</div>"
      + '<div class="kv"><span>ProgramData</span>' + addrLink(p.programData, short(p.programData, 6, 6)) + "</div>"
      + '<div class="kv"><span>Build check</span>' + hashLine + "</div>"
      + '<div class="kv"><span>Live SHA-256</span><span class="hash">' + esc(short(p.liveSha256, 10, 8)) + "</span></div>"
      + "</article>";
  }).join("");
}

function liveCell(entry, row) {
  if (!row || !row.exists) return '<span class="badge badge-bad">Account missing</span>';
  const ownerName = state.round.programs.find((p) => p.address === row.owner);
  const status = "Exists · owner " + (ownerName ? ownerName.name : short(row.owner)) + " · " + row.dataSize + " bytes";
  if (entry.kind === "portfolio") {
    return '<span class="live-main">$' + esc(grouped(row.capitalText || "0.000000")) + '</span><span class="live-sub">' + esc(status) + "</span>";
  }
  return '<span class="live-main">$' + esc(grouped(row.marketRecordedText || "0.000000")) + '</span><span class="live-sub">' + esc(status) + "</span>";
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
    return '<tr' + (keeper ? ' class="keeper"' : "") + ">"
      + '<td data-label="Role"><div class="role-name">' + esc(roleText) + '</div><div class="role-detail">' + esc(entry.detail || "") + "</div></td>"
      + '<td data-label="Start" class="num">' + (entry.startUsd ? "$" + esc(entry.startUsd) : "—") + "</td>"
      + '<td data-label="Live on chain">' + liveCell(entry, row) + "</td>"
      + '<td data-label="Account" class="addr">' + addrLink(entry.address, short(entry.address, 6, 6)) + "</td>"
      + "</tr>";
  }).join("");
}

function renderAudit() {
  const a = state.audit;
  if (!a) return;
  const renderList = (items, kind) => items.map((item) => {
    const idAttr = item.id ? ' id="' + esc(kind + "-" + item.id) + '"' : "";
    const meta = item.file
      ? '<span class="file">' + esc(item.file) + "</span>"
      : (item.tag ? '<span class="tag">' + esc(item.tag) + "</span>" : "");
    const srcUrl = item.url || item.link;
    return '<li class="card' + (kind === "assumed" ? " assumed" : "") + '"' + idAttr + ">"
      + '<div class="card-head"><h4>' + esc(item.title) + "</h4>" + meta + "</div>"
      + "<p>" + esc(item.text) + "</p>"
      + (srcUrl ? '<p><a href="' + esc(srcUrl) + '" target="_blank" rel="noopener">Read source →</a></p>' : "")
      + "</li>";
  }).join("");
  const pl = $("proved-list");
  const al = $("assumed-list");
  if (pl) pl.innerHTML = renderList(a.proved || [], "proved");
  if (al) al.innerHTML = renderList(a.assumed || [], "assumed");
}

function applyFilter(f) {
  state.filter = f;
  document.querySelectorAll(".pills .pill").forEach((b) => {
    const on = b.dataset.filter === f;
    b.classList.toggle("is-on", on);
    b.setAttribute("aria-pressed", String(on));
  });
  const grid = $("audit-grid");
  if (!grid) return;
  grid.classList.toggle("only-proved", f === "proved");
  grid.classList.toggle("only-assumed", f === "assumed");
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
    + '<td data-label="Slot" class="mono">' + esc(Number(s.slot).toLocaleString("en-US")) + "</td>"
    + '<td data-label="Time (UTC)" class="mono">' + esc(utc(s.blockTime)) + "</td>"
    + '<td data-label="Status">' + (s.err ? '<span class="badge badge-bad">ERR</span>' : '<span class="badge badge-proved">OK</span>') + "</td>"
    + '<td data-label="Signature" class="addr">' + txLink(s.signature, short(s.signature, 10, 8)) + "</td>"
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

/* ==================== ROUND 2: VAULT ROOM NIGHT GUARD GAME ==================== */
function stopCaseTimer() {
  if (state.caseTimer) {
    clearInterval(state.caseTimer);
    state.caseTimer = null;
  }
}

function setFocusMode(on) {
  const consoleEl = $("guard-console");
  if (consoleEl) consoleEl.classList.toggle("is-playing", on);
  document.body.classList.toggle("shift-locked", on);
  if (on && state.room) {
    setTimeout(() => state.room.render(), 40);
  }
}

function formatShortUtcDate(iso) {
  if (!iso || typeof iso !== "string") return "UTC";
  const parts = iso.split("-");
  if (parts.length !== 3) return iso;
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const m = months[Number(parts[1]) - 1];
  const d = Number(parts[2]);
  return m && d ? `${m} ${d}` : iso;
}

function updatePlayModeBanner(sh) {
  const notice = $("play-notice");
  if (!notice || !sh) return;
  const fullEl = notice.querySelector(".notice-full");
  const shortEl = notice.querySelector(".notice-short");
  const rec = loadDeviceRecords();
  if (sh.mode === "daily") {
    const dayLabel = formatShortUtcDate(sh.dailyDate || getUtcDateKey());
    const bestBit = rec.bestRight > 0 ? ` · Best ${rec.bestRight}/12` : "";
    notice.classList.add("is-daily");
    if (fullEl) fullEl.textContent = `Daily Shift · ${dayLabel} UTC${bestBit} · Training (some records altered)`;
    if (shortEl) shortEl.textContent = `Daily Shift · ${dayLabel}${bestBit}`;
  } else if (sh.mode === "retrain") {
    notice.classList.remove("is-daily");
    const lvl = (sh.retrainLevel || 0) + 1;
    if (fullEl) fullEl.textContent = 'Retrain drill · Level ' + lvl + ' · ' + sh.cases.length + ' cases · Training (some records altered)';
    if (shortEl) shortEl.textContent = 'Retrain · Level ' + lvl;
  } else if (sh.mode === "overtime") {
    const otBest = rec.overtimeBest > 0 ? ` · Best ${rec.overtimeBest}` : "";
    notice.classList.remove("is-daily");
    if (fullEl) fullEl.textContent = `Endless Overtime${otBest} · Training (some records altered)`;
    if (shortEl) shortEl.textContent = `Overtime${otBest}`;
  } else {
    notice.classList.remove("is-daily");
    if (fullEl) fullEl.textContent = "Training: some records altered · real ones from Solana";
    if (shortEl) shortEl.textContent = "Training: some records altered";
  }
}

function updatePlayHud() {
  const sh = state.shift;
  if (!sh) return;
  updatePlayModeBanner(sh);

  // During post-call reveal, keep header locked on the judged movement (never jump ahead to next movement!)
  const showingReveal = Boolean(state.awaitingNext && state.lastOutcome);
  const c = showingReveal ? state.lastOutcome.caseObj : getActiveCase(sh);
  const narrow = typeof window !== "undefined" && window.innerWidth <= 520;
  const isGuide = Boolean(c && c.isTutorial);

  if (sh.finished && sh.won && sh.mode === "retrain") {
    $("hud-hour").textContent = narrow ? "Done" : "RETRAIN · Complete";
  } else if (sh.finished && sh.won) {
    $("hud-hour").textContent = narrow ? "Dawn" : "06:00 AM · Sunrise — Shift Complete";
  } else {
    $("hud-hour").textContent = narrow
      ? (isGuide ? "Guide" : (c ? (c.retrain ? "Drill" : "H" + c.hour) : "Done"))
      : (c ? c.hourLabel : "Shift over");
  }

  $("hud-case").hidden = narrow && isGuide;
  const shownNum = showingReveal
    ? (c && c.caseNum ? c.caseNum : sh.index)
    : Math.min(sh.index + 1, sh.cases.length);
  $("hud-case").textContent = isGuide
    ? "Guide"
    : (narrow ? `${shownNum}/${sh.cases.length}` : `${shownNum} / ${sh.cases.length}`);

  $("hud-streak").textContent = "Streak " + sh.streak;

  const fill = $("hud-trust-fill");
  fill.style.width = sh.trust + "%";
  fill.className = "trust-fill" + (sh.trust <= 34 ? " bad" : (sh.trust <= 67 ? " warn" : ""));
  $("hud-trust-val").textContent = sh.trust + "%";

  const timerEl = $("hud-timer");
  if (showingReveal) {
    // Stop and hide timer during reveal so it never sits frozen on a red countdown
    timerEl.hidden = true;
  } else if (!sh.timedMode || !c || c.isTutorial) {
    // On narrow phones the topbar already shows the active Untimed toggle; hide duplicate chip so Clues never clips.
    timerEl.hidden = narrow;
    timerEl.textContent = "Untimed";
    timerEl.className = "hud-chip mono";
  } else {
    timerEl.hidden = false;
    timerEl.textContent = Math.max(0, state.caseSecondsLeft) + "s";
    timerEl.className = "hud-chip mono" + (state.caseSecondsLeft <= 6 ? " bad" : (state.caseSecondsLeft <= 12 ? " warn" : ""));
  }

  const checksEl = $("hud-checks");
  const maxB = c ? c.inspectionBudget : 3;
  const rem = showingReveal ? (state.lastChecksLeft ?? 0) : remainingInspections(sh);
  checksEl.textContent = (typeof window !== "undefined" && window.innerWidth <= 520)
    ? `Clues ${rem}/${maxB}`
    : `Clues left ${rem}/${maxB}`;
  checksEl.title = "Clues left: how many stations you can still inspect on this delivery";

  const scoreEl = $("hud-score");
  if (scoreEl) {
    scoreEl.hidden = isGuide;
    scoreEl.textContent = sh.overtime ? "Score " + (sh.score || 0) : "Score " + (sh.score || 0) + "/" + sh.cases.length;
    scoreEl.title = "Correct verdicts so far in this shift";
  }
  checksEl.className = "hud-chip mono" + (rem === 0 && !showingReveal ? " warn" : "");

  const untimedBtn = $("shift-untimed-btn");
  untimedBtn.textContent = sh.timedMode ? "Timed" : "Untimed";
  untimedBtn.setAttribute("aria-pressed", String(!sh.timedMode));

  const pauseBtn = $("shift-pause-btn");
  pauseBtn.textContent = sh.paused ? "Resume" : "Pause";
  pauseBtn.setAttribute("aria-pressed", String(sh.paused));
}

function renderStationReadout(station, blockedMsg = null) {
  const sh = state.shift;
  if (sh.overtime) ensureOvertimeCase(sh, state.history);
  const c = getActiveCase(sh);
  state.consequenceActive = false;
  const hintEl = $("consequence-hint");
  if (hintEl) hintEl.hidden = true;
  if (!c) return;

  const titleEl = $("clue-readout-title");
  const bodyEl = $("clue-readout-body");
  const overviewBtn = $("room-overview-btn");
  if (overviewBtn) overviewBtn.hidden = !station;

  const focusSet = new Set(c.focusStations || []);
  document.querySelectorAll(".station-tab").forEach((b) => {
    const st = b.dataset.station;
    const isAct = st === station;
    const isChk = sh.inspected.has(st);
    const isCue = (c.isTutorial || (!sh.overtime && sh.mode !== "retrain" && c.caseNum <= 2)) && focusSet.has(st) && !isChk;
    b.classList.toggle("active", isAct);
    b.classList.toggle("checked", isChk);
    b.classList.toggle("cued", isCue);
    b.setAttribute("aria-selected", String(isAct));
  });

  if (blockedMsg) {
    titleEl.textContent = "No looks left for this delivery";
    bodyEl.textContent = blockedMsg;
    return;
  }

  if (!station) {
    const dirWord = c.direction === "in" ? "Deposit IN" : "Withdrawal OUT";
    titleEl.textContent = `${c.headline} · ${dirWord}`;
    const remChecks = remainingInspections(sh);
      if (c.isTutorial) {
        const seenBadge = sh.inspected.has(STATIONS.BADGE);
        bodyEl.textContent = seenBadge
          ? (c.badgeReadable && !c.badgeApproved
            ? "Guide: The badge is UNVERIFIED PROGRAM (not one of the 5 Percolator programs). Tap Suspicious."
            : "Guide: Read the clues, then choose Normal, Suspicious, or Unknown.")
          : "Guide: Tap Badge to see which program handled this delivery. You can open " + remChecks + " clues.";
        return;
      }
      bodyEl.textContent = c.roomCue + ` (You can open ${remChecks} ${remChecks === 1 ? "clue" : "clues"} — tap any glowing object in the 3D room or a station tab.)`;
    return;
  }

  if (station === STATIONS.RECEIPT) {
    const dirWord = c.direction === "in" ? "Money in" : "Money out";
    titleEl.textContent = `Receipt · ${c.movementRole}`;
    bodyEl.textContent = `Before ${c.beforeText} · ${dirWord} ${c.deltaText} · After ${c.afterText}. Check if Before + Change equals After.`;
    return;
  }

  if (station === STATIONS.BADGE) {
    if (!c.badgeReadable) {
      titleEl.textContent = "Badge scanner · Unreadable";
      bodyEl.textContent = "The scanner could not read this badge. Without proof either way, call Unknown.";
      return;
    }
    const listText = c.badgeApproved
      ? "Verified Percolator program (first program in this transaction)."
      : "NOT one of the 5 verified Percolator programs.";
    titleEl.textContent = `Badge · ${c.badgeName}`;
    bodyEl.textContent = `${listText} Role: ${c.badgeRole}. This delivery is a ${c.movementRole.toLowerCase()}.`;
    if (c.isTutorial && !c.badgeApproved) bodyEl.textContent += " Unverified program, so tap Suspicious.";
    return;
  }

  if (station === STATIONS.SCALE) {
    const lockText = c.vaultFrozen ? "FROZEN" : "Open";
    const sealText = c.sealIntact ? "Sealed" : "UNLOCKED";
    titleEl.textContent = "Tank scale & vault lock";
    const compareText = sh.inspected.has(STATIONS.RECEIPT)
      ? `Receipt After says ${c.afterText}.`
      : "Check the Receipt to see if both totals match.";
    bodyEl.textContent = `Tank holds ${c.scaleText}. ${compareText} Door lock: ${lockText}. Code lock: ${sealText}.`;
    return;
  }

  // Chain Log Monitor
  if (!c.monitorAvailable) {
    titleEl.textContent = "Chain Log · Offline";
    bodyEl.textContent = "The previous total and time are missing for this training delivery. Call Unknown.";
    return;
  }
  titleEl.textContent = `Chain Log · ${c.monitorTimeLabel}`;
  const startCompare = sh.inspected.has(STATIONS.RECEIPT)
    ? `Receipt starts at ${c.beforeText}.`
    : "Check the Receipt to see if the starting total connects.";
  bodyEl.textContent = `${c.monitorPrevLabel}. ${startCompare} Timing: ${c.monitorGapLabel}.`;
}

function handleSelectStation(station) {
  const sh = state.shift;
  if (!sh || sh.finished || state.awaitingNext || sh.paused) return;
  const res = inspectStation(sh, station);
  if (!res.ok) {
    sound.playWrong();
    renderStationReadout(state.activeStation, "You already opened all the clues you can for this delivery. Use the clues you opened to make your call.");
    updatePlayHud();
    return;
  }
  state.activeStation = station;
  sound.playTick();
  if (state.room) {
    state.room.setInspected(sh.inspected, station);
  }
  renderStationReadout(station);
  updateGuideCoach();
  updatePlayHud();
}

function handleRoomOverview() {
  const sh = state.shift;
  if (!sh || sh.finished || state.awaitingNext) return;
  state.activeStation = null;
  if (state.room) state.room.focusOverview();
  renderStationReadout(null);
}

function startCaseClock() {
  stopCaseTimer();
  const sh = state.shift;
  const c = getActiveCase(sh);
  if (!sh || !c || !sh.timedMode || c.isTutorial) return;
  state.caseSecondsLeft = c.timeLimitSec;
  updatePlayHud();
  state.caseTimer = setInterval(() => {
    if (!state.shift || state.shift.paused || state.awaitingNext || state.shift.finished) return;
    state.caseSecondsLeft -= 1;
    updatePlayHud();
    if (state.caseSecondsLeft <= 0) {
      stopCaseTimer();
      handleVerdict("timeout", true);
    }
  }, 1000);
}

function renderActiveCase() {
  const sh = state.shift;
  if (!sh) return;
  markCaseRendered();
  $("guard-idle").hidden = true;

  if (sh.finished) {
    stopCaseTimer();
    $("guard-active").hidden = true;
    renderShiftSummary();
    return;
  }

  const c = getActiveCase(sh);
  if (state.revealTimer) { clearTimeout(state.revealTimer); state.revealTimer = null; }
  state.awaitingNext = false;
  state.lastOutcome = null;
  state.activeStation = null;

  $("guard-summary").hidden = true;
  $("guard-active").hidden = false;
  ensureRoom();
  $("case-feedback").hidden = true;
  $("play-controls-dock").hidden = false;
  setTutorialVisible(Boolean(c.isTutorial));
  updateGuideCoach();

  document.querySelectorAll(".verdict-btn").forEach((b) => { b.disabled = false; });

  const isBlackout = Boolean(c.blackout);
  const bBanner = $("blackout-banner");
  if (bBanner) {
    if (state.blackoutBannerTimer) { clearTimeout(state.blackoutBannerTimer); state.blackoutBannerTimer = null; }
    bBanner.textContent = sh.mode === "retrain"
      ? "Retrain drill: Vault lights out — use the station buttons or your flashlight"
      : "Training drill: Vault lights out — aim your flashlight to finish Hour 3";
    if (isBlackout && !state.blackoutAnnounced) {
      state.blackoutAnnounced = true;
      bBanner.hidden = false;
      bBanner.classList.remove("is-fading");
      state.blackoutBannerTimer = setTimeout(() => {
        bBanner.classList.add("is-fading");
        setTimeout(() => { bBanner.hidden = true; }, 450);
      }, 2800);
    } else if (!isBlackout) {
      state.blackoutAnnounced = false;
      bBanner.hidden = true;
      bBanner.classList.remove("is-fading");
    }
  }
  if (state.room) {
    state.room.setPaused(sh.paused);
    state.room.setLightingMode(isBlackout ? "blackout" : "normal");
    state.room.setCase(c, sh.inspected);
  }

  state.caseSecondsLeft = c.timeLimitSec;
  renderStationReadout(null);
  updatePlayHud();

  if (sh.timedMode && !c.isTutorial) startCaseClock();
  else stopCaseTimer();
}

function handleVerdict(verdict, timedOut = false, repeat = false) {
  const sh = state.shift;
  if (!sh || sh.finished || state.awaitingNext) return;
  if (sh.paused && !timedOut) return;
  if (!timedOut && !verdictInputAllowed(repeat)) { verdictPressFromPointer = false; return; }
  verdictPressFromPointer = false;
  stopCaseTimer();

  if (state.awaitingNext || state.consequenceActive) return;
  state.lastChecksLeft = remainingInspections(sh);
  const out = submitDecision(sh, verdict, { timedOut, history: state.history });
  if (!out) return;

  state.lastOutcome = out;
  revealGuard.start();
  state.awaitingNext = true;
  state.consequenceActive = true;
  const foldEl = $("facts-fold");
  if (foldEl) {
    foldEl.open = false;
    const technical = foldEl.querySelector(".tech-footnote");
    if (technical) technical.open = false;
  }
  const c = out.caseObj;
  document.querySelectorAll(".verdict-btn").forEach((b) => { b.disabled = true; });
  // Keep the controls in place, disabled, so the room stays the same size and the area below it is not empty.
  $("play-controls-dock").hidden = false;
  setTutorialVisible(false);
  const overviewBtn = $("room-overview-btn");
  if (overviewBtn) overviewBtn.hidden = true;

  const fb = $("case-feedback");
  fb.className = "case-feedback " + (out.correct ? "correct" : "wrong");
  const takeawayEl = $("feedback-takeaway");
  if (takeawayEl) takeawayEl.textContent = c.takeaway || c.explanation;
  fb.hidden = true;

  const hintEl = $("consequence-hint");
  const reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (hintEl) {
    const touch = window.matchMedia && window.matchMedia("(hover: none) and (pointer: coarse)").matches;
    hintEl.textContent = touch ? "Tap the room to skip" : "Press Enter or tap room to skip";
    hintEl.hidden = reduced;
  }

  const finishConsequenceReveal = () => {
    if (!state.consequenceActive || state.lastOutcome !== out) return;
    state.consequenceActive = false;
    state.finishReveal = null;
    if (state.revealTimer) { clearTimeout(state.revealTimer); state.revealTimer = null; }
    revealGuard.revealed();
    const dockEl = $("play-controls-dock");
    if (dockEl) {
      dockEl.hidden = true;
    }
    if (hintEl) hintEl.hidden = true;
    if (state.awaitingNext) {
      fb.hidden = false;
      fb.scrollTop = 0;
      const fbScroll = fb.querySelector(".feedback-scroll");
      if (fbScroll) fbScroll.scrollTop = 0;
      const nb = $("next-case-btn");
      if (nb) nb.focus({ preventScroll: true });
      keepNextInView(fb, nb);
    }
  };

  state.finishReveal = finishConsequenceReveal;
  if (state.room) {
    state.room.setInspected(new Set([STATIONS.RECEIPT, STATIONS.BADGE, STATIONS.SCALE, STATIONS.MONITOR]), null);
    if (sh.finished && sh.won) state.room.setLightingMode("sunrise");
    const isSunriseWin = Boolean(sh.finished && sh.won);
    state.room.playConsequence({
      verdict: timedOut ? "suspicious" : verdict,
      expectedVerdict: c.expected,
      correct: out.correct,
      direction: c.direction,
      onDone: isSunriseWin && !reduced ? () => {
        // Short sunrise beat so the room warms before showing the verdict & winning card button (always skippable)
        setTimeout(() => { if (state.consequenceActive) finishConsequenceReveal(); }, 550);
      } : finishConsequenceReveal,
    });
  } else {
    finishConsequenceReveal();
  }

  // Fallback timer so reveal ALWAYS fires even if tab/raf is throttled
  if (state.revealTimer) clearTimeout(state.revealTimer);
  state.revealTimer = setTimeout(() => {
    if (state.consequenceActive) {
      if (state.room) state.room.skipConsequence();
      finishConsequenceReveal();
    }
  }, reduced ? 20 : (sh.finished && sh.won ? 2000 : 1650));

  if (out.timedOut) {
    $("feedback-verdict").textContent = `Time ran out — Expected ${out.expected.toUpperCase()} (-34% trust)`;
  } else if (out.correct) {
    $("feedback-verdict").textContent = out.isTutorial
      ? `Practice check confirmed — ${out.expected.toUpperCase()}.`
      : `Right call — ${out.expected.toUpperCase()}`;
  } else {
    $("feedback-verdict").textContent = out.isTutorial
      ? `Practice check noted — expected ${out.expected.toUpperCase()} (no trust lost in guide).`
      : `Wrong call — Expected ${out.expected.toUpperCase()} (you chose ${out.chosen.toUpperCase()}, -34% trust)`;
  }

  const badge = $("feedback-source-badge");
  if (c.isChanged) {
    badge.textContent = "CHANGED FOR TRAINING";
    badge.className = "source-badge drill";
  } else {
    badge.textContent = "REAL · SOLANA MAINNET";
    badge.className = "source-badge real";
  }

  const proofEl = $("feedback-proof");
  if (proofEl && typeof getPercolatorProofNote === "function") {
    const note = getPercolatorProofNote(c);
    if (note) {
      proofEl.hidden = false;
      const linksHtml = note.links
        .map((l) => `<a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.label)}</a>`)
        .join(" · ");
      const displayText = c.isChanged
        ? "General protocol rule: " + note.text.replace(/^Real Percolator (guarantee|promise|note):\s*/i, "")
        : note.text;
      proofEl.innerHTML = esc(displayText) + " " + linksHtml;
    } else {
      proofEl.hidden = true;
      proofEl.innerHTML = "";
    }
  }
  $("feedback-evidence").textContent = c.explanation;
  const factsEl = $("feedback-facts");
  if (factsEl) {
    if (!c.isChanged && Array.isArray(c.solanaFacts) && c.solanaFacts.length > 0) {
      factsEl.hidden = false;
      factsEl.innerHTML = "<strong>Facts from Solana mainnet:</strong><ul>" +
        c.solanaFacts.map((f) => "<li>" + esc(f) + "</li>").join("") +
        "</ul>";
    } else {
      factsEl.hidden = false;
      factsEl.innerHTML = "<strong>Training drill:</strong> " + esc(c.changeSummary || "Changed for practice — no real Solana record.");
    }
  }
  $("feedback-tech").textContent = c.techDetail;

  // NEVER show a real signature or explorer link on a changed case!
  $("feedback-explorer").innerHTML = (!c.isChanged && c.signature)
    ? txLink(c.signature, "View on Solana Explorer →")
    : '<span class="fine">Training drill · no real account</span>';

  const nextBtn = $("next-case-btn");
  if (sh.finished) {
    if (sh.won) {
      nextBtn.textContent = sh.mode === "retrain" ? "View drill results →" : "View winning shift card →";
      const hourChip = $("hud-hour");
      const isNarrow = typeof window !== "undefined" && window.innerWidth <= 520;
      if (hourChip) hourChip.textContent = sh.mode === "retrain" ? (isNarrow ? "Done" : "RETRAIN · Complete") : (isNarrow ? "Dawn" : "06:00 AM · Sunrise — Shift Complete");
      const bBanner = $("blackout-banner");
      if (bBanner) bBanner.hidden = true;
      if (state.room) {
        state.room.focusOverview();
        state.room.setLightingMode("sunrise");
      }
    } else {
      nextBtn.textContent = "View shift report (Trust 0%) →";
    }
  } else if (out.isTutorial) {
    nextBtn.textContent = "Start Hour 1 (12 deliveries) →";
  } else {
    nextBtn.textContent = "Next delivery →";
  }

  updatePlayHud();
  const fbPanel = $("case-feedback");
  if (fbPanel) fbPanel.scrollTop = 0;
  const fbScroll = fbPanel && fbPanel.querySelector(".feedback-scroll");
  if (fbScroll) fbScroll.scrollTop = 0;
  nextBtn.focus({ preventScroll: true });
  if (fbPanel) keepNextInView(fbPanel, nextBtn);

  if (!out.correct) {
    sound.playWrongConsequence();
  } else if (sh.finished && sh.won) {
    sound.playSunrise();
  } else if (verdict === VERDICTS.NORMAL) {
    sound.playVerdictNormal();
  } else if (verdict === VERDICTS.SUSPICIOUS) {
    sound.playVerdictSuspicious();
  } else {
    sound.playVerdictUnknown();
  }
}

function renderShiftSummary() {
  const sh = state.shift;
  if (!sh) return;
  const info = gradeShift(sh);
  recordShiftOutcome(sh);

  $("guard-summary").hidden = false;
  $("guard-summary").scrollTop = 0;
  const badgeEl = $("summary-badge");
  badgeEl.textContent = info.badge;
  badgeEl.className = "grade-circle mono" + (sh.won ? "" : " loss");

  $("summary-eyebrow").textContent = sh.mode === "retrain"
    ? (sh.won ? "Retrain Drill Complete" : "Trust Hit 0% · Drill Failed")
    : sh.overtime
    ? `Overtime Ended · ${sh.score} Cases Cleared`
    : (sh.won ? "Sunrise Reached · Shift Won" : "Trust Hit 0% · Shift Lost");
  $("summary-grade").textContent = info.rank;
  $("summary-note").textContent = info.note;

  $("summary-score").textContent = sh.overtime ? `${sh.score} cleared` : `${sh.score} / ${sh.cases.length}`;
  const modeTag = $("summary-mode-tag");
  if (modeTag) {
    modeTag.textContent = sh.mode === "retrain"
      ? 'RETRAIN DRILL · LEVEL ' + ((sh.retrainLevel || 0) + 1)
      : sh.mode === "daily"
      ? `DAILY SHIFT · ${sh.dailyDate} UTC`
      : sh.overtime
        ? `ENDLESS OVERTIME · ${sh.score} CLEARED`
        : "STANDARD 3-HOUR SHIFT";
  }
  $("summary-streak").textContent = String(sh.bestStreak);
  $("summary-trust").textContent = sh.trust + "%";
  $("summary-missed").textContent = sh.missedClues.length > 0 ? sh.missedClues[0] : "None — spotless watch";
  const gridEl = $("summary-grid");
  if (gridEl) gridEl.textContent = buildShiftGrid(sh);
  const shareXBtn = $("share-x-btn");
  if (shareXBtn) {
    shareXBtn.href = "https://x.com/intent/post?text=" + encodeURIComponent(buildShiftShareText(sh, info));
  }

  // Render inline preview of the Shareable Result Card PNG
  if (state.room && sh.won) state.room.setLightingMode("sunrise");
  if (state.data) {
    const cardCanvas = drawShiftCard({
      shift: sh,
      gradeInfo: info,
      vaultText: Number(state.data.vault.amountText).toFixed(2),
    });
    const imgEl = $("summary-card-img");
    if (imgEl) imgEl.src = cardCanvas.toDataURL("image/png");
  }

  state.lastFinishedShift = sh;
  renderMistakeReview(sh);

  $("summary-log").innerHTML = sh.results.map((r) => {
    const c = r.caseObj;
    const tag = c.isChanged
      ? '<span class="source-badge drill">CHANGED</span>'
      : '<span class="source-badge real">REAL</span>';
    const mark = r.correct
      ? '<span style="color:var(--green)">✓ Right</span>'
      : '<span style="color:var(--red)">✗ ' + esc(r.timedOut ? "Timed out" : "Expected " + r.expected) + "</span>";
    const link = (!c.isChanged && c.signature) ? " · " + txLink(c.signature, "Explorer") : "";
    return '<div class="summary-row"><span>' + tag + " H" + c.hour + " · " + esc(c.headline) + link + "</span><span>" + mark + "</span></div>";
  }).join("");
}

function nextRetrainLevel(sh) {
  if (!sh || sh.mode !== "retrain") return 0;
  return Math.min(3, (sh.retrainLevel || 0) + (sh.won ? 1 : 0));
}

const RETRAIN_KIND_LABELS = {
  "receipt-math": "Receipt math",
  "scale-mismatch": "Vault balance mismatch",
  "role-mismatch": "Wrong role",
  "unlisted-badge": "Unlisted badge",
  "vault-frozen": "Frozen vault",
  "seal-broken": "Open code lock",
  "order-break": "Broken chain order",
  "log-gap": "Offline Chain Log",
  "badge-unreadable": "Unreadable badge",
  real: "Unchanged real movement",
};

function renderMistakeReview(sh) {
  const box = $("mistake-review");
  if (!box) return;
  const items = buildMistakeReview(sh);
  const titleEl = $("mistake-review-title");
  const subEl = $("mistake-review-sub");
  const listEl = $("mistake-review-list");
  const btn = $("retrain-btn");
  if (items.length === 0) {
    if (sh.mode === "retrain") {
      box.hidden = false;
      titleEl.textContent = "Drill cleared, no mistakes";
      subEl.textContent = "You read every case correctly this time, including the unchanged real movements. Try a full shift or the Daily Shift next.";
      listEl.innerHTML = "";
      if (btn) btn.hidden = true;
    } else {
      box.hidden = true;
    }
    return;
  }
  box.hidden = false;
  const kinds = [...new Set(items.map((m) => (m.isChanged ? m.changeKind : "real")))];
  const faults = kinds.filter((k) => k !== "real");
  titleEl.textContent = items.length === 1 ? "1 call to review" : items.length + " calls to review";
  const nextLevel = nextRetrainLevel(sh);
  const clock = Math.max(18, 30 - nextLevel * 3);
  subEl.textContent = (faults.length
    ? (faults.length > 5 ? "Retrain picks five of the trap types below" : "Retrain deals new cases of the traps below") + " and mixes in unchanged real movements. "
    : "Retrain mixes unchanged real movements with two changed ones. ")
    + "You get 2 clues per case and no hints, "
    + (sh.timedMode === false ? "with no time limit" : "and " + clock + " seconds per case")
    + (nextLevel >= 2 ? ". The vault lights will be out. " : ". ")
    + "This practice does not affect your saved records."
    + (items.some((m) => m.missed.length) ? " Yellow underlined stations are ones you did not open." : "");
  if (btn) {
    btn.hidden = false;
    btn.textContent = sh.mode === "retrain"
      ? (sh.won ? "Retrain again · Level " : "Try again · Level ") + (nextLevel + 1) + " →"
      : "Retrain these traps →";
  }
  listEl.innerHTML = items.map((m) => {
    const cap = (v) => String(v || "").charAt(0).toUpperCase() + String(v || "").slice(1);
    const you = m.timedOut ? "Ran out of time" : "You said " + cap(m.chosen);
    const checked = m.checked.length ? m.checked.join(" + ") : "nothing";
    const decisive = m.decisive.map((d) => m.missed.includes(d)
      ? '<b class="mr-missed" title="You did not open this station">' + esc(d) + "</b>"
      : "<b>" + esc(d) + "</b>").join(" + ");
    const tag = m.isChanged
      ? '<span class="source-badge drill">CHANGED</span>'
      : '<span class="source-badge real">REAL</span>';
    const proof = m.proof && Array.isArray(m.proof.links) && m.proof.links.length
      ? '<p class="mr-proof">Lean: ' + m.proof.links.map((l) => '<a href="' + esc(l.url) + '" target="_blank" rel="noopener">' + esc(l.label) + "</a>").join(" · ") + "</p>"
      : "";
    const tx = m.signature ? '<p class="mr-proof">' + txLink(m.signature, "View the real transaction") + "</p>" : "";
    return '<li class="mr-card">'
      + '<div class="mr-card-top">' + tag + '<span class="mr-kind">' + esc(m.isChanged ? (RETRAIN_KIND_LABELS[m.changeKind] || "") : "") + '</span>' + '<span class="mr-case mono">' + (sh.mode === "retrain" ? "Drill case " + esc(m.caseNum) : "Hour " + esc(m.hour) + " · Delivery " + esc(m.caseNum)) + "</span></div>"
      + '<p class="mr-headline">' + esc(m.headline) + "</p>"
      + '<p class="mr-calls"><span class="mr-you">' + esc(you) + '</span><span class="mr-right">Right call: ' + esc(cap(m.expected)) + "</span></p>"
      + '<p class="mr-line">You opened: ' + esc(checked) + "</p>"
      + '<p class="mr-line">Deciding stations: ' + decisive + "</p>"
      + (m.isChanged && m.clue ? '<p class="mr-line">Giveaway: ' + esc(m.clue) + "</p>" : "")
      + '<p class="mr-lesson">' + esc(m.lesson) + "</p>"
      + proof + tx
      + "</li>";
  }).join("");
}

function setPaused(paused) {
  const sh = state.shift;
  if (!sh || sh.finished) return;
  sh.paused = Boolean(paused);
  if (state.room) state.room.setPaused(sh.paused);
  document.querySelectorAll(".verdict-btn").forEach((b) => { b.disabled = sh.paused || state.awaitingNext; });
  updatePlayHud();
}


const timerPref = createTimerPreference(() => window.localStorage);
function syncUntimedCheckbox() {
  const box = $("untimed-checkbox");
  if (box) box.checked = timerPref.isUntimed();
}
if ($("untimed-checkbox")) {
  $("untimed-checkbox").addEventListener("change", (e) => {
    timerPref.setUntimed(e.target.checked);
  });
}
syncUntimedCheckbox();

const STORAGE_KEY = "percolator_watch_guard_v1";
let memoryRecords = null;
let storageBroken = false;

function storageAvailable() {
  try {
    const probe = STORAGE_KEY + "_probe";
    window.localStorage.setItem(probe, "1");
    window.localStorage.removeItem(probe);
    return true;
  } catch {
    return false;
  }
}

function loadDeviceRecords() {
  if (memoryRecords) return { ...memoryRecords };
  if (!storageAvailable()) storageBroken = true;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { overtimeUnlocked: false, overtimeBest: 0, dailyStreak: 0, lastDailyWinDate: null, bestRight: 0 };
    const parsed = JSON.parse(raw);
    return {
      overtimeUnlocked: Boolean(parsed.overtimeUnlocked),
      overtimeBest: Math.max(0, Number(parsed.overtimeBest) || 0),
      dailyStreak: Math.max(0, Number(parsed.dailyStreak) || 0),
      lastDailyWinDate: parsed.lastDailyWinDate || null,
      bestRight: Math.max(0, Math.min(12, Number(parsed.bestRight) || 0)),
    };
  } catch {
    return { overtimeUnlocked: false, overtimeBest: 0, dailyStreak: 0, lastDailyWinDate: null, bestRight: 0 };
  }
}

function saveDeviceRecords(rec) {
  memoryRecords = { ...rec };
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(rec));
    storageBroken = false;
  } catch {
    storageBroken = true;
  }
}

function recordShiftOutcome(sh) {
  if (sh.mode === "retrain") {
    // Retrain drills are practice: they never change best score, streaks or unlocks.
    syncDeviceRecordsUI();
    return loadDeviceRecords();
  }
  const rec = loadDeviceRecords();
  if (!sh.overtime) {
    rec.bestRight = Math.max(rec.bestRight || 0, Math.min(12, Number(sh.score) || 0));
  }
  if (sh.overtime) {
    if (sh.score > rec.overtimeBest) rec.overtimeBest = sh.score;
  } else if (sh.won) {
    rec.overtimeUnlocked = true;
    if (sh.mode === "daily" && sh.dailyDate) {
      if (rec.lastDailyWinDate !== sh.dailyDate) {
        const prev = rec.lastDailyWinDate ? new Date(rec.lastDailyWinDate + "T00:00:00Z") : null;
        const curr = new Date(sh.dailyDate + "T00:00:00Z");
        const diffDays = prev ? Math.round((curr - prev) / 86400000) : 0;
        rec.dailyStreak = diffDays === 1 ? rec.dailyStreak + 1 : 1;
        rec.lastDailyWinDate = sh.dailyDate;
      }
    }
  }
  saveDeviceRecords(rec);
  syncDeviceRecordsUI();
  return rec;
}

function syncDeviceRecordsUI() {
  const rec = loadDeviceRecords();
  const todayUtc = getUtcDateKey();
  const streak = activeDailyStreak(rec.dailyStreak, rec.lastDailyWinDate, todayUtc);
  const dateEl = $("daily-date-label");
  if (dateEl) dateEl.textContent = todayUtc;
  const noteEl = document.querySelector(".record-note");
  if (noteEl) noteEl.textContent = storageBroken ? "Not saved in this browser" : "Saved on this device only";
  const recBar = $("device-records");
  if (recBar) recBar.setAttribute("aria-label", storageBroken ? "Records not saved in this browser" : "Records saved on this device");
  const streakEl = $("rec-daily-streak");
  if (streakEl) streakEl.textContent = String(streak);
  const otEl = $("rec-overtime-best");
  if (otEl) otEl.textContent = rec.overtimeBest > 0 ? `${rec.overtimeBest} cases` : "—";

  const otBtn = $("start-overtime-btn");
  if (otBtn) {
    otBtn.disabled = !rec.overtimeUnlocked;
    otBtn.textContent = rec.overtimeUnlocked
      ? `Overtime (Best: ${rec.overtimeBest})`
      : "Overtime (win to unlock)";
  }
  const sumOtBtn = $("summary-overtime-btn");
  if (sumOtBtn) {
    sumOtBtn.hidden = !rec.overtimeUnlocked;
  }
  const heroRec = $("hero-records");
  if (heroRec) {
    const bits = [];
    if (rec.bestRight > 0) bits.push("Your best: " + rec.bestRight + "/12 right.");
    if (streak > 0) bits.push("Daily streak: " + streak + (streak === 1 ? " day." : " days."));
    heroRec.textContent = bits.join(" ");
  }
  const sumRec = $("summary-device-records");
  if (sumRec) {
    sumRec.textContent = `${storageBroken ? "Records can't be saved in this browser (kept for this visit only)" : "Saved on this device"} · Best: ${rec.bestRight || 0}/12 right · Daily streak: ${streak} · Overtime best: ${rec.overtimeBest > 0 ? rec.overtimeBest + " cases" : "—"}`;
  }
}

let howtoPending = null;
let howtoOpenedAt = 0;
let howtoSeen = false;
let howtoClosedAt = -10000;

function requestShift(options = {}) {
  if (!state.history) return;
  if (options.mode === "retrain") {
    startNewShift(options);
    return;
  }
  if (howtoSeen && options.includeTutorial === false) {
    startNewShift(options);
    return;
  }
  const dialog = $("howto-dialog");
  if (!dialog) {
    startNewShift(options);
    return;
  }
  howtoPending = options;
  howtoOpenedAt = performance.now();
  const goalEl = $("howto-goal");
  if (goalEl) {
    goalEl.innerHTML = options.mode === "overtime"
      ? "Goal: handle as many deliveries as you can before Trust hits 0%.<br>Each wrong call or timeout costs 34% Trust."
      : "Goal: finish 12 deliveries to reach sunrise.<br>Each wrong call or timeout costs 34% Trust (up to 2 mistakes allowed; the third ends the shift).";
  }
  dialog.querySelector(".howto-note").textContent = options.includeTutorial === false
    ? "Timed mode gives a short countdown per delivery — toggle Untimed anytime."
    : "We'll guide you through an untimed practice round first.";
  if (!dialog.open) dialog.showModal();
  $("howto-start").focus({ preventScroll: true });
}

window.addEventListener("keydown", (e) => {
  const dialog = document.getElementById("howto-dialog");
  if (dialog && dialog.open) {
    e.stopImmediatePropagation();
    if (e.repeat && (e.key === "Enter" || e.key === " ")) e.preventDefault();
    return;
  }
  if ((e.key === "Enter" || e.key === " ") && (e.repeat || performance.now() - howtoClosedAt < 500)) {
    if (howtoClosedAt > 0) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }
}, true);

function startNewShift({ includeTutorial = true, mode = "standard" } = {}) {
  if (!state.history) return;
  stopCaseTimer();
  state.consequenceActive = false;
  state.awaitingNext = false;
  const untimedChecked = timerPref.isUntimed();
  syncUntimedCheckbox();
  if (mode === "retrain") {
    const base = state.lastFinishedShift;
    const level = nextRetrainLevel(base);
    const drill = base ? createRetrainShift(state.history, base, (Date.now() ^ Math.floor(Math.random() * 1e9)) >>> 0, {
      level,
      timedMode: !untimedChecked,
    }) : null;
    if (!drill) return;
    state.shift = drill;
  } else if (mode === "daily") {
    state.shift = createDailyShift(state.history, getUtcDateKey(), { timedMode: !untimedChecked });
  } else if (mode === "overtime") {
    state.shift = createOvertimeShift(state.history, Date.now() ^ Math.floor(Math.random() * 1e9), {
      timedMode: !untimedChecked,
    });
  } else {
    state.shift = createShift(state.history, Date.now() ^ Math.floor(Math.random() * 1e9), {
      timedMode: !untimedChecked,
      includeTutorial,
    });
  }
  setFocusMode(true);
  renderActiveCase();
  armBackGuard();
}

function shiftInProgress() {
  return Boolean(state.shift && !state.shift.finished);
}

let backGuardArmed = false;
function armBackGuard() {
  if (backGuardArmed || !shiftInProgress()) return;
  try {
    history.pushState({ pwShiftGuard: true }, "", location.href);
    backGuardArmed = true;
  } catch {
    backGuardArmed = false;
  }
}

function exitShift() {
  stopCaseTimer();
  setFocusMode(false);
  $("guard-active").hidden = true;
  $("guard-summary").hidden = true;
  $("guard-idle").hidden = false;
  state.shift = null;
  backGuardArmed = false;
}

window.addEventListener("popstate", () => {
  if (!backGuardArmed) return;
  backGuardArmed = false;
  if (!shiftInProgress()) return;
  const leave = window.confirm("Leave this shift? Your progress in this shift will be lost.");
  if (leave) exitShift();
  else armBackGuard();
});

window.addEventListener("beforeunload", (e) => {
  if (!shiftInProgress()) return;
  e.preventDefault();
  e.returnValue = "";
});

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
  $("rp-phase").textContent = ev.phase === "setup" ? "Pre-round setup deposit" : "Round 17 movement";

  const deltaEl = $("rp-delta");
  deltaEl.textContent = fmtSignedMoney(ev.deltaUsd);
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

  const fillBar = $("replay-fill-bar");
  const fillVal = $("replay-fill-val");
  const deltaPill = $("replay-delta-pill");
  const pct = Math.max(2, Math.min(100, (Number(ev.balanceAfterUsd) / 10000) * 100));
  if (fillBar) fillBar.style.setProperty("--fill", pct.toFixed(1) + "%");
  if (fillVal) fillVal.textContent = fmtMoney(ev.balanceAfterUsd);
  if (deltaPill) {
    deltaPill.textContent = fmtSignedMoney(ev.deltaUsd);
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
  if (state.replayIndex >= state.history.events.length - 1) renderReplayAt(0, true);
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
    const capDate = state.history.capturedAtUtc ? state.history.capturedAtUtc.replace("T", " ").replace(":00Z", " UTC").replace("Z", " UTC") : "captured snapshot";
    sub.textContent = `${events.length} verified balance-changing mainnet transactions (${state.history.summary.setupCount} setup + ${state.history.summary.roundCount} Round 17), reconciled from $0.00 to the $${grouped(state.history.liveBalanceUsd)} snapshot (${capDate}) with ${state.history.summary.gaps.length} gaps.`;
  }
  const heroRec = $("hero-reconciled");
  if (heroRec) heroRec.textContent = `${events.length} real moves tracked`;

  const slider = $("replay-slider");
  slider.addEventListener("input", () => { stopReplay(); renderReplayAt(Number(slider.value), true); });
  $("replay-play").addEventListener("click", () => { if (state.replayPlaying) stopReplay(); else startReplay(); sound.playTick(); });
  $("replay-prev").addEventListener("click", () => { stopReplay(); renderReplayAt(state.replayIndex - 1, true); sound.playTick(); });
  $("replay-next").addEventListener("click", () => { stopReplay(); renderReplayAt(state.replayIndex + 1, true); sound.playTick(); });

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

  const findMilestone = (name) => {
    if (name === "setup") return Math.max(0, state.history.summary.setupCount - 1);
    if (name === "round-start") return Math.max(0, events.findIndex((e) => e.phase === "round"));
    if (name === "dec26-topup") return Math.max(0, events.findIndex((e) => e.utc.startsWith("2026-12-26T09:51:")));
    if (name === "reward") return Math.max(0, events.findIndex((e) => e.kind === "reward-auction"));
    return events.length - 1;
  };
  document.querySelectorAll(".milestone-btn").forEach((b) => {
    b.addEventListener("click", () => { stopReplay(); renderReplayAt(findMilestone(b.dataset.milestone), true); sound.playTick(); });
  });

  const canvas = $("replay-canvas");
  let dragging = false;
  const scrubFromClientX = (clientX) => {
    const rect = canvas.getBoundingClientRect();
    const padL = 54;
    const padR = 16;
    const rel = Math.max(0, Math.min(1, (clientX - rect.left - padL) / Math.max(1, rect.width - padL - padR)));
    stopReplay();
    renderReplayAt(Math.round(rel * (events.length - 1)), true);
  };
  canvas.addEventListener("pointerdown", (e) => { dragging = true; canvas.setPointerCapture(e.pointerId); scrubFromClientX(e.clientX); });
  canvas.addEventListener("pointermove", (e) => { if (dragging) scrubFromClientX(e.clientX); });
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

/* ==================== SNAPSHOT EXPORT & CARDS ==================== */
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
  let copied = false;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      copied = true;
    }
  } catch {
    copied = false;
  }
  if (!copied) {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.top = "0";
      ta.style.left = "-9999px";
      document.body.appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, text.length);
      copied = document.execCommand("copy") === true;
      ta.remove();
    } catch {
      copied = false;
    }
  }
  const manual = noteEl && noteEl.id === "shift-card-note" ? $("shift-share-manual") : null;
  if (copied) {
    if (manual) manual.hidden = true;
    if (noteEl) {
      noteEl.textContent = label;
      setTimeout(() => { if (noteEl.textContent === label) noteEl.textContent = ""; }, 2600);
    }
    return;
  }
  if (manual) {
    manual.hidden = false;
    manual.value = text;
    manual.focus({ preventScroll: true });
    manual.select();
    manual.setSelectionRange(0, text.length);
  }
  if (noteEl) {
    noteEl.textContent = manual
      ? "Copy is blocked here. The text is selected below: copy it yourself."
      : "Copy is blocked here. Please copy the text by hand.";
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
    const live = await scanMainnet(state.round, state.customRpc ? { rpc: state.customRpc } : {});
    state.data = live;
    state.mode = "live";
    if (state.liveCasesUi && live?.vault?.amount != null) {
      state.liveCasesUi.setLiveRpcBalance(live.vault.amount);
    }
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
  document.addEventListener("pointerdown", (e) => { lastPointerDownAt = pointerEventTime(e); }, true);
  const soundBtn = $("sound-toggle");
  const toggleSound = () => {
    sound.setEnabled(!sound.enabled);
    soundBtn.setAttribute("aria-pressed", String(sound.enabled));
    $("sound-label").textContent = sound.enabled ? "Sound: On" : "Sound: Off";
    if (sound.enabled) sound.playTick();
  };
  soundBtn.addEventListener("click", toggleSound);

  // Hero CTAs
  $("howto-start").addEventListener("click", () => {
    if (!howtoPending || performance.now() - howtoOpenedAt < 350) return;
    const options = howtoPending;
    howtoPending = null;
    howtoSeen = true;
    howtoClosedAt = performance.now();
    $("howto-dialog").close();
    sound.playTick();
    startNewShift(options);
  });
  $("howto-dialog").addEventListener("cancel", (e) => {
    e.preventDefault();
    howtoPending = null;
    $("howto-dialog").close();
  });

  const heroDailyBtn = $("hero-daily-btn");
  if (heroDailyBtn) heroDailyBtn.addEventListener("click", () => { sound.playTick(); requestShift({ includeTutorial: false, mode: "daily" }); });
  $("start-shift-btn").addEventListener("click", () => { sound.playTick(); requestShift({ includeTutorial: true }); });
  function openFoldForTarget(targetEl) {
    if (!targetEl) return;
    const ancestorFold = targetEl.closest ? targetEl.closest("details.tech-fold") : null;
    if (ancestorFold) ancestorFold.open = true;
    const childFold = targetEl.querySelector ? targetEl.querySelector("details.tech-fold") : null;
    if (childFold) childFold.open = true;
    if (targetEl.id === "replay" || (ancestorFold && ancestorFold.id === "fold-replay")) {
      requestAnimationFrame(() => {
        if (state.history) drawReplayChart($("replay-canvas"), state.history.events, state.replayIndex);
      });
    }
  }

  function jumpToTarget(id, flash = false) {
    if (!id) return;
    const el = document.getElementById(id);
    if (!el) return;
    if (id.startsWith("proved-") || id.startsWith("assumed-")) {
      applyFilter("all");
    }
    openFoldForTarget(el);
    requestAnimationFrame(() => {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
      if (flash) {
        el.classList.remove("flash");
        void el.offsetWidth;
        el.classList.add("flash");
      }
    });
  }

  // Short landscape: details scroll in their own area, and Next stays below that area.
  const feedbackPanel = $("case-feedback");
  const nextCaseBtn = $("next-case-btn");
  if (feedbackPanel && nextCaseBtn && !feedbackPanel.querySelector(".feedback-scroll")) {
    const scroll = document.createElement("div");
    scroll.className = "feedback-scroll";
    const moving = [...feedbackPanel.children].filter((el) => !el.classList.contains("feedback-head") && el !== nextCaseBtn);
    feedbackPanel.insertBefore(scroll, moving[0] || nextCaseBtn);
    for (const el of moving) scroll.appendChild(el);
    const endSpacer = document.createElement("div");
    endSpacer.className = "feedback-end-spacer";
    endSpacer.setAttribute("aria-hidden", "true");
    scroll.appendChild(endSpacer);
    const shortLandscape = window.matchMedia && window.matchMedia("(max-height: 440px) and (min-width: 560px), (min-width: 560px) and (max-width: 1200px) and (max-height: 600px) and (orientation: landscape)");
    const placeNext = () => {
      const focused = document.activeElement === nextCaseBtn;
      // Keep Next outside the evidence scroller at every screen size.
      feedbackPanel.appendChild(nextCaseBtn);
      if (focused) nextCaseBtn.focus({ preventScroll: true });
    };
    placeNext();
    const syncScrollFade = () => {
      if (feedbackPanel.hidden) return;
      const more = scroll.scrollHeight - scroll.clientHeight > 2;
      scroll.classList.toggle("is-scrollable", more);
      scroll.classList.toggle("at-end", !more || scroll.scrollTop + scroll.clientHeight >= scroll.scrollHeight - 4);
    };
    scroll.addEventListener("scroll", syncScrollFade, { passive: true });
    if (typeof ResizeObserver === "function") {
      const ro = new ResizeObserver(syncScrollFade);
      ro.observe(scroll);
      for (const el of scroll.children) ro.observe(el);
    }
    feedbackPanel.addEventListener("toggle", () => requestAnimationFrame(syncScrollFade), true);
    window.addEventListener("resize", () => requestAnimationFrame(syncScrollFade));
    if (typeof MutationObserver === "function") {
      const changes = new MutationObserver(() => requestAnimationFrame(syncScrollFade));
      changes.observe(feedbackPanel, { attributes: true, attributeFilter: ["hidden"] });
    }
    if (shortLandscape) {
      const onLayoutChange = () => {
        placeNext();
        if (!feedbackPanel.hidden) {
          feedbackPanel.scrollTop = 0;
          scroll.scrollTop = 0;
          keepNextInView(feedbackPanel, nextCaseBtn);
        }
      };
      if (shortLandscape.addEventListener) shortLandscape.addEventListener("change", onLayoutChange);
      else if (shortLandscape.addListener) shortLandscape.addListener(onLayoutChange);
    }
  }

  function resetFeedbackScroll() {
    const panel = $("case-feedback");
    if (!panel) return;
    panel.scrollTop = 0;
    const scroll = panel.querySelector(".feedback-scroll");
    if (scroll) scroll.scrollTop = 0;
  }

  const factsFold = $("facts-fold");
  if (factsFold) {
    factsFold.addEventListener("toggle", () => {
      const panel = $("case-feedback");
      if (!panel || panel.hidden) return;
      const landscapeShort = window.matchMedia && window.matchMedia("(orientation: landscape) and (max-height: 600px) and (min-width: 560px)").matches;
      if (!landscapeShort) {
        panel.scrollTop = 0;
        const scroll = panel.querySelector(".feedback-scroll");
        if (scroll) scroll.scrollTop = 0;
        keepNextInView(panel, nextCaseBtn);
        return;
      }
      resetFeedbackScroll();
      requestAnimationFrame(resetFeedbackScroll);
    });
    const technical = factsFold.querySelector(".tech-footnote");
    if (technical) {
      technical.addEventListener("toggle", () => {
        const panel = $("case-feedback");
        if (!panel || panel.hidden) return;
        panel.scrollTop = 0;
        if (!technical.open) return;
        requestAnimationFrame(() => {
          if (panel.hidden || !factsFold.open || !technical.open) return;
          const scroll = panel.querySelector(".feedback-scroll");
          if (!scroll) return;
          const sr = scroll.getBoundingClientRect();
          const tr = technical.getBoundingClientRect();
          if (tr.bottom > sr.bottom) {
            scroll.scrollTop += Math.min(tr.bottom - sr.bottom, Math.max(0, tr.top - sr.top));
          }
        });
      });
    }
  }

  // Redraw replay canvas whenever its fold is opened manually
  const replayFold = $("fold-replay");
  if (replayFold) {
    replayFold.addEventListener("toggle", () => {
      if (replayFold.open && state.history) {
        requestAnimationFrame(() => drawReplayChart($("replay-canvas"), state.history.events, state.replayIndex));
      }
    });
  }

  // Wire top nav and any hash anchor links to auto-open folded technical sections
  document.querySelectorAll('a[href^="#"]').forEach((a) => {
    const href = a.getAttribute("href");
    if (!href || href.length < 2) return;
    const targetId = a.dataset.target || href.slice(1);
    const isMapLink = !!a.closest(".map");
    a.addEventListener("click", (e) => {
      const targetEl = document.getElementById(targetId);
      if (!targetEl) return;
      e.preventDefault();
      jumpToTarget(targetId, isMapLink);
      settleClickedTarget(targetEl);
    });
  });

  // Sections above the target (Proofs, Spec Changes, Reward Lab, Below the Floor, Last Pot)
  // load their data after the first jump and grow, which pushes the target down.
  // Keep the linked section in place while the layout settles, unless the visitor scrolls,
  // taps or presses a key, or the link points at an item inside a section.
  let settleTimer = null;
  function keepHashTargetPlaced(id) {
    if (settleTimer) { clearInterval(settleTimer); settleTimer = null; }
    const el = document.getElementById(id);
    if (!el || !el.classList.contains("section")) return;
    const startHash = location.hash;
    let stopped = false;
    const stop = () => { stopped = true; };
    const events = ["wheel", "touchstart", "keydown", "pointerdown"];
    for (const ev of events) window.addEventListener(ev, stop, { passive: true });
    const started = Date.now();
    const finish = () => {
      clearInterval(settleTimer);
      settleTimer = null;
      for (const ev of events) window.removeEventListener(ev, stop);
    };
    settleTimer = setInterval(() => {
      if (stopped || location.hash !== startHash || Date.now() - started > 8000) { finish(); return; }
      const margin = parseFloat(getComputedStyle(el).scrollMarginTop) || 0;
      const top = el.getBoundingClientRect().top;
      if (Math.abs(top - margin) > 4) el.scrollIntoView({ behavior: "instant", block: "start" });
    }, 200);
  }

  // A smooth scroll can stop early when sections above the target load along the way.
  // Once the scroll has stopped, finish the jump unless the visitor took over.
  let clickWatchStop = null;
  function settleClickedTarget(el) {
    if (clickWatchStop) clickWatchStop();
    const events = ["wheel", "touchstart", "keydown", "pointerdown"];
    let lastY = window.scrollY;
    let still = 0;
    const started = Date.now();
    const cleanup = () => {
      clearInterval(timer);
      for (const ev of events) window.removeEventListener(ev, cleanup);
      if (clickWatchStop === cleanup) clickWatchStop = null;
    };
    const timer = setInterval(() => {
      const elapsed = Date.now() - started;
      if (elapsed > 3000) { cleanup(); return; }
      const y = window.scrollY;
      still = Math.abs(y - lastY) < 1 ? still + 1 : 0;
      lastY = y;
      if (elapsed < 400 || still < 2) return;
      const margin = parseFloat(getComputedStyle(el).scrollMarginTop) || 0;
      if (Math.abs(el.getBoundingClientRect().top - margin) > 4) {
        el.scrollIntoView({ behavior: "instant", block: "start" });
      }
      cleanup();
    }, 100);
    clickWatchStop = cleanup;
    for (const ev of events) window.addEventListener(ev, cleanup, { passive: true });
  }

  function jumpToHash() {
    if (clickWatchStop) clickWatchStop();
    const raw = location.hash.slice(1);
    if (!raw) return;
    const id = raw.split(/[&?]/)[0];
    jumpToTarget(id, false);
    // EWMA Lab deep links only set the preset and step inside the same section.
    if (id === raw || id === "ewma-lab") keepHashTargetPlaced(id);
  }

  if (location.hash && location.hash.length > 1) {
    jumpToHash();
  }
  window.addEventListener("hashchange", () => {
    if (location.hash && location.hash.length > 1) jumpToHash();
  });

  // Audit Proved/Assumed filter pills
  document.querySelectorAll(".pills .pill").forEach((b) => {
    b.addEventListener("click", () => {
      sound.playTick();
      applyFilter(b.dataset.filter || "all");
    });
  });

  $("jump-replay-btn").addEventListener("click", () => { sound.playTick(); jumpToTarget("replay", false); });

  // Shift launch & controls
  syncDeviceRecordsUI();
  $("guard-begin-btn").addEventListener("click", () => { sound.playTick(); requestShift({ includeTutorial: true, mode: "standard" }); });
  const dailyBtn = $("start-daily-btn");
  if (dailyBtn) dailyBtn.addEventListener("click", () => { sound.playTick(); requestShift({ includeTutorial: false, mode: "daily" }); });
  const otBtn = $("start-overtime-btn");
  if (otBtn) otBtn.addEventListener("click", () => { sound.playTick(); requestShift({ includeTutorial: false, mode: "overtime" }); });
  const sumDailyBtn = $("summary-daily-btn");
  if (sumDailyBtn) sumDailyBtn.addEventListener("click", () => { sound.playTick(); requestShift({ includeTutorial: false, mode: "daily" }); });
  const sumOtBtn = $("summary-overtime-btn");
  if (sumOtBtn) sumOtBtn.addEventListener("click", () => { sound.playTick(); requestShift({ includeTutorial: false, mode: "overtime" }); });
  const roomCanvasEl = $("room-canvas");
  if (roomCanvasEl) {
    roomCanvasEl.addEventListener("pointerdown", () => {
      if (state.consequenceActive && state.room) skipToResult();
    });
  }
  $("guard-begin-fast-btn").addEventListener("click", () => { sound.playTick(); requestShift({ includeTutorial: false }); });
  $("new-shift-btn").addEventListener("click", () => { sound.playTick(); requestShift({ includeTutorial: false }); });
  $("shift-exit-btn").addEventListener("click", () => { sound.playTick(); exitShift(); });
  $("summary-exit-btn").addEventListener("click", () => { sound.playTick(); exitShift(); });
  const retrainBtn = $("retrain-btn");
  if (retrainBtn) retrainBtn.addEventListener("click", (event) => {
    if (!state.shift || !state.shift.finished || $("guard-summary").hidden || retrainBtn.hidden) return;
    sound.playTick();
    state.blackoutAnnounced = false;
    requestShift({ includeTutorial: false, mode: "retrain" });
    if (event.detail === 0 && !$("guard-active").hidden) {
      const firstStation = document.querySelector("#guard-active .station-tab");
      if (firstStation) firstStation.focus({ preventScroll: true });
    }
  });
  const skipTutorial = () => {
    if (!state.shift) return;
    state.shift.tutorialDone = true;
    state.shift.inspected = new Set();
    sound.playTick();
    renderActiveCase();
  };
  $("skip-tutorial-btn").addEventListener("click", skipTutorial);
  $("skip-tutorial-landscape").addEventListener("click", skipTutorial);

  $("shift-pause-btn").addEventListener("click", () => {
    if (!state.shift || state.shift.finished) return;
    setPaused(!state.shift.paused);
    sound.playTick();
  });
  $("shift-untimed-btn").addEventListener("click", () => {
    if (!state.shift || state.shift.finished) return;
    state.shift.timedMode = !state.shift.timedMode;
    timerPref.setUntimed(!state.shift.timedMode);
    syncUntimedCheckbox();
    // Drop focus so the next Enter (skip / next delivery) does not press this toggle again.
    if (document.activeElement === $("shift-untimed-btn")) $("shift-untimed-btn").blur();
    if (state.shift.timedMode) startCaseClock();
    else stopCaseTimer();
    updatePlayHud();
    sound.playTick();
  });

  document.querySelectorAll(".station-tab").forEach((b) => {
    b.addEventListener("click", () => handleSelectStation(b.dataset.station));
  });
  document.querySelectorAll(".verdict-btn").forEach((b) => {
    b.addEventListener("pointerdown", (e) => {
      verdictPressStartedAt = pointerEventTime(e);
      verdictPressFromPointer = true;
    });
    b.addEventListener("click", (e) => {
      // Keyboard or assistive activation of a focused button has detail 0 and no pointer press.
      if (!e.detail) verdictPressFromPointer = false;
      else if (!verdictPressFromPointer && Number.isFinite(lastPointerDownAt)) {
        // The press began on another control (for example Next) before this button appeared here.
        verdictPressStartedAt = lastPointerDownAt;
        verdictPressFromPointer = true;
      }
      handleVerdict(b.dataset.verdict);
    });
  });
  let nextPressBlocked = false;
  $("next-case-btn").addEventListener("pointerdown", () => {
    nextPressBlocked = !state.awaitingNext || state.consequenceActive || !revealGuard.allows();
  });
  $("next-case-btn").addEventListener("pointercancel", () => { nextPressBlocked = false; });
  $("next-case-btn").addEventListener("click", () => {
    const blocked = nextPressBlocked;
    nextPressBlocked = false;
    if (!blocked) advanceAfterReveal();
  });
  const ovBtn = $("room-overview-btn");
  if (ovBtn) ovBtn.addEventListener("click", () => { sound.playTick(); handleRoomOverview(); });

  $("download-shift-card").addEventListener("click", () => {
    if (!state.shift || !state.data) return;
    const canvas = drawShiftCard({
      shift: state.shift,
      gradeInfo: gradeShift(state.shift),
      vaultText: Number(state.data.vault.amountText).toFixed(2),
    });
    downloadCanvasPng(canvas, "percolator-night-guard-shift.png", $("shift-card-note"));
    const hint = $("save-card-hint");
    if (hint && window.matchMedia && window.matchMedia("(pointer: coarse)").matches) hint.hidden = false;
  });

  const copyShareBtn = $("copy-shift-share");
  if (copyShareBtn) {
    copyShareBtn.addEventListener("click", () => {
      if (!state.shift) return;
      const sh = state.shift;
      const g = gradeShift(sh);
      const text = buildShiftShareText(sh, g);
      copyText(text, $("shift-card-note"), "Share text copied");
      sound.playTick();
    });
  }

  // Auto-pause on window blur so switching tabs never unfairly drains the timer
  window.addEventListener("blur", () => {
    if (state.shift && !state.shift.finished && state.shift.timedMode && !state.shift.paused && !state.awaitingNext) {
      setPaused(true);
    }
  });

  // Existing controls
  $("rescan").addEventListener("click", scanLive);
  $("auto").addEventListener("click", toggleAuto);
  $("copy-json").addEventListener("click", () => copyText(exportJson(), $("action-note"), "JSON copied"));
  $("png").addEventListener("click", () => {
    if (!state.data) return;
    downloadCanvasPng(drawSnapshotCard(), "percolator-watch-snapshot.png", $("action-note"));
  });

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

  document.querySelectorAll(".filter").forEach((b) => {
    b.addEventListener("click", () => applyFilter(b.dataset.filter));
  });

  const copyCaBtn = $("copy-ca");
  if (copyCaBtn) {
    copyCaBtn.addEventListener("click", () => {
      const ca = $("token-ca").textContent.trim();
      copyText(ca, $("copy-ca-note"), "Copied");
    });
  }

  // Global keyboard controls (Q/W/E/R inspect, 1/2/3 decide, Enter next, P pause, M sound, Escape exit)
  window.addEventListener("keydown", (e) => {
    const tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : "";
    if (tag === "input" || tag === "textarea" || tag === "select") return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    // Enter/Space on a focused link, button, summary or role=button keeps its native action
    // (open the proof link, toggle "See why") instead of advancing the game.
    if ((e.key === "Enter" || e.key === " ") && e.target && typeof e.target.closest === "function"
      && e.target.closest('a, button, summary, input, textarea, select, [role="button"]')) {
      return;
    }

    const k = e.key.toLowerCase();
    if (k === "m") { toggleSound(); return; }

    if (state.shift && !$("guard-active").hidden) {
      if (k === "p" && !state.shift.finished) { e.preventDefault(); setPaused(!state.shift.paused); return; }
      if (e.key === "Escape") { e.preventDefault(); if (state.activeStation) handleRoomOverview(); else exitShift(); return; }

      if (!state.shift.paused && !state.awaitingNext) {
        if (k === "q") { e.preventDefault(); handleSelectStation(STATIONS.RECEIPT); }
        else if (k === "w") { e.preventDefault(); handleSelectStation(STATIONS.BADGE); }
        else if (k === "e") { e.preventDefault(); handleSelectStation(STATIONS.SCALE); }
        else if (k === "r") { e.preventDefault(); handleSelectStation(STATIONS.MONITOR); }
        else if (k === "0") { e.preventDefault(); handleRoomOverview(); }
        else if (k === "1" || k === "n") { e.preventDefault(); verdictPressFromPointer = false; handleVerdict(VERDICTS.NORMAL, false, e.repeat); }
        else if (k === "2" || k === "s") { e.preventDefault(); verdictPressFromPointer = false; handleVerdict(VERDICTS.SUSPICIOUS, false, e.repeat); }
        else if (k === "3" || k === "u") { e.preventDefault(); verdictPressFromPointer = false; handleVerdict(VERDICTS.UNKNOWN, false, e.repeat); }
      } else if (state.consequenceActive && (e.key === "Enter" || e.key === " ")) {
        e.preventDefault();
        if (!e.repeat) skipToResult();
      } else if (state.awaitingNext && !state.consequenceActive && (e.key === "Enter" || e.key === " ")) {
        const isDetailControl = e.key === " " && (tag === "summary" || tag === "a");
        if (!isDetailControl) {
          e.preventDefault();
          advanceAfterReveal(e.repeat);
        } else if (!revealGuard.allows(e.repeat)) {
          e.preventDefault();
        }
      }
    }
  });

  window.addEventListener("resize", () => {
    if (state.shift) updatePlayHud();
    if (state.scene) state.scene.render();
    if (state.room) state.room.render();
    if (state.history) drawReplayChart($("replay-canvas"), state.history.events, state.replayIndex);
  });
}

/** Start buttons stay disabled with "Loading…" until the round data is loaded and they can respond. */
function markStartButtonsReady() {
  const labels = {
    "hero-daily-btn": "Play Daily Shift",
    "start-shift-btn": "Guided shift",
    "guard-begin-btn": "Start shift (with 1-case guide)",
    "guard-begin-fast-btn": "Skip guide",
  };
  for (const [id, label] of Object.entries(labels)) {
    const b = $(id);
    if (!b) continue;
    b.textContent = label;
    b.disabled = false;
    b.removeAttribute("data-loading");
    b.removeAttribute("aria-busy");
  }
  const daily = $("start-daily-btn");
  if (daily) {
    daily.disabled = false;
    daily.removeAttribute("data-loading");
    daily.removeAttribute("aria-busy");
    const dateSpan = $("daily-date-label");
    daily.textContent = "";
    daily.append("Daily Shift · ");
    if (dateSpan) { dateSpan.textContent = getUtcDateKey(); daily.append(dateSpan); }
  }
}

function ensureRoom() {
  if (state.room) return state.room;
  state.room = new VaultRoomStage($("room-canvas"), handleSelectStation);
  state.room.start();
  return state.room;
}

async function boot() {
  updateElapsed();
  setInterval(updateElapsed, 1000);

  // Initialize 3D Hero Vault after first paint so headline & Start CTA never wait
  const initHero3D = () => {
    if (state.scene) return;
    state.scene = new HeroVault3D($("vault-canvas"));
    if (state.data?.vault?.amountText) state.scene.setBalance(Number(state.data.vault.amountText));
    state.scene.start();
  };
  if (typeof requestAnimationFrame !== "undefined") {
    requestAnimationFrame(() => setTimeout(initHero3D, 0));
  } else {
    initHero3D();
  }

  // The play room is built on the first shift, not at page load: it stays hidden until then.

  initAlarmFixtures();
  bindEvents();

  let liveFeedPending = null;
  const fetchLiveFeed = () => {
    if (liveFeedPending) return liveFeedPending;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    liveFeedPending = fetch("./data/live-cases.json?t=" + Date.now(), { cache: "no-store", signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((feed) => (isUsableFeed(feed) ? feed : null))
      .catch(() => null)
      .finally(() => {
        clearTimeout(timer);
        liveFeedPending = null;
      });
    return liveFeedPending;
  };

  const initialLiveFeed = fetchLiveFeed();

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
  // Published feed from the repository, plus this page's own read-only check of the vault.
  let publishedFeed = null;
  let shownFeed = null;
  let chainRpc = null;
  let chainScanPending = null;
  const checkChain = (base) => {
    if (chainScanPending) return chainScanPending;
    if (!chainRpc) chainRpc = createBrowserRpc();
    chainScanPending = scanLiveCases({
      round,
      history,
      existingFeed: base,
      rpc: chainRpc,
      maxNewTransactions: 40,
      // publicnode answers getTokenAccountBalance with 403, which the browser logs as an error.
      preferAccountInfo: true,
    })
      .then((scan) => mergeBrowserScan(base, scan))
      .catch(() => ({ feed: base, addedSignatures: [], checked: false }))
      .finally(() => { chainScanPending = null; });
    return chainScanPending;
  };
  const loadRoundFeed = async () => {
    const feed = await fetchLiveFeed();
    if (isUsableFeed(feed, round.vault)) publishedFeed = feed;
    if (!publishedFeed) return shownFeed;
    const merged = await checkChain(publishedFeed);
    if (merged.checked) {
      shownFeed = merged.feed;
    } else if (!shownFeed || (shownFeed.publishedCheckedAtUtc || shownFeed.checkedAtUtc) !== publishedFeed.checkedAtUtc) {
      // Keep cases found by an earlier live check of the same published feed; otherwise show the published feed.
      shownFeed = publishedFeed;
    }
    return shownFeed;
  };
  state.liveCasesUi = initLiveCases({
    feed: null,
    loading: true,
    round,
    sound,
    onReloadFeed: loadRoundFeed,
  });
  initialLiveFeed.then(async (feed) => {
    const usable = isUsableFeed(feed, round.vault) ? feed : null;
    publishedFeed = usable;
    shownFeed = usable;
    state.liveCasesUi.setFeed(usable);
    if (!usable) return;
    const merged = await checkChain(usable);
    if (merged.checked) {
      shownFeed = merged.feed;
      state.liveCasesUi.setFeed(shownFeed);
    } else {
      state.liveCasesUi.setFeed({ ...usable, liveCheckUnavailable: true });
    }
  });
  markStartButtonsReady();

  // Support direct Daily Shift deep-link (?daily=1)
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get("daily") === "1" && state.history) {
      requestShift({ includeTutorial: false, mode: "daily" });
    }
  } catch {}

  scanLive();
}

boot().catch((err) => {
  console.error("Boot failed:", err);
  setBanner("Failed to load local vault data.", "bad");
});

initLastPot();
initBreakVault();
