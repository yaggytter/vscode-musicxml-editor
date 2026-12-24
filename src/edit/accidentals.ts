import { isNote, type Item, place } from '../score/measure';
import type { PartState } from '../score/partState';
import { foldAttributes } from '../score/partState';
import { ACCIDENTALS, pitchOf } from '../score/soundingPitch';
import type { Pitch } from '../score/transposition';
import { set } from './noteXml';

const SHARP_ORDER = 'FCGDAEB';

export function keyAlter(fifths: number, step: string): number {
  const position = SHARP_ORDER.indexOf(step);
  if (fifths > 0) return position < fifths ? 1 : 0;
  return 6 - position < -fifths ? -1 : 0;
}

export function writtenFifths(state: PartState, staff: string): number {
  return pitchOf(state.pitch, staff).writtenFifths;
}

/**
 * Shows the accidentals that the changed pitches need: on the edited note exactly
 * when it differs from what is in force, and on later notes that would read wrong.
 */
export function fixAccidentals(
  items: readonly Item[],
  staff: string,
  changed: readonly Pitch[],
  edited: number | undefined,
  start: PartState,
): readonly Item[] {
  const isAffected = (pitch: Pitch) => changed.some(({ step, octave }) => step === pitch.step && octave === pitch.octave);
  const inForce = new Map<string, number>();
  const names = new Map<number, string | undefined>();
  let state = start;
  const placed = place(items);
  for (const item of placed.toSorted((a, b) => a.onset - b.onset || a.index - b.index)) {
    if (item.name === 'attributes') state = foldAttributes(state, item.xml);
    if (!isNote(item) || !item.note.pitch || item.note.staff !== staff || !isAffected(item.note.pitch)) continue;
    const { pitch, accidental, tiesFrom } = item.note;
    const key = `${pitch.step}${pitch.octave}`;
    const isNeeded = pitch.alter !== (inForce.get(key) ?? keyAlter(writtenFifths(state, staff), pitch.step));
    const isTiedOver = tiesFrom && !accidental;
    if (item.index === edited) names.set(item.index, isNeeded && !tiesFrom ? ACCIDENTALS.get(pitch.alter) : undefined);
    else if (isNeeded && !accidental && !tiesFrom) names.set(item.index, ACCIDENTALS.get(pitch.alter));
    if (!isTiedOver) inForce.set(key, pitch.alter);
  }
  return items.map((item, index) => {
    if (!names.has(index)) return item;
    const name = names.get(index);
    return { ...item, xml: set(item.xml, 'accidental', name && `<accidental>${name}</accidental>`) };
  });
}
