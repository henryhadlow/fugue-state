// The page: controls, keyboard, hymn board, rule list and commentary.

import { PARAMS, VOICE_NAMES } from './engine.js';
import { RULES, STAGES, stageName, enforced } from './partner.js';
import { SUBJECTS } from './subjects.js';
import { TONICS, mod, noteName } from './theory.js';
import { targetLabel } from './midi.js';
import { Score, COLOURS } from './score.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};

const WORDS = {
  style: { partner: 'Partner', canon: 'Canon' },
  side: { below: 'Below you', above: 'Above you' },
  busy: { one: 'Note for note', two: 'Two to one', free: 'Free' },
  speed: { half: 'Half speed', normal: 'Normal speed', double: 'Double speed' },
};
const LABELS = { style: null, side: 'It sits', busy: 'For each note of yours', third: 'Third voice', tonic: 'Key', mode: 'Mode', tempo: 'Tempo', click: 'Click', hints: 'Hints on the keys', room: 'Room', volume: 'Volume' };
const BUSY_NOTES = {
  one: 'One note from it for each of yours, at the same instant.',
  two: 'It answers with you, then again half way to where it thinks your next note will be.',
  free: 'It hangs on to notes, wanders, and fills the silence if you hold a key.',
};
const BLACK = [1, 3, 6, 8, 10];
export const FIRST = 48;
export const COMPUTER = ['KeyA', 'KeyW', 'KeyS', 'KeyE', 'KeyD', 'KeyF', 'KeyT', 'KeyG', 'KeyY', 'KeyH', 'KeyU', 'KeyJ', 'KeyK', 'KeyO', 'KeyL', 'KeyP', 'Semicolon', 'Quote'];
const CAPS = ['A', 'W', 'S', 'E', 'D', 'F', 'T', 'G', 'Y', 'H', 'U', 'J', 'K', 'O', 'L', 'P', ';', "'"];

export function buildUI(inst, midi, typing) {
  const painters = []; // run whenever a setting changes
  const watch = (fn) => { painters.push(fn); fn(); };
  const score = new Score($('score'), inst);
  let learning = false;

  // ---- controls made from the settings list -------------------------------------

  function control(path, label, words) {
    const meta = PARAMS[path];
    const leaf = path.split('.').pop();
    words = words ?? WORDS[leaf];
    if (meta.type === 'bool') {
      const b = el('button', { className: 'toggle', textContent: label, onclick: () => inst.set(path, !inst.get(path)) });
      b.dataset.learn = path;
      watch(() => b.setAttribute('aria-pressed', inst.get(path)));
      return b;
    }
    const wrap = el(meta.type === 'enum' && words ? 'div' : 'label', { className: 'field' });
    if (label) wrap.append(el('span', { textContent: label }));
    if (meta.type === 'enum' && words) {
      const seg = el('div', { className: 'seg', role: 'group' });
      seg.dataset.learn = path;
      if (label) seg.setAttribute('aria-label', label);
      for (const o of meta.options) {
        const b = el('button', { textContent: words[o], onclick: () => inst.set(path, o) });
        watch(() => b.setAttribute('aria-pressed', inst.get(path) === o));
        seg.append(b);
      }
      wrap.append(seg);
    } else if (meta.type === 'enum' || leaf === 'tonic') {
      const s = el('select');
      s.dataset.learn = path;
      if (leaf === 'tonic') TONICS.forEach((t, i) => s.append(new Option(t, i)));
      else for (const o of meta.options) s.append(new Option(o, o));
      s.onchange = () => { inst.set(path, s.value); s.blur(); };
      if (!label) s.setAttribute('aria-label', meta.label);
      watch(() => { s.value = inst.get(path); });
      wrap.append(s);
    } else {
      const r = el('input', { type: 'range', min: meta.min, max: meta.max, step: meta.type === 'int' ? 1 : 0.01 });
      r.dataset.learn = path;
      if (!label) r.setAttribute('aria-label', meta.label);
      r.oninput = () => inst.set(path, r.value);
      watch(() => {
        r.value = inst.get(path);
        if (label && meta.type === 'int') wrap.firstChild.textContent = `${label}: ${inst.get(path)}${leaf === 'delay' ? (inst.get(path) === 1 ? ' beat later' : ' beats later') : ''}`;
      });
      wrap.append(r);
    }
    return wrap;
  }

  for (const box of document.querySelectorAll('[data-fields]')) {
    for (const path of box.dataset.fields.split(' ')) box.append(control(path, LABELS[path]));
  }
  ['f1', 'f2', 'f3'].forEach((f, i) => {
    const rest = el('div', { className: 'rest' },
      control(`${f}.delay`, 'Returns'), control(`${f}.interval`, 'At'), control(`${f}.speed`, 'Speed', false),
      control(`${f}.flip`, 'Upside down'), control(`${f}.back`, 'Backwards'), control(`${f}.exact`, 'Exact'));
    const box = el('div', { className: 'follower' }, el('div', { className: 'fields' }, control(`${f}.on`, `Follower ${i + 1}`), rest));
    box.querySelector('.toggle').style.setProperty('--hue', COLOURS[['two', 'three', 'four'][i]]);
    watch(() => box.classList.toggle('off', !inst.state[f].on));
    $('canonbits').append(box);
  });
  const canonNote = el('p', { className: 'note' });
  $('canonbits').prepend(canonNote);
  watch(() => {
    const s = inst.state;
    const on = ['f1', 'f2', 'f3'].map((f) => s[f]).filter((f) => f.on);
    $('partnerbits').hidden = s.style !== 'partner';
    $('canonbits').hidden = s.style !== 'canon';
    $('busynote').textContent = BUSY_NOTES[s.busy];
    canonNote.textContent = !on.length ? 'Turn on a follower and your line will come back to you.'
      : on.some((f) => f.back) && !inst.playing() ? 'Backwards needs a finished phrase, so that follower waits until you record one or pick a subject.'
        : on.some((f) => f.speed === 'double') && !inst.playing() ? 'At double speed it listens first, says it all in half the time, then waits for more.'
          : s.manners > 0.3 ? 'With manners this loose, followers misremember the odd note.'
            : '"Exact" copies every step to the semitone. Otherwise it bends to fit the key.';
  });

  for (const v of ['you', 'two', 'three', 'four']) {
    const swatch = el('i');
    swatch.style.background = COLOURS[v];
    const level = control(`${v}.vol`, null);
    const sound = control(`${v}.sound`, null);
    $('mixer').append(el('div', { className: 'strip' }, el('b', {}, swatch, VOICE_NAMES[v]), level.firstChild, sound.firstChild));
    const item = el('li', {}, Object.assign(swatch.cloneNode(), {}), VOICE_NAMES[v]);
    $('legend').append(item);
    watch(() => {
      const s = inst.state;
      item.hidden = v === 'three' ? (s.style === 'partner' ? !s.third : !s.f2.on) : v === 'four' ? s.style === 'partner' || !s.f3.on : false;
    });
  }

  // ---- manners ---------------------------------------------------------------------

  const knob = $('manners');
  knob.oninput = () => inst.set('manners', knob.value);
  STAGES.forEach(([at, name], i) => {
    const b = el('button', { textContent: name, onclick: () => inst.set('manners', i === STAGES.length - 1 ? 1 : at + (i ? 0.02 : 0)) });
    b.style.left = `${at * 97}%`;
    $('ticks').append(b);
  });
  watch(() => {
    const m = inst.state.manners;
    knob.value = m;
    document.documentElement.style.setProperty('--m', m);
    $('stage').textContent = stageName(m);
    knob.setAttribute('aria-valuetext', stageName(m));
    $('boardtitle').textContent = m < 0.42 ? 'Hymns' : m < 0.7 ? 'Requests' : 'Darts';
    [...$('ticks').children].forEach((b) => b.classList.toggle('now', b.textContent === stageName(m)));
  });

  const ruleItems = {};
  for (const r of RULES) {
    const li = el('li', {}, el('i'), el('span', { textContent: r.name }));
    ruleItems[r.id] = { li, timer: 0 };
    $('rules').append(li);
    watch(() => li.classList.toggle('dropped', !enforced(r.id, inst.state.manners)));
  }

  // ---- commentary --------------------------------------------------------------------

  const cards = Array.from({ length: 7 }, () => el('li'));
  $('cards').append(...cards);
  const figures = [];
  let pinned = 0; // broken rules stay up long enough to read
  const pending = [];
  inst.on('comment', (c) => pending.push(c));
  const say = (text, bad = false) => { $('comment').textContent = text; $('comment').classList.toggle('bad', bad); };
  function showComment(c) {
    if (c.figure) {
      figures.push(c);
      if (figures.length > cards.length) figures.shift();
      cards.forEach((li, i) => {
        const f = figures[i];
        li.textContent = f?.figure ?? '';
        li.className = `${!f || f.consonant ? '' : f.passing ? 'passing' : 'bad'}${f?.figure.length > 1 ? ' two' : ''}`;
      });
    }
    for (const [id, state] of Object.entries(c.rules ?? {})) {
      const r = ruleItems[id];
      if (!r) continue;
      clearTimeout(r.timer);
      r.li.classList.remove('kept', 'broken');
      r.li.classList.add(state);
      r.timer = setTimeout(() => r.li.classList.remove('kept', 'broken'), 700);
    }
    if (!c.text) return;
    const now = performance.now();
    const weight = !c.ok ? 1500 : ['sus', 'resolve', 'recover', 'first'].includes(c.id) ? 1300 : 900;
    const urgent = !c.ok || ['sus', 'resolve', 'lastword'].includes(c.id);
    if (now < pinned && !(urgent && pinned - now < 700)) return;
    say(c.text, !c.ok);
    pinned = now + weight;
  }

  // ---- keyboard --------------------------------------------------------------------------

  const board = $('keyboard');
  let keys = [];
  let from = 60;
  let count = 37;
  function layKeys() {
    const narrow = window.matchMedia('(max-width: 760px)').matches;
    count = narrow ? 18 : 37;
    from = narrow ? Math.max(48, Math.min(72, from)) : FIRST;
    board.replaceChildren();
    keys = [];
    const notes = Array.from({ length: count }, (_, i) => from + i);
    const whites = notes.filter((n) => !BLACK.includes(mod(n, 12))).length;
    const w = 100 / whites;
    let x = 0;
    for (const n of notes) {
      const black = BLACK.includes(mod(n, 12));
      const k = el('div', { className: `key${black ? ' black' : ''}` }, el('span', { className: 'dot' }), el('span', { className: 'cap' }));
      k.style.width = `${black ? w * 0.62 : w}%`;
      k.style.left = `${black ? x * w - w * 0.31 : x * w}%`;
      if (!black) x++;
      board.append(k);
      keys.push({ note: n, black, node: k });
    }
    labelKeys();
  }
  function labelKeys() {
    const touch = window.matchMedia('(pointer: coarse)').matches;
    for (const k of keys) {
      const i = k.note - typing.base;
      const cap = !touch && i >= 0 && i < CAPS.length ? CAPS[i] : mod(k.note, 12) === 0 ? noteName(k.note) : '';
      k.node.querySelector('.cap').textContent = cap;
      k.node.classList.toggle('home', mod(k.note - inst.state.tonic, 12) === 0);
    }
  }
  watch(() => { if (keys.length) labelKeys(); });
  layKeys();
  let wide = window.innerWidth;
  window.addEventListener('resize', () => { if (window.innerWidth !== wide) { wide = window.innerWidth; layKeys(); } });
  $('lower').onclick = () => { from -= 12; layKeys(); };
  $('higher').onclick = () => { from += 12; layKeys(); };

  const keyAt = (e) => {
    const r = board.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * 100;
    const y = (e.clientY - r.top) / r.height;
    const hit = (k) => { const l = parseFloat(k.node.style.left); return x >= l && x < l + parseFloat(k.node.style.width); };
    if (y < 0 || y > 1.15) return null;
    return (y < 0.62 && keys.find((k) => k.black && hit(k))) || keys.find((k) => !k.black && hit(k)) || null;
  };
  const fingers = new Map(); // pointer -> note
  board.addEventListener('pointerdown', (e) => {
    const k = keyAt(e);
    if (!k || learning) return;
    e.preventDefault();
    board.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, k.note);
    inst.play(k.note, 0.8);
  });
  board.addEventListener('pointermove', (e) => {
    if (!fingers.has(e.pointerId)) return;
    const k = keyAt(e);
    const was = fingers.get(e.pointerId);
    if (!k || k.note === was) return;
    fingers.set(e.pointerId, k.note);
    inst.play(k.note, 0.75);
  });
  const lift = (e) => {
    if (!fingers.has(e.pointerId)) return;
    inst.release(fingers.get(e.pointerId));
    fingers.delete(e.pointerId);
  };
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) board.addEventListener(type, lift);

  // ---- phrase --------------------------------------------------------------------------------

  $('record').onclick = () => inst.record();
  $('play').onclick = () => inst.toggle();
  $('again').onclick = () => inst.again();
  $('demo').onclick = () => inst.startDemo();
  $('panic').onclick = () => inst.panic();
  for (const s of SUBJECTS) {
    const b = el('button', { onclick: () => inst.load(s.id) }, s.name, el('small', { textContent: s.by }));
    b.dataset.subject = s.id;
    $('subjects').append(b);
  }
  function paintLoop() {
    const { mode, name, notes } = inst.loop;
    $('record').textContent = mode === 'rec' ? 'Finish' : mode === 'armed' ? 'Waiting for you…' : 'Record';
    $('record').classList.toggle('armed', mode === 'rec' || mode === 'armed');
    $('play').textContent = mode === 'play' ? 'Stop' : 'Play';
    $('play').disabled = !learning && !notes.length && mode !== 'rec'; // but still teachable
    $('again').disabled = !learning && (!notes.length || inst.state.style === 'canon');
    $('loopnote').textContent = mode === 'armed' ? 'Recording starts with your first note.'
      : mode === 'rec' ? 'Recording. Press Finish where the phrase should come round again.'
        : mode === 'play' ? (inst.state.style === 'canon' ? `${name}, in canon. Play along on top if you like.` : `${name}, answer ${inst.takes}. It knows what is coming now, so it plans ahead. Play along on top if you like.`)
          : notes.length ? `${name} is ready.` : 'Record a line and it comes round again with a planned answer.';
    for (const b of $('subjects').children) b.setAttribute('aria-pressed', inst.loop.subject === b.dataset.subject && inst.loop.name !== 'Your phrase');
  }
  inst.on('loop', () => { paintLoop(); paint(); });
  painters.push(paintLoop);
  const MOODS = ['First, on its best behaviour…', 'Same tune, looser morals…', 'Same tune, closing time.'];
  inst.on('demo', (n) => {
    $('demo').textContent = n === null ? 'Play me the demo' : 'Stop the demo';
    say(n === null ? 'Your turn. Play any keys, one at a time.' : MOODS[n]);
    pinned = performance.now() + 2200;
  });

  // ---- MIDI -------------------------------------------------------------------------------------

  $('connect').onclick = async () => {
    const error = await midi.connect();
    $('midi').open = true;
    if (error) $('midistate').textContent = error;
  };
  function setLearning(on) {
    learning = on;
    document.body.classList.toggle('learning', on);
    $('learn').setAttribute('aria-pressed', on);
    if (!on) midi.learn(null);
    paintMidi();
    paintLoop();
  }
  $('learn').onclick = () => setLearning(!learning);
  $('lowest').onclick = () => midi.findLowest();
  $('midireset').onclick = () => midi.reset();
  $('output').onchange = (e) => midi.setOutput(e.target.value);
  document.addEventListener('click', (e) => {
    if (!learning) return;
    const target = e.target.closest('[data-learn]');
    if (!target) return;
    e.preventDefault();
    e.stopPropagation();
    midi.learn(target.dataset.learn);
  }, true);
  document.addEventListener('pointerdown', (e) => { if (learning && e.target.closest('input[data-learn], select[data-learn]')) e.preventDefault(); }, true);
  document.addEventListener('mousedown', (e) => { if (learning && e.target.closest('input[data-learn], select[data-learn]')) e.preventDefault(); }, true);

  function paintMidi() {
    const ins = midi.ports('inputs');
    const outs = midi.ports('outputs');
    $('connect').textContent = ins.length ? 'MIDI connected' : midi.access ? 'No keyboard found' : 'Connect MIDI';
    $('lowest').setAttribute('aria-pressed', midi.findingLowest);
    $('midistate').textContent = learning
      ? (midi.learning ? `Now move a knob or hit a pad for "${targetLabel(midi.learning)}".` : 'Click any outlined control.')
      : midi.findingLowest ? 'Press the lowest key on your keyboard.'
        : ins.length ? `Listening to ${ins.map((p) => p.name).join(', ')}.`
          : midi.access ? 'MIDI is on, but no keyboard is plugged in.' : 'Press Connect MIDI to use a keyboard.';
    $('output').replaceChildren(new Option('Nowhere, just this page', ''), ...outs.map((p) => new Option(p.name, p.id)));
    $('output').value = midi.output ? midi.outputId : '';
    for (const n of document.querySelectorAll('[data-learn]')) n.classList.toggle('waiting', learning && n.dataset.learn === midi.learning);
    const name = (c) => (c.startsWith('cc:') ? `Control ${c.slice(3)}` : c.startsWith('note:10:') ? `Pad ${+c.slice(8) - 35}` : `Key ${c.split(':')[2]}`);
    $('map').replaceChildren(...Object.entries(midi.map).sort((a, b) => a[0].localeCompare(b[0], 'en', { numeric: true })).map(([c, t]) => el('li', { textContent: `${name(c)}: ${targetLabel(t)}` })));
  }
  midi.onChange = paintMidi;
  paintMidi();

  // ---- every frame ----------------------------------------------------------------------------------

  function paint() { for (const p of painters) p(); }
  inst.on('change', paint);
  paint();

  function frame() {
    requestAnimationFrame(frame);
    const now = inst.clock.now();
    while (pending.length && pending[0].t <= now + 0.005) showComment(pending.shift());
    score.draw();
    const sounding = {};
    for (const [v, n] of Object.entries(inst.cur)) if (n && n.start <= now + 0.01) sounding[n.note] = v === 'over' ? 'you' : v === 'you' || !sounding[n.note] ? v : sounding[n.note];
    const good = inst.hints(keys.map((k) => k.note));
    for (const k of keys) {
      const cls = `key${k.black ? ' black' : ''}${mod(k.note - inst.state.tonic, 12) === 0 ? ' home' : ''}${good.has(k.note) ? ' good' : ''}${sounding[k.note] ? ` ${sounding[k.note]}` : ''}`;
      if (k.node.className !== cls) k.node.className = cls;
    }
    const hint = !inst.state.hints ? '' : inst.playing() ? 'Loop playing. Keys play over the top.'
      : inst.state.style === 'canon' ? 'Green dots: keys that will agree with what is about to come back.'
        : inst.state.busy === 'free' && enforced('dissonance', inst.state.manners) ? 'Green dots: keys that will make it hang on and suspend.' : '';
    if ($('keyhint').textContent !== hint) $('keyhint').textContent = hint;
    const pos = inst.position();
    $('progress').style.width = `${(pos ?? 0) * 100}%`;
  }
  requestAnimationFrame(frame);

  return {
    labelKeys, say,
    letGo() { for (const n of fingers.values()) inst.release(n); fingers.clear(); },
  };
}
