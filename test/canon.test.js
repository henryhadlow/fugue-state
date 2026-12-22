import test from 'node:test';
import assert from 'node:assert/strict';
import { followNote, followBeat, misremember, render, INTERVALS } from '../js/canon.js';
import { inKey, shiftInKey, mirrorInKey, toDegree, fromDegree, agree, MODES } from '../js/theory.js';
import { Judge } from '../js/judge.js';

const C = { tonic: 0, mode: 'major' };
const f = (o = {}) => ({ on: true, delay: 4, interval: 'same pitch', exact: false, flip: false, back: false, speed: 'normal', ...o });

test('notes survive the trip to scale steps and back', () => {
  for (const mode of Object.keys(MODES)) for (let t = 0; t < 12; t++) for (let n = 30; n < 90; n++) {
    assert.equal(fromDegree(toDegree(n, { tonic: t, mode }), { tonic: t, mode }), n);
  }
});

test('in the key, everything stays in the key; exact keeps the exact size', () => {
  for (const interval of Object.keys(INTERVALS)) for (const flip of [false, true]) for (const n of [55, 57, 59, 60, 62, 64, 65, 67]) {
    assert.ok(inKey(followNote(n, 60, f({ interval, flip }), C), C));
  }
  assert.equal(shiftInKey(64, 2, C), 67); // E up a third is G, a minor third
  assert.equal(followNote(64, 60, f({ interval: 'third up', exact: true }), C), 68);
});

test('upside down reflects around the first note', () => {
  assert.equal(followNote(60, 60, f({ flip: true }), C), 60);
  assert.equal(followNote(64, 60, f({ flip: true }), C), 57); // up a third becomes down a third
  assert.equal(followNote(64, 60, f({ flip: true, exact: true }), C), 56);
  for (const n of [55, 60, 66, 71]) assert.equal(mirrorInKey(mirrorInKey(n, 60, C), 60, C), n);
});

test('a live follower never needs a note you have not played yet', () => {
  for (const speed of ['half', 'normal', 'double']) for (const delay of [1, 3, 4, 8]) {
    let last = -1;
    for (let u = 0; u < 40; u += 0.25) {
      const at = followBeat(u, f({ speed, delay }));
      assert.ok(at >= u - 1e-9, `${speed} ${delay} ${u}`);
      assert.ok(at > last);
      last = at;
    }
  }
});

test('backwards, slower and faster versions of a finished phrase', () => {
  const notes = [{ beat: 0, dur: 1, note: 60, vel: 1 }, { beat: 1, dur: 2, note: 64, vel: 1 }, { beat: 3, dur: 1, note: 67, vel: 1 }];
  const back = render(notes, 4, f({ back: true }), C);
  assert.deepEqual(back.events.map((e) => [e.note, e.beat, e.dur]), [[67, 0, 1], [64, 1, 2], [60, 3, 1]]);
  const slow = render(notes, 4, f({ speed: 'half' }), C);
  assert.equal(slow.period, 8);
  assert.deepEqual(slow.events.map((e) => e.beat), [0, 2, 6]);
  assert.equal(render(notes, 4, f({ speed: 'double' }), C).period, 2);
});

test('a fourth is fine between upper voices, not against the bass', () => {
  assert.equal(agree([48, 55, 64]), true); // C G E
  assert.equal(agree([52, 55, 60]), true); // first inversion: G to C is a fourth on top
  assert.equal(agree([55, 60, 64]), false); // second inversion
});

test('the commentary names what it hears', () => {
  const info = { voice: 'two', kind: 'answer', youMoved: true, meMoved: true, key: C, side: 'below' };
  const j = new Judge();
  assert.equal(j.hear(60, 53, info).id, 'first');
  const fifths = j.hear(62, 55, info);
  assert.equal(fifths.id, 'parallel');
  assert.match(fifths.text, /fifths/i);
  assert.equal(fifths.rules.parallel, 'broken');
  assert.equal(fifths.figure, '5');
  assert.equal(j.hear(64, 52, info).id, 'contraryUp');
  assert.equal(j.hear(65, 52, { ...info, kind: 'sus', meMoved: false }).id, 'sus');
});

test('the commentary minds its grammar', () => {
  const j = new Judge();
  const said = [];
  for (const [you, me] of [[60, 48], [60, 60], [60, 53], [60, 49]]) for (let i = 0; i < 4; i++) {
    j.reset();
    said.push(j.hear(you, me, { voice: 'two', kind: 'answer', youMoved: true, meMoved: true, key: C, side: 'below' }).text);
  }
  assert.ok(said.some((t) => /an octave/.test(t)));
  for (const t of said) assert.doesNotMatch(t, /\ba octave|an unison|\{|undefined/i);
});

test('followers copy faithfully until manners slip, then get the odd note wrong', () => {
  for (let r = 0; r < 1; r += 0.05) assert.equal(misremember(64, 0.3, r, C), 64);
  let wrong = 0;
  for (let r = 0; r < 1; r += 0.01) { const n = misremember(64, 0.6, r, C); if (n !== 64) wrong++; assert.ok(inKey(n, C)); }
  assert.ok(wrong > 10 && wrong < 35);
});
