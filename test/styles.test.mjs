import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");

// Explicit allowlist of classes intentionally used only as JS hooks or semantic markers without CSS rules
const INTENTIONAL_UNSTYLED_CLASSES = new Set([
  "audit-col",          // JS filter container inside .audit-grid
  "fixture-btn",        // JS event hook on .btn.btn-sm alarm fixture buttons
  "guard-idle-body",    // Semantic wrapper inside .guard-idle
  "guard-section",      // Semantic section marker on #guard
  "hero-balance-main",  // Semantic marker on #hero-balance-val
  "hero-canvas-stage",  // Semantic marker on hero 3D canvas wrapper
  "metric-primary",     // Semantic marker on primary vault metric card
  "milestone-btn",      // JS event hook on .btn.btn-sm replay milestone buttons
  "speed-btn",          // JS event hook on .btn.btn-sm replay speed buttons
  "station-tab",        // Styled via .station-tabs button and used as JS tab hook
  "bv-all",              // Break the Vault ALL toggle, styled via .bv-mini
  "bv-empty-cmd",        // Text inside the terminal empty state
  "bv-g-",               // Prefix of ledger group classes (bv-g-vault etc.)
  "bv-palette-col",      // Layout hook inside .bv-grid
  "bv-plan-col",         // Layout hook inside .bv-grid
  "bv-run",              // Break the Vault run button, styled via .btn.btn-primary
  "bv-step",             // Break the Vault step button, styled via .btn
  "is-",                 // Prefix of timeline state classes (is-ok, is-no, is-todo)
]);

function extractCssClasses(css) {
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const set = new Set();
  for (const m of withoutComments.matchAll(/\.([a-zA-Z_-][a-zA-Z0-9_-]*)/g)) {
    set.add(m[1]);
  }
  return set;
}

function extractHtmlClasses(html) {
  const set = new Set();
  for (const m of html.matchAll(/class="([^"]+)"/g)) {
    for (const cls of m[1].trim().split(/\s+/)) {
      if (cls) set.add(cls);
    }
  }
  return set;
}

function extractJsStaticClasses(js) {
  const set = new Set();
  for (const m of js.matchAll(/class=["']([^"'$\{}<>]+)["']/g)) {
    for (const cls of m[1].trim().split(/\s+/)) {
      if (cls && /^[a-zA-Z_-][a-zA-Z0-9_-]*$/.test(cls)) set.add(cls);
    }
  }
  for (const m of js.matchAll(/classList\.(?:add|toggle|remove)\(\s*["']([a-zA-Z_-][a-zA-Z0-9_-]*)["']/g)) {
    set.add(m[1]);
  }
  return set;
}

test("every CSS class used in index.html and src/*.js has a style rule or is explicitly allowlisted", () => {
  const css = fs.readFileSync(path.join(ROOT, "styles.css"), "utf8");
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const cssClasses = extractCssClasses(css);
  const used = new Set([...extractHtmlClasses(html)]);

  const srcDir = path.join(ROOT, "src");
  for (const file of fs.readdirSync(srcDir)) {
    if (!file.endsWith(".js")) continue;
    const content = fs.readFileSync(path.join(srcDir, file), "utf8");
    for (const cls of extractJsStaticClasses(content)) {
      used.add(cls);
    }
  }

  const missing = [...used]
    .filter((c) => !cssClasses.has(c) && !INTENTIONAL_UNSTYLED_CLASSES.has(c))
    .sort();

  assert.deepEqual(
    missing,
    [],
    `Unstyled CSS classes found (add rules to styles.css or document in INTENTIONAL_UNSTYLED_CLASSES): ${missing.join(", ")}`
  );
});

test("critical live diagram and lower-page selectors exist in styles.css", () => {
  const css = fs.readFileSync(path.join(ROOT, "styles.css"), "utf8");
  const required = [
    ".map-desktop",
    ".map-mobile",
    ".map-wrap",
    ".node",
    ".edge",
    ".terms",
    ".pills",
    ".pill.is-on",
    ".badge-proved",
    ".badge-assumed",
    "table.accounts",
    "table.sigs",
    ".tech-fold",
  ];
  for (const sel of required) {
    assert.ok(css.includes(sel), `Missing required selector ${sel} in styles.css`);
  }
});
