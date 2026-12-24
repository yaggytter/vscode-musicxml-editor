import { type Item, NOTE_ORDER, place, type PlacedNote, voiceEvents } from '../score/measure';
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
  const beams = events.map((_, index) => newBeams(events, index));
  const groups = groupNumbers(beams);
  const isSame = (index: number) => beams[index]?.join() === events[index]?.old.join();
  const changedGroups = new Set(groups.filter((group, index) => group !== NO_BEAM && !isSame(index)));
  const hasOneVoice = (staff: string) => new Set(placed.flatMap(({ note }) => (note?.staff === staff ? [note.voice] : []))).size < 2;

  return items.map((item, index) => {
    const position = events.findIndex((event) => event.index === index);
    const event = events[position];
    if (!event) return item;
    const xml = isSame(position) ? item.xml : setChildren(item.xml, 'beam', beamXml(beams[position] ?? []), NOTE_ORDER);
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

function isJoined(a: BeamEvent | undefined, b: BeamEvent | undefined, level: number): boolean {
  if (!a || !b) return false;
  if (a.isChanged || b.isChanged) return a.beat === b.beat && a.levels >= level && b.levels >= level;
  return ['begin', 'continue'].includes(a.old[level - 1] ?? '') && ['continue', 'end'].includes(b.old[level - 1] ?? '');
}

function newBeams(events: readonly BeamEvent[], index: number): readonly string[] {
  const own = events[index] as BeamEvent;
  const [previous, next] = [events[index - 1], events[index + 1]];
  if (!isJoined(previous, own, 1) && !isJoined(own, next, 1)) return [];
  const count = own.isChanged ? own.levels : Math.max(own.levels, own.old.length);
  return Array.from({ length: count }, (_, offset) => {
    const level = offset + 1;
    const before = isJoined(previous, own, level);
    const after = isJoined(own, next, level);
    if (before) return after ? 'continue' : 'end';
    if (after) return 'begin';
    const old = own.old[offset];
    if (!own.isChanged && old?.endsWith('hook')) return old;
    return isJoined(previous, own, 1) ? 'backward hook' : 'forward hook';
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
