/** Difference from written to sounding pitch, octaves included. */
export interface Transposition {
  readonly diatonic: number;
  readonly chromatic: number;
}

export interface Pitch {
  readonly step: string;
  readonly alter: number;
  readonly octave: number;
}

export const NO_TRANSPOSITION: Transposition = { diatonic: 0, chromatic: 0 };

const STEPS = 'CDEFGAB';
const STEP_SEMITONES = [0, 2, 4, 5, 7, 9, 11] as const;
const STEPS_PER_OCTAVE = 7;
const SEMITONES_PER_OCTAVE = 12;
const MAX_KEY_FIFTHS = 7;
/** Usual number of steps for 0–11 semitones, for files that leave out <diatonic>. */
const USUAL_DIATONIC = [0, 1, 1, 2, 2, 3, 3, 4, 5, 5, 6, 6] as const;

export function usualDiatonic(chromatic: number): number {
  const size = Math.abs(chromatic);
  const steps = Math.floor(size / SEMITONES_PER_OCTAVE) * STEPS_PER_OCTAVE + (USUAL_DIATONIC[size % SEMITONES_PER_OCTAVE] ?? 0);
  return chromatic < 0 ? -steps : steps;
}

/** Instruments that differ only by octaves (guitar, double bass, piccolo) stay as written. */
export function forSoundingView(transposition: Transposition): Transposition {
  return transposition.chromatic % SEMITONES_PER_OCTAVE === 0 ? NO_TRANSPOSITION : transposition;
}

export function transposePitch(pitch: Pitch, by: Transposition): Pitch {
  const stepIndex = STEPS.indexOf(pitch.step);
  if (stepIndex < 0) return pitch;
  const position = pitch.octave * STEPS_PER_OCTAVE + stepIndex + by.diatonic;
  const octave = Math.floor(position / STEPS_PER_OCTAVE);
  const newIndex = position - octave * STEPS_PER_OCTAVE;
  const target = semitones(pitch) + by.chromatic;
  return { step: STEPS.charAt(newIndex), alter: target - naturalSemitones(octave, newIndex), octave };
}

/** From C 0 up. */
export function semitones({ step, alter, octave }: Pitch): number {
  return naturalSemitones(octave, STEPS.indexOf(step)) + alter;
}

function naturalSemitones(octave: number, stepIndex: number): number {
  return octave * SEMITONES_PER_OCTAVE + (STEP_SEMITONES[stepIndex] ?? 0);
}

export interface TransposedKey {
  readonly fifths: number;
  /** The transposition to use for the notes in this key, respelled when the key was. */
  readonly transposition: Transposition;
}

/** Moves a key signature, and respells it (for example 9 flats as 3 sharps) when it has no signature. */
export function transposeKey(fifths: number, by: Transposition): TransposedKey {
  const moved = fifths + 7 * by.chromatic - 12 * by.diatonic;
  if (moved > MAX_KEY_FIFTHS) {
    return { fifths: moved - 12, transposition: { ...by, diatonic: by.diatonic + 1 } };
  }
  if (moved < -MAX_KEY_FIFTHS) {
    return { fifths: moved + 12, transposition: { ...by, diatonic: by.diatonic - 1 } };
  }
  return { fifths: moved, transposition: by };
}
