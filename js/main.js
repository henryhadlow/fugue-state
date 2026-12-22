// Wires the instrument to the synth, MIDI, the page and the computer keyboard.

import { Instrument } from './engine.js';
import { AudioEngine } from './audio.js';
import { Midi } from './midi.js';
import { STAGES } from './partner.js';
import { buildUI, COMPUTER } from './ui.js';

const STORE = 'fugue-state.state.v1';

const audio = new AudioEngine();
// One timeline for everything: the audio clock, once it exists.
const clock = { now: () => (audio.ctx ? audio.ctx.currentTime : performance.now() / 1000) };
const inst = new Instrument(clock);
const midi = new Midi(inst);
inst.addSink(audio);
inst.addSink(midi);

try {
  const saved = JSON.parse(localStorage.getItem(STORE) || 'null');
  if (saved) inst.loadState(saved);
} catch { /* start from the defaults */ }

let saving = 0;
inst.on('change', () => {
  clearTimeout(saving);
  saving = setTimeout(() => {
    if (inst.demo) return; // the demo borrows the knobs
    try { localStorage.setItem(STORE, JSON.stringify(inst.state)); } catch { /* fine without it */ }
  }, 400);
});

const typing = { base: 60 };
const ui = buildUI(inst, midi, typing);

// Browsers only allow sound after a click or key press, so the first one anywhere
// switches the synth on.
function wake() {
  const fresh = !audio.ctx;
  audio.start(inst.state).catch(() => ui.say('The browser would not start the sound. Click anywhere to try again.', true));
  if (fresh) inst.quiet(); // the clock has just changed, so forget any times on the old one
}
window.addEventListener('pointerdown', wake, true);
window.addEventListener('keydown', wake, true);

// A worker keeps time when the tab is in the background, where timers are slowed.
try {
  const src = 'setInterval(() => postMessage(0), 20);';
  const worker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
  worker.onmessage = () => inst.tick();
} catch {
  setInterval(() => inst.tick(), 20);
}

// ---- computer keyboard ---------------------------------------------------------

const down = new Map(); // key -> the note it started, so changing octave cannot strand one
let tabbing = false;
window.addEventListener('pointerdown', () => { tabbing = false; }, true);

const busy = (e) => {
  const t = e.target;
  return t instanceof HTMLElement && (t.tagName === 'SELECT' || t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && t.type !== 'range'));
};
const SHORTCUTS = {
  KeyR: () => inst.record(), KeyN: () => inst.again(), KeyQ: () => inst.nextSubject(),
  KeyM: () => inst.cycle('style'), KeyV: () => inst.cycle('side'), KeyB: () => inst.cycle('busy'), KeyC: () => inst.cycle('third'),
  KeyZ: () => moveOctave(-12), KeyX: () => moveOctave(12),
  Escape: () => inst.panic(),
};
function moveOctave(by) {
  typing.base = Math.max(48, Math.min(72, typing.base + by));
  ui.labelKeys();
}

window.addEventListener('keydown', (e) => {
  if (e.key === 'Tab') tabbing = true;
  if (e.ctrlKey || e.metaKey || e.altKey || busy(e)) return;
  if (e.code === 'Space') {
    if (tabbing) return; // leave Space to the focused button
    e.preventDefault();
    if (!e.repeat) inst.toggle();
    return;
  }
  if (e.repeat) return;
  const i = COMPUTER.indexOf(e.code);
  if (i >= 0) {
    e.preventDefault();
    const note = typing.base + i;
    down.set(e.code, note);
    inst.play(note, 0.8);
  } else if (/^Digit[1-7]$/.test(e.code)) {
    const n = +e.code[5] - 1;
    inst.set('manners', n === 6 ? 1 : STAGES[n][0] + (n ? 0.02 : 0));
  } else SHORTCUTS[e.code]?.();
});
window.addEventListener('keyup', (e) => {
  if (e.code === 'Space' && !tabbing && !busy(e)) e.preventDefault(); // or it also clicks a focused button
  if (!down.has(e.code)) return;
  inst.release(down.get(e.code));
  down.delete(e.code);
});

// Nothing should be left ringing if the window loses focus mid-note.
window.addEventListener('blur', () => {
  for (const n of down.values()) inst.release(n);
  down.clear();
  ui.letGo();
  midi.letGo();
});

window.fugue = { inst, audio, midi }; // handy from the console
