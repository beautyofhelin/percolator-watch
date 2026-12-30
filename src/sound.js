// Optional Web Audio synthesizer for Night Guard cues.
// Strictly OFF by default; only produces sound after explicit user opt-in.

class SoundEngine {
  constructor() {
    this.enabled = false;
    this.ctx = null;
  }

  setEnabled(on) {
    this.enabled = Boolean(on);
    if (this.enabled) this.ensureContext();
  }

  ensureContext() {
    if (typeof window === "undefined") return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) this.ctx = new AudioCtx();
    if (this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
    return this.ctx;
  }

  tone(freq, duration = 0.09, type = "sine", gain = 0.06, delay = 0) {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    amp.gain.setValueAtTime(0.0001, now);
    amp.gain.exponentialRampToValueAtTime(gain, now + 0.01);
    amp.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(amp);
    amp.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playTick() { this.tone(280, 0.028, "sine", 0.022); }
  playInflow() { this.tone(310, 0.07, "sine", 0.028); this.tone(392, 0.09, "sine", 0.025, 0.055); }
  playOutflow() { this.tone(260, 0.07, "sine", 0.028); this.tone(215, 0.09, "sine", 0.025, 0.055); }
  playCorrect() { this.tone(330, 0.08, "sine", 0.032); this.tone(440, 0.12, "sine", 0.03, 0.075); }
  playWrong() { this.tone(145, 0.14, "triangle", 0.038); this.tone(110, 0.18, "triangle", 0.034, 0.1); }
  playAlarm() { this.tone(310, 0.12, "sine", 0.03); this.tone(255, 0.14, "sine", 0.03, 0.15); }
}

export const sound = new SoundEngine();
