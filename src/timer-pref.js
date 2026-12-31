// Remembers the player's Timed / Untimed choice between shifts and visits.
// Storage can be blocked (private mode, blocked site data); then the choice
// is kept in memory for this visit only.
export const TIMER_PREF_KEY = "percolator_watch_untimed_v1";

export function createTimerPreference(getStorage) {
  let memory = null; // null = nothing chosen yet this visit
  const storage = () => {
    try { return typeof getStorage === "function" ? getStorage() : null; } catch { return null; }
  };
  return {
    isUntimed() {
      if (memory !== null) return memory;
      const s = storage();
      if (!s) return false;
      try {
        const raw = s.getItem(TIMER_PREF_KEY);
        if (raw === "1") memory = true;
        else if (raw === "0") memory = false;
      } catch {}
      return memory === true;
    },
    setUntimed(value) {
      memory = Boolean(value);
      const s = storage();
      if (!s) return false;
      try { s.setItem(TIMER_PREF_KEY, memory ? "1" : "0"); return true; } catch { return false; }
    },
  };
}
