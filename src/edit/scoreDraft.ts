import type { NoteAddress } from '../score/noteAddress';
import {
  chordOf,
  type Item,
  isNote,
  type MeasureText,
  measureXml,
  parseMeasure,
  place,
  type PlacedItem,
  type PlacedNote,
} from '../score/measure';
import { foldAttributes, type PartState, stateBeforeMeasure } from '../score/partState';
import { type ScoreIndex, textOf } from '../score/scoreIndex';
import { reject } from './rejection';

export interface Replacement {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

export interface EditResult {
  readonly replacements: readonly Replacement[];
  readonly selected: NoteAddress;
  /** After note entry, the selection moves on to what follows the new note. */
  readonly advances?: boolean;
}

export interface NoteContext {
  readonly address: NoteAddress;
  readonly measure: MeasureText;
  readonly placed: readonly PlacedItem[];
  readonly target: PlacedNote;
  readonly chord: readonly PlacedNote[];
  /** What the attributes say at the start of the measure and at the note. */
  readonly startState: PartState;
  readonly state: PartState;
}

export function readMeasure(index: ScoreIndex, part: number, measure: number): MeasureText | undefined {
  const range = index.parts[part]?.measures[measure];
  return range && parseMeasure(textOf(index, range));
}

// Ontology: actionTypes.selectNote (REQ-010, REQ-026)
export function findNote(index: ScoreIndex, address: NoteAddress): NoteContext {
  const measure = readMeasure(index, address.part, address.measure);
  const placed = place(measure?.items ?? []);
  const target = placed.filter(isNote)[address.note];
  if (!measure || !target) return reject('選んだ音符がソースに見つかりません。もう一度選んでください。');
  const before = stateBeforeMeasure(index, address.part, address.measure);
  const attributes = placed.filter(({ name }) => name === 'attributes');
  const fold = (items: readonly PlacedItem[]) => items.reduce((state, { xml }) => foldAttributes(state, xml), before);
  return {
    address,
    measure,
    placed,
    target,
    chord: chordOf(placed, target.index),
    startState: fold(attributes.filter(({ onset, index: at }) => onset === 0 && at < target.index)),
    state: fold(attributes.filter(({ index: at }) => at < target.index)),
  };
}

/** The number of the note at an item position, as used in addresses. */
export function noteNumber(items: readonly Item[], itemIndex: number): number {
  return items.slice(0, itemIndex).filter(({ name }) => name === 'note').length;
}

/** Replaces only the part of a measure that differs. */
export function replaceMeasure(index: ScoreIndex, part: number, measure: number, items: readonly Item[]): readonly Replacement[] {
  const range = index.parts[part]?.measures[measure];
  const text = readMeasure(index, part, measure);
  if (!range || !text) return [];
  const before = textOf(index, range);
  const after = measureXml({ ...text, items });
  if (before === after) return [];
  let head = 0;
  while (head < before.length && before[head] === after[head]) head += 1;
  let tail = 0;
  while (tail < Math.min(before.length, after.length) - head && before.at(-1 - tail) === after.at(-1 - tail)) tail += 1;
  return [{ start: range.start + head, end: range.end - tail, text: after.slice(head, after.length - tail) }];
}

export function applyReplacements(source: string, replacements: readonly Replacement[]): string {
  let result = source;
  for (const { start, end, text } of replacements.toSorted((a, b) => b.start - a.start)) {
    result = result.slice(0, start) + text + result.slice(end);
  }
  return result;
}
