import type { PartPitch, StaffPitch } from '../score/soundingPitch';
import { pitchOf } from '../score/soundingPitch';
import { NO_TRANSPOSITION, type Pitch, type Transposition, transposeKey, transposePitch } from '../score/transposition';
import type { PitchView } from '../preview/previewState';
import { keyAlter } from './accidentals';

export type PitchUnit = 'step' | 'semitone' | 'octave';

export const STEPS = 'CDEFGAB';
const STEP_SEMITONES = [0, 2, 4, 5, 7, 9, 11];

/** The key and pitches a user sees, which differ from the file when the view is at sounding pitch. */
export interface PitchFrame {
  readonly fifths: number;
  readonly toView: (pitch: Pitch) => Pitch;
  readonly toWritten: (pitch: Pitch) => Pitch;
}

// Ontology: actionTypes.changePitch (REQ-004)
export function pitchFrame(part: PartPitch, staff: string, view: PitchView): PitchFrame {
  const settings: StaffPitch = pitchOf(part, staff);
  const by = view === 'sounding' ? settings.effective : NO_TRANSPOSITION;
  const back: Transposition = { diatonic: -by.diatonic, chromatic: -by.chromatic };
  return {
    fifths: by.chromatic === 0 ? settings.writtenFifths : transposeKey(settings.writtenFifths, by).fifths,
    toView: (pitch) => transposePitch(pitch, by),
    toWritten: (pitch) => transposePitch(pitch, back),
  };
}

export function diatonic({ step, octave }: Pick<Pitch, 'step' | 'octave'>): number {
  return octave * STEPS.length + STEPS.indexOf(step);
}

function fromDiatonic(position: number, fifths: number): Pitch {
  const octave = Math.floor(position / STEPS.length);
  const step = STEPS.charAt(position - octave * STEPS.length);
  return { step, alter: keyAlter(fifths, step), octave };
}

export function semitones({ step, alter, octave }: Pitch): number {
  return octave * 12 + (STEP_SEMITONES[STEPS.indexOf(step)] ?? 0) + alter;
}

export function movePitch(pitch: Pitch, unit: PitchUnit, direction: 1 | -1, fifths: number): Pitch {
  if (unit === 'octave') return { ...pitch, octave: pitch.octave + direction };
  if (unit === 'step') return fromDiatonic(diatonic(pitch) + direction, fifths);
  const target = semitones(pitch) + direction;
  // Prefer notes of the key, then naturals, then sharps going up and flats going down.
  const nearby = [-1, 0, 1].map((offset) => fromDiatonic(diatonic(pitch) + offset, fifths));
  const natural = nearby.map((item) => ({ ...item, alter: 0 }));
  const altered = natural.map((item) => ({ ...item, alter: direction }));
  return [...nearby, ...natural, ...altered].find((item) => semitones(item) === target) ?? { ...pitch, alter: pitch.alter + direction };
}

/** The pitch of this name closest to another one. */
export function nearestPitch(step: string, reference: Pitch, fifths: number): Pitch {
  const near = [-1, 0, 1].map((offset) => diatonic({ step, octave: reference.octave + offset }));
  const from = diatonic(reference);
  const best = near.reduce((a, b) => (Math.abs(b - from) < Math.abs(a - from) ? b : a));
  return fromDiatonic(best, fifths);
}

export function pitchAbove(step: string, reference: Pitch, fifths: number): Pitch {
  const distance = (STEPS.indexOf(step) - STEPS.indexOf(reference.step) + STEPS.length) % STEPS.length;
  return fromDiatonic(diatonic(reference) + (distance || STEPS.length), fifths);
}
