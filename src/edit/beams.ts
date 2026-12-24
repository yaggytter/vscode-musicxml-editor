import { chordOf, type Item, NOTE_ORDER, place, type PlacedNote, voiceEvents } from '../score/measure';
import type { PartState } from '../score/partState';
import { parseElement, setChildren } from '../score/xmlTree';
import { NOTE_VALUES } from './noteValue';
import { children, set } from './noteXml';

const EIGHTH = NOTE_VALUES.indexOf('eighth');
const NO_BEAM = -1;

interface BeamEvent extends PlacedNote {
  /** The beams it had, from the first level on. */
  readonly old: readonly string[];
  readonly isChanged: boolean;
  readonly beat: number;
  /** How many beams its length asks for. */
  readonly levels: number;
}

/**
 * Beams the notes of a voice again between two places. There they are grouped by beat.
 * Outside, notes that shared a beam still do, as far as no changed note parts them.
 */
export function rebeam(items: readonly Item[], voice: string, from: number, to: number, state: PartState): readonly Item[] {
  const placed = place(items);
  const beat = beatLength(state);
  const events = voiceEvents(placed, voice).map((event): BeamEvent => ({
    ...event,
    old: beamKinds(event.xml),
    isChanged: event.onset >= from && event.onset < to,
    beat: Math.floor(event.onset / beat + 1e-6),
    levels: event.note.kind === 'rest' || !event.note.value ? 0 : Math.max(0, NOTE_VALUES.indexOf(event.note.value.name) - EIGHTH + 1),
  }));
  const joins = joinsOf(events);
  const beams = events.map((_, index) => newBeams(events, index, joins));
  const groups = groupNumbers(beams);
  const isSame = (index: number) => beams[index]?.join() === events[index]?.old.join();
  const changedGroups = new Set(groups.filter((group, index) => group !== NO_BEAM && !isSame(index)));
  const hasOneVoice = (staff: string) => new Set(placed.flatMap(({ note }) => (note?.staff === staff ? [note.voice] : []))).size < 2;

  return items.map((item, index) => {
    const note = placed[index]?.note;
    const head = note?.isChordMember && note.voice === voice && !note.isGrace ? chordOf(placed, index)[0]?.index : index;
    const position = events.findIndex((event) => event.index === head);
    const event = events[position];
    if (!event) return item;
    // Some programs write the beams on every note of a chord.
    const isWritten = head === index || children(item.xml, 'beam').length > 0;
    const xml = isSame(position) || !isWritten ? item.xml : setChildren(item.xml, 'beam', beamXml(beams[position] ?? []), NOTE_ORDER);
    // A stem left over from another beam could point the wrong way.
    const isLoose = changedGroups.has(groups[position] ?? NO_BEAM) && hasOneVoice(event.note.staff);
    return { ...item, xml: isLoose ? set(xml, 'stem', undefined) : xml };
  });
}

export function beatLength({ divisions, time }: Pick<PartState, 'divisions' | 'time'>): number {
  const isCompound = time !== undefined && time.beatType >= 8 && time.beats % 3 === 0;
  return isCompound ? (divisions * 4 * 3) / time.beatType : divisions;
}

function beamKinds(xml: string): readonly string[] {
  return children(xml, 'beam')
    .map((beam) => parseElement(beam))
    .toSorted((a, b) => Number(a.attributes.number ?? 1) - Number(b.attributes.number ?? 1))
    .map(({ text }) => text.trim());
}

function beamXml(kinds: readonly string[]): readonly string[] {
  return kinds.map((kind, offset) => `<beam number="${offset + 1}">${kind}</beam>`);
}

/** For each level, whether each event shares a beam with the next one. */
type Joins = readonly (readonly boolean[])[];

const MAX_LEVELS = 8;

function joinsOf(events: readonly BeamEvent[]): Joins {
  return Array.from({ length: MAX_LEVELS }, (_, offset) => {
    let isOpen = false;
    const joins = events.map((event, index) => {
      const old = event.old[offset];
      // A beam goes on over rests, which often do not mention it.
      if (old !== undefined || event.note.kind !== 'rest') isOpen = old === 'begin' || old === 'continue';
      const next = events[index + 1];
      if (!next) return false;
      if (!event.isChanged && !next.isChanged) return isOpen;
      return event.beat === next.beat && event.levels > offset && next.levels > offset;
    });
    return withoutLooseRests(events, joins, offset);
  });
}

/** A beam that would end on a rest ends on the note before it, and likewise at the start. */
function withoutLooseRests(events: readonly BeamEvent[], joins: readonly boolean[], offset: number): readonly boolean[] {
  const result = [...joins];
  const isLoose = (index: number) => events[index]?.note.kind === 'rest' && events[index]?.old[offset] === undefined;
  for (let index = 0; index < events.length; index += 1) {
    if (isLoose(index) && !result[index - 1]) result[index] = false;
  }
  for (let index = events.length - 1; index > 0; index -= 1) {
    if (isLoose(index) && !result[index]) result[index - 1] = false;
  }
  return result;
}

function newBeams(events: readonly BeamEvent[], index: number, joins: Joins): readonly string[] {
  const own = events[index] as BeamEvent;
  const isJoined = (offset: number, position: number) => joins[offset]?.[position] ?? false;
  if (!isJoined(0, index - 1) && !isJoined(0, index)) return [];
  const count = own.isChanged ? own.levels : Math.max(own.levels, own.old.length);
  return Array.from({ length: count }, (_, offset) => {
    const before = isJoined(offset, index - 1);
    const after = isJoined(offset, index);
    if (before) return after ? 'continue' : 'end';
    if (after) return 'begin';
    const old = own.old[offset];
    if (!own.isChanged && old?.endsWith('hook')) return old;
    return isJoined(0, index - 1) ? 'backward hook' : 'forward hook';
  });
}

/** Beams the run of grace notes around a place again, after one of them is gone. */
export function rebeamGraces(items: readonly Item[], voice: string, at: number): readonly Item[] {
  const placed = place(items);
  const isGrace = (index: number) => placed[index]?.note?.isGrace === true && placed[index]?.note?.voice === voice;
  let first = at;
  while (isGrace(first - 1)) first -= 1;
  let last = at;
  while (isGrace(last)) last += 1;
  const heads = placed.slice(first, last).filter(({ note }) => !note?.isChordMember);
  const old = heads.map(({ xml }) => beamKinds(xml));
  return items.map((item, index) => {
    const position = heads.findIndex((head) => head.index === index);
    const own = old[position];
    if (!own || own.length === 0) return item;
    const kinds = heads.length < 2 ? [] : own.map((kind, offset) => {
      const before = (old[position - 1]?.length ?? 0) > offset;
      const after = (old[position + 1]?.length ?? 0) > offset;
      return before ? (after ? 'continue' : 'end') : after ? 'begin' : kind;
    });
    return kinds.join() === own.join() ? item : { ...item, xml: setChildren(item.xml, 'beam', beamXml(kinds), NOTE_ORDER) };
  });
}

/** Numbers the beams, so that all notes under one can be found. */
function groupNumbers(beams: readonly (readonly string[])[]): readonly number[] {
  let group = NO_BEAM;
  return beams.map(([first]) => {
    if (first === undefined) return NO_BEAM;
    if (first === 'begin') group += 1;
    return group;
  });
}
