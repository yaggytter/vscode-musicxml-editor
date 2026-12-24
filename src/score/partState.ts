import { applyAttributes, type PartPitch } from './soundingPitch';
import { type MeasureRange, type ScoreIndex, textOf } from './scoreIndex';
import { child, childNumber, parseElement, type XmlElement } from './xmlTree';

/** What earlier <attributes> say about a place in a part. */
export interface PartState {
  readonly divisions: number;
  readonly time: { readonly beats: number; readonly beatType: number } | undefined;
  readonly pitch: PartPitch;
  /** The latest XML of each setting, by name and staff number. */
  readonly settings: ReadonlyMap<string, string>;
}

const START: PartState = { divisions: 1, time: undefined, pitch: new Map(), settings: new Map() };

/** Order of the children of <attributes>. */
export const ATTRIBUTES_ORDER = [
  'footnote', 'level', 'divisions', 'key', 'time', 'staves', 'part-symbol', 'instruments', 'clef',
  'staff-details', 'transpose', 'for-part', 'directive', 'measure-style',
] as const;

export function stateBeforeMeasure(index: ScoreIndex, part: number, measure: number): PartState {
  const earlier = index.parts[part]?.measures.slice(0, measure) ?? [];
  return earlier.flatMap((range: MeasureRange) => range.attributes).reduce(
    (state, range) => foldAttributes(state, textOf(index, range)),
    START,
  );
}

export function foldAttributes(state: PartState, xml: string): PartState {
  const element = parseElement(xml);
  const time = child(element, 'time');
  return {
    divisions: childNumber(element, 'divisions') ?? state.divisions,
    time: time ? readTime(time) : state.time,
    pitch: applyAttributes(element, state.pitch),
    settings: foldSettings(state.settings, element, xml),
  };
}

function foldSettings(settings: ReadonlyMap<string, string>, element: XmlElement, xml: string): ReadonlyMap<string, string> {
  const next = new Map(settings);
  for (const item of element.children) {
    if (item.name === 'measure-style' || item.name === 'directive') continue;
    // A setting without a staff number replaces those of every staff.
    if (!item.attributes.number) for (const key of next.keys()) if (key.startsWith(`${item.name}#`)) next.delete(key);
    next.set(`${item.name}#${item.attributes.number ?? ''}`, xml.slice(item.outerStart, item.outerEnd));
  }
  return next;
}

function readTime(time: XmlElement): PartState['time'] {
  const beats = time.children.filter(({ name }) => name === 'beats');
  const types = time.children.filter(({ name }) => name === 'beat-type');
  const beatType = Math.max(...types.map(({ text }) => Number(text)));
  // Composite signatures such as 3+2/8 or 2/4 + 3/8 are added up.
  const total = beats.reduce((sum, { text }, position) => {
    const count = text.split('+').reduce((value, item) => value + Number(item), 0);
    return sum + (count * beatType) / Number(types[position]?.text ?? beatType);
  }, 0);
  return total > 0 && beatType > 0 && Number.isFinite(total / beatType) ? { beats: total, beatType } : undefined;
}
