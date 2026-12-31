/**
 * Zero-dependency procedural WebAudio SFX for tactile feedback.
 * Lazily unlocked on first user gesture.
 */
class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private volume = 0.8;

  private ensureCtx(): AudioContext | null {
    if (this.muted || this.volume <= 0.001 || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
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

  setMuted(m: boolean): void {
    this.muted = m;
  }

  isMuted(): boolean {
    return this.muted;
  }

  setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0.8));
  }

  getVolume(): number {
    return this.volume;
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
    const scaled = Math.max(0.001, gainVal * this.volume);
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(25, endFreq), now + dur);
    g.gain.setValueAtTime(scaled, now);
    g.gain.exponentialRampToValueAtTime(0.0005, now + dur);
    osc.connect(g).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + dur);
  }

  private noise(dur: number, cutoff = 1200, gainVal = 0.1): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const scaled = Math.max(0.001, gainVal * this.volume);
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
    g.gain.setValueAtTime(scaled, now);
    g.gain.exponentialRampToValueAtTime(0.0005, now + dur);
    src.connect(filter).connect(g).connect(ctx.destination);
    src.start(now);
  }

  playPickup(): void { this.tone(420, 660, 0.09, 'triangle', 0.08); }
  playSplash(): void { this.noise(0.18, 950, 0.09); }
  playInvFull(): void { this.tone(210, 150, 0.12, 'square', 0.06); }
  playSpearHit(): void { this.noise(0.07, 1800, 0.12); this.tone(180, 90, 0.1, 'sawtooth', 0.11); }
  playToolBreak(): void {
    this.noise(0.24, 2400, 0.16);
    this.tone(360, 85, 0.22, 'sawtooth', 0.12);
    setTimeout(() => this.tone(280, 60, 0.14, 'square', 0.08), 55);
  }
  playBite(): void { this.noise(0.18, 650, 0.16); this.tone(140, 48, 0.2, 'sawtooth', 0.14); }
  playWindup(): void { this.tone(120, 220, 0.22, 'sine', 0.08); }
  playChestOpen(): void { this.tone(260, 340, 0.08, 'triangle', 0.08); }
  playCraft(): void { this.tone(520, 740, 0.1, 'triangle', 0.09); }
  playBlueprintPlace(): void { this.tone(480, 640, 0.09, 'sine', 0.075); }
  playBlueprintContribute(): void { this.tone(360, 520, 0.07, 'triangle', 0.07); }
  playBlueprintComplete(): void {
    this.tone(523, 523, 0.09, 'triangle', 0.09);
    setTimeout(() => this.tone(659, 659, 0.09, 'triangle', 0.09), 70);
    setTimeout(() => this.tone(784, 988, 0.18, 'triangle', 0.11), 140);
  }
  playReject(): void { this.noise(0.055, 520, 0.12); this.tone(175, 105, 0.11, 'square', 0.075); }
  playDemolish(): void { this.noise(0.16, 1100, 0.14); this.tone(240, 95, 0.15, 'sawtooth', 0.09); }

  // New procedural SFX for all upgraded Raft systems
  playDiveBubble(): void {
    this.tone(280, 560, 0.11, 'sine', 0.08);
    setTimeout(() => this.tone(340, 720, 0.09, 'sine', 0.06), 60);
  }
  playRadarPing(): void { this.tone(880, 880, 0.16, 'sine', 0.07); }
  playDetectorBeep(high = false): void { this.tone(high ? 1120 : 740, high ? 1120 : 740, 0.06, 'square', 0.05); }
  playBowShoot(): void { this.noise(0.09, 2100, 0.08); this.tone(320, 140, 0.12, 'triangle', 0.08); }
  playFishBite(): void { this.tone(540, 780, 0.08, 'sine', 0.09); setTimeout(() => this.tone(620, 920, 0.09, 'sine', 0.08), 80); }
  playSeagull(): void { this.tone(980, 620, 0.16, 'triangle', 0.05); }
  playAnimal(): void { this.tone(300, 420, 0.14, 'sine', 0.07); }
  playEngine(): void { this.tone(72, 68, 0.18, 'sawtooth', 0.06); }
  playSail(): void { this.noise(0.22, 680, 0.07); }
  playRainTick(): void { this.noise(0.12, 1600, 0.03); }
  playStoryUnlock(): void {
    this.tone(523, 523, 0.12, 'triangle', 0.1);
    setTimeout(() => this.tone(659, 659, 0.12, 'triangle', 0.1), 100);
    setTimeout(() => this.tone(784, 784, 0.24, 'triangle', 0.12), 200);
  }
  playBossRoar(): void {
    this.noise(0.45, 500, 0.16);
    this.tone(110, 48, 0.48, 'sawtooth', 0.15);
  }
  playFirework(): void {
    this.noise(0.26, 2600, 0.11);
    this.tone(680, 220, 0.22, 'sine', 0.07);
  }
}

export const sound = new SoundEngine();
