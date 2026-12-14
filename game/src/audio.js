// Emberfall Tactics — Pure Web Audio synthesizer (no external audio files).

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.ambientGain = null;
    this.ambientStarted = false;
  }

  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    try {
      this.ctx = new AudioCtx();
    } catch {
      this.ctx = null;
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.ambientGain && this.ctx) {
      this.ambientGain.gain.setTargetAtTime(this.muted ? 0 : 0.025, this.ctx.currentTime, 0.12);
    }
    return this.muted;
  }

  startAmbientWind() {
    if (this.ambientStarted || !this.ctx) return;
    this.ambientStarted = true;
    try {
      const length = this.ctx.sampleRate * 2;
      const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
      const data = buffer.getChannelData(0);
      let last = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        last = (last + 0.03 * white) / 1.03;
        data[i] = last * 2.8;
      }
      const source = this.ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 340;
      filter.Q.value = 1.6;

      const gain = this.ctx.createGain();
      gain.gain.value = this.muted ? 0 : 0.025;
      this.ambientGain = gain;

      source.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);
      source.start();
    } catch {
      this.ambientStarted = false;
    }
  }

  playTone(freq, endFreq, duration, type = 'triangle', volume = 0.12, delay = 0) {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + Math.min(0.015, duration * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playNoise(duration, filterFreq, volume = 0.12, q = 1.2, delay = 0) {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime + delay;
    const sampleCount = Math.max(64, Math.floor(this.ctx.sampleRate * duration));
    const buffer = this.ctx.createBuffer(1, sampleCount, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(filterFreq, now);
    filter.Q.value = q;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(now);
  }

  select() {
    this.playTone(520, 740, 0.075, 'triangle', 0.09);
  }

  cancel() {
    this.playTone(380, 240, 0.08, 'sine', 0.07);
  }

  step() {
    this.playNoise(0.045, 420, 0.07, 1.8);
    this.playTone(135, 95, 0.05, 'triangle', 0.05);
  }

  sword() {
    this.playNoise(0.11, 1800, 0.13, 2.2);
    this.playTone(640, 190, 0.14, 'sawtooth', 0.1);
  }

  bow() {
    this.playTone(320, 620, 0.07, 'triangle', 0.09);
    this.playNoise(0.09, 2400, 0.08, 3.0, 0.03);
  }

  fire() {
    this.playNoise(0.28, 520, 0.16, 0.9);
    this.playTone(210, 80, 0.26, 'sawtooth', 0.08);
  }

  heal() {
    this.playTone(523.25, 523.25, 0.16, 'sine', 0.09, 0);
    this.playTone(659.25, 659.25, 0.18, 'sine', 0.09, 0.07);
    this.playTone(783.99, 1046.5, 0.24, 'triangle', 0.09, 0.14);
  }

  shield() {
    this.playTone(280, 420, 0.12, 'square', 0.07);
    this.playTone(420, 560, 0.14, 'triangle', 0.08, 0.06);
  }

  miss() {
    this.playNoise(0.12, 1100, 0.09, 2.0);
    this.playTone(290, 160, 0.12, 'sine', 0.06);
  }

  flank() {
    this.playTone(660, 880, 0.08, 'triangle', 0.08, 0);
    this.playTone(880, 1174, 0.11, 'sine', 0.07, 0.05);
  }

  defeatUnit() {
    this.playNoise(0.18, 280, 0.12, 1.1);
    this.playTone(170, 68, 0.22, 'sawtooth', 0.09);
  }

  telegraph() {
    this.playTone(110, 72, 0.35, 'sawtooth', 0.11);
    this.playTone(165, 110, 0.3, 'triangle', 0.08, 0.05);
  }

  victory() {
    const notes = [392, 493.88, 587.33, 783.99];
    notes.forEach((n, idx) => {
      this.playTone(n, n, 0.22, 'triangle', 0.11, idx * 0.095);
    });
  }

  defeat() {
    const notes = [330, 293.66, 261.63, 196];
    notes.forEach((n, idx) => {
      this.playTone(n, n * 0.96, 0.26, 'sawtooth', 0.08, idx * 0.12);
    });
  }
}
