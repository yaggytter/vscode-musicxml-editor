import { type Item, place, type PlacedNote, voiceEvents } from '../score/measure';
import type { PartState } from '../score/partState';
import { NOTE_ORDER } from '../score/measure';
import { setChildren } from '../score/xmlTree';
import { NOTE_VALUES } from './noteValue';
import { set } from './noteXml';

const EIGHTH = NOTE_VALUES.indexOf('eighth');

/** Beams the notes of a voice again, beat by beat, between two places and in the beams that reach into them. */
export function rebeam(items: readonly Item[], voice: string, from: number, to: number, state: PartState): readonly Item[] {
  const placed = place(items);
  const events = voiceEvents(placed, voice);
  const beat = beatLength(state);
  const start = Math.floor(from / beat) * beat;
  const stop = Math.ceil(to / beat) * beat;
  let first = events.findIndex(({ onset }) => onset >= start);
  if (first < 0) return items;
  let last = events.findLastIndex(({ onset }) => onset < stop);
  last = Math.max(first, last);
  while (first > 0 && isOneOf(events[first - 1], 'begin', 'continue')) first -= 1;
  while (last < events.length - 1 && isOneOf(events[last + 1], 'continue', 'end')) last += 1;

  const region = events.slice(first, last + 1);
  const beams = beamsOf(region, beat);
  const isSingleVoice = new Set(placed.filter(({ note }) => note && note.staff === region[0]?.note.staff).map(({ note }) => note?.voice)).size < 2;
  return items.map((item, index) => {
    const position = region.findIndex((event) => event.index === index);
    const beam = beams[position];
    if (position < 0 || !beam) return item;
    const beamed = setChildren(item.xml, 'beam', beam, NOTE_ORDER);
    // A stem left over from another beam could point the wrong way.
    return { ...item, xml: isSingleVoice && beam.length > 0 ? set(beamed, 'stem', undefined) : beamed };
  });
}

function isOneOf(event: PlacedNote | undefined, ...beams: readonly string[]): boolean {
  return event?.note.beam !== undefined && beams.includes(event.note.beam);
}

export function beatLength({ divisions, time }: Pick<PartState, 'divisions' | 'time'>): number {
  const isCompound = time !== undefined && time.beatType >= 8 && time.beats % 3 === 0;
  return isCompound ? (divisions * 4 * 3) / time.beatType : divisions;
}

function beamsOf(events: readonly PlacedNote[], beat: number): readonly (readonly string[])[] {
  const levels = events.map(({ note }) => (note.kind === 'rest' || !note.value ? 0 : Math.max(0, NOTE_VALUES.indexOf(note.value.name) - EIGHTH + 1)));
  const groups = events.map(({ onset }) => Math.floor(onset / beat + 1e-6));
  const isJoined = (a: number, b: number, level: number) =>
    groups[a] === groups[b] && (levels[a] ?? 0) >= level && (levels[b] ?? 0) >= level;

  return events.map((_, index) => {
    const own = levels[index] ?? 0;
    const isBeamed = isJoined(index - 1, index, 1) || isJoined(index, index + 1, 1);
    if (!isBeamed) return [];
    return Array.from({ length: own }, (_unused, offset) => {
      const level = offset + 1;
      const before = isJoined(index - 1, index, level);
      const after = isJoined(index, index + 1, level);
      const hook = isJoined(index - 1, index, 1) ? 'backward hook' : 'forward hook';
      const kind = before ? (after ? 'continue' : 'end') : after ? 'begin' : hook;
      return `<beam number="${level}">${kind}</beam>`;
    });
  });
}
