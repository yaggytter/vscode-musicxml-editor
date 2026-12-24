import type { NoteAddress } from '../score/noteAddress';
import { isNote, type Item, type NoteInfo, place, type PlacedNote } from '../score/measure';
import type { ScoreIndex } from '../score/scoreIndex';
import { noteNumber, readMeasure } from './scoreDraft';

type Direction = 'next' | 'previous';

/** Finds the note at the other end of a tie, also across a bar line. */
export function tiedNote(index: ScoreIndex, address: NoteAddress, direction: Direction): NoteAddress | undefined {
  const items = place(readMeasure(index, address.part, address.measure)?.items ?? []);
  const notes = items.filter(isNote);
  const from = notes[address.note];
  if (!from || !(direction === 'next' ? from.note.tiesTo : from.note.tiesFrom)) return undefined;

  const isPartner = ({ note }: PlacedNote) =>
    (direction === 'next' ? note.tiesFrom : note.tiesTo) && note.voice === from.note.voice && isSameSound(note, from.note);
  const here = notes.find((other) =>
    other !== from && isPartner(other) && (direction === 'next' ? other.onset === from.end : other.end === from.onset),
  );
  const found = (measure: number, note: PlacedNote | undefined, all: readonly PlacedNote[]) =>
    note && { part: address.part, measure, note: all.indexOf(note) };
  if (here) return found(address.measure, here, notes);

  const measureEnd = Math.max(0, ...items.map(({ end }) => end));
  if (direction === 'next' ? from.end < measureEnd : from.onset > 0) return undefined;
  const beyond = address.measure + (direction === 'next' ? 1 : -1);
  const others = place(readMeasure(index, address.part, beyond)?.items ?? []).filter(isNote);
  const partner = direction === 'next'
    ? others.find((other) => other.onset === 0 && isPartner(other))
    : others.findLast(isPartner);
  return found(beyond, partner, others);
}

/** All notes that sound as one with this note, itself included. */
export function tiedChain(index: ScoreIndex, address: NoteAddress): readonly NoteAddress[] {
  const follow = (direction: Direction): readonly NoteAddress[] => {
    const chain: NoteAddress[] = [];
    let next = tiedNote(index, address, direction);
    while (next) {
      chain.push(next);
      next = tiedNote(index, next, direction);
    }
    return chain;
  };
  return [address, ...follow('previous'), ...follow('next')];
}

export function addressOf(address: NoteAddress, items: readonly Item[], itemIndex: number): NoteAddress {
  return { ...address, note: noteNumber(items, itemIndex) };
}

function isSameSound(a: NoteInfo, b: NoteInfo): boolean {
  const key = ({ pitch, display }: NoteInfo) =>
    pitch ? `${pitch.step}${pitch.alter}/${pitch.octave}` : `${display?.step}/${display?.octave}`;
  return key(a) === key(b);
}
