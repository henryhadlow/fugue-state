import test from 'node:test';
import assert from 'node:assert/strict';
import { Midi, defaults, targetLabel, ACTIONS, CHANNELS } from '../js/midi.js';
import { Instrument, PARAMS, VOICES } from '../js/engine.js';

function rig() {
  const clock = { t: 5, now() { return this.t; } };
  const inst = new Instrument(clock);
  const midi = new Midi(inst);
  const sent = [];
  midi.output = { send: (bytes) => sent.push([...bytes]) };
  inst.addSink(midi);
  return { clock, inst, midi, sent };
}

test('every default mapping points at something real', () => {
  for (const t of Object.values(defaults())) assert.ok(ACTIONS[t] || PARAMS[t], t);
  assert.equal(new Set(Object.values(CHANNELS)).size, VOICES.length);
});

test('keys, pads and knobs do their jobs', () => {
  const { inst, midi, sent } = rig();
  midi.receive([0x90, 36, 100]); // the MiniLab's bottom key
  assert.equal(inst.cur.you.note, 48);
  assert.deepEqual(sent.map((b) => b[0]), [0x90, 0x91]); // you on 1, second voice on 2
  midi.receive([0x80, 36, 0]);
  assert.equal(inst.cur.you, null);
  midi.receive([0x99, 40, 100]); // pad 5
  assert.equal(inst.state.side, 'above');
  midi.receive([0xb0, 74, 127]);
  assert.equal(inst.state.manners, 1);
});

test('Learn moves a job to a new control', () => {
  const { inst, midi } = rig();
  midi.learn('manners');
  midi.receive([0xb0, 20, 64]);
  assert.equal(midi.learning, null);
  midi.receive([0xb0, 20, 127]);
  assert.equal(inst.state.manners, 1);
  assert.equal(midi.map['cc:74'], undefined);
  assert.equal(targetLabel('manners'), 'Manners');
});

test('find my lowest key lines the keyboard up', () => {
  const { inst, midi } = rig();
  midi.findLowest();
  midi.receive([0x90, 48, 90]);
  assert.equal(midi.shift, 0);
  assert.equal(inst.cur.you.note, 48);
});
