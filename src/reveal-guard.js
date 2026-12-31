export const REVEAL_GUARD_MS = 700;

export function createRevealGuard(now = () => performance.now()) {
  let revealedAt = null;
  return {
    start() {
      revealedAt = null;
    },
    revealed() {
      revealedAt = now();
    },
    allows(repeat = false) {
      return revealedAt !== null && !repeat && now() - revealedAt >= REVEAL_GUARD_MS;
    },
  };
}
