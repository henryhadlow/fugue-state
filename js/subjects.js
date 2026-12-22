// Starting subjects: [note, beats] pairs, or null for a rest. The traditional and
// composed ones are long out of copyright; the rest were written for this instrument.

const line = (...pairs) => {
  const notes = [];
  let beat = 0;
  for (const [note, beats, sung = 0.92] of pairs) {
    if (note !== null) notes.push({ beat, dur: beats * sung, note, vel: 0.8 });
    beat += beats;
  }
  return { notes, length: beat };
};

export const SUBJECTS = [
  {
    id: 'stairs', name: 'Up the Stairs', by: 'written for Fugue State', tonic: 0, mode: 'major', tempo: 104, delay: 2,
    ...line([60, 1], [62, 1], [64, 1], [65, 1], [67, 1.5], [69, 0.5], [67, 1], [64, 1], [65, 1], [62, 1], [64, 1], [60, 1], [62, 1], [59, 1], [60, 2]),
  },
  {
    id: 'grumble', name: 'Grumble', by: 'written for Fugue State', tonic: 9, mode: 'minor', tempo: 112, delay: 4,
    ...line([69, 1], [76, 1], [77, 0.5], [76, 0.5], [74, 0.5], [72, 0.5], [71, 1], [74, 1], [72, 0.5], [71, 0.5], [69, 1], [68, 1], [69, 0.5], [71, 0.5], [72, 1], [71, 1], [69, 2], [null, 2]),
  },
  {
    id: 'jacques', name: 'Frère Jacques', by: 'traditional French', tonic: 5, mode: 'major', tempo: 116, delay: 8,
    ...line(...[0, 1].flatMap(() => [[65, 1], [67, 1], [69, 1], [65, 1]]), ...[0, 1].flatMap(() => [[69, 1], [70, 1], [72, 2]]),
      ...[0, 1].flatMap(() => [[72, 0.75], [74, 0.25], [72, 0.75], [70, 0.25], [69, 1], [65, 1]]), ...[0, 1].flatMap(() => [[65, 1], [60, 1], [65, 2]])),
  },
  {
    id: 'fux', name: 'The one in the textbook', by: 'J. J. Fux, 1725', tonic: 2, mode: 'dorian', tempo: 132, delay: 2,
    ...line([62, 2], [65, 2], [64, 2], [62, 2], [67, 2], [65, 2], [69, 2], [67, 2], [65, 2], [64, 2], [62, 4]),
  },
  {
    id: 'art', name: 'The Art of Fugue', by: 'J. S. Bach, about 1742', tonic: 2, mode: 'minor', tempo: 120, delay: 4,
    ...line([62, 2], [69, 2], [65, 2], [62, 2], [61, 2], [62, 1], [64, 1], [65, 2.5], [67, 0.5], [65, 0.5], [64, 0.5], [62, 2]),
  },
  {
    id: 'mozart', name: 'Ah, vous dirai-je, maman', by: 'traditional French, 1761', tonic: 0, mode: 'major', tempo: 120, delay: 4,
    ...line([60, 1], [60, 1], [67, 1], [67, 1], [69, 1], [69, 1], [67, 2], [65, 1], [65, 1], [64, 1], [64, 1], [62, 1], [62, 1], [60, 2]),
  },
];
