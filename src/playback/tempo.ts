import { isNoteValueName, quartersOf } from '../edit/noteValue';
import type { PlacedItem } from '../score/measure';
import { child, childText, parseElement, type XmlElement } from '../score/xmlTree';

/** In quarter notes a minute. */
export const DEFAULT_TEMPO = 120;
const SECONDS_PER_MINUTE = 60;
/** Slower or faster marks are taken for mistakes. */
const MIN_TEMPO = 5;
const MAX_TEMPO = 1000;

export interface TempoChange {
  /** In quarter notes from the start of the measure. */
  readonly onset: number;
  readonly tempo: number;
}

/** A quick look at the text, before the measure is parsed. */
export function mayChangeTempo(xml: string): boolean {
  return /\stempo\s*=|<metronome[\s>]/.test(xml);
}

// Ontology: actionTypes.startPlayback (REQ-030)
/** Takes items that are placed in quarter notes. Offsets are in divisions. */
export function tempoChanges(items: readonly PlacedItem[], divisions: number): readonly TempoChange[] {
  return items.flatMap(({ name, xml, onset }) => {
    if ((name !== 'direction' && name !== 'sound') || !mayChangeTempo(xml)) return [];
    const element = parseElement(xml);
    const tempo = tempoOf(element);
    return tempo !== undefined && tempo >= MIN_TEMPO && tempo <= MAX_TEMPO ? [{ onset: Math.max(0, onset + offsetOf(element) / divisions), tempo }] : [];
  });
}

/** The offset of a mark only moves its sound when the file says so. */
function offsetOf(element: XmlElement): number {
  const own = child(element, 'offset');
  const inSound = child(element, 'sound');
  const offset = (inSound && child(inSound, 'offset')) ?? (element.name === 'sound' || own?.attributes.sound === 'yes' ? own : undefined);
  return Number(offset?.text) || 0;
}

function tempoOf(element: XmlElement): number | undefined {
  const sound = element.name === 'sound' ? element : child(element, 'sound');
  const stated = Number(sound?.attributes.tempo ?? Number.NaN);
  if (stated > 0) return stated;
  const marks = element.children.filter(({ name }) => name === 'direction-type').flatMap(({ children }) => children);
  const metronome = marks.find(({ name }) => name === 'metronome');
  const unit = metronome && childText(metronome, 'beat-unit');
  // Such as "c. 120" or "120-126".
  const beats = Number(/\d+(?:\.\d+)?/.exec((metronome && childText(metronome, 'per-minute')) ?? '')?.[0]);
  if (!metronome || !isNoteValueName(unit) || !(beats > 0)) return undefined;
  return beats * quartersOf({ name: unit, dots: metronome.children.filter(({ name }) => name === 'beat-unit-dot').length });
}

/** How long a stretch of a measure takes. The changes are in order of time. */
export function secondsBetween(changes: readonly TempoChange[], startTempo: number, from: number, to: number): number {
  let seconds = 0;
  let position = from;
  let tempo = startTempo;
  for (const change of changes) {
    if (change.onset > position && change.onset < to) {
      seconds += ((change.onset - position) * SECONDS_PER_MINUTE) / tempo;
      position = change.onset;
    }
    if (change.onset < to) tempo = change.tempo;
  }
  return seconds + ((to - position) * SECONDS_PER_MINUTE) / tempo;
}
