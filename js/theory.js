// Pitches, keys and intervals. Pure functions; notes are MIDI numbers.

export const mod = (n, m) => ((n % m) + m) % m;

export const MODES = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
};

export const TONICS = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const SHARP_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
export const noteName = (n) => SHARP_NAMES[mod(n, 12)] + (Math.floor(n / 12) - 1);

// In two parts a fourth is a dissonance, which surprises everybody once.
const CONSONANT = new Set([0, 3, 4, 7, 8, 9]);
export const cls = (a, b) => Math.abs(a - b) % 12;
export const consonant = (a, b) => CONSONANT.has(cls(a, b));
export const perfect = (a, b) => cls(a, b) === 0 || cls(a, b) === 7;
export const imperfect = (a, b) => consonant(a, b) && !perfect(a, b);

const NAMES = ['octave', 'minor second', 'major second', 'minor third', 'major third', 'fourth', 'tritone', 'fifth', 'minor sixth', 'major sixth', 'minor seventh', 'major seventh'];
const FIGURES = ['8', '♭2', '2', '♭3', '3', '4', '♯4', '5', '♭6', '6', '♭7', '7'];
export const intervalName = (a, b) => (a === b ? 'unison' : NAMES[cls(a, b)]);
export const intervalFigure = (a, b) => (a === b ? '1' : FIGURES[cls(a, b)]);

// Does a whole stack agree? Everything must be consonant with the lowest note;
// between upper voices a fourth is fine, but seconds, sevenths and tritones are not.
export function agree(notes) {
  const low = Math.min(...notes);
  for (let i = 0; i < notes.length; i++) {
    if (!consonant(notes[i], low)) return false;
    for (let j = i + 1; j < notes.length; j++) {
      if (!consonant(notes[i], notes[j]) && (cls(notes[i], notes[j]) !== 5 || notes[i] === low || notes[j] === low)) return false;
    }
  }
  return true;
}

export const inKey = (note, key) => MODES[key.mode].includes(mod(note - key.tonic, 12));

// The notes the partner may use against `against`. Minor keys lend it a raised
// seventh when your note implies the dominant chord.
export function allowed(note, against, key) {
  if (inKey(note, key)) return true;
  if (key.mode === 'major' || mod(note - key.tonic, 12) !== 11) return false;
  return [2, 7, 11].includes(mod(against - key.tonic, 12));
}

// A note as scale steps from the bottom, plus how far it is raised above that step.
export function toDegree(note, key) {
  const scale = MODES[key.mode];
  const rel = note - key.tonic;
  const pc = mod(rel, 12);
  let i = 0;
  while (i < 6 && scale[i + 1] <= pc) i++;
  return { degree: Math.floor(rel / 12) * 7 + i, raise: pc - scale[i] };
}

export function fromDegree({ degree, raise }, key) {
  return key.tonic + Math.floor(degree / 7) * 12 + MODES[key.mode][mod(degree, 7)] + raise;
}

export function shiftInKey(note, steps, key) {
  const d = toDegree(note, key);
  return fromDegree({ degree: d.degree + steps, raise: d.raise }, key);
}

export function mirrorInKey(note, axis, key) {
  const d = toDegree(note, key);
  const a = toDegree(axis, key);
  return fromDegree({ degree: 2 * a.degree - d.degree, raise: a.raise - d.raise }, key);
}

// Small repeatable random numbers, so answers can be tested and asked for again.
export function seeded(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
