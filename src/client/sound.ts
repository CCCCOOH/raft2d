/**
 * Zero-dependency procedural WebAudio SFX for tactile feedback (shatter, bite, splash, hit).
 * Lazily unlocked on first user gesture.
 */
class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;

  private ensureCtx(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  unlock(): void {
    this.ensureCtx();
  }

  private tone(
    freq: number,
    endFreq: number,
    dur: number,
    type: OscillatorType = 'triangle',
    gainVal = 0.12
  ): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(25, endFreq), now + dur);
    g.gain.setValueAtTime(gainVal, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(g).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + dur);
  }

  private noise(dur: number, cutoff = 1200, gainVal = 0.1): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff, now);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gainVal, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(filter).connect(g).connect(ctx.destination);
    src.start(now);
  }

  playPickup(): void {
    this.tone(420, 660, 0.09, 'triangle', 0.08);
  }

  playSplash(): void {
    this.noise(0.18, 950, 0.09);
  }

  playInvFull(): void {
    this.tone(210, 150, 0.12, 'square', 0.06);
  }

  playSpearHit(): void {
    this.noise(0.07, 1800, 0.12);
    this.tone(180, 90, 0.1, 'sawtooth', 0.11);
  }

  playToolBreak(): void {
    this.noise(0.24, 2400, 0.16);
    this.tone(360, 85, 0.22, 'sawtooth', 0.12);
    setTimeout(() => this.tone(280, 60, 0.14, 'square', 0.08), 55);
  }

  playBite(): void {
    this.noise(0.18, 650, 0.16);
    this.tone(140, 48, 0.2, 'sawtooth', 0.14);
  }

  playWindup(): void {
    this.tone(120, 220, 0.22, 'sine', 0.08);
  }

  playChestOpen(): void {
    this.tone(260, 340, 0.08, 'triangle', 0.08);
  }

  playCraft(): void {
    this.tone(520, 740, 0.1, 'triangle', 0.09);
  }

  playReject(): void {
    // Crisp hollow wooden knock / refusal cue
    this.noise(0.055, 520, 0.12);
    this.tone(175, 105, 0.11, 'square', 0.075);
  }

  playDemolish(): void {
    this.noise(0.16, 1100, 0.14);
    this.tone(240, 95, 0.15, 'sawtooth', 0.09);
  }
}

export const sound = new SoundEngine();
