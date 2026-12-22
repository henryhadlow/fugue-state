import test from 'node:test';
import assert from 'node:assert/strict';
import { arrive, settle, fresh, plan, broken, RULES } from '../js/partner.js';
import { seeded, MODES, mod } from '../js/theory.js';

// ---- an independent referee ----------------------------------------------------
// Written from the textbook rules, not from the partner's own code, so that a mistake
// in one is caught by the other. It takes what was heard: moments { you, me, youMoved }.

const CONS = [0, 3, 4, 7, 8, 9];
const ic = (a, b) => Math.abs(a - b) % 12;
function referee(heard, key) {
  const faults = [];
  let lastArrival = null;
  heard.forEach((h, i) => {
    const prev = heard[i - 1];
    const next = heard[i + 1];
    const c = ic(h.you, h.me);
    const ok = CONS.includes(c);
    if (prev) {
      const dy = h.you - prev.you;
      const dm = h.me - prev.me;
      if (dy && dm && c === ic(prev.you, prev.me) && (c === 0 || c === 7)) faults.push(['parallel', i]);
      if (dy && dm && Math.sign(dy) === Math.sign(dm) && (c === 0 || c === 7)) faults.push(['direct', i]);
      if (![0, 1, 2, 3, 4, 5, 7, 8, 12].includes(Math.abs(dm))) faults.push(['leap', i]);
    }
    if (h.youMoved) {
      if (lastArrival && lastArrival.you !== h.you && lastArrival.me !== h.me
        && c === ic(lastArrival.you, lastArrival.me) && (c === 0 || c === 7)) faults.push(['parallel arrivals', i]);
      if (!ok) {
        // Only a suspension: same note held, consonant before, down a step after.
        if (!prev || prev.me !== h.me || !h.held) faults.push(['clash', i]);
        else if (!CONS.includes(ic(prev.you, prev.me))) faults.push(['unprepared', i]);
        if (next) {
          const down = h.me - next.me;
          if (!next.youMoved && !(down === 1 || down === 2)) faults.push(['unresolved', i]);
          if (next.youMoved && Math.abs(down) > 2) faults.push(['left by leap', i]);
        }
      }
      lastArrival = h;
    } else if (!ok) {
      const into = Math.abs(h.me - prev.me);
      if (into < 1 || into > 2) faults.push(['dissonance entered by leap', i]);
      if (next && Math.abs(next.me - h.me) > 2) faults.push(['dissonance left by leap', i]);
      if (next && !next.youMoved && !CONS.includes(ic(next.you, next.me))) faults.push(['dissonance to dissonance', i]);
    }
    const pc = mod(h.me - key.tonic, 12);
    if (!MODES[key.mode].includes(pc) && !(key.mode !== 'major' && pc === 11) && !h.excused) faults.push(['key', i]);
  });
  return faults;
}

// Melodies from tidy to deranged.
function melody(rng, key, style, length = 24) {
  const scale = MODES[key.mode];
  const pool = [];
  for (let n = 48; n <= 84; n++) if (style === 'chromatic' || scale.includes(mod(n - key.tonic, 12))) pool.push(n);
  let i = Math.floor(pool.length * (0.3 + rng() * 0.4));
  const out = [];
  for (let k = 0; k < length; k++) {
    out.push(pool[i]);
    const r = rng();
    const size = style === 'wild' ? Math.floor(rng() * 9) : r < 0.65 ? 1 : r < 0.85 ? 2 : r < 0.92 ? 0 : 4;
    i = Math.max(0, Math.min(pool.length - 1, i + (rng() < 0.5 ? -size : size)));
  }
  return out;
}

// Play a melody at the partner as a person would: spans vary, so guesses are often wrong
// and figures are cut off part way.
function live(notes, ctx, rng, wobble = true) {
  let st = fresh();
  const heard = [];
  const thirds = [];
  for (const you of notes) {
    const res = arrive(st, you, { ...ctx, rng, live: true, span: 0.5 });
    st = res.st;
    const inScale = MODES[ctx.key.mode].includes(mod(you - ctx.key.tonic, 12));
    heard.push({ you, me: res.me, youMoved: true, held: res.hold, excused: !inScale });
    thirds.push({ you, two: res.me, me: res.third, kind: res.kind });
    const cut = wobble ? rng() * 1.6 + (rng() < 0.1 ? 4 : 0) : 1;
    for (const f of res.figure) {
      if (f.f >= cut) break;
      st = settle(st, f);
      heard.push({ you, me: f.me, youMoved: false, excused: false });
    }
  }
  return { heard, thirds, st };
}

const KEYS = [{ tonic: 0, mode: 'major' }, { tonic: 9, mode: 'minor' }, { tonic: 2, mode: 'dorian' }, { tonic: 7, mode: 'mixolydian' }, { tonic: 5, mode: 'major' }];

test('at full strictness no melody makes the live partner break a hard rule', () => {
  let count = 0;
  const kinds = {};
  for (const key of KEYS) for (const side of ['below', 'above']) for (const busy of ['one', 'two', 'free']) {
    for (const style of ['tidy', 'wild', 'chromatic']) for (let s = 0; s < 40; s++) {
      const rng = seeded(1 + s * 131 + count);
      const notes = melody(rng, key, style);
      const { heard } = live(notes, { m: 0, key, side, busy, third: s % 2 === 1 }, rng);
      const faults = referee(heard, key);
      assert.deepEqual(faults, [], `${JSON.stringify({ key, side, busy, style, s })} ${JSON.stringify(heard.slice(Math.max(0, (faults[0]?.[1] ?? 0) - 3), (faults[0]?.[1] ?? 0) + 3))}`);
      heard.forEach((h, i) => { if (!CONS.includes(ic(h.you, h.me))) kinds[busy + (h.youMoved ? ' sus' : ' pass')] = (kinds[busy + (h.youMoved ? ' sus' : ' pass')] ?? 0) + 1; });
      count++;
    }
  }
  // It should be using its freedoms, not just avoiding trouble.
  assert.ok(kinds['two pass'] > 500 && kinds['free sus'] > 500, JSON.stringify(kinds));
  assert.equal(kinds['one pass'], undefined);
});

test('a legal answer exists from every position, for every next note', () => {
  for (const key of KEYS.slice(0, 3)) for (const side of ['below', 'above']) {
    for (let you = 48; you <= 84; you += 1) for (let gap = 0; gap <= 21; gap++) {
      const me = side === 'below' ? you - gap : you + gap;
      if (me > 96 || !CONS.includes(gap % 12) || !MODES[key.mode].includes(mod(me - key.tonic, 12))) continue;
      const pair = { you, me };
      const st = { ...fresh(), you, me, kind: 'answer', last: pair, arr: pair };
      for (let q = 36; q <= 96; q++) {
        const res = arrive(st, q, { m: 0, key, side, busy: 'one', span: 0.5, live: true, rng: () => 0.5 });
        const bad = broken(st, q, res.me, { key, side }).filter((id) => ['clash', 'parallel', 'direct', 'leap'].includes(id));
        assert.deepEqual(bad, [], `${you}/${me} then ${q}: ${res.me}`);
      }
    }
  }
});

test('given time, a suspension always resolves down by step', () => {
  let seen = 0;
  for (let s = 1; s < 200; s++) {
    const rng = seeded(s);
    const { heard } = live(melody(rng, KEYS[0], 'tidy'), { m: 0, key: KEYS[0], side: s % 2 ? 'below' : 'above', busy: 'free' }, rng, false);
    heard.forEach((h, i) => {
      if (!h.youMoved || CONS.includes(ic(h.you, h.me)) || !heard[i + 1]) return;
      seen++;
      assert.equal(heard[i + 1].youMoved, false);
      assert.ok([1, 2].includes(h.me - heard[i + 1].me));
    });
  }
  assert.ok(seen > 200, `${seen} suspensions`);
});

test('left alone on a held note, the partner never ends on a dissonance', () => {
  for (let s = 1; s < 400; s++) {
    const rng = seeded(s);
    const ctx = { m: 0, key: KEYS[s % 4], side: 'below', busy: s % 2 ? 'two' : 'free' };
    const { st } = live(melody(rng, ctx.key, 'tidy', 6), ctx, rng, false);
    const res = arrive(st, 67, { ...ctx, rng, live: true, span: 0.5 });
    const last = res.figure.length ? res.figure.at(-1).me : res.me;
    assert.ok(CONS.includes(ic(67, last)));
    const base = res.figure.filter((f) => !f.fill); // what is left if you let go early
    if (base.length) assert.ok(CONS.includes(ic(67, base.at(-1).me)));
  }
});

test('contrary motion is the commonest kind and leaps are mostly recovered', () => {
  let contrary = 0; let similar = 0; let leaps = 0; let back = 0;
  for (let s = 1; s < 200; s++) {
    const rng = seeded(s);
    const { heard } = live(melody(rng, KEYS[0], 'tidy'), { m: 0, key: KEYS[0], side: 'below', busy: 'one' }, rng);
    for (let i = 1; i < heard.length; i++) {
      const a = Math.sign(heard[i].you - heard[i - 1].you); const b = heard[i].me - heard[i - 1].me;
      if (a && b) (a === Math.sign(b) ? similar++ : contrary++);
      if (Math.abs(b) > 4 && heard[i + 1]) { leaps++; const c = heard[i + 1].me - heard[i].me; if (Math.sign(c) === -Math.sign(b)) back++; }
    }
  }
  assert.ok(contrary > similar * 1.5, `${contrary} contrary, ${similar} similar`);
  assert.ok(leaps === 0 || back / leaps > 0.6, `${back} of ${leaps}`);
});

test('the third voice obeys the rules or keeps quiet', () => {
  let sang = 0; let quiet = 0;
  for (let s = 1; s < 400; s++) {
    const rng = seeded(s);
    const key = KEYS[s % KEYS.length];
    const { thirds } = live(melody(rng, key, s % 3 ? 'tidy' : 'wild'), { m: 0, key, side: s % 2 ? 'below' : 'above', busy: 'one', third: true }, rng);
    thirds.forEach((t, i) => {
      if (t.me === null) { quiet++; return; }
      sang++;
      const low = Math.min(t.you, t.two, t.me);
      for (const n of [t.you, t.two, t.me]) assert.ok(CONS.includes(ic(n, low)));
      const p = thirds[i - 1];
      if (!p || p.me === null) return;
      for (const v of ['you', 'two']) {
        const c = ic(t[v], t.me);
        if (p[v] !== t[v] && p.me !== t.me && (c === 0 || c === 7)) assert.notEqual(c, ic(p[v], p.me), 'parallels with the third voice');
      }
    });
  }
  assert.ok(sang > quiet * 2, `sang ${sang}, quiet ${quiet}`);
});

test('loosening the knob breaks more rules, in the advertised order', () => {
  const at = (m) => {
    const n = { parallel: 0, clash: 0, key: 0, total: 0 };
    for (let s = 1; s < 120; s++) {
      const rng = seeded(s);
      const { heard } = live(melody(rng, KEYS[0], 'tidy'), { m, key: KEYS[0], side: 'below', busy: 'one' }, rng);
      heard.forEach((h, i) => {
        if (h.me === null) return;
        n.total++;
        const p = heard[i - 1];
        if (!CONS.includes(ic(h.you, h.me))) n.clash++;
        if (!MODES.major.includes(mod(h.me, 12))) n.key++;
        if (p && p.me !== null && p.you !== h.you && p.me !== h.me && [0, 7].includes(ic(h.you, h.me)) && ic(h.you, h.me) === ic(p.you, p.me)) n.parallel++;
      });
    }
    return n;
  };
  const strict = at(0); const folk = at(0.55); const jazz = at(0.66); const pub = at(1);
  assert.deepEqual([strict.parallel, strict.clash, strict.key], [0, 0, 0]);
  assert.ok(folk.parallel > 50 && folk.clash === 0 && folk.key === 0, JSON.stringify(folk));
  assert.ok(jazz.clash > 100 && jazz.clash < pub.clash, JSON.stringify({ jazz, pub }));
  assert.ok(pub.key > jazz.key && pub.key > 100, JSON.stringify(pub));
  for (let i = 1; i < RULES.length; i++) assert.ok(RULES[i].drop > RULES[i - 1].drop);
});

// ---- answers to a recorded phrase ----------------------------------------------------

function heardInLoop(notes, length, p) {
  const at = (line, b) => line.find((e) => mod(b - e.beat, length) < e.dur - 1e-6);
  const beats = [...new Set([...notes, ...p.two].map((e) => +e.beat.toFixed(6)))].sort((a, b) => a - b);
  const once = beats.map((b) => {
    const starts = notes.some((n) => Math.abs(n.beat - b) < 1e-5);
    const me = at(p.two, b + 1e-5);
    return { you: at(notes, b + 1e-5).note, me: me.note, youMoved: starts, held: Math.abs(me.beat - b) > 1e-5 };
  });
  return [...once, ...once]; // twice round, to include the join
}

test('planned answers keep every hard rule, including round the join', () => {
  let messy = 0; let total = 0;
  for (const key of KEYS) for (const busy of ['one', 'two', 'free']) for (let s = 1; s < 13; s++) {
    const rng = seeded(s * 17);
    let beat = 0;
    const notes = melody(rng, key, s % 3 ? 'tidy' : 'wild', 14).map((note) => {
      const dur = rng() < 0.7 ? 1 : 0.5;
      const e = { beat, dur, note, vel: 0.8 };
      beat += dur;
      return e;
    });
    const ctx = { m: 0, key, side: s % 2 ? 'below' : 'above', busy, spb: 0.6, third: s % 4 === 0 };
    const p = plan(notes, beat, ctx, { seed: s });
    total++;
    if (!p.clean) { messy++; if (process.env.WHY) console.log(key.mode, busy, s, notes.at(-1).note, notes[0].note, p.arrivals.join()); continue; }
    assert.deepEqual(referee(heardInLoop(notes, beat, p), key), [], JSON.stringify({ key, busy, s }));
  }
  assert.ok(messy <= total * 0.02, `${messy} of ${total} had no clean join`);
});

test('asking again gives a different answer', () => {
  const notes = [60, 62, 64, 65, 67, 65, 64, 62].map((note, beat) => ({ beat, dur: 1, note, vel: 0.8 }));
  const ctx = { m: 0, key: KEYS[0], side: 'below', busy: 'one', spb: 0.6 };
  const a = plan(notes, 8, ctx, { seed: 1 });
  const b = plan(notes, 8, ctx, { seed: 2, avoid: a });
  assert.ok(a.arrivals.filter((n, i) => n !== b.arrivals[i]).length >= 3, `${a.arrivals} / ${b.arrivals}`);
  assert.deepEqual(plan(notes, 8, ctx, { seed: 1 }).arrivals, a.arrivals, 'and the same seed gives the same one');
});

test('a plan can be swapped part way round without breaking a rule', () => {
  const notes = [60, 62, 64, 65, 67, 69, 67, 64].map((note, beat) => ({ beat, dur: 1, note, vel: 0.8 }));
  const ctx = { m: 0, key: KEYS[0], side: 'below', busy: 'two', spb: 0.6 };
  for (let s = 1; s < 20; s++) {
    const a = plan(notes, 8, ctx, { seed: s });
    const b = plan(notes, 8, ctx, { seed: s + 50, start: 3, init: a.states[3], avoid: a });
    if (!b.clean) continue;
    assert.deepEqual(referee(heardInLoop(notes, 8, b), KEYS[0]), []);
    const bad = broken(a.states[3], notes[3].note, b.arrivals[3], ctx);
    assert.ok(!bad.some((id) => ['parallel', 'clash', 'direct', 'leap'].includes(id)), bad.join());
  }
});
