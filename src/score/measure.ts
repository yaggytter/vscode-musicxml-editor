import { type NoteValue, isNoteValueName } from '../edit/noteValue';
import type { Pitch } from './transposition';
import { child, childNumber, childText, parseElement, type XmlStyle } from './xmlTree';

export type NoteKind = 'pitched' | 'percussion' | 'rest';

/** One child of a measure, with the white space and comments in front of it. */
export interface Item {
  readonly name: string;
  readonly lead: string;
  readonly xml: string;
}

export interface MeasureText {
  readonly open: string;
  readonly items: readonly Item[];
  readonly close: string;
}

export interface NoteInfo {
  readonly kind: NoteKind;
  readonly voice: string;
  readonly staff: string;
  readonly isChordMember: boolean;
  readonly isGrace: boolean;
  readonly isCue: boolean;
  readonly isInTuplet: boolean;
  readonly duration: number;
  readonly pitch: Pitch | undefined;
  readonly display: { readonly step: string; readonly octave: number } | undefined;
  readonly instrument: string | undefined;
  readonly value: NoteValue | undefined;
  readonly accidental: string | undefined;
  readonly stem: string | undefined;
  readonly beam: string | undefined;
  readonly tiesTo: boolean;
  readonly tiesFrom: boolean;
}

/** An item with its place in time, in divisions from the start of the measure. */
export interface PlacedItem extends Item {
  readonly index: number;
  readonly onset: number;
  readonly end: number;
  readonly note: NoteInfo | undefined;
}

export interface PlacedNote extends PlacedItem {
  readonly note: NoteInfo;
}

/** Order of the children of <note>. */
export const NOTE_ORDER = [
  'grace', 'cue', 'chord', 'pitch', 'unpitched', 'rest', 'duration', 'tie', 'instrument', 'footnote', 'level',
  'voice', 'type', 'dot', 'accidental', 'time-modification', 'stem', 'notehead', 'notehead-text', 'staff', 'beam',
  'notations', 'lyric', 'play', 'listen',
] as const;

export function parseMeasure(xml: string): MeasureText {
  const element = parseElement(xml);
  let position = element.start;
  const items = element.children.map((item): Item => {
    const lead = xml.slice(position, item.outerStart);
    position = item.outerEnd;
    return { name: item.name, lead, xml: xml.slice(item.outerStart, item.outerEnd) };
  });
  return { open: xml.slice(0, element.start), items, close: xml.slice(position) };
}

export function measureXml({ open, items, close }: MeasureText): string {
  return open + items.map(({ lead, xml }) => lead + xml).join('') + close;
}

export function readNote(xml: string): NoteInfo {
  const element = parseElement(xml);
  const pitch = child(element, 'pitch');
  const unpitched = child(element, 'unpitched');
  const type = childText(element, 'type');
  const notations = element.children.filter(({ name }) => name === 'notations').flatMap(({ children }) => children);
  const ties = [...element.children.filter(({ name }) => name === 'tie'), ...notations.filter(({ name }) => name === 'tied')];
  return {
    kind: pitch ? 'pitched' : unpitched ? 'percussion' : 'rest',
    voice: childText(element, 'voice') ?? '1',
    staff: childText(element, 'staff') ?? '1',
    isChordMember: child(element, 'chord') !== undefined,
    isGrace: child(element, 'grace') !== undefined,
    isCue: child(element, 'cue') !== undefined,
    isInTuplet: child(element, 'time-modification') !== undefined,
    duration: childNumber(element, 'duration') ?? 0,
    pitch: pitch && {
      step: childText(pitch, 'step') ?? 'C',
      alter: childNumber(pitch, 'alter') ?? 0,
      octave: childNumber(pitch, 'octave') ?? 4,
    },
    display: unpitched && {
      step: childText(unpitched, 'display-step') ?? 'B',
      octave: childNumber(unpitched, 'display-octave') ?? 4,
    },
    instrument: child(element, 'instrument')?.attributes.id,
    value: isNoteValueName(type) ? { name: type, dots: element.children.filter(({ name }) => name === 'dot').length } : undefined,
    accidental: childText(element, 'accidental'),
    stem: childText(element, 'stem'),
    beam: element.children.find(({ name, attributes }) => name === 'beam' && (attributes.number ?? '1') === '1')?.text.trim(),
    tiesTo: ties.some(({ attributes }) => attributes.type === 'start'),
    tiesFrom: ties.some(({ attributes }) => attributes.type === 'stop'),
  };
}

export function place(items: readonly Item[]): readonly PlacedItem[] {
  let position = 0;
  let chordOnset = 0;
  return items.map((item, index) => {
    const at = (onset: number, end: number, note?: NoteInfo): PlacedItem => ({ ...item, index, onset, end, note });
    if (item.name === 'note') {
      const note = readNote(item.xml);
      if (note.isGrace) return at(position, position, note);
      if (note.isChordMember) return at(chordOnset, chordOnset + note.duration, note);
      chordOnset = position;
      position += note.duration;
      return at(chordOnset, position, note);
    }
    if (item.name === 'backup' || item.name === 'forward') {
      const duration = childNumber(parseElement(item.xml), 'duration') ?? 0;
      const from = position;
      position += item.name === 'forward' ? duration : -duration;
      return at(from, position);
    }
    return at(position, position);
  });
}

export function isNote(item: PlacedItem): item is PlacedNote {
  return item.note !== undefined;
}

/** The note and the members of its chord, in document order. */
export function chordOf(items: readonly PlacedItem[], index: number): readonly PlacedNote[] {
  // A direction may stand between the notes of a chord.
  const isBetween = (item: PlacedItem | undefined) => item !== undefined && !item.note && item.name !== 'backup' && item.name !== 'forward';
  let first = index;
  while (first > 0 && (items[first]?.note?.isChordMember || isBetween(items[first]))) first -= 1;
  let last = first + 1;
  while (items[last]?.note?.isChordMember || isBetween(items[last])) last += 1;
  return items.slice(first, last).filter(isNote);
}

/** Notes and rests of a voice that start a chord, without grace notes. */
export function voiceEvents(items: readonly PlacedItem[], voice: string): readonly PlacedNote[] {
  return items.filter(isNote).filter(({ note }) => note.voice === voice && !note.isChordMember && !note.isGrace);
}

export function noteStyle(items: readonly Item[]): { readonly lead: string; readonly style: XmlStyle } {
  const sample = items.find(({ name }) => name === 'note') ?? items[0];
  const line = /(\r?\n)([ \t]*)$/.exec(sample?.lead ?? '');
  if (!sample || !line) return { lead: '', style: { eol: '', indent: undefined, unit: '' } };
  const indent = line[2] ?? '';
  const inner = /\n([ \t]*)</.exec(sample.xml)?.[1];
  const lead = (line[1] ?? '\n') + indent;
  if (inner === undefined) return { lead, style: { eol: '', indent: undefined, unit: '' } };
  return { lead, style: { eol: line[1] ?? '\n', indent, unit: inner.slice(indent.length) || '  ' } };
}
