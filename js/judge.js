// The running commentary: listens to two voices and says which rule was just kept or
// broken, in plain words. It judges what was heard, whatever the knob is set to.

import { consonant, perfect, cls, intervalFigure, intervalName, inKey } from './theory.js';
import { broken } from './partner.js';

const LINES = {
  sus: ['It hung on to its old note while you moved. The pinch is the good bit.', 'A suspension: clinging on like the last guest at a party.', 'It has dug its heels in. Watch, it will give way downwards.'],
  resolve: ['And down it steps. Aaah.', 'Resolved, one step down. Everybody breathes out.', 'There. It let go gracefully.'],
  pass: ['A dissonance, but only passing through. Wipe your feet.', 'That clash was just on its way somewhere.', 'Stepping over a rough bit to reach a smooth one.'],
  out: ['You moved while it was mid-step, so it stepped clear.', 'Caught between floors, it got out at the nearest one.'],
  contraryUp: ['You went up, it went down. Contrary motion, textbook.', 'Opposite directions, like polite people in a corridor.'],
  contraryDown: ['You went down, it went up. Fux would nod.', 'You sank, it rose. Nicely balanced.'],
  oblique: ['One of you moved, one of you waited. Very civil.', 'It stayed put and let you do the walking.'],
  recover: ['It leapt, then stepped back the other way to apologise.', 'Big jump, small step home. Leap recovered.'],
  sweet: ['A sweet {name}. No complaints from the back pew.', 'Moving together in {name}s, but not for long.', 'A {name}: agreeable without being smug.'],
  hollow: ['A {name}, clean and a bit holy.', 'A {name}. Bare, but beautifully behaved.'],
  parallel5: ['Parallel fifths! Somewhere a choirmaster has dropped his pencil.', 'Two fifths in a row. Banned for 400 years, then invented again by rock bands.'],
  parallel8: ['Parallel octaves. That is one voice wearing two hats.', 'Octaves in a row: it has stopped answering and started copying.'],
  direct: ['Both slid the same way into a bare {name}. Sneaky.', 'It crept into that {name} by the back door.'],
  clash: ['A {name}, on the beat, on purpose.', 'A {name}. It meant that.', 'That {name} was not passing through. It has sat down.'],
  canonClash: ['A {name}. The canon does not care; it has a plan.', 'Your past self disagrees with you: a {name}.'],
  leap: ['It lunged. Singers would send a letter.', 'An ugly leap, landed with no shame at all.'],
  cross: ['It has climbed over you. Voices crossed.', 'It is on your side of the fence now.'],
  key: ['That note is not even in the key.', 'Wrong key, full confidence.'],
  nag: ['No. No. No.', 'It is jabbing a finger at you.'],
  contradict: ['Whatever you said, the opposite, and twice as far.', 'It disagrees on principle.'],
  agree: ['"Yes, dear." Sarcastic octaves.', 'It is agreeing with you in a tone.'],
  mimic: ['"Ner ner ner." It is doing an impression of you.', 'Your own words, back in a silly voice.'],
  talkover: ['It is talking over you.', 'It has not listened to a word of that.'],
  sulk: ['Silence. Then something it had been saving up.', 'It sulked, then blurted.'],
  slip: ['That is not what you played. It misheard.', 'Close enough, it says. It was not.'],
  lastword: ['And it got the last word. Of course it did.', 'You stopped. It did not.'],
  first: ['Off we go: starting on a {name}.', 'It joins you on a {name}.'],
};

const PRIORITY = ['clash', 'parallel', 'key', 'cross', 'leap', 'direct'];

export class Judge {
  constructor() {
    this.count = {};
    this.reset();
  }

  reset() {
    this.last = {}; // voice -> { you, me, move }
  }

  say(id, values = {}) {
    const options = LINES[id];
    const i = this.count[id] = (this.count[id] ?? -1) + 1;
    return options[i % options.length].replace(/\b(an?) \{name\}/i, (_, a) => `${a[0]}${/^[aeiou]/.test(values.name) && values.name !== 'unison' ? 'n' : ''} ${values.name}`)
      .replace('{name}', values.name ?? '');
  }

  /*
   * you, me: notes now sounding. info: { voice, kind, trick, youMoved, meMoved, canon,
   * key, side }. Returns { figure, ok, consonant, perfect, rules, id, text }.
   */
  hear(you, me, { voice, kind, trick, youMoved, meMoved, canon = false, key, side }) {
    const prev = this.last[voice];
    const name = intervalName(you, me);
    const good = consonant(you, me);
    const rules = {};
    const st = prev ? { you: prev.you, me: prev.me, move: prev.move, last: prev, arr: youMoved ? prev.arr : null } : { me: null, last: null, arr: null, move: 0 };
    const faults = broken(st, you, me, { key, side: side ?? (me <= you ? 'below' : 'above') });
    if (faults.includes('key') && inKey(me, key)) faults.splice(faults.indexOf('key'), 1);
    if (faults.includes('key') && !inKey(you, key)) faults.splice(faults.indexOf('key'), 1); // you started it
    if (canon && faults.includes('cross')) faults.splice(faults.indexOf('cross'), 1);
    const passing = !good && (kind === 'pass' || kind === 'sus');
    if (passing) faults.splice(faults.indexOf('clash'), 1);

    const move = prev ? me - prev.me : 0;
    const up = prev ? Math.sign(you - prev.you) : 0;
    for (const id of ['direct', 'leap', 'parallel', 'key']) rules[id] = faults.includes(id) ? 'broken' : 'kept';
    if (youMoved) rules.clash = faults.includes('clash') ? 'broken' : 'kept';
    if (!canon) rules.cross = faults.includes('cross') ? 'broken' : 'kept';
    if (kind === 'sus' || kind === 'resolve') rules.suspension = 'kept';
    if (kind === 'pass') rules.dissonance = 'kept';
    if (!good && !passing) rules.dissonance = 'broken';
    // Two of the rules are habits: following them is worth a light, not doing so is no crime.
    if (up && move && Math.sign(move) !== up) rules.contrary = 'kept';
    if (prev && Math.abs(prev.move) > 4 && meMoved && !faults.includes('recover')) rules.recover = 'kept';
    if (!canon) rules.turns = kind === 'rude' && !youMoved ? 'broken' : 'kept';

    let id;
    const worst = PRIORITY.find((r) => faults.includes(r));
    if (trick) id = trick;
    else if (kind === 'rude' && !youMoved) id = null; // the trick has been announced already
    else if (worst) id = worst;
    else if (kind === 'sus' || kind === 'resolve' || kind === 'pass') id = kind;
    else if (!prev) id = 'first';
    else if (rules.recover === 'kept') id = 'recover';
    else if (rules.contrary === 'kept') id = up > 0 ? 'contraryUp' : 'contraryDown';
    else if (kind === 'out') id = 'out';
    else if (youMoved && !move) id = 'oblique';
    else id = perfect(you, me) ? 'hollow' : 'sweet';

    let line = id;
    if (id === 'parallel') line = cls(you, me) === 7 ? 'parallel5' : 'parallel8';
    if (id === 'clash' && canon) line = 'canonClash';
    const pair = { you, me };
    this.last[voice] = { you, me, move: move || (meMoved ? 0 : prev?.move ?? 0), arr: youMoved ? pair : prev?.arr ?? pair };
    return {
      figure: intervalFigure(you, me), name, consonant: good, perfect: perfect(you, me), passing,
      ok: !worst && kind !== 'rude' && !trick, rules, id, text: line ? this.say(line, { name }) : null,
    };
  }
}
