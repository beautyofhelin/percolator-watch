// Optional Web Audio synthesizer for Night Guard physical & console cues.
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

  tone(freq, duration = 0.09, type = "sine", gain = 0.05, delay = 0, endFreq = null) {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    }
    amp.gain.setValueAtTime(0.0001, now);
    amp.gain.exponentialRampToValueAtTime(gain, now + 0.012);
    amp.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(amp);
    amp.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.03);
  }

  noiseBurst(duration = 0.08, gain = 0.035, delay = 0, filterFreq = 800) {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const len = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.45));
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filt = ctx.createBiquadFilter();
    filt.type = "bandpass";
    filt.frequency.setValueAtTime(filterFreq, now);
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(gain, now);
    amp.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    src.connect(filt);
    filt.connect(amp);
    amp.connect(ctx.destination);
    src.start(now);
  }

  playTick() { this.tone(280, 0.028, "sine", 0.022); }
  playInflow() { this.playDepositArrive(); }
  playOutflow() { this.playWithdrawExit(); }

  playDepositArrive() {
    this.noiseBurst(0.11, 0.028, 0, 520);
    this.tone(190, 0.09, "triangle", 0.032, 0.05, 130);
    this.tone(310, 0.08, "sine", 0.022, 0.12, 360);
  }

  playWithdrawExit() {
    this.tone(260, 0.06, "triangle", 0.028, 0, 175);
    this.noiseBurst(0.12, 0.03, 0.04, 680);
    this.tone(150, 0.1, "sine", 0.025, 0.11, 115);
  }

  playVerdictNormal() {
    // Rubber stamp thud + steel vault wheel spin + heavy bolt lock
    this.tone(145, 0.07, "triangle", 0.05, 0, 72);
    this.noiseBurst(0.05, 0.035, 0, 420);
    this.tone(220, 0.14, "sine", 0.026, 0.16, 330);
    this.tone(110, 0.11, "triangle", 0.045, 0.36, 68);
    this.tone(392, 0.12, "sine", 0.024, 0.44);
  }

  playVerdictSuspicious() {
    // Heavy iron security gate drop + low red alert pulse
    this.noiseBurst(0.16, 0.05, 0.02, 950);
    this.tone(125, 0.14, "sawtooth", 0.038, 0.03, 58);
    this.tone(240, 0.11, "triangle", 0.03, 0.22, 195);
    this.tone(240, 0.11, "triangle", 0.028, 0.38, 195);
  }

  playVerdictUnknown() {
    // Sealed evidence latch click + pneumatic hold lock
    this.tone(340, 0.045, "triangle", 0.03, 0, 260);
    this.noiseBurst(0.1, 0.026, 0.06, 1400);
    this.tone(280, 0.12, "sine", 0.026, 0.18, 280);
  }

  playWrongConsequence() {
    // Harsh low metallic fault jar — clearly wrong
    this.tone(135, 0.18, "sawtooth", 0.048, 0, 92);
    this.tone(108, 0.22, "triangle", 0.045, 0.14, 74);
    this.noiseBurst(0.12, 0.04, 0.08, 360);
  }

  playSunrise() {
    // Restrained warm dawn chord
    this.tone(261.6, 0.45, "sine", 0.026, 0);
    this.tone(329.6, 0.48, "sine", 0.022, 0.12);
    this.tone(392.0, 0.55, "sine", 0.024, 0.24);
  }

  playCorrect() { this.tone(330, 0.08, "sine", 0.03); this.tone(440, 0.12, "sine", 0.028, 0.075); }
  playWrong() { this.playWrongConsequence(); }
  playAlarm() { this.tone(310, 0.12, "sine", 0.03); this.tone(255, 0.14, "sine", 0.03, 0.15); }
}

export const sound = new SoundEngine();
