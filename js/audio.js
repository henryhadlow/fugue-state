// Built-in synth: one sound per voice into a shared room. Plain Web Audio nodes.
// Adapted from Notia's synth, with sounds of its own.

const midiToHz = (n) => 440 * 2 ** ((n - 69) / 12);

// Oscillators (ratio is a frequency multiple), optional FM on the first, optional
// low-pass with a decaying envelope, optional vibrato, and an ADSR.
const SOUNDS = {
  pipe: { // a small organ flute
    oscs: [{ type: 'sine', gain: 1 }, { type: 'sine', ratio: 2, gain: 0.32 }, { type: 'sine', ratio: 3, gain: 0.12 }, { type: 'triangle', ratio: 4, gain: 0.05 }],
    chiff: 0.12, env: { a: 0.012, d: 0.2, s: 0.85, r: 0.12 }, gain: 0.42,
  },
  reed: { // somewhere between a bassoon and a crumhorn
    oscs: [{ type: 'sawtooth', gain: 0.55 }, { type: 'square', gain: 0.35, detune: 3 }],
    filter: { cutoff: 620, env: 900, decay: 0.18, q: 2.2 }, env: { a: 0.014, d: 0.3, s: 0.8, r: 0.09 }, gain: 0.34,
  },
  viol: {
    oscs: [{ type: 'sawtooth', detune: -5, gain: 0.5 }, { type: 'sawtooth', detune: 6, gain: 0.5 }],
    filter: { cutoff: 1500, env: 500, decay: 0.4, q: 0.6 }, vib: { rate: 5.2, depth: 9, delay: 0.25 },
    env: { a: 0.05, d: 0.5, s: 0.85, r: 0.22 }, gain: 0.26,
  },
  bell: {
    oscs: [{ type: 'sine', gain: 1 }, { type: 'sine', ratio: 2.76, gain: 0.18 }],
    fm: { ratio: 3.5, index: 1.4, decay: 0.7, sustain: 0.05 }, env: { a: 0.002, d: 1.8, s: 0, r: 0.5 }, gain: 0.4,
  },
  lute: {
    oscs: [{ type: 'sawtooth', gain: 0.55 }, { type: 'triangle', gain: 0.5 }],
    filter: { cutoff: 520, env: 4200, decay: 0.14, q: 1.6 }, env: { a: 0.002, d: 1.3, s: 0, r: 0.16 }, gain: 0.5,
  },
  kazoo: {
    oscs: [{ type: 'square', gain: 0.45 }, { type: 'sawtooth', ratio: 2, gain: 0.3, detune: 14 }],
    filter: { cutoff: 1700, env: 600, decay: 0.1, q: 5 }, vib: { rate: 7, depth: 26, delay: 0.08 },
    env: { a: 0.02, d: 0.2, s: 0.9, r: 0.07 }, gain: 0.22,
  },
};

const PAN = { you: 0.12, two: -0.4, three: 0.5, four: -0.12, over: 0.2 };
const soundOf = (v) => (v === 'over' ? 'you' : v);

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.live = new Set();
    this.sounds = {};
    this.room = 0.5;
    this.manners = 0;
  }

  get running() { return !!this.ctx && this.ctx.state === 'running'; }

  // Must be called from a click or key press.
  async start(state) {
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new Ctx({ latencyHint: 'interactive' });
      this.build();
      for (const v of ['you', 'two', 'three', 'four']) for (const k of ['vol', 'sound']) this.param(`${v}.${k}`, state[v][k]);
      for (const k of ['room', 'volume', 'manners']) this.param(k, state[k]);
    }
    if (this.ctx.state !== 'running') await this.ctx.resume();
    return this.running;
  }

  build() {
    const ctx = this.ctx;
    const gain = (v) => { const n = ctx.createGain(); n.gain.value = v; return n; };
    this.bendNode = ctx.createConstantSource();
    this.bendNode.offset.value = 0;
    this.bendNode.start();
    this.mix = gain(1);
    this.buses = {};
    for (const v of Object.keys(PAN)) {
      const pan = ctx.createStereoPanner();
      pan.pan.value = PAN[v];
      this.buses[v] = gain(0.6);
      this.buses[v].connect(pan).connect(this.mix);
    }
    this.send = gain(0.2);
    const reverb = ctx.createConvolver();
    reverb.buffer = this.impulse(3.4);
    const warm = ctx.createBiquadFilter();
    warm.type = 'highpass';
    warm.frequency.value = 180;
    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -10;
    this.limiter.ratio.value = 10;
    this.limiter.attack.value = 0.003;
    this.limiter.release.value = 0.15;
    this.master = gain(0.8);
    this.mix.connect(this.limiter);
    this.mix.connect(this.send).connect(warm).connect(reverb).connect(this.limiter);
    this.limiter.connect(this.master).connect(ctx.destination);
    this.meter = ctx.createAnalyser();
    this.meter.fftSize = 1024;
    this.master.connect(this.meter);
  }

  // The loudest sample just now, 0 to 1. Used to check the output really goes quiet.
  level() {
    if (!this.ctx) return 0;
    const data = new Float32Array(this.meter.fftSize);
    this.meter.getFloatTimeDomainData(data);
    return data.reduce((m, x) => Math.max(m, Math.abs(x)), 0);
  }

  impulse(seconds) {
    const { sampleRate } = this.ctx;
    const length = Math.floor(sampleRate * seconds);
    const buffer = this.ctx.createBuffer(2, length, sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let smooth = 0;
      for (let i = 0; i < length; i++) {
        const t = i / length;
        smooth += (Math.random() * 2 - 1 - smooth) * (0.65 - 0.5 * t); // darkens as it dies
        data[i] = smooth * (1 - t) ** 2.8 * Math.min(1, i / 500);
      }
    }
    return buffer;
  }

  param(path, value) {
    const [a, b] = path.split('.');
    if (b === 'sound') this.sounds[a] = value;
    if (path === 'room') this.room = value;
    if (path === 'manners') this.manners = value;
    if (!this.ctx) return;
    const glide = (p, v) => p.setTargetAtTime(v, this.ctx.currentTime, 0.04);
    if (b === 'vol') { glide(this.buses[a].gain, value * value); if (a === 'you') glide(this.buses.over.gain, value * value); }
    if (path === 'volume') glide(this.master.gain, value * value * 1.3);
    // A cathedral at one end of the knob, a carpeted snug at the other.
    if (path === 'room' || path === 'manners') glide(this.send.gain, this.room ** 2 * 1.5 * (1 - 0.8 * this.manners));
  }

  at(time) { return time === undefined ? this.ctx.currentTime : Math.max(this.ctx.currentTime, time); }

  noteOn(voice, note, vel, time) {
    if (!this.ctx) return;
    const n = this.make(voice, SOUNDS[this.sounds[soundOf(voice)]] ?? SOUNDS.pipe, note, vel, this.at(time));
    this.live.add(n);
  }

  noteOff(voice, note, time) {
    if (!this.ctx) return;
    for (const n of this.live) if (n.voice === voice && n.note === note && !n.released) return n.release(this.at(time));
  }

  // Take back a note that has been scheduled but has not started.
  cancel(voice, note, start) {
    if (!this.ctx) return;
    for (const n of this.live) if (n.voice === voice && n.note === note && Math.abs(n.start - start) < 0.002) n.kill();
  }

  allOff() {
    if (!this.ctx) return;
    for (const n of this.live) n.release(this.ctx.currentTime, 0.05);
  }

  bend(semitones) {
    if (this.ctx) this.bendNode.offset.setTargetAtTime(semitones * 100, this.ctx.currentTime, 0.012);
  }

  click(time, strong) {
    if (!this.ctx) return;
    const t = this.at(time);
    const osc = this.ctx.createOscillator();
    const amp = this.ctx.createGain();
    osc.frequency.value = strong ? 1900 : 1300;
    amp.gain.setValueAtTime(strong ? 0.12 : 0.07, t);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + 0.04);
    osc.connect(amp).connect(this.master);
    osc.start(t);
    osc.stop(t + 0.05);
  }

  make(voice, p, note, vel, t) {
    const ctx = this.ctx;
    const hz = midiToHz(note);
    const { a, d, s, r } = p.env;
    // Low notes need a little help on small speakers.
    const level = p.gain * (0.3 + 0.7 * vel * vel) * (note < 50 ? 1.25 : 1);
    const vca = ctx.createGain();
    vca.gain.setValueAtTime(0, t);
    vca.gain.linearRampToValueAtTime(level, t + a);
    vca.gain.setTargetAtTime(level * s, t + a, d / 3);
    let input = vca;
    if (p.filter) {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.Q.value = p.filter.q;
      const base = Math.min(16000, p.filter.cutoff * (1 + hz / 500));
      filter.frequency.setValueAtTime(Math.min(18000, base + p.filter.env * (0.35 + 0.65 * vel)), t);
      filter.frequency.setTargetAtTime(base, t, p.filter.decay / 3);
      filter.connect(vca);
      input = filter;
    }
    const sources = [];
    const bends = [];
    let wobble = null;
    if (p.vib) {
      const lfo = ctx.createOscillator();
      lfo.frequency.value = p.vib.rate;
      wobble = ctx.createGain();
      wobble.gain.setValueAtTime(0, t);
      wobble.gain.setTargetAtTime(p.vib.depth, t + p.vib.delay, 0.15);
      lfo.connect(wobble);
      lfo.start(t);
      sources.push(lfo);
    }
    p.oscs.forEach((o, i) => {
      const osc = ctx.createOscillator();
      osc.type = o.type;
      osc.frequency.value = hz * (o.ratio || 1);
      osc.detune.value = o.detune || 0;
      if (voice === 'you' || voice === 'over') { this.bendNode.connect(osc.detune); bends.push(osc.detune); }
      wobble?.connect(osc.detune);
      const amp = ctx.createGain();
      amp.gain.value = o.gain;
      osc.connect(amp).connect(input);
      osc.start(t);
      sources.push(osc);
      if (i === 0 && p.fm) {
        const m = ctx.createOscillator();
        m.frequency.value = hz * p.fm.ratio;
        const depth = ctx.createGain();
        const index = p.fm.index * hz * (0.3 + 0.7 * vel);
        depth.gain.setValueAtTime(index, t);
        depth.gain.setTargetAtTime(index * p.fm.sustain, t, p.fm.decay / 3);
        m.connect(depth).connect(osc.frequency);
        m.start(t);
        sources.push(m);
      }
    });
    if (p.chiff) { // the little breath at the front of an organ pipe
      const osc = ctx.createOscillator();
      const amp = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = hz * 5.02;
      amp.gain.setValueAtTime(p.chiff, t);
      amp.gain.setTargetAtTime(0, t, 0.018);
      osc.connect(amp).connect(input);
      osc.start(t);
      osc.stop(t + 0.15);
    }
    vca.connect(this.buses[voice]);

    const n = {
      voice, note, start: t, released: false,
      release: (when, fast) => {
        if (n.released) return;
        n.released = true;
        const rel = fast ?? r;
        const from = Math.max(when, t + a + 0.002); // let the attack finish first
        vca.gain.setTargetAtTime(0, from, rel / 3);
        for (const src of sources) src.stop(from + rel * 2.5 + 0.05);
      },
      kill: () => {
        n.released = true;
        vca.gain.cancelScheduledValues(0);
        vca.gain.value = 0;
        for (const src of sources) src.stop(Math.max(t, ctx.currentTime) + 0.01);
      },
    };
    sources[sources.length - 1].onended = () => {
      vca.disconnect();
      for (const b of bends) { try { this.bendNode.disconnect(b); } catch { /* already gone */ } }
      this.live.delete(n);
    };
    if (s === 0) for (const src of sources) src.stop(t + a + d * 2.5); // dies away by itself
    return n;
  }
}
