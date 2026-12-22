# Fugue State

A counterpoint partner in the browser. You play one line; a second voice answers
it, following the old rules about which intervals may follow which. A knob called
**Manners** runs from Palestrina to pub argument, dropping the rules one at a time
until the voices are squabbling. It can also play canons: your own line coming back
later, higher, upside down, backwards, or at half or double speed.

It works with a USB MIDI keyboard (laid out for the Arturia MiniLab 37), the computer
keyboard, a mouse or a touch screen.

## Run it

Nothing to build or install.

```bash
python3 -m http.server 8103
```

Then open <http://localhost:8103> in Chrome, Edge or Firefox. (Opening `index.html`
straight from disk does not work, because browsers will not load modules from
`file://`.) Any static host will do, GitHub Pages included: every path is relative.
MIDI needs `https://` or `localhost`.

```bash
npm test
```

runs the tests (Node 20 or later, no dependencies).

## How to play

1. Press **Play me the demo** to hear one tune three times as manners decline.
2. Play any keys, one at a time. Something answers each one.
3. Drag **Manners** to the right.
4. Press **Record**, play a line, press **Finish** where it should come round again.
   It loops, with an answer planned for the whole phrase. **Different answer** gives
   you another one, joining at the next note. While it loops, your keys play on top.
5. Switch **Answer** to **Canon** and play against yourself.

You are always one voice: a new key takes over from the last.

### What you see

Gold is you, red the second voice, green the third, blue the fourth. The number between
two voices is the interval: a ring for a perfect one, a dashed line for a dissonance,
yellow if it is a proper passing note or suspension and pink if it is just rude. The
board keeps the last seven. The sentence beside it names the rule just kept or broken.
Faint notes right of the line are already certain to happen.

Green dots on the keys are suggestions. In canon they mark notes that will agree with
what is about to come back. In *Free* they mark notes that make the partner hang on and
suspend.

### Partner settings

| Setting | Does |
|---|---|
| Below you, Above you | Which side it sits |
| Note for note | One note for each of yours, at the same instant |
| Two to one | With you, then again half way to your next note |
| Free | Holds notes over, suspends, wanders, and fills in if you hold a key |
| Third voice | Adds a voice on your other side. If it has no legal note, it says nothing |

### Canon settings

Three followers, each with its own delay in beats, interval, speed and direction.
Transposition stays in the key unless you choose **Exact**, which keeps every step to the
semitone. Upside down reflects around your first note.

- **Backwards** needs a finished phrase, so that follower waits until you record one.
- **Half speed** falls further and further behind while you play.
- **Double speed** cannot overtake you, so it listens for two delays' worth, says all of
  it in half the time, and waits for more.
- With looser manners, followers misremember the odd note.

Pausing for a couple of beats starts a new phrase.

## The rules

In the order the knob drops them:

| Rule | Kind |
|---|---|
| Climb back after a leap | habit |
| Go the other way (contrary motion) | habit |
| No sliding in the same direction into a fifth or octave | hard |
| No ugly leaps (tritones, major sixths, sevenths, more than an octave) | hard |
| No parallel fifths or octaves, next to each other or on successive notes of yours | hard |
| Prepare suspensions and resolve them down by step | hard |
| Dissonance only in passing, by step | hard |
| Agree on the beat: thirds, fifths, sixths and octaves. A fourth counts as a dissonance | hard |
| Stay on your own side | habit |
| Wait your turn | manners |
| Stay in the key | hard |

A hard rule is never broken until the knob passes it. A habit is a strong preference: some
of your notes make it impossible. If you play a note from outside the key, the partner may
borrow one to agree with it, and minor keys lend it a raised seventh.

Once a rule has gone, the partner starts to enjoy breaking it. Past *Jazz trio* it also
has a few party pieces: nagging on one note, contradicting you twice as far, mimicking your
last three notes, talking over you, agreeing sarcastically in octaves, sulking then blurting,
and always having the last word.

## It cannot see the future

Live, the partner does not know your next note. So:

- **When you play**, it answers at once, from what has already happened. Nothing is held
  back or guessed at that moment.
- **In the gap**, it guesses how long your note will last from the middle of your last few
  gaps, and plans a short move. Your next note always cancels whatever is left of the plan.
- **It only takes risks it can get out of.** A passing dissonance is a step from safety
  whatever you play next, because any five neighbouring semitones hold a third or a sixth
  against any note outside the octave. That is also why it will not pass out of an octave.
- **If you never play again**, it resolves by itself, then stops soon after you let go.
- **A suspension** resolves down if you give it time. If you move before it can, it steps
  clear by the nearest legal route, which is occasionally upwards.

A looped phrase is different: the future is known. There it tries many whole answers side
by side, keeps the best, and makes sure the end leads legally back to the beginning. If no
legal way back exists, it takes a breath before the join.

`test/partner.test.js` checks this with a separate referee, written from the textbook rules
and not from the partner's code. It plays 3,600 tidy, wild and chromatic melodies in five
keys, with wrong guesses and interruptions, and allows no broken hard rules at full
strictness. The third voice is checked against both others.

## Using a MiniLab 37

Press **Connect MIDI** and allow access.

| On the controller | Does |
|---|---|
| Keys, C2 to C5 | Play, sounding an octave higher (C3 to C6) |
| Pitch strip | Bends your voice only |
| Mod strip (CC 1), knob 1 (CC 74) | Manners |
| Knobs 2 to 4 (CC 71, 76, 77) | Room, follower 1 delay, follower 1 interval |
| Knobs 5 to 8 (CC 93, 18, 19, 16) | Tempo, key, mode, volume |
| Faders (CC 82, 83, 85, 17) | Levels: you, second, third, fourth |
| Pads 1 to 8 (notes 36 to 43, channel 10) | Record, play or stop, different answer, partner or canon, side, busyness, third voice, all notes off |
| Pads 9 to 16 (second bank) | Followers 1, 2 and 3 on, follower 1 upside down, backwards and speed, next subject, demo |
| Sustain pedal | Record, then finish |

**None of this has been tried on the real keyboard.** The numbers are the MiniLab 3's factory
settings, as used in Notia and Bum Notes, which the 37 is reported to share. The pads' second
bank, the knob order and the pedal are the least certain. To fix anything:

- Open **Controller and MIDI**, press **Learn**, click an outlined control, then move a knob
  or hit a pad. It is remembered in the browser.
- If the octave is wrong, press **Find my lowest key**, then the lowest key.

To play other instruments, choose an output under **Send notes to**. You are on channel 1,
the second, third and fourth voices on 2, 3 and 4, and anything you play over a loop on 5.

## Computer keyboard

| Keys | Do |
|---|---|
| A W S E D F T G Y H U J K O L P ; ' | Play, from C |
| Z, X | Octave down, up |
| 1 to 7 | Manners, from Palestrina to pub |
| Space | Play or stop the phrase |
| R, N, Q | Record or finish, different answer, next subject |
| M, V, B, C | Partner or canon, side, busyness, third voice |
| Esc | All notes off |

## The tunes

*Frère Jacques* and *Ah, vous dirai-je, maman* are traditional. The textbook one is the
Dorian cantus firmus from Fux's *Gradus ad Parnassum* (1725), and the other is the subject of
Bach's *The Art of Fugue*. *Up the Stairs* and *Grumble* were written for this.

## Code

| File | Contents |
|---|---|
| `js/theory.js` | Keys, intervals, moving about in scale steps |
| `js/partner.js` | The rules, the live partner, the planner for loops, bad manners |
| `js/canon.js` | Followers: transposing, mirroring, reversing, timing |
| `js/judge.js` | The commentary: what was kept or broken, and what to say about it |
| `js/engine.js` | Settings, live timing, looper, demo. One queue, one note per voice |
| `js/subjects.js` | The starting tunes |
| `js/audio.js`, `js/midi.js` | Synth; Web MIDI in and out, with Learn |
| `js/score.js`, `js/ui.js`, `js/main.js` | The window, the page, the wiring |

Everything down to `subjects.js` runs without a browser. `window.fugue` in the console gives
you the instrument, synth and MIDI objects. The synth and MIDI code are adapted from Notia
and Bum Notes.
