// Web MIDI: controller in, one channel out per voice, and a learnable mapping.
// Adapted from Notia and Bum Notes.

import { PARAMS } from './engine.js';

export const CHANNELS = { you: 0, two: 1, three: 2, four: 3, over: 4 }; // MIDI channels 1 to 5
export const LOWEST = 48; // the bottom key here (C3)

export const ACTIONS = {
  'act:record': 'Record or finish a phrase', 'act:play': 'Play or stop', 'act:again': 'Different answer',
  'act:subject': 'Next subject', 'act:demo': 'Demo', 'act:tap': 'Tap tempo', 'act:panic': 'All notes off',
};
export const targetLabel = (t) => ACTIONS[t] ?? PARAMS[t]?.label ?? t;

// Control keys are "cc:<number>" or "note:<channel>:<number>". Pads are assumed to send
// notes 36 to 51 on channel 10, and the knobs and faders the MiniLab 3 factory numbers,
// which the MiniLab 37 is reported to share.
const PADS = [
  'act:record', 'act:play', 'act:again', 'style', 'side', 'busy', 'third', 'act:panic',
  'f1.on', 'f2.on', 'f3.on', 'f1.flip', 'f1.back', 'f1.speed', 'act:subject', 'act:demo',
];
export function defaults() {
  const map = {
    'cc:1': 'manners', 'cc:64': 'act:record', 'cc:7': 'volume',
    'cc:74': 'manners', 'cc:71': 'room', 'cc:76': 'f1.delay', 'cc:77': 'f1.interval',
    'cc:93': 'tempo', 'cc:18': 'tonic', 'cc:19': 'mode', 'cc:16': 'volume',
    'cc:82': 'you.vol', 'cc:83': 'two.vol', 'cc:85': 'three.vol', 'cc:17': 'four.vol',
  };
  PADS.forEach((t, i) => { map[`note:10:${36 + i}`] = t; });
  return map;
}

const STORE = 'fugue-state.midi.v1';

export class Midi {
  constructor(instrument) {
    this.inst = instrument;
    this.access = null;
    this.output = null;
    this.outputId = '';
    this.map = defaults();
    this.shift = 1; // octaves added: the controller's C2 to C5 becomes C3 to C6
    this.learning = null;
    this.findingLowest = false;
    this.held = new Map(); // "ch:note" -> how to let go of it
    this.onChange = () => {};
    this.onActivity = () => {};
    try {
      const saved = JSON.parse(localStorage.getItem(STORE) || 'null');
      if (saved?.map) this.map = saved.map;
      if (Number.isInteger(saved?.shift)) this.shift = saved.shift;
      if (typeof saved?.outputId === 'string') this.outputId = saved.outputId;
    } catch { /* no storage: use the defaults */ }
  }

  get supported() { return typeof navigator !== 'undefined' && 'requestMIDIAccess' in navigator; }

  save() {
    try { localStorage.setItem(STORE, JSON.stringify({ map: this.map, shift: this.shift, outputId: this.outputId })); } catch { /* fine without it */ }
  }

  // Call from a click. Resolves to an error message, or null.
  async connect() {
    if (!this.supported) return 'This browser cannot talk to MIDI keyboards. Chrome, Edge and Firefox on a computer can.';
    try {
      this.access = await navigator.requestMIDIAccess({ sysex: false });
    } catch (err) {
      return window.top !== window
        ? 'MIDI is blocked inside this preview. Open the page at its own address to use a controller.'
        : `The browser refused MIDI (${err.name}). Allow it in the site settings, then try again.`;
    }
    this.access.onstatechange = () => this.bindPorts();
    this.bindPorts();
    return null;
  }

  bindPorts() {
    for (const input of this.access.inputs.values()) {
      input.onmidimessage = (e) => this.receive(e.data);
      if (input.state === 'disconnected') this.letGo(); // unplugged mid-note
    }
    this.setOutput(this.outputId, false);
    this.onChange();
  }

  ports(kind) { return this.access ? [...this.access[kind].values()].filter((p) => p.state === 'connected') : []; }

  setOutput(id, notify = true) {
    const next = this.access?.outputs.get(id) ?? null;
    if (next !== this.output) this.allOff();
    this.outputId = id || '';
    this.output = next;
    this.save();
    if (notify) this.onChange();
  }

  reset() {
    this.map = defaults();
    this.shift = 1;
    this.learning = null;
    this.save();
    this.onChange();
  }

  setShift(n) { this.letGo(); this.shift = Math.max(-3, Math.min(4, n)); this.save(); this.onChange(); }
  findLowest() { this.findingLowest = !this.findingLowest; this.onChange(); }
  learn(target) { this.learning = target; this.onChange(); }
  unbind(control) { delete this.map[control]; this.save(); this.onChange(); }

  bind(control) {
    for (const [k, t] of Object.entries(this.map)) if (t === this.learning) delete this.map[k];
    this.map[control] = this.learning;
    this.learning = null;
    this.save();
    this.onChange();
  }

  letGo() {
    for (const release of this.held.values()) release();
    this.held.clear();
  }

  // ---- in ------------------------------------------------------------------

  receive(data) {
    const [status, d1, d2 = 0] = data;
    const kind = status & 0xf0;
    const ch = (status & 0x0f) + 1;
    if (kind === 0x90 && d2 > 0) this.noteIn(ch, d1, d2 / 127);
    else if (kind === 0x80 || kind === 0x90) { const id = `${ch}:${d1}`; this.held.get(id)?.(); this.held.delete(id); }
    else if (kind === 0xb0) this.ccIn(d1, d2 / 127);
    else if (kind === 0xe0) this.inst.setBend((((d2 << 7) | d1) - 8192) / 8192 * 2);
    else return;
    this.onActivity();
  }

  ccIn(cc, value) {
    if (this.learning) return this.bind(`cc:${cc}`);
    const target = this.map[`cc:${cc}`];
    if (!target) return;
    if (target.startsWith('act:')) this.inst.action(target.slice(4), value >= 0.5);
    else this.inst.setNormalized(target, value);
  }

  noteIn(ch, number, vel) {
    const control = `note:${ch}:${number}`;
    if (this.learning) return this.bind(control);
    const target = this.map[control];
    if (target) {
      if (target.startsWith('act:')) this.inst.action(target.slice(4), true);
      else this.inst.cycle(target);
      return;
    }
    if (ch === 10) return; // a pad with nothing on it
    if (this.findingLowest) {
      this.findingLowest = false;
      this.setShift(Math.round((LOWEST - number) / 12));
    }
    const note = number + this.shift * 12;
    if (note < 0 || note > 127) return;
    this.held.set(`${ch}:${number}`, () => this.inst.release(note));
    this.inst.play(note, vel);
  }

  // ---- out (this object is also a sink for the instrument) --------------------

  send(bytes, time) {
    if (!this.output) return;
    this.output.send(bytes, time === undefined ? undefined : performance.now() + Math.max(0, time - this.inst.clock.now()) * 1000);
  }

  noteOn(voice, note, vel, time) { this.send([0x90 | CHANNELS[voice], note, Math.max(1, Math.min(127, Math.round(vel * 127)))], time); }
  noteOff(voice, note, time) { this.send([0x80 | CHANNELS[voice], note, 0], time); }
  // A message already sent cannot be recalled, so the note is stopped as it starts.
  cancel(voice, note, start) { this.noteOff(voice, note, start + 0.002); }

  bend(semitones) {
    const v = Math.max(0, Math.min(16383, Math.round(8192 + (semitones / 2) * 8191)));
    for (const c of [CHANNELS.you, CHANNELS.over]) this.send([0xe0 | c, v & 0x7f, v >> 7]);
  }

  allOff() { for (const c of Object.values(CHANNELS)) this.send([0xb0 | c, 123, 0]); }
}
