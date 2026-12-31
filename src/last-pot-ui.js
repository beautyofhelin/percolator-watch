// Last Pot Desk UI. Keyboard: 1-4 call, Enter next, R rule card. Touch and mouse use the buttons.
import { POT_CASES, CALL_LABELS, LEAN_LINKS, LEAN_COMMIT, ROUND_SIZE, judgePot, explainPot, dealRound } from "./last-pot.js";

const CALL_ORDER = ["reserve", "no-reserve", "waits", "unknown"];
const BEST_KEY = "pw-last-pot-best";
const MARKET_TEXT = {
  trading: "Trading (not resolved)",
  resolved: "Resolved",
  gone: "Account gone",
  "other-payee": "Pays another reward address",
};

function esc(s) {
  return String(s).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
}
function usdc(n) {
  return n === null || n === undefined ? "Not readable" : n.toFixed(2) + " USDC";
}
function readBest() {
  try {
    const v = Number(localStorage.getItem(BEST_KEY));
    return Number.isFinite(v) && v > 0 ? v : 0;
  } catch {
    return 0;
  }
}
function saveBest(n) {
  try {
    localStorage.setItem(BEST_KEY, String(n));
  } catch {}
}

export function initLastPot() {
  const root = document.getElementById("last-pot");
  if (!root) return;
  const stage = root.querySelector("#lp-stage");
  const bestEl = root.querySelector("#lp-best");
  let round = null;

  const showBest = () => {
    const b = readBest();
    bestEl.textContent = b ? "Best on this device: " + b + "/" + ROUND_SIZE : "No round finished on this device yet";
  };
  showBest();

  function renderIdle() {
    round = null;
    stage.innerHTML =
      '<div class="lp-idle">' +
      '<p class="lp-kicker mono">REWARD AUCTION · STARTEPOCH · LEAN ' + LEAN_COMMIT + "</p>" +
      "<h3>Should this pot be sold?</h3>" +
      "<p>A reward market sells its fees in auction pots. Read the slip and call what <b>StartEpoch</b> does: opens with a reserve price, opens with no reserve price (the first bid takes it), is refused so the pot waits, or Unknown when a reading is missing.</p>" +
      '<details class="lp-rule" id="lp-rule"><summary>Rule card</summary>' + ruleHtml() + "</details>" +
      '<button class="btn btn-primary btn-lg" id="lp-start" type="button">Start a round · 8 slips</button>' +
      "</div>";
    stage.querySelector("#lp-start").addEventListener("click", startRound);
  }

  function ruleHtml() {
    const L = LEAN_LINKS;
    const a = (k) => '<a href="' + L[k].url + '" target="_blank" rel="noopener">' + esc(L[k].label) + "</a>";
    return (
      '<ul class="lp-rule-list">' +
      "<li><b>Pot</b> = quote vault balance − what earlier bidders are still owed.</li>" +
      "<li><b>Market over</b> = the market is gone (or pays another reward address), or it is resolved, every gain is claimed and its rewards are collected.</li>" +
      "<li>A pot below the smallest batch is <b>refused</b> while the market is not over. It waits.</li>" +
      "<li>Once the market is over, a small pot (below the smallest batch, or exactly 1) opens with <b>no reserve price</b>.</li>" +
      "<li>Any other pot that opens has a <b>reserve price</b>.</li>" +
      "<li>Since #499, unclaimed gains keep a resolved market from counting as over.</li>" +
      "</ul>" +
      '<p class="lp-links">' + [a("rule"), a("wait"), a("over"), a("dust"), a("reserve"), a("promise"), a("proof"), a("market"), a("test")].join(" · ") + "</p>"
    );
  }

  function startRound() {
    const seed = (Date.now() ^ Math.floor(Math.random() * 1e9)) >>> 0;
    round = { cases: dealRound(seed), i: 0, results: [], answered: false };
    renderCase();
  }

  function slipHtml(c) {
    const row = (label, value, missing) =>
      '<div class="lp-row' + (missing ? " lp-missing" : "") + '"><dt>' + label + '</dt><dd class="mono">' + esc(value) + "</dd></div>";
    return (
      '<dl class="lp-slip">' +
      row("Quote vault holds", usdc(c.held), c.held == null) +
      row("Owed to earlier bidders", usdc(c.pending), c.pending == null) +
      row("Smallest batch", usdc(c.minBatch), c.minBatch == null) +
      row("Market", c.market == null ? "Not readable" : MARKET_TEXT[c.market], c.market == null) +
      row("Unclaimed gains", usdc(c.gains), c.gains == null) +
      row("Uncollected rewards", usdc(c.accrued), c.accrued == null) +
      "</dl>"
    );
  }

  function renderCase() {
    const c = round.cases[round.i];
    round.answered = false;
    const secs = round.i < 2 ? 45 : round.i < 5 ? 35 : 25;
    round.left = secs;
    round.total = secs;
    stage.innerHTML =
      '<div class="lp-play">' +
      '<div class="lp-hud mono"><span id="lp-count">Slip ' + (round.i + 1) + " / " + ROUND_SIZE + '</span><span id="lp-score">Right ' +
      round.results.filter((r) => r.correct).length + '</span><span id="lp-streak">Streak ' + (round.streak || 0) + '</span><span id="lp-timer" class="lp-timer">' + secs + "s</span></div>" +
      '<div class="lp-pips" aria-hidden="true">' + round.cases.map((_, n) => '<i class="' + (n < round.results.length ? (round.results[n].correct ? "ok" : "bad") : n === round.i ? "now" : "") + '"></i>').join("") + "</div>" +
      '<div class="lp-clock" aria-hidden="true"><div class="lp-clock-fill" id="lp-clock-fill"></div></div>' +
      '<p class="lp-title"><span class="lp-kicker mono">SLIP ' + esc(c.id.toUpperCase()) + "</span> " + esc(c.title) + "</p>" +
      slipHtml(c) +
      '<div class="lp-calls" role="group" aria-label="Your call">' +
      CALL_ORDER.map((k, n) => '<button class="btn lp-call" type="button" data-call="' + k + '"><kbd>' + (n + 1) + "</kbd> " + esc(CALL_LABELS[k]) + "</button>").join("") +
      "</div>" +
      '<div class="lp-feedback" id="lp-feedback" hidden aria-live="polite"></div>' +
      "</div>";
    stage.querySelectorAll(".lp-call").forEach((b) => b.addEventListener("click", () => answer(b.dataset.call)));
    startClock();
    stage.querySelector(".lp-call").focus({ preventScroll: true });
  }

  function startClock() {
    stopClock();
    round.tick = setInterval(() => {
      if (!round || round.answered) return;
      if (document.hidden) return;
    round.left -= 0.25;
      const fill = stage.querySelector("#lp-clock-fill");
      const t = stage.querySelector("#lp-timer");
      if (fill) fill.style.width = Math.max(0, (round.left / round.total) * 100) + "%";
      if (t) t.textContent = Math.max(0, Math.ceil(round.left)) + "s";
      if (round.left <= 0) answer(null);
    }, 250);
  }
  function stopClock() {
    if (round && round.tick) clearInterval(round.tick);
    if (round) round.tick = null;
  }

  function answer(call) {
    if (!round || round.answered) return;
    round.answered = true;
    stopClock();
    const c = round.cases[round.i];
    const j = judgePot(c);
    const correct = call === j.call;
    round.results.push({ c, call, correct, right: j.call });
    round.streak = correct ? (round.streak || 0) + 1 : 0;
    stage.querySelectorAll(".lp-call").forEach((b) => {
      b.disabled = true;
      if (b.dataset.call === j.call) b.classList.add("lp-right");
      else if (b.dataset.call === call) b.classList.add("lp-wrong");
    });
    const t = stage.querySelector("#lp-timer");
    if (t) t.textContent = call === null ? "Time up" : t.textContent;
    const fb = stage.querySelector("#lp-feedback");
    const head = correct ? "Right call" : call === null ? "Time ran out" : "Wrong call";
    fb.hidden = false;
    fb.dataset.ok = correct ? "1" : "0";
    fb.innerHTML =
      "<p class=\"lp-fb-head\"><strong>" + head + "</strong> · Correct: " + esc(CALL_LABELS[j.call]) +
      (call && !correct ? " · You said: " + esc(CALL_LABELS[call]) : "") + "</p>" +
      potLine(c, j) +
      '<p class="lp-fb-why">' + esc(explainPot(c, j)) + "</p>" +
      '<p class="lp-links"><a href="' + LEAN_LINKS.over.url + '" target="_blank" rel="noopener">Call.over</a> · <a href="' +
      LEAN_LINKS.dust.url + '" target="_blank" rel="noopener">Call.dust</a> · <a href="' + LEAN_LINKS.market.url +
      '" target="_blank" rel="noopener">Market read</a></p>' +
      '<button class="btn btn-primary" id="lp-next" type="button">' + (round.i + 1 < ROUND_SIZE ? "Next slip →" : "See round result →") + "</button>";
    const next = fb.querySelector("#lp-next");
    next.addEventListener("click", nextSlip);
    next.focus({ preventScroll: true });
    const bar = document.querySelector("header.topbar");
    const offset = (bar && getComputedStyle(bar).position === "sticky" ? bar.getBoundingClientRect().height : bar && getComputedStyle(bar).position === "fixed" ? bar.getBoundingClientRect().height : 0) + 10;
    const top = fb.getBoundingClientRect().top + window.scrollY - offset;
    window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
  }

  function potLine(c, j) {
    if (j.total === null) return "";
    const over = j.over === null ? "not decidable from this slip" : j.over ? "yes" : "no";
    return '<div class="lp-worked mono"><span>Pot <b>' + j.total.toFixed(2) + "</b> = " + c.held.toFixed(2) + " − " + c.pending.toFixed(2) +
      "</span><span>Smallest batch <b>" + c.minBatch.toFixed(2) + "</b></span><span>Market over: <b>" + over + "</b></span></div>";
  }

  function nextSlip() {
    if (!round || !round.answered) return;
    round.i += 1;
    if (round.i >= ROUND_SIZE) renderResult();
    else renderCase();
  }

  function renderResult() {
    stopClock();
    const score = round.results.filter((r) => r.correct).length;
    const best = readBest();
    const newBest = score > best;
    if (newBest) saveBest(score);
    showBest();
    const misses = round.results.filter((r) => !r.correct);
    stage.innerHTML =
      '<div class="lp-result">' +
      '<p class="lp-kicker mono">ROUND COMPLETE</p>' +
      '<p class="lp-final mono" id="lp-final">' + score + " / " + ROUND_SIZE + "</p>" +
      "<p>" + (score === ROUND_SIZE ? "Perfect round. Every pot call matched the Lean rule." : newBest ? "New best on this device." : "Review the slips below, then try a fresh round.") + "</p>" +
      (misses.length
        ? '<ol class="lp-misses">' +
          misses.map((r) => "<li><b>" + esc(r.c.title) + "</b>: " + (r.call ? "you said " + esc(CALL_LABELS[r.call].toLowerCase()) : "time ran out") +
            "; correct is " + esc(CALL_LABELS[r.right].toLowerCase()) + ". " + esc(explainPot(r.c, judgePot(r.c))) + "</li>").join("") +
          "</ol>"
        : "") +
      '<details class="lp-rule"><summary>Rule card</summary>' + ruleHtml() + "</details>" +
      '<div class="lp-actions"><button class="btn btn-primary btn-lg" id="lp-again" type="button">New round</button></div>' +
      "</div>";
    stage.querySelector("#lp-again").addEventListener("click", startRound);
    stage.querySelector("#lp-again").focus({ preventScroll: true });
  }

  root.addEventListener("keydown", (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (!round) {
      return;
    }
    const k = e.key;
    if (!round.answered && ["1", "2", "3", "4"].includes(k)) {
      e.preventDefault();
      answer(CALL_ORDER[Number(k) - 1]);
    } else if (round.answered && (k === "Enter" || k === " ") && round.i < ROUND_SIZE && stage.querySelector("#lp-next")) {
      if (document.activeElement && document.activeElement.id === "lp-next") return; // native click handles it
      e.preventDefault();
      nextSlip();
    }
  });

  renderIdle();
}
