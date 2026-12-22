// The instrument: settings, live answering, canon, looper and one queue of things due.
// It knows nothing about the page or Web Audio, so it runs under node for tests.

import { arrive, settle, fresh, plan, suspensionTo, lastWord, enforced } from './partner.js';
import { followNote, followBeat, misremember, render, INTERVALS, SPEEDS } from './canon.js';
import { MODES, consonant, mod, seeded } from './theory.js';
import { SUBJECTS } from './subjects.js';
import { Judge } from './judge.js';

export const VOICES = ['you', 'two', 'three', 'four', 'over'];
export const VOICE_NAMES = { you: 'You', two: 'Second', three: 'Third', four: 'Fourth', over: 'You, on top' };
const FOLLOWERS = [['f1', 'two'], ['f2', 'three'], ['f3', 'four']];
export const SOUND_NAMES = ['pipe', 'reed', 'viol', 'bell', 'lute', 'kazoo'];

const float = (min, max, label) => ({ type: 'float', min, max, label });
const int = (min, max, label) => ({ type: 'int', min, max, label });
const bool = (label) => ({ type: 'bool', label });
const pick = (options, label) => ({ type: 'enum', options, label });

// Every setting, by path. The page, saved state and MIDI Learn all go through this.
export const PARAMS = {
  'style': pick(['partner', 'canon'], 'Partner or canon'),
  'manners': float(0, 1, 'Manners'),
  'side': pick(['below', 'above'], 'Partner below or above'),
  'busy': pick(['one', 'two', 'free'], 'How busy'),
  'third': bool('Third voice'),
  'tonic': int(0, 11, 'Key'),
  'mode': pick(Object.keys(MODES), 'Mode'),
  'tempo': int(50, 180, 'Tempo'),
  'click': bool('Click'),
  'hints': bool('Hints on the keys'),
  'room': float(0, 1, 'Room'),
  'volume': float(0, 1, 'Volume'),
};
FOLLOWERS.forEach(([f], i) => {
  const n = `Follower ${i + 1}`;
  PARAMS[`${f}.on`] = bool(n);
  PARAMS[`${f}.delay`] = int(1, 16, `${n} delay`);
  PARAMS[`${f}.interval`] = pick(Object.keys(INTERVALS), `${n} interval`);
  PARAMS[`${f}.exact`] = bool(`${n} exact`);
  PARAMS[`${f}.flip`] = bool(`${n} upside down`);
  PARAMS[`${f}.back`] = bool(`${n} backwards`);
  PARAMS[`${f}.speed`] = pick(Object.keys(SPEEDS), `${n} speed`);
});
for (const v of ['you', 'two', 'three', 'four']) {
  PARAMS[`${v}.vol`] = float(0, 1, `${VOICE_NAMES[v]} level`);
  PARAMS[`${v}.sound`] = pick(SOUND_NAMES, `${VOICE_NAMES[v]} sound`);
}

export function defaultState() {
  const follower = (on, delay, interval) => ({ on, delay, interval, exact: false, flip: false, back: false, speed: 'normal' });
  return {
    style: 'partner', manners: 0, side: 'below', busy: 'two', third: false,
    tonic: 0, mode: 'major', tempo: 104, click: false, hints: true, room: 0.5, volume: 0.8,
    f1: follower(true, 4, 'octave down'), f2: follower(false, 8, 'fifth up'), f3: follower(false, 12, 'octave up'),
    you: { vol: 0.8, sound: 'pipe' }, two: { vol: 0.75, sound: 'reed' },
    three: { vol: 0.65, sound: 'viol' }, four: { vol: 0.6, sound: 'bell' },
  };
}

const LIVE_AHEAD = 0.03; // the partner commits to a note in a gap this late, so you can pre-empt it
const LOOP_AHEAD = 0.1; // canon and loops are known in advance
const PATIENCE = 0.04; // notes in the gaps sit a hair late, in case you are about to speak
const ANSWER_PARAMS = new Set(['manners', 'side', 'busy', 'third', 'tonic', 'mode', 'style']);

export class Instrument {
  // clock: { now() } in seconds, on the same timeline the sinks understand.
  constructor(clock, { rng = Math.random } = {}) {
    this.clock = clock;
    this.rng = rng;
    this.state = defaultState();
    this.sinks = [];
    this.listeners = new Map();
    this.judge = new Judge();
    this.cur = {}; // voice -> the note it is holding
    this.queue = []; // { t, ahead, tag, order, fn }
    this.serial = 0;
    this.roll = []; // everything heard lately, for the score
    this.marks = []; // intervals, for the score
    this.heldKey = null;
    this.youLast = null; // { note, end } so gaps can be judged against your last note
    this.resetPartner();
    this.gaps = [];
    this.lastOn = null;
    this.canon = null; // { start, axis } of the phrase being followed live
    this.takes = 0; // how many different answers have been asked for
    this.loop = { mode: 'stop', notes: [], length: 0, name: null, origin: 0, cursor: 0, tracks: [], plan: null };
    this.rec = [];
    this.demo = null;
    this.taps = [];
    this.nextClick = null;
  }

  // ---- plumbing ------------------------------------------------------------

  on(event, fn) {
    if (!this.listeners.has(event)) this.listeners.set(event, []);
    this.listeners.get(event).push(fn);
  }

  emit(event, ...args) { for (const fn of this.listeners.get(event) || []) fn(...args); }

  addSink(sink) { this.sinks.push(sink); }

  get(path) { return path.split('.').reduce((o, k) => o[k], this.state); }

  set(path, value) {
    const meta = PARAMS[path];
    if (!meta) return;
    if (meta.type === 'int' || meta.type === 'float') {
      value = Number(value);
      if (!Number.isFinite(value)) return;
      value = Math.max(meta.min, Math.min(meta.max, meta.type === 'int' ? Math.round(value) : value));
    } else if (meta.type === 'bool') value = !!value;
    else if (!meta.options.includes(value)) return;
    if (this.get(path) === value) return;
    const now = this.clock.now();
    const beat = this.beatAt(now);
    const keys = path.split('.');
    const leaf = keys.pop();
    keys.reduce((o, k) => o[k], this.state)[leaf] = value;

    if (path === 'tempo') {
      this.loop.origin = now - beat * this.spb(); // keep our place
      if (this.playing()) this.dropQueued('loop-on');
      if (this.playing()) this.loop.cursor = beat;
    } else if (path === 'click') this.nextClick = null;
    else if (path === 'style') this.switchStyle();
    else if (ANSWER_PARAMS.has(path) || /^f\d\./.test(path)) this.rethink();
    for (const s of this.sinks) s.param?.(path, value, this.state);
    this.emit('change', path, value);
  }

  setNormalized(path, x) {
    const meta = PARAMS[path];
    if (!meta) return;
    x = Math.max(0, Math.min(1, x));
    if (meta.type === 'bool') this.set(path, x >= 0.5);
    else if (meta.type === 'enum') this.set(path, meta.options[Math.min(meta.options.length - 1, Math.floor(x * meta.options.length))]);
    else this.set(path, meta.min + x * (meta.max - meta.min));
  }

  cycle(path) {
    const meta = PARAMS[path];
    if (meta?.type === 'bool') this.set(path, !this.get(path));
    else if (meta?.type === 'enum') this.set(path, meta.options[(meta.options.indexOf(this.get(path)) + 1) % meta.options.length]);
  }

  loadState(saved) {
    for (const path of Object.keys(PARAMS)) {
      let v;
      try { v = path.split('.').reduce((o, k) => o[k], saved); } catch { continue; }
      if (v !== undefined && v !== null) this.set(path, v);
    }
  }

  spb() { return 60 / this.state.tempo; }
  beatAt(time) { return (time - this.loop.origin) / this.spb(); }
  timeAt(beat) { return this.loop.origin + beat * this.spb(); }
  playing() { return this.loop.mode === 'play'; }
  key() { return { tonic: this.state.tonic, mode: this.state.mode }; }

  ctx(extra) {
    const s = this.state;
    return { m: s.manners, key: this.key(), side: s.side, busy: s.busy, third: s.third, rng: this.rng, ...extra };
  }

  // ---- voices ----------------------------------------------------------------
  // Each voice holds one note at most. Everything goes through here, so a note that
  // starts always has something that will stop it.

  voice(v, note, vel, t, info = {}) {
    const old = this.cur[v];
    if (old) {
      if (old.start > t + 1e-4) {
        for (const s of this.sinks) (s.cancel ?? s.noteOff).call(s, v, old.note, old.start);
        const i = this.roll.indexOf(old);
        if (i >= 0) this.roll.splice(i, 1);
      } else {
        for (const s of this.sinks) s.noteOff(v, old.note, t);
        old.end = t;
      }
      this.cur[v] = null;
    }
    if (note === null) return null;
    const n = { voice: v, note, vel, start: t, end: null, id: ++this.serial, ...info };
    for (const s of this.sinks) s.noteOn(v, note, vel, t);
    this.cur[v] = n;
    this.roll.push(n);
    if (this.roll.length > 600) this.roll.splice(0, 100);
    return n;
  }

  silence(v, id, t) {
    if (this.cur[v] && (id === undefined || this.cur[v].id === id)) this.voice(v, null, 0, t);
  }

  at(t, ahead, tag, fn, order = 1, extra = {}) {
    const item = { t, ahead, tag, fn, order, n: ++this.serial, ...extra };
    this.queue.push(item);
    return item;
  }

  dropQueued(...tags) { this.queue = this.queue.filter((q) => !tags.includes(q.tag)); }

  // ---- you -------------------------------------------------------------------

  play(note, vel = 0.8, time) {
    const t = time ?? this.clock.now();
    if (this.demo) this.stopDemo();
    this.heldKey = note;
    if (this.playing()) { this.voice('over', note, vel, t); return; }
    if (this.loop.mode === 'armed') this.startRecording(t);
    if (this.lastOn !== null) {
      const gap = t - this.lastOn;
      if (gap > 0.09 && gap < 2.2) this.gaps = [...this.gaps.slice(-3), gap];
    }
    const quiet = this.lastOn === null ? Infinity : t - Math.max(this.lastOn, this.youLast?.end ?? 0);
    this.lastOn = t;
    this.voice('you', note, vel, t);
    if (this.loop.mode === 'rec') this.rec.push({ note, vel, start: t, end: null });
    if (this.state.style === 'partner') this.answer(note, vel, t, quiet);
    else this.follow(note, vel, t, quiet);
    this.emit('play', note);
  }

  release(note, time) {
    if (this.heldKey !== note) return;
    this.heldKey = null;
    const t = time ?? this.clock.now();
    const open = this.rec[this.rec.length - 1];
    if (open && open.end === null) open.end = t;
    if (this.cur.over) { this.silence('over', undefined, t); return; }
    const mine = this.cur.you;
    if (!mine) return;
    this.youLast = { note, end: t };
    this.silence('you', mine.id, t);
    if (mine.echoes) this.releaseEchoes(mine, t);
    else if (this.state.style === 'partner') this.windDown(t);
    this.emit('play', null);
  }

  // How long your current note will probably last: the middle of your last few gaps.
  pulse() {
    if (!this.gaps.length) return this.spb();
    const g = [...this.gaps].sort((a, b) => a - b);
    return g[Math.floor(g.length / 2)];
  }

  // ---- partner ---------------------------------------------------------------

  resetPartner() {
    this.st = fresh();
    this.undo = null;
    this.lastFigure = 0;
  }

  // The instant you play: it answers in the same breath, from what has happened so far.
  answer(note, vel, t, quiet) {
    this.dropQueued('gap', 'rest', 'last');
    const two = this.cur.two;
    if (two && two.start > t + 1e-4) { // it was about to speak: you got in first
      this.silence('two', two.id, t);
      this.st = this.undo ?? this.st;
    }
    const span = this.pulse();
    if (quiet > Math.max(1.8, span * 3)) { this.resetPartner(); this.judge.reset(); }
    const res = arrive(this.st, note, this.ctx({ live: true, span, sounding: !!this.cur.two }));
    this.st = res.st;
    const holding = res.hold && this.cur.two?.note === res.me;
    if (res.me === null) this.silence('two', undefined, t);
    else if (!holding) this.voice('two', res.me, vel * 0.95, t, { kind: res.kind });
    else this.cur.two.kind = res.kind;
    if (res.third === null) this.silence('three', undefined, t);
    else if (this.cur.three?.note !== res.third) this.voice('three', res.third, vel * 0.8, t, { kind: 'answer' });
    this.comment(t, { youMoved: true, twoMoved: !holding, trick: res.trick });

    // Then what it means to do if you leave it a gap. Your next note cancels the rest.
    this.lastFigure = t;
    for (const f of res.figure) {
      const when = t + f.f * span + PATIENCE;
      this.lastFigure = when;
      this.at(when, LIVE_AHEAD, 'gap', (at) => {
        this.undo = this.st;
        this.st = this.st.me === null ? { ...this.st, me: f.me, kind: f.kind } : settle(this.st, f);
        this.voice('two', f.me, Math.min(1, vel * (f.loud ? 1.1 : 0.8)), at, { kind: f.kind });
        this.comment(at, { twoMoved: true });
      }, 1, { fill: f.fill });
    }
  }

  // You let go: finish the thought (never on a dissonance), then stop too.
  windDown(t) {
    const span = this.pulse();
    this.queue = this.queue.filter((q) => !(q.tag === 'gap' && q.fill && !this.needsFill()));
    const last = this.queue.filter((q) => q.tag === 'gap').reduce((a, q) => Math.max(a, q.t + span * 0.45), 0);
    const end = Math.max(t + Math.max(0.12, Math.min(0.6, span * 0.45)), last);
    this.dropQueued('rest');
    this.at(end, LIVE_AHEAD, 'rest', (at) => { this.silence('two', undefined, at); this.silence('three', undefined, at); });
    if (!enforced('turns', this.state.manners) && this.loop.mode === 'stop') {
      this.at(end + Math.max(0.7, span * 1.4), LIVE_AHEAD, 'last', (at) => this.haveLastWord(at, span));
    }
  }

  // A fill that is part way through a dissonance has to be allowed to finish.
  needsFill() {
    const me = this.cur.two?.note;
    return me !== undefined && this.st.kind === 'pass' && !consonant(me, this.st.you);
  }

  haveLastWord(t, span) {
    const notes = lastWord(this.st, { side: this.state.side });
    const step = Math.min(0.3, span * 0.5);
    this.emit('comment', { t, text: this.judge.say('lastword'), ok: false, rules: { turns: 'broken' }, voice: 'two' });
    for (const n of notes) this.at(t + n.f * step, LIVE_AHEAD, 'last', (at) => this.voice('two', n.me, 0.85, at, { kind: 'rude' }));
    this.at(t + 3.2 * step, LIVE_AHEAD, 'last', (at) => { this.silence('two', undefined, at); this.resetPartner(); });
  }

  comment(t, { youMoved = false, twoMoved = false, moved = null, trick = null } = {}) {
    const mine = this.cur.you;
    const you = mine?.note ?? (this.youLast && t - this.youLast.end < 1.5 ? this.youLast.note : null);
    if (you === null) return;
    const canon = this.state.style === 'canon';
    const watched = canon ? FOLLOWERS.map(([, v]) => v) : ['two'];
    let said = false;
    for (const v of watched) {
      const c = this.cur[v];
      if (!c) continue;
      const meMoved = moved ? moved.has(v) : twoMoved;
      if (!youMoved && !meMoved) continue;
      const verdict = this.judge.hear(you, c.note, { voice: v, kind: c.kind, trick: trick ?? (meMoved && c.trick === 'slip' ? 'slip' : null), youMoved, meMoved, canon, key: this.key(), side: canon ? null : this.state.side });
      this.marks.push({ t, voice: v, you, me: c.note, ...verdict });
      if (!said) { this.emit('comment', { t, voice: v, ...verdict }); said = true; }
    }
    if (this.marks.length > 300) this.marks.splice(0, 100);
  }

  // ---- canon, live -------------------------------------------------------------

  follow(note, vel, t, quiet) {
    const spb = this.spb();
    const waiting = this.queue.some((q) => q.tag === 'canon');
    if (!this.canon || (quiet > 2 * spb && !waiting)) { this.canon = { start: t, axis: note }; this.judge.reset(); }
    const you = this.cur.you;
    you.echoes = [];
    const u = (t - this.canon.start) / spb;
    for (const [name, v] of FOLLOWERS) {
      const f = this.state[name];
      if (!f.on || f.back) continue; // backwards needs a finished phrase
      const beat = followBeat(u, f);
      if (beat - u > 64) continue; // a half-speed follower can only fall so far behind
      const when = this.canon.start + beat * spb;
      const echo = { v, id: null, when, speed: SPEEDS[f.speed], block: SPEEDS[f.speed] > 1 };
      const right = followNote(note, this.canon.axis, f, this.key());
      const out = misremember(right, this.state.manners, this.rng(), this.key());
      const trick = out === right ? undefined : 'slip';
      echo.item = this.at(when, LOOP_AHEAD, 'canon', (at) => { echo.id = this.voice(v, out, vel * 0.9, at, { kind: 'canon', trick }).id; }, 1, { show: { voice: v, note: out } });
      you.echoes.push(echo);
    }
    this.comment(t, { youMoved: true, moved: new Set() });
  }

  releaseEchoes(mine, t) {
    const dur = t - mine.start;
    for (const e of mine.echoes) {
      const end = Math.max(t, e.when + Math.max(0.05, dur / e.speed));
      if (e.item.show) e.item.show.end = end;
      this.at(end, LOOP_AHEAD, 'canon', (at) => this.silence(e.v, e.id ?? -1, at), 0);
    }
  }

  switchStyle() {
    this.dropQueued('gap', 'rest', 'last', 'canon', 'loop-on', 'loop-off');
    const now = this.clock.now();
    for (const v of ['two', 'three', 'four']) this.silence(v, undefined, now);
    this.canon = null;
    if (this.cur.you) this.cur.you.echoes = null;
    this.resetPartner();
    this.judge.reset();
    if (this.playing()) {
      // Restart the phrase cleanly under the new management.
      this.startLoop(now + 0.05);
    }
  }

  // ---- hints -------------------------------------------------------------------

  // Keys worth trying next, among `keys`. In canon: those that agree with what the
  // followers are about to sing. As partner: those that set up a suspension.
  hints(keys) {
    const good = new Set();
    if (!this.state.hints || this.playing()) return good;
    const now = this.clock.now();
    if (this.state.style === 'canon') {
      const soon = now + Math.max(0.2, this.spb() * 0.6);
      const notes = [];
      for (const [, v] of FOLLOWERS) {
        const next = this.queue.filter((q) => q.show?.voice === v && q.t <= soon).sort((a, b) => b.t - a.t)[0];
        if (next) notes.push(next.show.note);
        else if (this.cur[v]) notes.push(this.cur[v].note);
      }
      if (notes.length) for (const k of keys) if (MODES[this.state.mode].includes(mod(k - this.state.tonic, 12)) && notes.every((n) => consonant(n, k))) good.add(k);
    } else if (this.state.busy === 'free' && this.cur.two && this.st.kind !== 'pass' && enforced('dissonance', this.state.manners)) {
      for (const k of keys) {
        const to = suspensionTo(this.st, k, this.key());
        const right = this.state.side === 'below' ? to < k : to > k;
        if (to !== null && right && Math.abs(to - k) <= 19 && Math.abs(k - this.st.you) <= 5 && MODES[this.state.mode].includes(mod(k - this.state.tonic, 12))) good.add(k);
      }
    }
    return good;
  }

  // What is already certain to sound soon, for the score.
  upcoming(until) {
    const out = [];
    for (const q of this.queue) if (q.show && q.t < until) out.push({ ...q.show, start: q.t, end: q.show.end ?? q.t + this.pulse() });
    if (this.playing()) {
      for (const tr of this.loop.tracks) {
        this.eachDue(tr, this.loop.cursor, this.beatAt(until), (beat, e) => out.push({ voice: tr.voice, note: e.note, start: this.timeAt(beat), end: this.timeAt(beat + e.dur) }));
      }
    }
    return out;
  }

  // ---- phrases -------------------------------------------------------------------

  record() {
    const L = this.loop;
    if (this.demo) this.stopDemo();
    if (L.mode === 'rec') return this.finish();
    if (L.mode === 'armed') { L.mode = 'stop'; return this.emit('loop'); }
    this.stop();
    L.mode = 'armed';
    this.rec = [];
    this.emit('loop');
  }

  startRecording(t) {
    this.loop.mode = 'rec';
    this.rec = [];
    if (this.state.click) this.nextClick = null;
    this.loop.origin = t;
    this.emit('loop');
  }

  // Close the phrase and go straight round again, now knowing how it goes.
  finish() {
    const now = this.clock.now();
    const spb = this.spb();
    for (const e of this.rec) if (e.end === null) e.end = now;
    const origin = this.loop.origin;
    let length = (now - origin) / spb;
    if (this.state.click) length = Math.max(1, Math.round(length)); // in time with the click
    length = Math.max(length, 0.5);
    const notes = this.rec
      .map((e) => ({ beat: (e.start - origin) / spb, dur: Math.max(0.05, (e.end - e.start) / spb), note: e.note, vel: e.vel }))
      .filter((e) => e.beat < length - 0.02);
    this.rec = [];
    if (!notes.length) { this.loop.mode = 'stop'; return this.emit('loop'); }
    for (let i = 0; i < notes.length; i++) notes[i].dur = Math.min(notes[i].dur, (notes[i + 1]?.beat ?? length) - notes[i].beat);
    this.quiet();
    Object.assign(this.loop, { notes, length, name: 'Your phrase' });
    this.takes = 1;
    this.startLoop(Math.max(now + 0.03, origin + length * spb));
  }

  load(id, { play = true } = {}) {
    const s = SUBJECTS.find((x) => x.id === id);
    if (!s) return;
    this.stop();
    this.set('tonic', s.tonic);
    this.set('mode', s.mode);
    this.set('tempo', s.tempo);
    this.set('f1.delay', s.delay);
    Object.assign(this.loop, { notes: s.notes, length: s.length, name: s.name, subject: s.id });
    this.takes = 1;
    if (play) this.startLoop(this.clock.now() + 0.06);
    else this.emit('loop');
  }

  nextSubject() {
    const i = SUBJECTS.findIndex((s) => s.id === this.loop.subject);
    this.load(SUBJECTS[(i + 1) % SUBJECTS.length].id);
  }

  toggle() {
    if (this.demo) return this.stopDemo();
    if (this.loop.mode === 'rec') return this.finish();
    if (this.playing()) return this.stop();
    if (this.loop.notes.length) this.startLoop(this.clock.now() + 0.05);
  }

  startLoop(t) {
    const L = this.loop;
    this.quiet();
    L.mode = 'play';
    L.origin = t;
    L.cursor = 0;
    L.passes = 0;
    this.judge.reset();
    this.nextClick = null;
    L.plan = null;
    this.buildTracks();
    this.emit('loop');
    this.tick();
  }

  buildTracks() {
    const L = this.loop;
    L.tracks = [{ voice: 'you', events: L.notes, period: L.length, offset: 0 }];
    if (this.state.style === 'canon') {
      const rng = seeded(this.seed()); // the same slips each time round, so they sound meant
      for (const [name, voice] of FOLLOWERS) {
        const f = this.state[name];
        if (f.on) L.tracks.push({ voice, ...render(L.notes, L.length, f, this.key(), { manners: this.state.manners, rng }) });
      }
      return;
    }
    L.plan = plan(L.notes, L.length, this.ctx({ spb: this.spb() }), { seed: this.seed() });
    this.addPlan(L.plan, 0);
  }

  seed() { return 1 + this.takes * 101 + Math.round(this.state.manners * 1000); }

  addPlan(p, from) {
    const L = this.loop;
    for (const tr of L.tracks) if (tr.planned && tr.until === undefined) tr.until = from;
    for (const [voice, events] of [['two', p.two], ['three', p.three]]) {
      L.tracks.push({ voice, events, period: L.length, offset: 0, from, planned: true });
    }
  }

  // A different answer to the same line, joining smoothly at the next note.
  again() {
    this.takes++;
    if (!this.playing()) {
      if (this.loop.notes.length) this.startLoop(this.clock.now() + 0.05);
      return;
    }
    if (this.state.style === 'partner') this.replan(this.loop.plan);
    this.emit('loop');
  }

  // A setting changed that alters the answer.
  rethink() {
    if (!this.playing()) return;
    if (this.state.style === 'partner') { this.pendingThink = true; return; } // at most once a tick
    const now = this.clock.now();
    this.dropQueued('loop-on');
    this.loop.cursor = Math.max(0, this.beatAt(now));
    const live = new Set();
    this.buildTracks();
    for (const tr of this.loop.tracks) live.add(tr.voice);
    for (const v of ['two', 'three', 'four']) if (!live.has(v)) this.silence(v, undefined, now);
  }

  replan(avoid = null) {
    const L = this.loop;
    const at = Math.max(L.cursor, this.beatAt(this.clock.now())) + 0.3 / this.spb();
    let start = null;
    L.notes.forEach((e, i) => {
      const pass = Math.max(0, Math.ceil((at - e.beat) / L.length));
      const beat = e.beat + pass * L.length;
      if (!start || beat < start.beat) start = { beat, i };
    });
    const old = L.plan;
    L.plan = plan(L.notes, L.length, this.ctx({ spb: this.spb() }), { start: start.i, init: old?.states[start.i] ?? null, avoid, seed: this.seed() });
    // Drop anything an earlier change queued up but which has not begun.
    L.tracks = L.tracks.filter((tr) => !tr.planned || tr.from <= L.cursor);
    for (const tr of L.tracks) if (tr.planned && tr.until > L.cursor) tr.until = undefined;
    this.addPlan(L.plan, start.beat);
  }

  eachDue(tr, from, to, fn) {
    for (const e of tr.events) {
      const first = tr.offset + e.beat;
      let pass = Math.max(0, Math.ceil((from - first) / tr.period - 1e-9));
      for (; ; pass++) {
        const beat = first + pass * tr.period;
        if (beat >= to - 1e-9) break;
        if (tr.from !== undefined && beat < tr.from - 1e-6) continue;
        if (tr.until !== undefined && beat >= tr.until - 1e-6) break;
        fn(beat, e);
      }
    }
  }

  tickLoop(horizon) {
    const L = this.loop;
    if (!this.playing()) return;
    if (this.pendingThink) { this.pendingThink = false; this.replan(); }
    const to = this.beatAt(horizon);
    if (to <= L.cursor) return;
    const order = { you: 1, two: 2, three: 3, four: 4 };
    for (const tr of L.tracks) {
      this.eachDue(tr, L.cursor, to, (beat, e) => {
        const t = this.timeAt(beat);
        this.at(t, LOOP_AHEAD, 'loop-on', (at) => {
          const n = this.voice(tr.voice, e.note, Math.min(1, e.vel), at, { kind: e.kind, trick: e.trick });
          this.at(at + e.dur * this.spb() - 0.012, LOOP_AHEAD, 'loop-off', (off) => {
            if (tr.voice === 'you') this.youLast = { note: n.note, end: off };
            this.silence(tr.voice, n.id, off);
          }, 0);
          for (const tie of e.tied ?? []) {
            const later = mod(tie.beat - e.beat, L.length) * this.spb();
            this.at(at + later, LOOP_AHEAD, 'loop-off', () => { if (this.cur.two?.id === n.id) n.kind = tie.kind; }, 0.5);
          }
        }, order[tr.voice]);
      });
    }
    L.cursor = to;
    L.tracks = L.tracks.filter((tr) => tr.until === undefined || tr.until > to);
    const passes = Math.floor(this.beatAt(this.clock.now()) / L.length);
    if (passes !== L.passes && passes >= 0) {
      L.passes = passes;
      this.emit('pass', passes);
      if (this.demo) this.demoPass(passes);
    }
  }

  position() {
    const L = this.loop;
    if (!this.playing() || !L.length) return null;
    return mod(this.beatAt(this.clock.now()), L.length) / L.length;
  }

  stop() {
    this.loop.mode = 'stop';
    this.loop.tracks = [];
    this.pendingThink = false;
    this.quiet();
    this.emit('loop');
  }

  // Everything off, nothing pending.
  quiet() {
    this.queue = [];
    const now = this.clock.now();
    for (const v of VOICES) this.silence(v, undefined, now);
    this.heldKey = null;
    this.youLast = null;
    this.lastOn = null;
    this.canon = null;
    this.resetPartner();
    this.judge.reset();
  }

  panic() {
    this.demo = null;
    this.stop();
    for (const s of this.sinks) s.allOff?.();
  }

  // ---- demo ------------------------------------------------------------------------

  // The same four bars three times, with the knob going downhill.
  startDemo() {
    if (this.demo) return this.stopDemo();
    const was = JSON.parse(JSON.stringify(this.state));
    this.demo = { was };
    this.set('style', 'partner');
    this.set('manners', 0);
    this.set('busy', 'free');
    this.set('side', 'below');
    this.set('third', false);
    this.load('stairs');
    this.emit('demo', 0);
  }

  demoPass(n) {
    if (n === 1) this.set('manners', 0.66);
    else if (n === 2) this.set('manners', 1);
    else if (n >= 3) return this.stopDemo();
    if (n) this.emit('demo', n);
  }

  stopDemo() {
    const { was } = this.demo;
    this.demo = null;
    this.stop();
    this.loadState(was);
    this.emit('demo', null);
  }

  // ---- named actions, for pads and keys -----------------------------------------------

  action(name, on) {
    if (name === 'panic') { if (on) this.panic(); return; }
    if (!on) return;
    if (name === 'record') this.record();
    else if (name === 'play') this.toggle();
    else if (name === 'again') this.again();
    else if (name === 'subject') this.nextSubject();
    else if (name === 'demo') this.startDemo();
    else if (name === 'tap') this.tap();
  }

  tap() {
    const now = this.clock.now();
    this.taps = [...this.taps.filter((t) => now - t < 2.5), now];
    if (this.taps.length > 1) this.set('tempo', 60 / ((now - this.taps[0]) / (this.taps.length - 1)));
  }

  setBend(semitones) { for (const s of this.sinks) s.bend?.(semitones); }

  // ---- the clock -------------------------------------------------------------------------

  // Call every 25 ms or so.
  tick() {
    const now = this.clock.now();
    this.tickLoop(now + LOOP_AHEAD);
    for (;;) {
      const due = this.queue.filter((q) => q.t < now + q.ahead);
      if (!due.length) break;
      due.sort((a, b) => a.t - b.t || a.order - b.order || a.n - b.n);
      const t = due[0].t;
      const batch = due.filter((q) => q.t - t < 1e-4).sort((a, b) => a.order - b.order || a.n - b.n);
      const taken = new Set(batch);
      this.queue = this.queue.filter((q) => !taken.has(q));
      const before = { ...this.cur };
      const when = Math.max(t, now);
      for (const q of batch) q.fn(when);
      // Loops and canons are judged once everything at that moment has moved.
      if (batch.some((q) => q.tag === 'loop-on' || q.tag === 'canon')) {
        const moved = new Set(VOICES.filter((v) => this.cur[v] && this.cur[v] !== before[v]));
        if (moved.size) this.comment(when, { youMoved: moved.has('you'), moved, twoMoved: moved.has('two'), trick: moved.has('two') && this.state.style === 'partner' ? this.cur.two?.trick : null });
      }
    }
    if (this.state.click && (this.playing() || this.loop.mode !== 'stop' || this.state.style === 'canon')) {
      if (this.nextClick === null) this.nextClick = Math.ceil(this.beatAt(now) - 1e-6);
      while (this.timeAt(this.nextClick) < now + LOOP_AHEAD) {
        for (const s of this.sinks) s.click?.(this.timeAt(this.nextClick), mod(this.nextClick, 4) === 0);
        this.nextClick++;
      }
    }
  }
}
