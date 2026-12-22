// Canon: your own line coming back at you. Pure functions.
//
// A follower is { on, delay (beats), interval, exact, flip, back, speed }.

import { shiftInKey, mirrorInKey } from './theory.js';

export const INTERVALS = {
  'octave down': { steps: -7, semis: -12 },
  'sixth down': { steps: -5, semis: -9 },
  'fifth down': { steps: -4, semis: -7 },
  'fourth down': { steps: -3, semis: -5 },
  'third down': { steps: -2, semis: -4 },
  'second down': { steps: -1, semis: -2 },
  'same pitch': { steps: 0, semis: 0 },
  'second up': { steps: 1, semis: 2 },
  'third up': { steps: 2, semis: 4 },
  'fourth up': { steps: 3, semis: 5 },
  'fifth up': { steps: 4, semis: 7 },
  'sixth up': { steps: 5, semis: 9 },
  'octave up': { steps: 7, semis: 12 },
};

export const SPEEDS = { half: 0.5, normal: 1, double: 2 };

const LOW = 24;
const HIGH = 103;

// What a follower sings for `note`. `axis` is the phrase's first note: turning upside
// down reflects everything around it.
export function followNote(note, axis, f, key) {
  const { steps, semis } = INTERVALS[f.interval];
  let n = note;
  if (f.flip) n = f.exact ? 2 * axis - n : mirrorInKey(n, axis, key);
  n = f.exact ? n + semis : shiftInKey(n, steps, key);
  while (n < LOW) n += 12;
  while (n > HIGH) n -= 12;
  return n;
}

/*
 * When a live follower sings something you played `u` beats into the phrase.
 * Half speed falls further and further behind, as it must. Double speed would overtake
 * you, so it listens to two delays' worth, says the lot in half the time, and waits.
 */
export function followBeat(u, f) {
  const speed = SPEEDS[f.speed];
  if (speed <= 1) return f.delay + u / speed;
  const block = 2 * f.delay;
  const start = Math.floor(u / block + 1e-9) * block;
  return start + f.delay + (u - start) / speed;
}

// A follower's version of a finished phrase, as a loop of its own. Backwards is only
// possible here, because you cannot start from the end of something unfinished.
export function render(notes, length, f, key) {
  const speed = SPEEDS[f.speed];
  const axis = notes[0]?.note ?? 60;
  const events = notes.map((e) => {
    const dur = Math.min(e.dur, length);
    const beat = f.back ? Math.max(0, length - e.beat - dur) : e.beat;
    return { ...e, beat: beat / speed, dur: dur / speed, note: followNote(e.note, axis, f, key), kind: 'canon' };
  }).sort((a, b) => a.beat - b.beat);
  return { events, period: length / speed, offset: f.delay };
}
