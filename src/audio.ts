import type { ChimeTone } from './types';

export interface AmbientLevels {
  rain: number;
  brown: number;
  wind: number;
  muted: boolean;
  playing: boolean;
}

class StilldeskAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private brownGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private ambientInitialized = false;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private createNoiseBuffer(ctx: AudioContext, type: 'white' | 'pink' | 'brown'): AudioBuffer {
    const sampleRate = ctx.sampleRate;
    const length = sampleRate * 4;
    const buffer = ctx.createBuffer(2, length, sampleRate);

    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      if (type === 'white') {
        for (let i = 0; i < length; i++) {
          data[i] = Math.random() * 2 - 1;
        }
      } else if (type === 'pink') {
        let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
        for (let i = 0; i < length; i++) {
          const white = Math.random() * 2 - 1;
          b0 = 0.99886 * b0 + white * 0.0555179;
          b1 = 0.99332 * b1 + white * 0.0750759;
          b2 = 0.96900 * b2 + white * 0.1538520;
          b3 = 0.86650 * b3 + white * 0.3104856;
          b4 = 0.55000 * b4 + white * 0.5329522;
          b5 = -0.7616 * b5 - white * 0.0168980;
          data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.08;
          b6 = white * 0.115926;
        }
      } else {
        let lastOut = 0;
        for (let i = 0; i < length; i++) {
          const white = Math.random() * 2 - 1;
          lastOut = (lastOut + 0.02 * white) / 1.02;
          data[i] = lastOut * 2.6;
        }
      }
    }
    return buffer;
  }

  private ensureAmbientGraph(ctx: AudioContext): void {
    if (this.ambientInitialized) return;
    this.ambientInitialized = true;

    const master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);
    this.masterGain = master;

    // Rain: pink noise shaped through gentle highpass + lowpass + subtle droplet modulation
    const rainSource = ctx.createBufferSource();
    rainSource.buffer = this.createNoiseBuffer(ctx, 'pink');
    rainSource.loop = true;

    const rainHigh = ctx.createBiquadFilter();
    rainHigh.type = 'highpass';
    rainHigh.frequency.value = 380;

    const rainLow = ctx.createBiquadFilter();
    rainLow.type = 'lowpass';
    rainLow.frequency.value = 2600;

    const rainGain = ctx.createGain();
    rainGain.gain.value = 0;

    rainSource.connect(rainHigh);
    rainHigh.connect(rainLow);
    rainLow.connect(rainGain);
    rainGain.connect(master);
    rainSource.start();
    this.rainGain = rainGain;

    // Brown noise: deep warm rumble softened by lowpass filter
    const brownSource = ctx.createBufferSource();
    brownSource.buffer = this.createNoiseBuffer(ctx, 'brown');
    brownSource.loop = true;

    const brownFilter = ctx.createBiquadFilter();
    brownFilter.type = 'lowpass';
    brownFilter.frequency.value = 320;

    const brownGain = ctx.createGain();
    brownGain.gain.value = 0;

    brownSource.connect(brownFilter);
    brownFilter.connect(brownGain);
    brownGain.connect(master);
    brownSource.start();
    this.brownGain = brownGain;

    // Gentle wind: slow LFO-modulated bandpass over soft pink noise
    const windSource = ctx.createBufferSource();
    windSource.buffer = this.createNoiseBuffer(ctx, 'pink');
    windSource.loop = true;

    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 440;
    windFilter.Q.value = 1.4;

    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.08;
    const lfoDepth = ctx.createGain();
    lfoDepth.gain.value = 190;
    lfo.connect(lfoDepth);
    lfoDepth.connect(windFilter.frequency);
    lfo.start();

    const windGain = ctx.createGain();
    windGain.gain.value = 0;

    windSource.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(master);
    windSource.start();
    this.windGain = windGain;
  }

  public updateAmbient(levels: AmbientLevels): void {
    const shouldSound =
      levels.playing && !levels.muted && (levels.rain > 0 || levels.brown > 0 || levels.wind > 0);
    if (!shouldSound && !this.ambientInitialized) return;

    const ctx = this.ensureContext();
    if (!ctx) return;
    this.ensureAmbientGraph(ctx);

    const now = ctx.currentTime;
    const masterTarget = levels.playing && !levels.muted ? 0.55 : 0;
    this.masterGain?.gain.setTargetAtTime(masterTarget, now, 0.25);
    this.rainGain?.gain.setTargetAtTime(levels.rain * 0.65, now, 0.12);
    this.brownGain?.gain.setTargetAtTime(levels.brown * 0.55, now, 0.12);
    this.windGain?.gain.setTargetAtTime(levels.wind * 0.65, now, 0.12);
  }

  public playChime(tone: ChimeTone, volume: number): void {
    if (volume <= 0) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const safeVol = Math.max(0.02, Math.min(1, volume)) * 0.32;

    if (tone === 'bowl') {
      // Singing bowl: warm fundamental + slightly detuned harmonics with slow decay
      const partials = [
        { freq: 396, gain: 0.7, dur: 3.4 },
        { freq: 792, gain: 0.28, dur: 2.6 },
        { freq: 1189.5, gain: 0.12, dur: 1.9 },
      ];
      for (const p of partials) {
        const osc = ctx.createOscillator();
        const env = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(p.freq, now);
        env.gain.setValueAtTime(0.0001, now);
        env.gain.linearRampToValueAtTime(safeVol * p.gain, now + 0.04);
        env.gain.exponentialRampToValueAtTime(0.0001, now + p.dur);
        osc.connect(env);
        env.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + p.dur + 0.05);
      }
      return;
    }

    if (tone === 'bell') {
      // Soft bell: gentle two-note interval (E5 -> B4)
      const notes = [
        { freq: 659.25, delay: 0, dur: 1.8, gain: 0.65 },
        { freq: 493.88, delay: 0.26, dur: 2.2, gain: 0.5 },
      ];
      for (const n of notes) {
        const start = now + n.delay;
        const osc = ctx.createOscillator();
        const harmonic = ctx.createOscillator();
        const env = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(n.freq, start);
        harmonic.type = 'triangle';
        harmonic.frequency.setValueAtTime(n.freq * 2, start);
        const hGain = ctx.createGain();
        hGain.gain.value = 0.08;

        env.gain.setValueAtTime(0.0001, start);
        env.gain.linearRampToValueAtTime(safeVol * n.gain, start + 0.015);
        env.gain.exponentialRampToValueAtTime(0.0001, start + n.dur);

        osc.connect(env);
        harmonic.connect(hGain);
        hGain.connect(env);
        env.connect(ctx.destination);
        osc.start(start);
        harmonic.start(start);
        osc.stop(start + n.dur + 0.05);
        harmonic.stop(start + n.dur + 0.05);
      }
      return;
    }

    // Warm marimba: calm rising triad (C4 -> E4 -> G4)
    const triad = [
      { freq: 261.63, delay: 0, dur: 0.65 },
      { freq: 329.63, delay: 0.14, dur: 0.7 },
      { freq: 392.0, delay: 0.28, dur: 1.05 },
    ];
    for (const t of triad) {
      const start = now + t.delay;
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(t.freq, start);
      env.gain.setValueAtTime(0.0001, start);
      env.gain.linearRampToValueAtTime(safeVol * 0.75, start + 0.012);
      env.gain.exponentialRampToValueAtTime(0.0001, start + t.dur);
      osc.connect(env);
      env.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + t.dur + 0.05);
    }
  }
}

export const audioEngine = new StilldeskAudioEngine();
