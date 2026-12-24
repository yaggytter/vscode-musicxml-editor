import { ATTRIBUTES_ORDER, type PartState } from '../score/partState';
import type { Item, PlacedItem } from '../score/measure';
import { child, childNumber, parseElement, setChild } from '../score/xmlTree';
import { newItem, set } from './noteXml';

const MAX_FACTOR = 64;

/** How much finer the divisions must be so that a length is a whole number of them. */
export function finerFactor(length: number): number | undefined {
  for (let factor = 1; factor <= MAX_FACTOR; factor *= 2) if (Number.isInteger(length * factor)) return factor;
  return undefined;
}

/** Multiplies every length in a measure, and states the finer divisions at its start. */
export function refineMeasure(items: readonly Item[], factor: number, state: PartState): readonly Item[] {
  const scaled = items.map((item): Item => {
    if (item.name === 'note') {
      const duration = childNumber(parseElement(item.xml), 'duration');
      return duration === undefined ? item : { ...item, xml: set(item.xml, 'duration', `<duration>${duration * factor}</duration>`) };
    }
    if (item.name === 'attributes') return item;
    const scale = (tag: string, open: string, value: string) => `<${tag}${open}>${Number(value) * factor}</${tag}>`;
    return { ...item, xml: item.xml.replace(/<(duration|offset)([^>]*)>\s*(-?[\d.]+)\s*<\/\1>/g, (_, tag, open, value) => scale(tag, open, value)) };
  });
  return withDivisions(scaled, state.divisions * factor);
}

/** States divisions at the start of a measure, unless it already states its own. */
export function restoreDivisions(items: readonly Item[], divisions: number): readonly Item[] {
  const leading = leadingAttributes(items);
  const isStated = leading >= 0 && child(parseElement(items[leading]?.xml ?? ''), 'divisions') !== undefined;
  return isStated ? items : withDivisions(items, divisions);
}

export function changesDivisions(items: readonly PlacedItem[]): boolean {
  const leading = leadingAttributes(items);
  return items.some(({ name, xml }, index) => name === 'attributes' && index !== leading && child(parseElement(xml), 'divisions'));
}

function withDivisions(items: readonly Item[], divisions: number): readonly Item[] {
  const xml = `<divisions>${divisions}</divisions>`;
  const leading = leadingAttributes(items);
  if (leading >= 0) {
    return items.map((item, index) => (index === leading ? { ...item, xml: setChild(item.xml, 'divisions', xml, ATTRIBUTES_ORDER) } : item));
  }
  const at = items[0]?.name === 'print' ? 1 : 0;
  return [...items.slice(0, at), newItem(items, `<attributes>${xml}</attributes>`), ...items.slice(at)];
}

/** The <attributes> in front of the first note, or -1. */
function leadingAttributes(items: readonly Item[]): number {
  const firstNote = items.findIndex(({ name }) => name === 'note' || name === 'forward');
  const index = items.findIndex(({ name }) => name === 'attributes');
  return firstNote >= 0 && index > firstNote ? -1 : index;
}
