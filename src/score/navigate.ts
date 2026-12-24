import { readMeasure } from '../edit/scoreDraft';
import type { NoteAddress } from './noteAddress';
import { chordOf, isNote, place, type PlacedNote } from './measure';
import { stateBeforeMeasure } from './partState';
import type { ScoreIndex } from './scoreIndex';

export type Move = 'next' | 'previous' | 'nextMeasure' | 'previousMeasure' | 'up' | 'down';

function notesOf(index: ScoreIndex, part: number, measure: number): readonly PlacedNote[] {
  return place(readMeasure(index, part, measure)?.items ?? []).filter(isNote);
}

export function firstNote(index: ScoreIndex): NoteAddress | undefined {
  for (const [part, { measures }] of index.parts.entries()) {
    const measure = measures.findIndex((_, position) => notesOf(index, part, position).length > 0);
    if (measure >= 0) return { part, measure, note: 0 };
  }
  return undefined;
}

/** Where a keyboard move leads. Stays in place at the edges of the score. */
// Ontology: actionTypes.selectNote (REQ-010)
export function moveSelection(index: ScoreIndex, from: NoteAddress, move: Move): NoteAddress {
  const notes = notesOf(index, from.part, from.measure);
  const current = notes[from.note];
  if (!current) return from;
  switch (move) {
    case 'next':
    case 'previous':
      return besides(index, from, notes, current, move === 'next' ? 1 : -1);
    case 'nextMeasure':
      return measureStart(index, from, current, 1);
    case 'previousMeasure':
      return measureStart(index, from, current, -1);
    default:
      return above(index, from, current, move === 'down' ? 1 : -1);
  }
}

function besides(index: ScoreIndex, from: NoteAddress, notes: readonly PlacedNote[], current: PlacedNote, direction: 1 | -1): NoteAddress {
  const events = notes.filter(({ note }) => note.voice === current.note.voice && !note.isChordMember);
  const main = chordOf(place(readMeasure(index, from.part, from.measure)?.items ?? []), current.index)[0]?.index;
  const next = events[events.findIndex((item) => item.index === main) + direction];
  if (next) return { ...from, note: notes.indexOf(next) };
  return sameVoiceBeyond(index, from, current, direction);
}

/** The nearest event of the voice in other measures, however far. */
function sameVoiceBeyond(index: ScoreIndex, from: NoteAddress, { note }: PlacedNote, direction: 1 | -1): NoteAddress {
  const count = index.parts[from.part]?.measures.length ?? 0;
  for (let measure = from.measure + direction; measure >= 0 && measure < count; measure += direction) {
    const notes = notesOf(index, from.part, measure);
    const events = notes.filter((item) => !item.note.isChordMember && item.note.voice === note.voice);
    const found = direction > 0 ? events[0] : events.at(-1);
    if (found) return { ...from, measure, note: notes.indexOf(found) };
  }
  return from;
}

function measureStart(index: ScoreIndex, from: NoteAddress, { note }: PlacedNote, direction: 1 | -1): NoteAddress {
  const count = index.parts[from.part]?.measures.length ?? 0;
  for (let measure = from.measure + direction; measure >= 0 && measure < count; measure += direction) {
    const notes = notesOf(index, from.part, measure);
    const events = notes.filter((item) => !item.note.isChordMember);
    const sameVoice = events.filter((item) => item.note.voice === note.voice);
    const sameStaff = events.filter((item) => item.note.staff === note.staff);
    const candidates = [sameVoice, sameStaff, events].find((group) => group.length > 0);
    const found = candidates?.[0];
    if (found) return { ...from, measure, note: notes.indexOf(found) };
  }
  return from;
}

interface Sounding {
  readonly address: NoteAddress;
  readonly item: PlacedNote;
}

function above(index: ScoreIndex, from: NoteAddress, current: PlacedNote, direction: 1 | -1): NoteAddress {
  const moment = current.onset / stateDivisions(index, from.part, from.measure);
  const isCurrent = ({ address }: Sounding) => address.part === from.part && address.note === from.note;
  // Parts that rest for the whole score still have rests, so one step normally finds something.
  for (let part = from.part, sounding = soundingAt(index, part, from.measure, moment, current); index.parts[part]; ) {
    const position = sounding.findIndex(isCurrent);
    const next = position >= 0 ? sounding[position + direction] : direction > 0 ? sounding[0] : sounding.at(-1);
    if (next) return next.address;
    part += direction;
    sounding = soundingAt(index, part, from.measure, moment, undefined);
  }
  return from;
}

/** Notes of a part heard at a moment, from the top staff and highest pitch down. */
function soundingAt(index: ScoreIndex, part: number, measure: number, moment: number, current: PlacedNote | undefined): readonly Sounding[] {
  if (!index.parts[part]) return [];
  const divisions = stateDivisions(index, part, measure);
  const at = moment * divisions;
  const height = ({ note }: PlacedNote) => {
    const place = note.pitch ?? note.display;
    return place ? place.octave * 7 + 'CDEFGAB'.indexOf(place.step) : Number.NEGATIVE_INFINITY;
  };
  return notesOf(index, part, measure)
    .map((item, note): Sounding => ({ address: { part, measure, note }, item }))
    .filter(({ item }) => item.index === current?.index || (!item.note.isGrace && item.onset <= at + 1e-6 && item.end > at + 1e-6))
    .toSorted((a, b) => {
      const [x, y] = [a.item, b.item];
      const isSameVoice = x.note.voice === y.note.voice;
      return Number(x.note.staff) - Number(y.note.staff) || (isSameVoice ? 0 : x.note.voice.localeCompare(y.note.voice, 'en', { numeric: true })) || height(y) - height(x);
    });
}

function stateDivisions(index: ScoreIndex, part: number, measure: number): number {
  const own = readMeasure(index, part, measure)?.items.find(({ name }) => name === 'attributes')?.xml ?? '';
  const stated = Number(/<divisions[^>]*>\s*([\d.]+)/.exec(own)?.[1]);
  return stated > 0 ? stated : stateBeforeMeasure(index, part, measure).divisions;
}

/** The note whose XML contains an offset in the source. */
// Ontology: actionTypes.followSourceCursor (REQ-011)
export function noteAtOffset(index: ScoreIndex, offset: number): NoteAddress | undefined {
  const part = index.parts.findIndex(({ start, end }) => start <= offset && offset < end);
  const measures = index.parts[part]?.measures ?? [];
  const measure = measures.findIndex(({ start, end }) => start <= offset && offset < end);
  const ranges = noteRanges(index, part, measure);
  // Without white space between notes, the end of one is the start of the next.
  const inside = ranges.findIndex(({ start, end }) => start <= offset && offset < end);
  const note = inside >= 0 ? inside : ranges.findIndex(({ end }) => offset === end);
  return note < 0 ? undefined : { part, measure, note };
}

export function noteRange(index: ScoreIndex, { part, measure, note }: NoteAddress): { start: number; end: number } | undefined {
  return noteRanges(index, part, measure)[note];
}

function noteRanges(index: ScoreIndex, part: number, measure: number): readonly { start: number; end: number }[] {
  const text = readMeasure(index, part, measure);
  const range = index.parts[part]?.measures[measure];
  if (!text || !range) return [];
  let position = range.start + text.open.length;
  return text.items.flatMap(({ name, lead, xml }) => {
    const start = position + lead.length;
    position = start + xml.length;
    return name === 'note' ? [{ start, end: position }] : [];
  });
}
