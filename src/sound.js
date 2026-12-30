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

  playTick() { this.tone(680, 0.035, "triangle", 0.03); }
  playInflow() { this.tone(520, 0.08, "sine", 0.045); this.tone(740, 0.1, "sine", 0.04, 0.06); }
  playOutflow() { this.tone(360, 0.09, "triangle", 0.045); this.tone(280, 0.11, "triangle", 0.04, 0.06); }
  playCorrect() { this.tone(587, 0.09, "sine", 0.055); this.tone(880, 0.14, "sine", 0.05, 0.08); }
  playWrong() { this.tone(210, 0.14, "sawtooth", 0.045); this.tone(165, 0.18, "sawtooth", 0.04, 0.1); }
  playAlarm() { this.tone(440, 0.14, "square", 0.035); this.tone(330, 0.16, "square", 0.035, 0.16); }
}

export const sound = new SoundEngine();
