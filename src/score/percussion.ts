import { readNote } from './measure';
import type { ScoreIndex } from './scoreIndex';
import { partDefinition } from './partDefinition';
import { child, childNumber, childText, parseElement } from './xmlTree';

// Ontology: objectTypes.PercussionInstrument (REQ-002, REQ-021, REQ-030)
export interface PercussionInstrument {
  readonly id: string;
  readonly name: string;
  readonly displayStep: string;
  readonly displayOctave: number;
  readonly notehead: string | undefined;
  /** The General MIDI key that it sounds as. */
  readonly midiKey: number;
}

type Look = readonly [step: string, octave: number, notehead?: string];

/** Usual places on a five-line drum staff, by General MIDI key. */
const USUAL_LOOKS: ReadonlyMap<number, Look> = new Map<number, Look>([
  [35, ['F', 4]], [36, ['F', 4]], [37, ['C', 5, 'x']], [38, ['C', 5]], [39, ['C', 5, 'x']], [40, ['C', 5]],
  [41, ['G', 4]], [42, ['G', 5, 'x']], [43, ['A', 4]], [44, ['D', 4, 'x']], [45, ['B', 4]], [46, ['G', 5, 'circle-x']],
  [47, ['D', 5]], [48, ['E', 5]], [49, ['A', 5, 'x']], [50, ['F', 5]], [51, ['F', 5, 'x']], [52, ['A', 5, 'x']],
  [53, ['F', 5, 'diamond']], [54, ['B', 4, 'x']], [55, ['B', 5, 'x']], [56, ['E', 5, 'triangle']], [57, ['B', 5, 'x']],
  [59, ['F', 5, 'x']],
]);
const UNKNOWN_LOOK: Look = ['C', 5];
const SNARE_KEY = 38;
/** The keys that General MIDI defines for drums. */
const MIN_DRUM_KEY = 35;
const MAX_DRUM_KEY = 81;

/** The drum that is usually written in this way, for notes without MIDI data. */
export function usualKey(step: string | undefined, octave: number | undefined, notehead: string | undefined): number {
  const isPlain = !notehead || notehead === 'normal';
  const inPlace = [...USUAL_LOOKS].filter(([, look]) => look[0] === step && look[1] === octave);
  const same = inPlace.find(([, look]) => (isPlain ? look[2] === undefined : look[2] === notehead));
  return (same ?? inPlace[0])?.[0] ?? SNARE_KEY;
}

const PERCUSSION_NOTES = /<unpitched[\s/>]/;
const PERCUSSION_CLEF = /<sign[^>]*>\s*percussion\s*</;

/** Whether new notes of a part have no pitch. A pitched part may still strike the body of its instrument now and then. */
export function isPercussionPart(index: ScoreIndex, part: number): boolean {
  const range = index.parts[part];
  if (!range) return false;
  const body = index.source.slice(range.start, range.end);
  if (/<pitch[\s>]/.test(body)) return false;
  return PERCUSSION_NOTES.test(body) || PERCUSSION_CLEF.test(body) || percussionOf(index, part).length > 0;
}

/** The instruments of a part, in the order of its definition. Empty when the part is not percussion. */
export function percussionOf(index: ScoreIndex, part: number): readonly PercussionInstrument[] {
  const range = index.parts[part];
  if (!range) return [];
  const definition = partDefinition(index, part);
  if (!definition) return [];

  const body = index.source.slice(range.start, range.end);
  const midi = definition.children.filter(({ name }) => name === 'midi-instrument');
  const keyOf = (id: string) => {
    const instrument = midi.find(({ attributes }) => attributes.id === id);
    const number = instrument && childNumber(instrument, 'midi-unpitched');
    // MusicXML counts General MIDI keys from 1.
    return number === undefined ? undefined : number - 1;
  };
  const isPercussion = PERCUSSION_NOTES.test(body) || PERCUSSION_CLEF.test(body) || midi.some((item) => child(item, 'midi-unpitched'));
  if (!isPercussion) return [];
  return definition.children
    .filter(({ name }) => name === 'score-instrument')
    .map((item) => {
      const id = item.attributes.id ?? '';
      const [displayStep, displayOctave, notehead] = usedLook(body, id) ?? USUAL_LOOKS.get(keyOf(id) ?? -1) ?? UNKNOWN_LOOK;
      const key = keyOf(id);
      const midiKey = key !== undefined && key >= MIN_DRUM_KEY && key <= MAX_DRUM_KEY ? key : usualKey(displayStep, displayOctave, notehead);
      return { id, name: childText(item, 'instrument-name') ?? id, displayStep, displayOctave, notehead, midiKey };
    });
}

/** How the part already writes this instrument. */
function usedLook(body: string, id: string): Look | undefined {
  const pattern = new RegExp(`<instrument\\s+id\\s*=\\s*["']${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["']`, 'g');
  for (const { index } of body.matchAll(pattern)) {
    const start = Math.max(body.lastIndexOf('<note>', index), body.lastIndexOf('<note ', index));
    const end = body.indexOf('</note>', index);
    if (start < 0 || end < 0) continue;
    const xml = body.slice(start, end + '</note>'.length);
    const { display } = readNote(xml);
    if (display) return [display.step, display.octave, childText(parseElement(xml), 'notehead')];
  }
  return undefined;
}

/** From the top of the staff down to the bottom; instruments in the same place keep their defined order. */
export function byPosition(instruments: readonly PercussionInstrument[]): readonly PercussionInstrument[] {
  const height = ({ displayStep, displayOctave }: PercussionInstrument) => displayOctave * 7 + 'CDEFGAB'.indexOf(displayStep);
  return instruments.toSorted((a, b) => height(b) - height(a));
}
