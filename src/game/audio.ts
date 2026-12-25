import type { AudioEventType } from './types';

class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;

  public unlock() {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  public setMuted(muted: boolean) {
    this.muted = muted;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public play(type: AudioEventType) {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const pitchJitter = 0.94 + Math.random() * 0.12;

    switch (type) {
      case 'beam':
        this.tone('sawtooth', 520 * pitchJitter, 180, 0.16, 0.08, now);
        this.tone('triangle', 880 * pitchJitter, 420, 0.14, 0.06, now);
        break;
      case 'volley':
        this.tone('triangle', 620 * pitchJitter, 310, 0.09, 0.06, now);
        this.tone('triangle', 700 * pitchJitter, 340, 0.09, 0.05, now + 0.045);
        break;
      case 'nova':
        this.tone('sine', 190 * pitchJitter, 48, 0.28, 0.14, now);
        this.tone('sawtooth', 120 * pitchJitter, 36, 0.22, 0.07, now);
        break;
      case 'dash':
        this.tone('triangle', 320 * pitchJitter, 680, 0.12, 0.08, now);
        break;
      case 'shield':
        this.tone('sine', 440, 660, 0.18, 0.07, now);
        this.tone('sine', 660, 880, 0.2, 0.05, now + 0.05);
        break;
      case 'tether':
        this.tone('square', 410 * pitchJitter, 220, 0.16, 0.04, now);
        break;
      case 'drain':
        this.tone('sine', 280, 560, 0.22, 0.07, now);
        break;
      case 'hit':
        this.tone('triangle', 220 * pitchJitter, 95, 0.065, 0.06, now);
        break;
      case 'block':
        this.tone('sine', 780 * pitchJitter, 540, 0.07, 0.05, now);
        break;
      case 'surge':
        this.tone('sine', 392, 587, 0.14, 0.08, now);
        this.tone('sine', 587, 784, 0.18, 0.07, now + 0.07);
        break;
      case 'ko':
        this.tone('sawtooth', 160, 42, 0.42, 0.12, now);
        this.tone('sine', 95, 32, 0.48, 0.14, now);
        break;
      case 'victory':
        this.tone('triangle', 523.25, 523.25, 0.16, 0.08, now);
        this.tone('triangle', 659.25, 659.25, 0.16, 0.08, now + 0.11);
        this.tone('triangle', 783.99, 783.99, 0.34, 0.09, now + 0.22);
        break;
    }
  }

  private tone(
    wave: OscillatorType,
    startFreq: number,
    endFreq: number,
    duration: number,
    volume: number,
    startTime: number
  ) {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = wave;
    osc.frequency.setValueAtTime(startFreq, startTime);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), startTime + duration);

    gain.gain.setValueAtTime(0.001, startTime);
    gain.gain.linearRampToValueAtTime(volume, startTime + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }
}

export const soundEngine = new SoundEngine();
