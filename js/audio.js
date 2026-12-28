// All sound is synthesised, so there are no audio files to load.
export class Sound {
  constructor() { this.ctx = null; this.enabled = true; }

  start() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!this.ctx) {
      const ctx = (this.ctx = new AC());
      this.out = ctx.createGain();
      this.out.connect(ctx.destination);
      this.motorGain = ctx.createGain();
      this.motorGain.gain.value = 0;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass'; filter.frequency.value = 2200;
      this.motorGain.connect(filter).connect(this.out);
      this.oscs = [1, 1.012, 1.51, 2.02].map((mult) => {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.connect(this.motorGain);
        o.start();
        return { o, mult };
      });
      this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    this.ctx.resume();
  }

  motor(armed, throttle) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.out.gain.value = this.enabled ? 1 : 0;
    this.motorGain.gain.setTargetAtTime(armed ? 0.025 + throttle * 0.045 : 0, t, 0.05);
    for (const { o, mult } of this.oscs) o.frequency.setTargetAtTime((110 + throttle * 420) * mult, t, 0.06);
  }

  burst(duration, volume, type, freq) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const f = this.ctx.createBiquadFilter();
    f.type = type; f.frequency.value = freq;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(volume, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + duration);
    src.connect(f).connect(g).connect(this.out);
    src.start(t);
    src.stop(t + duration);
  }

  strike() { this.burst(0.7, 0.9, 'lowpass', 400); this.burst(2.2, 0.25, 'highpass', 2000); }
  crash() { this.burst(0.9, 0.2, 'bandpass', 1800); }
}
