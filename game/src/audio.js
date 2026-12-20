// Skyline Run sound: everything is synthesised with WebAudio — a puttering
// piston engine, wind rush that grows with airspeed, ring chimes, a stall
// horn and a soft thud. No audio files, starts on the first user gesture.

export class FlightAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  ensure() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.9;
    this.master.connect(ctx.destination);

    // Engine: two detuned saws through a lowpass, pitch follows throttle.
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 420;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.oscA = ctx.createOscillator(); this.oscA.type = 'sawtooth';
    this.oscB = ctx.createOscillator(); this.oscB.type = 'square';
    const putter = ctx.createOscillator(); putter.type = 'sine';
    putter.frequency.value = 13;
    const putterGain = ctx.createGain(); putterGain.gain.value = 26;
    putter.connect(putterGain);
    putterGain.connect(this.oscA.frequency);
    putterGain.connect(this.oscB.frequency);
    this.oscA.connect(this.engineFilter);
    this.oscB.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain).connect(this.master);
    this.oscA.start(); this.oscB.start(); putter.start();

    // Wind: looped filtered noise, gain follows airspeed.
    const len = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) { last = last * 0.72 + (Math.random() * 2 - 1) * 0.28; data[i] = last * 1.6; }
    this.windSource = ctx.createBufferSource();
    this.windSource.buffer = buffer; this.windSource.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass'; this.windFilter.frequency.value = 700; this.windFilter.Q.value = 0.6;
    this.windGain = ctx.createGain(); this.windGain.gain.value = 0;
    this.windSource.connect(this.windFilter).connect(this.windGain).connect(this.master);
    this.windSource.start();
  }

  /** Per-frame: engine note from throttle, wind from speed, stall horn. */
  update(f, flying) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const rpm = flying ? 46 + f.throttle * 78 + f.speed * 0.22 : 0;
    this.oscA.frequency.setTargetAtTime(rpm, t, 0.08);
    this.oscB.frequency.setTargetAtTime(rpm * 0.5 + 2, t, 0.08);
    this.engineFilter.frequency.setTargetAtTime(300 + f.throttle * 650, t, 0.1);
    this.engineGain.gain.setTargetAtTime(flying ? 0.05 + f.throttle * 0.075 : 0, t, 0.12);
    this.windGain.gain.setTargetAtTime(flying ? Math.min(0.16, f.speed / 620) : 0, t, 0.15);
    this.windFilter.frequency.setTargetAtTime(420 + f.speed * 9, t, 0.15);
    if (flying && f.stalled && (!this.lastHorn || t - this.lastHorn > 0.85)) {
      this.lastHorn = t;
      this.tone(880, 0.16, 'square', 0.045);
    }
  }

  tone(freq, dur, type = 'sine', gain = 0.12, when = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + when;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type; osc.frequency.value = freq;
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(this.master);
    osc.start(t); osc.stop(t + dur + 0.02);
  }

  ring() { this.tone(1046, 0.28, 'sine', 0.14); this.tone(1568, 0.4, 'sine', 0.11, 0.09); }
  missed() { this.tone(330, 0.22, 'triangle', 0.1); this.tone(262, 0.3, 'triangle', 0.1, 0.12); }
  click() { this.tone(660, 0.07, 'triangle', 0.07); }
  landed() { [523, 659, 784, 1046].forEach((n, i) => this.tone(n, 0.42, 'triangle', 0.12, i * 0.13)); }
  crash() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(120, t);
    osc.frequency.exponentialRampToValueAtTime(38, t + 0.55);
    g.gain.setValueAtTime(0.3, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
    osc.connect(g).connect(this.master);
    osc.start(t); osc.stop(t + 0.65);
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.9;
    return this.muted;
  }
}
