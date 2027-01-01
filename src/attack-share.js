// URL hash encoding, decoding, and strict validation for shareable Break the Vault attacks.
import { SCENARIOS, INSTRUCTIONS, CHALLENGES, instructionsFor, defaultParams } from "./attack-model.js";

const MAX_TOKEN_LEN = 4096;
const MAX_STEPS = 40;
const VERSION = 1;

function toBase64Url(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(token) {
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]+$/.test(token)) return null;
  let b64 = token.replace(/-/g, "+").replace(/_/g, "/");
  while (b64.length % 4) b64 += "=";
  try {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

export function encodeAttack({ mode, challengeId, scenario, steps }) {
  const isChallenge = mode === "challenge";
  const ch = isChallenge ? CHALLENGES.find((c) => c.id === challengeId) || CHALLENGES[0] : null;
  const sc = isChallenge ? ch.scenario : (SCENARIOS[scenario] ? scenario : "collateral");
  const cleanSteps = (Array.isArray(steps) ? steps : []).slice(0, MAX_STEPS).map((s) => {
    const def = INSTRUCTIONS[s.ix];
    if (!def) return null;
    const defs = defaultParams(s.ix);
    const diff = {};
    let hasDiff = false;
    for (const d of def.params) {
      const val = s.params && s.params[d.key] !== undefined ? s.params[d.key] : defs[d.key];
      if (val !== defs[d.key]) {
        diff[d.key] = val;
        hasDiff = true;
      }
    }
    return hasDiff ? [s.ix, diff] : [s.ix];
  }).filter(Boolean);

  const payload = isChallenge
    ? { v: VERSION, m: "c", c: ch.id, s: cleanSteps }
    : { v: VERSION, m: "s", sc, s: cleanSteps };

  const token = toBase64Url(JSON.stringify(payload));
  return "#break-vault&attack=" + token;
}

export function extractAttackToken(hash) {
  if (typeof hash !== "string") return null;
  if (!hash.startsWith("#break-vault")) return null;
  const m = hash.match(/[&?]attack=([^&#]*)/);
  return m ? m[1] : null;
}

export function decodeAttack(hashOrToken) {
  if (typeof hashOrToken !== "string" || !hashOrToken.trim()) {
    return { ok: false, error: "The attack link is empty." };
  }
  let token = hashOrToken.trim();
  if (token.startsWith("#")) {
    const extracted = extractAttackToken(token);
    if (extracted === null) return { ok: false, error: "No attack data found in the link." };
    token = extracted;
  }
  try {
    token = decodeURIComponent(token);
  } catch {
    return { ok: false, error: "The attack link contains invalid URL encoding." };
  }
  if (!token || token.length > MAX_TOKEN_LEN) {
    return { ok: false, error: "The attack link is empty or too long." };
  }

  const jsonStr = fromBase64Url(token);
  if (jsonStr === null) {
    return { ok: false, error: "The attack link is corrupted (invalid encoding)." };
  }

  let data;
  try {
    data = JSON.parse(jsonStr);
  } catch {
    return { ok: false, error: "The attack link is corrupted (invalid data)." };
  }

  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return { ok: false, error: "The attack link format is not recognized." };
  }
  if (data.v !== VERSION) {
    return { ok: false, error: "Unsupported attack link version." };
  }
  if (data.m !== "c" && data.m !== "s") {
    return { ok: false, error: "Unknown lab mode in attack link." };
  }

  let mode, challengeIndex = 0, challengeId = null, scenario;
  if (data.m === "c") {
    mode = "challenge";
    if (typeof data.c !== "string") {
      return { ok: false, error: "Missing challenge ID in attack link." };
    }
    challengeIndex = CHALLENGES.findIndex((c) => c.id === data.c);
    if (challengeIndex === -1) {
      return { ok: false, error: "Unknown challenge '" + data.c + "' in attack link." };
    }
    challengeId = CHALLENGES[challengeIndex].id;
    scenario = CHALLENGES[challengeIndex].scenario;
  } else {
    mode = "sandbox";
    if (typeof data.sc !== "string" || !SCENARIOS[data.sc]) {
      return { ok: false, error: "Unknown sandbox scenario in attack link." };
    }
    scenario = data.sc;
  }

  if (!Array.isArray(data.s)) {
    return { ok: false, error: "Attack steps are missing or malformed." };
  }
  if (data.s.length > MAX_STEPS) {
    return { ok: false, error: "Attack has too many steps (limit is " + MAX_STEPS + ")." };
  }

  const allowedSet = new Set(instructionsFor(scenario).map((x) => x.id));
  const steps = [];
  for (let i = 0; i < data.s.length; i++) {
    const raw = data.s[i];
    if (!Array.isArray(raw) || raw.length < 1 || raw.length > 2 || typeof raw[0] !== "string") {
      return { ok: false, error: "Step " + (i + 1) + " is malformed." };
    }
    const ix = raw[0];
    const def = INSTRUCTIONS[ix];
    if (!def) {
      return { ok: false, error: "Unknown instruction '" + ix + "' at step " + (i + 1) + "." };
    }
    if (!allowedSet.has(ix)) {
      return { ok: false, error: "Instruction '" + ix + "' is not valid for this scenario." };
    }
    const rawParams = raw[1];
    if (rawParams !== undefined && (typeof rawParams !== "object" || rawParams === null || Array.isArray(rawParams))) {
      return { ok: false, error: "Parameters for step " + (i + 1) + " are malformed." };
    }
    const params = defaultParams(ix);
    const knownKeys = new Set(def.params.map((d) => d.key));
    if (rawParams) {
      for (const k of Object.keys(rawParams)) {
        if (!knownKeys.has(k)) {
          return { ok: false, error: "Unknown parameter '" + k + "' at step " + (i + 1) + "." };
        }
      }
    }
    for (const d of def.params) {
      if (!rawParams || rawParams[d.key] === undefined) continue;
      const v = rawParams[d.key];
      if (d.type === "number") {
        if (d.allowAll && v === "all") {
          params[d.key] = "all";
        } else if (typeof v === "number" && Number.isFinite(v) && Number.isInteger(v)) {
          const min = d.min ?? 0;
          if (v < min || v > 1e12) {
            return { ok: false, error: "Parameter '" + d.key + "' out of range at step " + (i + 1) + "." };
          }
          params[d.key] = v;
        } else {
          return { ok: false, error: "Invalid number for '" + d.key + "' at step " + (i + 1) + "." };
        }
      } else if (d.type === "proposal") {
        if (typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= MAX_STEPS) {
          params[d.key] = v;
        } else {
          return { ok: false, error: "Invalid proposal number at step " + (i + 1) + "." };
        }
      } else if (d.type === "actor" || d.type === "choice") {
        const valid = d.options.some((o) => o.value === v);
        if (!valid) {
          return { ok: false, error: "Invalid option for '" + d.key + "' at step " + (i + 1) + "." };
        }
        params[d.key] = v;
      }
    }
    steps.push({ ix, params });
  }

  return { ok: true, mode, challengeIndex, challengeId, scenario, steps };
}
