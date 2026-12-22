import test from 'node:test';
import assert from 'node:assert/strict';
import { Instrument, PARAMS, defaultState, VOICES } from '../js/engine.js';
import { SUBJECTS } from '../js/subjects.js';
import { seeded, consonant } from '../js/theory.js';

function rig(seed = 1) {
  const clock = { t: 10, now() { return this.t; } };
  const log = [];
  const inst = new Instrument(clock, { rng: seeded(seed) });
  inst.addSink({
    noteOn: (voice, note, vel, time) => log.push({ on: true, voice, note, vel, time, at: clock.t }),
    noteOff: (voice, note, time) => log.push({ on: false, voice, note, time, at: clock.t }),
    cancel: (voice, note, time) => log.push({ on: false, cancelled: true, voice, note, time, at: clock.t }),
  });
  const run = (seconds) => {
    const end = clock.t + seconds;
    while (clock.t < end - 1e-9) { clock.t = Math.min(end, clock.t + 0.025); inst.tick(); }
  };
  const ons = (voice) => log.filter((e) => e.on && e.voice === voice);
  const hanging = () => {
    const count = new Map();
    for (const e of log) { const k = `${e.voice}:${e.note}`; count.set(k, (count.get(k) || 0) + (e.on ? 1 : -1)); }
    return [...count].filter(([, c]) => c !== 0);
  };
  return { clock, log, inst, run, ons, hanging };
}

test('every setting has a definition and a default', () => {
  const state = defaultState();
  for (const path of Object.keys(PARAMS)) assert.notEqual(path.split('.').reduce((o, k) => o[k], state), undefined, path);
});

test('the partner answers at the very instant you play', () => {
  const { inst, clock, ons, run, hanging } = rig();
  inst.set('busy', 'one');
  for (const n of [60, 62, 64, 62]) {
    inst.play(n);
    const mine = ons('two').at(-1);
    assert.equal(mine.time, clock.t);
    assert.equal(mine.at, clock.t);
    run(0.4);
    inst.release(n);
    run(0.1);
  }
  run(3);
  assert.deepEqual(hanging(), []);
});

test('in two to one it speaks once in each gap, about half way', () => {
  const { inst, ons, run, clock } = rig();
  inst.set('busy', 'two');
  const starts = [];
  for (const n of [60, 62, 64, 65, 67, 65, 64, 62]) { starts.push(clock.t); inst.play(n); run(0.5); }
  const two = ons('two');
  for (let i = 3; i < 7; i++) {
    const here = two.filter((e) => e.time > starts[i] + 0.1 && e.time < starts[i + 1] - 1e-6);
    assert.equal(here.length, 1, `note ${i}`);
    assert.ok(Math.abs(here[0].time - starts[i] - 0.29) < 0.03);
  }
});

test('playing just before the partner was going to cancels its note', () => {
  const { inst, log, run, hanging } = rig();
  inst.set('busy', 'two');
  for (const n of [60, 62, 64]) { inst.play(n); run(0.5); }
  inst.play(65);
  run(0.275); // its note is committed for 0.29
  inst.play(67);
  assert.ok(log.some((e) => e.cancelled));
  inst.release(67);
  run(3);
  assert.deepEqual(hanging(), []);
});

test('nothing hangs, whatever you throw at it', () => {
  for (let seed = 1; seed < 60; seed++) {
    const { inst, run, hanging, log, clock } = rig(seed);
    const rng = seeded(seed + 1000);
    const paths = Object.keys(PARAMS);
    let down = [];
    for (let i = 0; i < 150; i++) {
      const r = rng();
      if (r < 0.5) { const n = 48 + Math.floor(rng() * 37); inst.play(n); down.push(n); }
      else if (r < 0.75 && down.length) inst.release(down.splice(Math.floor(rng() * down.length), 1)[0]);
      else if (r < 0.88) inst.setNormalized(paths[Math.floor(rng() * paths.length)], rng());
      else if (r < 0.98) inst.action(['record', 'play', 'again', 'subject', 'demo', 'tap'][Math.floor(rng() * 6)], true);
      run(rng() * 0.6);
    }
    if (inst.demo) inst.stopDemo();
    inst.stop();
    for (const n of down) inst.release(n);
    run(1);
    assert.deepEqual(hanging(), [], `seed ${seed}`);
    assert.ok(log.every((e) => e.note >= 0 && e.note <= 127 && Number.isFinite(e.time)));
    for (const v of VOICES) assert.ok(!inst.cur[v]);
    assert.ok(clock.t > 10);
  }
});

test('letting go of everything ends in silence without pressing stop, at any manners', () => {
  for (const m of [0, 0.5, 0.7, 1]) for (const style of ['partner', 'canon']) {
    const { inst, run, hanging } = rig(5);
    inst.set('manners', m);
    inst.set('style', style);
    inst.set('busy', 'free');
    inst.set('f2.on', true);
    inst.set('f2.speed', 'half');
    inst.set('f3.on', true);
    inst.set('f3.speed', 'double');
    for (const n of [60, 64, 67, 65, 62, 59, 60]) { inst.play(n); run(0.35); inst.release(n); run(0.05); }
    run(20);
    assert.deepEqual(hanging(), [], `${m} ${style}`);
    assert.equal(inst.queue.length, 0);
  }
});

test('overlapping keys: the newest wins and a late release of the old one is ignored', () => {
  const { inst, run, hanging } = rig();
  inst.play(60); run(0.2);
  inst.play(64); run(0.05);
  inst.release(60);
  assert.equal(inst.cur.you.note, 64);
  inst.release(64);
  run(2);
  assert.deepEqual(hanging(), []);
});

test('a live canon returns after the delay, at the interval, for as long as you held it', () => {
  const { inst, clock, ons, run, log } = rig();
  inst.set('style', 'canon');
  inst.set('tempo', 120);
  inst.set('f1.delay', 2);
  inst.set('f1.interval', 'fifth up');
  const t = clock.t;
  for (const n of [60, 62, 65]) { inst.play(n); run(0.4); inst.release(n); run(0.1); }
  run(3);
  assert.deepEqual(ons('two').map((e) => e.note), [67, 69, 72]);
  ons('two').forEach((e, i) => assert.ok(Math.abs(e.time - (t + 1 + i * 0.5)) < 0.001));
  const off = log.find((e) => !e.on && e.voice === 'two');
  assert.ok(Math.abs(off.time - (t + 1.4)) < 0.03);
});

test('recording a phrase loops it with a planned answer, and again changes the answer', () => {
  const { inst, clock, ons, run, hanging } = rig();
  inst.set('tempo', 120);
  inst.set('busy', 'one');
  inst.record();
  assert.equal(inst.loop.mode, 'armed');
  for (const n of [60, 62, 64, 65, 67, 65, 64, 62]) { inst.play(n); run(0.45); inst.release(n); run(0.05); }
  inst.record();
  assert.equal(inst.loop.mode, 'play');
  assert.ok(Math.abs(inst.loop.length - 8) < 0.2);
  const from = clock.t;
  run(4);
  const first = ons('two').filter((e) => e.time >= from).map((e) => e.note);
  assert.equal(ons('you').filter((e) => e.time >= from && e.time < from + 3.9).length, 8);
  const old = inst.loop.plan.arrivals;
  inst.again();
  assert.notDeepEqual(inst.loop.plan.arrivals, old);
  run(8);
  assert.ok(first.length >= 8);
  inst.stop();
  run(1);
  assert.deepEqual(hanging(), []);
});

test('the loop comes round on time, every time', () => {
  const { inst, ons, run } = rig();
  inst.load('stairs');
  run(60);
  const L = inst.loop.length * inst.spb();
  const you = ons('you').map((e) => e.time);
  const n = inst.loop.notes.length;
  for (let i = n; i < you.length; i++) assert.ok(Math.abs(you[i] - you[i - n] - L) < 1e-6);
});

test('strict loops stay consonant on your notes even while settings change', () => {
  const { inst, run, log } = rig();
  inst.load('stairs');
  inst.set('busy', 'one');
  for (let i = 0; i < 30; i++) { run(1.7); inst.set('side', i % 2 ? 'below' : 'above'); inst.again(); }
  const you = log.filter((e) => e.on && e.voice === 'you');
  let judged = 0;
  for (const y of you) {
    const me = log.find((e) => e.on && e.voice === 'two' && Math.abs(e.time - y.time) < 1e-3);
    if (me) { judged++; assert.ok(consonant(me.note, y.note), `${me.note} against ${y.note}`); }
  }
  assert.ok(judged > 60);
});

test('subjects are in time, in order and playable', () => {
  for (const s of SUBJECTS) {
    let end = 0;
    for (const n of s.notes) {
      assert.ok(n.beat >= end - 1e-9, s.name);
      end = n.beat + n.dur;
      assert.ok(n.note >= 48 && n.note <= 84);
    }
    assert.ok(end <= s.length);
    assert.ok(Number.isInteger(s.length), s.name);
  }
});

test('the demo runs through three moods and puts your settings back', () => {
  const { inst, run, hanging } = rig();
  inst.set('manners', 0.3);
  inst.set('tonic', 5);
  const seen = [];
  inst.on('demo', (n) => seen.push(n));
  inst.startDemo();
  run(45);
  assert.deepEqual(seen, [0, 1, 2, null]);
  assert.equal(inst.state.manners, 0.3);
  assert.equal(inst.state.tonic, 5);
  assert.deepEqual(hanging(), []);
});
