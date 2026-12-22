// The counterpoint partner. Pure: given what has sounded and the note you just
// played, it picks its note, and what (if anything) to do before your next one.
//
// It never sees your next note, so everything it does has to be escapable:
//  - on your note it always lands on a consonance, or holds a prepared suspension;
//  - a passing dissonance is only ever a step away from safety, whatever you
//    play next (five neighbouring semitones always contain a consonance; the one
//    exception, back-to-back octaves, is why it will not pass out of an octave).

import { mod, consonant, perfect, imperfect, agree, allowed, inKey, seeded } from './theory.js';

// In the order the knob drops them. `drop` is the knob position (0 to 1) at which
// each one goes. Hard rules are absolute until then; the rest are strong habits.
export const RULES = [
  { id: 'recover', drop: 0.10, name: 'Climb back after a leap' },
  { id: 'contrary', drop: 0.18, name: 'Go the other way' },
  { id: 'direct', drop: 0.26, hard: true, name: 'No sliding into a fifth or octave' },
  { id: 'leap', drop: 0.34, hard: true, name: 'No ugly leaps' },
  { id: 'parallel', drop: 0.42, hard: true, name: 'No parallel fifths or octaves' },
  { id: 'suspension', drop: 0.50, hard: true, name: 'Prepare suspensions, resolve them down' },
  { id: 'dissonance', drop: 0.56, hard: true, name: 'Dissonance only in passing' },
  { id: 'clash', drop: 0.62, hard: true, name: 'Agree on the beat' },
  { id: 'cross', drop: 0.70, name: 'Stay on your own side' },
  { id: 'turns', drop: 0.74, name: 'Wait your turn' },
  { id: 'key', drop: 0.82, hard: true, name: 'Stay in the key' },
];
const DROP = Object.fromEntries(RULES.map((r) => [r.id, r.drop]));
export const enforced = (id, manners) => manners < DROP[id];

export const STAGES = [
  [0, 'Palestrina'], [0.1, 'Choir practice'], [0.26, 'Village organist'], [0.42, 'Folk club'],
  [0.56, 'Jazz trio'], [0.7, 'Family Christmas'], [0.86, 'Pub argument'],
];
export const stageName = (m) => STAGES.filter(([at]) => m >= at).pop()[1];

const WEIGHT = { recover: 2.2, contrary: 1.3, direct: 1000, leap: 1000, parallel: 1000, clash: 1000, cross: 9, key: 1000 };
// How much it starts to enjoy breaking a rule once that rule has gone.
const RELISH = { recover: 0, contrary: 0.4, direct: 0.3, leap: 0.6, parallel: 1.6, clash: 3.4, cross: 0.3, key: 1.6 };

const LEAPS = new Set([0, 1, 2, 3, 4, 5, 7, 8, 12]);
const LOW = 28;
const HIGH = 98;
const sign = Math.sign;

export const fresh = () => ({
  you: null, me: null, kind: null, move: 0, // what is sounding, and how I got here
  last: null, // the last pair heard, { you, me }
  arr: null, // the pair on your last note
  recent: [], yours: [], // my last few notes, and yours
  sus: 0, trick: null, third: null, thirdLast: null, thirdArr: null,
});

function uglyLeap(from, to, key) {
  if (!LEAPS.has(Math.abs(to - from))) return true;
  if (key.mode === 'major') return false;
  // From the minor sixth to the raised seventh is an augmented second.
  const a = mod(from - key.tonic, 12);
  const b = mod(to - key.tonic, 12);
  const odd = (x, y) => (a === x && b === y) || (a === y && b === x);
  return odd(8, 11);
}

const twins = (prev, you, me) => !!prev && prev.you !== you && prev.me !== me
  && perfect(prev.you, prev.me) && perfect(you, me)
  && Math.abs(prev.you - prev.me) % 12 === Math.abs(you - me) % 12;

// Every rule that answering `you` with `me` would break.
export function broken(st, you, me, { key, side }) {
  const out = [];
  if (!consonant(you, me)) out.push('clash');
  if (!allowed(me, you, key)) out.push('key');
  if (side === 'below' ? me > you : me < you) out.push('cross');
  if (!st.last || st.me === null) return out;
  const up = sign(you - st.last.you);
  const mine = sign(me - st.me);
  if (twins(st.last, you, me) || twins(st.arr, you, me)) out.push('parallel');
  if (up && up === mine) {
    out.push('contrary');
    if (perfect(you, me)) out.push('direct');
  }
  if (uglyLeap(st.me, me, key)) out.push('leap');
  if (Math.abs(st.move) > 4 && !(mine === -sign(st.move) && Math.abs(me - st.me) <= 2)) out.push('recover');
  return out;
}

function ruleCost(ids, m, mood = 1) {
  let c = 0;
  for (const id of ids) {
    c += m < DROP[id] ? WEIGHT[id] : -mood * RELISH[id] * ((m - DROP[id]) / (1 - DROP[id]) + 0.25);
  }
  return c;
}

const leapCost = (n) => [0.9, 0, 0, 0.6, 0.7, 1.2, 2, 1.5, 2.3, 2.6, 3, 3, 2.1][Math.min(12, n)] + Math.max(0, n - 12) * 0.4;

function taste(st, you, me, { m, side }) {
  const gap = Math.abs(you - me);
  const calm = 1 - m; // taste matters less as manners go
  let c = 0;
  if (st.me === null) {
    // Openings: a perfect interval, not too far away.
    return (perfect(you, me) ? 0 : 1) + (gap === 0 ? 2.5 : 0) + Math.abs(gap - 12) * 0.12;
  }
  c += leapCost(Math.abs(me - st.me)) * (0.35 + 0.65 * calm);
  if (perfect(you, me)) c += (gap % 12 === 0 ? 1.5 : 0.8) * calm;
  if (gap === 0) c += 2.5 * calm;
  if (gap < 3) c += 0.6;
  c += Math.max(0, gap - 16) * 0.28;
  if (st.last && gap === Math.abs(st.last.you - st.last.me)) c += 0.35;
  for (const n of st.recent.slice(-4)) if (n === me) c += 0.45;
  if (side === 'below' && me < 36) c += (36 - me) * 0.2;
  if (side === 'above' && me > 88) c += (me - 88) * 0.2;
  return c;
}

const isPassing = (kind) => kind === 'pass' || kind === 'sus';

// Notes a step away that belong to the key (or can be borrowed).
function steps(from, you, key) {
  return [-2, -1, 1, 2].map((d) => from + d)
    .filter((n) => allowed(n, you, key))
    .filter((n) => !(key.mode !== 'major' && [n, from].some((x) => mod(x - key.tonic, 12) === 11) && [n, from].some((x) => mod(x - key.tonic, 12) === 10)))
    .filter((n) => !uglyLeap(from, n, key));
}

// Would holding `me` while you move to `you` make a proper suspension?
export function suspensionTo(st, you, key) {
  const x = st.me;
  if (x === null || st.you === null || st.you === you) return null;
  if (!consonant(st.you, x) || consonant(you, x) || !allowed(x, you, key)) return null;
  const below = steps(x, you, key).filter((n) => n < x && imperfect(n, you));
  return below.length ? Math.max(...below) : null;
}

/*
 * You played `you`. ctx:
 *   m       manners, 0 (Palestrina) to 1 (pub)
 *   key     { tonic, mode }
 *   side    'below' or 'above' you
 *   busy    'one', 'two' or 'free'
 *   span    how long your note is expected to last, in seconds
 *   live    true when your next note is a guess (adds a way out of every risk)
 *   sounding  false if the partner has gone quiet, so there is nothing to hold
 *   third   whether to add a third voice
 *   rng     random numbers
 * Returns { me, hold, kind, say, figure, third, cost, st }. `figure` lists what to
 * do before your next note: { f: fraction of span, me, kind }.
 */
export function arrive(st, you, ctx) {
  const { m, key, rng, busy } = ctx;
  const noise = () => rng() * (0.5 + 2.2 * m);
  let res = null;

  if (m >= 0.6 && st.you !== null && rng() < Math.min(0.62, (m - 0.56) * 1.5)) res = gambit(st, you, ctx);

  const stuck = st.me !== null && isPassing(st.kind) && m < DROP.dissonance;
  if (!res && stuck) {
    // Mid-dissonance. Step out of it, or stay if your note has put it right.
    const options = [0, -1, 1, -2, 2].map((d) => st.me + d);
    let best = null;
    for (const me of options) {
      const bad = broken(st, you, me, ctx).filter((id) => id !== 'leap');
      if (bad.includes('clash') || bad.includes('parallel') || bad.includes('direct')) continue;
      let c = noise() * 0.3 + (bad.includes('key') ? 25 : 0) + (bad.includes('cross') ? 2 : 0);
      if (st.kind === 'sus') c += me < st.me ? 0 : me === st.me ? 1.5 : 7;
      else c += me === st.me ? 1.4 : sign(me - st.me) === sign(st.move) ? 0 : 0.6;
      if (!best || c < best.c) best = { me, c };
    }
    if (best) res = { me: best.me, hold: best.me === st.me, kind: 'out', cost: best.c };
  }

  if (!res && busy === 'free' && ctx.sounding !== false && !stuck && st.sus < 3 && ctx.span > 0.22) {
    const to = suspensionTo(st, you, key);
    if (to !== null && Math.abs(to - you) <= 19 && (ctx.side === 'below' ? to < you : to > you) && rng() < 0.8 - m * 0.4) {
      res = { me: st.me, hold: true, kind: 'sus', to, cost: -1.6 };
    }
  }

  if (!res) {
    let best = null;
    const mood = rng() < 0.65 ? 1 : 0; // nobody argues with every single word
    for (let me = LOW; me <= HIGH; me++) {
      if (m < DROP.clash && !consonant(you, me)) continue;
      const bad = broken(st, you, me, ctx);
      let rc = ruleCost(bad, m, mood);
      // Borrowing a note from outside the key beats breaking anything else.
      if (bad.includes('key') && m < DROP.key) rc -= 900;
      const c = rc + taste(st, you, me, ctx) + noise() + (ctx.nudge?.(me) ?? 0);
      if (!best || c < best.c) best = { me, c };
    }
    res = { me: best.me, hold: false, kind: 'answer', cost: best.c };
  }

  const next = {
    ...st, you, trick: res.trick ?? null,
    yours: [...st.yours.slice(-5), you],
    sus: res.kind === 'sus' ? st.sus + 1 : 0,
  };
  if (res.me !== null) {
    next.move = st.me === null ? 0 : res.me - st.me || (res.hold ? st.move : 0);
    next.me = res.me;
    next.kind = res.kind;
    next.last = { you, me: res.me };
    next.arr = next.last;
    if (!res.hold) next.recent = [...st.recent.slice(-5), res.me];
  }

  let third = null;
  if (ctx.third) third = thirdVoice(st, next, res, ctx);
  next.third = third;
  if (third !== null) next.thirdLast = third;
  next.thirdArr = third === null ? null : { you, two: next.me, me: third };

  const figure = res.figure ?? makeFigure(next, res, ctx);
  return { ...res, figure, third, st: next };
}

// One of the figure's notes has now sounded.
export function settle(st, note) {
  return {
    ...st, me: note.me, kind: note.kind, move: note.me - st.me,
    last: { you: st.you, me: note.me }, recent: [...st.recent.slice(-5), note.me],
  };
}

// ---- between your notes -------------------------------------------------------

function slots(ctx) {
  const { busy, span, rng, live, m } = ctx;
  if (busy === 'one' || span * 0.5 < 0.1) return [];
  if (busy === 'two') return [0.5];
  const r = rng();
  if (!live && span > 1.5) {
    const n = Math.min(12, Math.round(span / 0.4));
    const out = [];
    for (let i = 1; i < n; i++) if (rng() < 0.7) out.push(i / n);
    return out;
  }
  if (span < 0.36) return r < 0.6 - m * 0.4 ? [] : [0.5];
  if (r < 0.2 - m * 0.1) return [];
  if (r < 0.5) return [0.5];
  if (r < 0.75) return [0.5, 0.75];
  if (r < 0.85) return [0.75];
  return [0.25, 0.5, 0.75];
}

function makeFigure(st, res, ctx) {
  const { key, side, m, rng, live, busy } = ctx;
  const { you } = st;
  const others = st.third === null ? [you] : [you, st.third];
  const fine = (n) => consonant(n, you) && (m >= DROP.clash || agree([...others, n]));
  const mine = (n) => (side === 'below' ? n < you : n > you) && n >= LOW && n <= HIGH;
  const out = [];
  if (st.me === null || res.me === null) return out;

  let cur = st.me;
  let dir = sign(st.move) || (rng() < 0.5 ? 1 : -1);
  let list = slots(ctx);
  if (res.kind === 'sus') {
    out.push({ f: 0.5, me: res.to, kind: 'resolve' });
    cur = res.to;
    dir = -1;
    list = list.filter((f) => f > 0.7 && !live);
  }
  // Passing out of an octave could force a second octave on your next note.
  const mayPass = m >= DROP.parallel || !st.arr || Math.abs(st.arr.you - st.arr.me) % 12 !== 0;
  const smooth = m < DROP.dissonance;

  const move = (f) => {
    const passing = !fine(cur);
    const options = [];
    for (const n of steps(cur, you, key)) {
      if (!mine(n) && smooth) continue;
      const ok = fine(n);
      if (!ok && (passing || !mayPass) && smooth) continue;
      options.push({ n, c: (sign(n - cur) === dir ? 0 : 0.9) + (ok ? 0.3 : 0) });
    }
    if (!passing || !smooth) {
      for (const d of [3, 4, 5, 7, 8, 12]) {
        for (const n of [cur - d, cur + d]) {
          if (!mine(n) || !allowed(n, you, key) || !fine(n) || uglyLeap(cur, n, key)) continue;
          options.push({ n, c: 1 + d * 0.22 });
        }
      }
    }
    let best = null;
    for (const o of options) {
      if (Math.abs(st.move) > 4 && out.length === 0 && sign(o.n - cur) === sign(st.move)) o.c += 1.5;
      if (Math.abs(o.n - you) > 21) o.c += 1.5;
      if (out.length > 1 && out[out.length - 2].me === o.n) o.c += 0.8;
      o.c += rng() * (0.9 + m);
      if (!best || o.c < best.c) best = o;
    }
    if (!best) return false;
    dir = sign(best.n - cur);
    cur = best.n;
    out.push({ f, me: cur, kind: fine(cur) ? 'move' : 'pass' });
    return true;
  };

  for (const f of list) if (!move(f)) break;
  if (live) {
    // Your next note may never come, so never leave a dissonance hanging.
    if (!fine(cur)) move(1.35);
    // Hold a note for long enough and it starts to fill the silence.
    if (busy === 'free' && ctx.span > 0.25) {
      for (const f of [2, 2.5, 3, 3.5, 4]) { if (!move(f)) break; out[out.length - 1].fill = true; }
      if (!fine(cur) && move(4.5)) out[out.length - 1].fill = true;
    }
  }
  return out;
}

// ---- the third voice ------------------------------------------------------------

// Plays one note per note of yours, on your other side. If nothing legal is left it
// keeps quiet, which is more than can be said for most people.
function thirdVoice(st, next, res, ctx) {
  const { m, key, side, rng } = ctx;
  const { you } = next;
  if (next.me === null) return null;
  if (m >= 0.78 && st.you !== null) return Math.min(HIGH, st.you + (side === 'below' ? 12 : -12)); // still on your last point
  const two = res.kind === 'sus' ? res.to : next.me;
  const was = st.thirdLast;
  const other = { key, side: side === 'below' ? 'above' : 'below' };
  let best = null;
  for (let n = Math.max(LOW, you - 24); n <= Math.min(HIGH, you + 24); n++) {
    if (side === 'below' ? n <= you : n >= you) continue;
    if (m < DROP.clash ? !agree([you, two, n]) : !consonant(you, n)) continue;
    if (mod(n - two, 12) === 0 && res.kind === 'sus') continue;
    if (m < DROP.key && !allowed(n, you, key)) continue;
    if (st.third !== null && st.thirdArr) {
      // Watch both pairs: with you, and with the second voice.
      const vsYou = { me: was, move: 0, last: { you: st.last?.you ?? st.you, me: was }, arr: { you: st.thirdArr.you, me: was } };
      const vsTwo = { me: was, move: 0, last: { you: st.last?.me ?? st.me, me: was }, arr: { you: st.thirdArr.two, me: was } };
      const bad = [...broken(vsYou, you, n, other), ...broken(vsTwo, next.me, n, other)];
      if (['parallel', 'direct', 'leap'].some((id) => m < DROP[id] && bad.includes(id))) continue;
    }
    let c = rng() * 0.8 + Math.max(0, Math.abs(n - you) - 12) * 0.25 + (Math.abs(n - you) < 3 ? 1 : 0);
    if (was !== null) c += leapCost(Math.abs(n - was)) * 1.2;
    if (mod(n - you, 12) === 0) c += 2;
    if (mod(n - two, 12) === 0) c += 1.4;
    if (!best || c < best.c) best = { n, c };
  }
  return best ? best.n : null;
}

// ---- bad manners -----------------------------------------------------------------

// Rude, but on purpose: each of these is a recognisable way to be annoying.
function gambit(st, you, ctx) {
  const { m, side, rng, key, span } = ctx;
  const away = side === 'below' ? -1 : 1;
  const home = you + away * 12;
  const names = ['nag', 'contradict', 'agree'];
  if (span > 0.28) names.push('mimic', 'talkover');
  if (span > 0.28 && m > 0.75) names.push('sulk', 'mimic', 'nag');
  const pool = names.filter((n) => n !== st.trick);
  const trick = pool[Math.floor(rng() * pool.length)];
  const run = (notes, from, gap, kind = 'rude') => notes.map((me, i) => ({ f: from + i * gap, me: fit(me), kind, loud: true }));
  const sharp = m > DROP.key ? 1 : 0;

  if (trick === 'nag') {
    const jab = fit(home + (rng() < 0.5 ? 1 : -1));
    return { me: jab, kind: 'rude', trick, cost: 0, figure: span > 0.28 ? run([jab, jab], 0.33, 0.33) : [] };
  }
  if (trick === 'contradict') {
    const went = you - st.you || 2;
    const me = fit((st.me ?? home) - sign(went) * Math.min(12, Math.abs(went) * 2 + 1));
    return { me, kind: 'rude', trick, cost: 0, figure: [] };
  }
  if (trick === 'agree') return { me: fit(home), kind: 'rude', trick, cost: 0, figure: [] };
  if (trick === 'mimic') {
    const said = [...st.yours.slice(-2), you];
    const notes = said.map((n) => n + away * 12 + sharp);
    return { me: fit(notes[0]), kind: 'rude', trick, cost: 0, figure: run([...notes.slice(1), notes[notes.length - 1]], 0.25, 0.25) };
  }
  if (trick === 'talkover') {
    const top = you - away * 7;
    const line = [];
    for (let n = top; line.length < 5; n += away) if (inKey(n, key)) line.push(n);
    return { me: fit(line[0]), kind: 'rude', trick, cost: 0, figure: run(line.slice(1), 0.2, 0.2) };
  }
  // sulk: say nothing, then blurt.
  return { me: null, kind: 'rude', trick, cost: 0, figure: run([home + 6 * away, home + 6 * away + 1], 0.7, 0.15) };
}

function fit(n) {
  while (n < LOW + 4) n += 12;
  while (n > HIGH - 6) n -= 12;
  return n;
}

// The parting shot when you stop playing at the rude end of the knob.
export function lastWord(st, { side }) {
  const at = fit((st.you ?? 60) + (side === 'below' ? -12 : 12));
  return [{ f: 0, me: at - 1 }, { f: 0.5, me: at - 1 }, { f: 1, me: at + 6 }, { f: 2, me: at - 5 }].map((n) => ({ ...n, kind: 'rude', loud: true }));
}

// ---- answering a finished phrase ---------------------------------------------------

/*
 * With a recorded phrase the future is known, so this looks ahead: it keeps the best
 * few dozen answers alive as it goes along the line and picks the best whole one.
 *   notes   [{ beat, dur, note, vel }], sorted, looping every `length` beats
 *   ctx     as for arrive(), plus spb (seconds per beat)
 *   start   index of the note to begin from, and `init`, the state to carry on from
 *   avoid   an earlier plan to be different from
 * Returns { two, three, arrivals, states, clean }.
 */
export function plan(notes, length, ctx, { start = 0, init = null, avoid = null, seed = 1 } = {}) {
  const n = notes.length;
  if (!n) return { two: [], three: [], arrivals: [], states: [], clean: true };
  let best = null;
  for (let attempt = 0; attempt < 8 && !(best && best.clean); attempt++) {
    // If the last try could not get back to its opening note, open nearer to where it ended.
    const aim = best && attempt % 4 !== 3 ? best.end.me : null;
    const got = search(notes, length, ctx, { start, init, avoid, aim, soft: attempt > 1, seed: seed * 7919 + attempt });
    if (!best || (got.clean && !best.clean) || (got.clean === best.clean && got.cost < best.cost)) best = got;
  }
  return write(notes, length, best, start);
}

const spanOf = (notes, length, i) => {
  const next = notes[(i + 1) % notes.length];
  const d = mod(next.beat - notes[i].beat, length);
  return d < 1e-9 ? length : d;
};

function search(notes, length, ctx, { start, init, avoid, aim, soft, seed }) {
  const rng = seeded(seed);
  const n = notes.length;
  const width = n > 48 ? 12 : 24;
  const rude = ctx.m >= 0.6; // an argument should not be optimised, only had
  let beam = [{ st: init ?? fresh(), cost: 0, path: null }];
  for (let k = 0; k < n; k++) {
    const i = (start + k) % n;
    const span = spanOf(notes, length, i);
    const you = notes[i].note;
    const ending = i === n - 1 && mod(you - ctx.key.tonic, 12) === 0;
    const grown = [];
    const branch = rude ? 1 : k === 0 ? 40 : k > n - 4 ? 16 : 4;
    for (const b of beam) {
      for (let c = 0; c < branch; c++) {
        const res = arrive(b.st, you, {
          ...ctx, rng, live: false, span: span * ctx.spb,
          nudge: (me) => (k === 0 && soft && perfect(you, me) ? 6 : 0) + (k === 0 && aim !== null ? Math.max(0, Math.abs(me - aim) - 2) * 2 : 0) + (avoid && avoid.arrivals[i] === me ? 2.2 : 0) + (ending && ctx.m < 0.42 ? (perfect(you, me) ? -3 : 1) : 0),
        });
        let st = res.st;
        for (const f of res.figure) st = st.me === null ? { ...st, me: f.me, kind: f.kind } : settle(st, f);
        const first = b.first ?? res;
        const clean = k < n - 1 || joins(st, first, notes[start].note, ctx);
        // Start heading home in good time.
        const far = n - 1 - k < 6 && first.me !== null && st.me !== null ? Math.max(0, Math.abs(st.me - first.me) - 4 - 3 * (n - 1 - k)) : 0;
        grown.push({ st, first, clean, cost: b.cost + res.cost + (clean ? 0 : 500) + far * (rude ? 0 : 1.5), path: { up: b.path, i, res, before: b.st } });
      }
    }
    grown.sort((a, b) => a.cost - b.cost);
    // Keep some variety: not too many survivors standing on the same note.
    const seen = new Map();
    beam = [];
    for (const g of grown) {
      const spot = `${g.st.me} ${g.first.me}`;
      const count = seen.get(spot) ?? 0;
      if (count >= 2) continue;
      seen.set(spot, count + 1);
      beam.push(g);
      if (beam.length >= width) break;
    }
  }
  const best = beam[0];
  best.path = trail(best);
  best.end = best.st;
  // Same check for the third voice; if it fails, it sits out the last note.
  const a = best.path[0].res;
  const z = best.path[n - 1].res;
  if (n > 1 && a.third !== null && z.third !== null && ctx.m < DROP.parallel) {
    const end = best.end;
    const pairs = [
      [{ you: end.you, me: z.third }, notes[best.path[0].i].note],
      [{ you: end.me, me: z.third }, a.me], [{ you: z.me, me: z.third }, a.me],
    ];
    const slides = (p, other) => perfect(other, a.third) && sign(other - p.you) === sign(a.third - p.me) && sign(a.third - p.me) !== 0;
    if (pairs.some(([p, other]) => twins(p, other, a.third) || slides(p, other)) || uglyLeap(z.third, a.third, ctx.key)) z.third = null;
  }
  return best;
}

const trail = (b) => {
  const path = [];
  for (let p = b.path; p; p = p.up) path.unshift(p);
  return path;
};

// It loops, so the end has to lead legally back to the beginning.
function joins(end, first, you, ctx) {
  if (first.me === null || end.me === null) return true;
  const sus = first.kind === 'sus';
  if (sus) return end.me === first.me && end.kind !== 'pass';
  if (ctx.m < DROP.dissonance && end.kind === 'pass' && Math.abs(first.me - end.me) > 2) return false;
  return !broken(end, you, first.me, ctx).some((id) => ['direct', 'leap', 'parallel', 'clash'].includes(id) && ctx.m < DROP[id]);
}

function write(notes, length, found, start) {
  const n = notes.length;
  const two = [];
  const three = [];
  const arrivals = new Array(n).fill(null);
  const states = new Array(n);
  for (const { i, res, before } of found.path) {
    states[i] = i === start ? found.end : before;
    const src = notes[i];
    const span = spanOf(notes, length, i);
    const stop = Math.min(span, Math.max(src.dur + 0.75, 0.5)); // do not drone on through a long rest
    arrivals[i] = res.me;
    const here = [];
    const prev = two[two.length - 1];
    const joined = prev && Math.abs(mod(prev.beat + prev.dur, length) - src.beat) < 1e-6;
    if (res.me !== null && !(res.hold && joined && prev.note === res.me)) {
      here.push({ f: 0, me: res.me, kind: res.kind, trick: res.trick });
    } else if (res.me !== null) {
      // Carried over: stretch the note already sounding.
      prev.dur += Math.min(stop, res.figure.length ? res.figure[0].f * span : stop);
      prev.tied = [...(prev.tied ?? []), { beat: src.beat, kind: res.kind }];
    }
    here.push(...res.figure.filter((f) => f.f < 0.999));
    here.forEach((f, j) => {
      const at = f.f * span;
      const end = j + 1 < here.length ? here[j + 1].f * span : Math.max(at + Math.min(0.25, span - at), stop);
      two.push({ beat: mod(src.beat + at, length), dur: end - at, note: f.me, vel: src.vel * (f.f ? 0.82 : 0.95) * (f.loud ? 1.15 : 1), kind: f.kind, trick: f.trick });
    });
    if (res.third !== null) three.push({ beat: src.beat, dur: stop, note: res.third, vel: src.vel * 0.8, kind: 'answer' });
  }
  // No legal way back to the start: take a breath before it instead.
  if (!found.clean && n > 1) {
    const from = notes[(start + n - 1) % n].beat;
    const span = spanOf(notes, length, (start + n - 1) % n);
    const inLast = (e) => mod(e.beat - from, length) < span - 1e-9;
    for (const line of [two, three]) {
      for (let i = line.length - 1; i >= 0; i--) if (inLast(line[i])) line.splice(i, 1);
      const e = line[line.length - 1];
      if (e) e.dur = Math.min(e.dur, mod(from - e.beat, length)); // and let go of a tied note
    }
    states[start] = fresh();
  }
  return { two, three, arrivals, states, clean: found.clean };
}
