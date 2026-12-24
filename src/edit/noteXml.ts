import type { Item, NoteInfo, PlacedItem } from '../score/measure';
import { NOTE_ORDER, noteStyle } from '../score/measure';
import type { Pitch } from '../score/transposition';
import { formatElement, parseElement, setChild, setChildren } from '../score/xmlTree';
import type { NoteValue } from './noteValue';

/** Small rewrites of one <note>. Each returns new XML and leaves everything else as it was. */

export function set(xml: string, name: string, replacement: string | undefined): string {
  return setChild(xml, name, replacement, NOTE_ORDER);
}

export function pitchXml({ step, alter, octave }: Pitch): string {
  return `<pitch><step>${step}</step>${alter === 0 ? '' : `<alter>${alter}</alter>`}<octave>${octave}</octave></pitch>`;
}

export function withLength(xml: string, duration: number, value: NoteValue | undefined): string {
  // A rest that filled the measure is an ordinary one from now on.
  const own = xml.replace(/(<rest\b[^>]*?)\s+measure\s*=\s*(?:"[^"]*"|'[^']*')/, '$1');
  const lengthened = set(own, 'duration', `<duration>${duration}</duration>`);
  if (!value) return lengthened;
  const typed = set(lengthened, 'type', `<type>${value.name}</type>`);
  return setChildren(typed, 'dot', Array.from({ length: value.dots }, () => '<dot/>'), NOTE_ORDER);
}

/** Removes a tie, both as sound (<tie>) and as notation (<tied>). */
export function withoutTie(xml: string, type: 'start' | 'stop'): string {
  const keep = (name: string) => children(xml, name).filter((item) => parseElement(item).attributes.type !== type);
  return mapNotations(setChildren(xml, 'tie', keep('tie'), NOTE_ORDER), (item) => {
    const { name, attributes } = parseElement(item);
    return name === 'tied' && attributes.type === type ? undefined : item;
  });
}

/** Keeps the notations for which `map` returns XML, and drops <notations> when it becomes empty. */
export function mapNotations(xml: string, map: (notation: string) => string | undefined): string {
  const all = children(xml, 'notations');
  if (all.length === 0) return xml;
  const next = all.flatMap((notations) => {
    const items = contents(notations);
    const kept = items.map(map).filter((item) => item !== undefined);
    if (kept.length === items.length && kept.every((item, index) => item === items[index])) return [notations];
    return kept.length > 0 ? [`<notations>${kept.join('')}</notations>`] : [];
  });
  return next.length === all.length && next.every((item, index) => item === all[index])
    ? xml
    : setChildren(xml, 'notations', next, NOTE_ORDER);
}

export function addNotations(xml: string, notations: readonly string[]): string {
  if (notations.length === 0) return xml;
  const existing = children(xml, 'notations');
  const merged = `<notations>${[...existing.flatMap(contents), ...notations].join('')}</notations>`;
  return setChildren(xml, 'notations', [merged], NOTE_ORDER);
}

export function notationsOf(xml: string, name?: string): readonly string[] {
  return children(xml, 'notations').flatMap(contents).filter((item) => name === undefined || parseElement(item).name === name);
}

/** Direct children of one name, as XML. */
export function children(xml: string, name: string): readonly string[] {
  return parseElement(xml).children.filter((item) => item.name === name).map((item) => xml.slice(item.outerStart, item.outerEnd));
}

function contents(xml: string): readonly string[] {
  return parseElement(xml).children.map((item) => xml.slice(item.outerStart, item.outerEnd));
}

/** Turns a note into a rest of the same length. Slurs and tuplets stay, so that their other ends still match. */
export function toRest(xml: string): string {
  const removed = ['chord', 'tie', 'instrument', 'accidental', 'stem', 'notehead', 'notehead-text', 'beam', 'lyric', 'play'];
  const bare = removed.reduce((result, name) => set(result, name, undefined), xml);
  const spanners = mapNotations(bare, (item) => (['slur', 'tuplet'].includes(parseElement(item).name) ? item : undefined));
  return withSound(spanners, '<rest/>');
}

/** Replaces what a note sounds: <pitch>, <unpitched> or <rest>. */
export function withSound(xml: string, sound: string): string {
  const { children: items } = parseElement(xml);
  const current = items.find(({ name }) => name === 'pitch' || name === 'unpitched' || name === 'rest');
  const name = parseElement(sound).name;
  if (current?.name === name) return set(xml, name, sound);
  return set(current ? set(xml, current.name, undefined) : xml, name, sound);
}

/** New items in the style of the measure they go into. */
export function newItem(items: readonly Item[], xml: string): Item {
  const { lead, style } = noteStyle(items);
  return { name: parseElement(xml).name, lead, xml: formatElement(xml, style) };
}

export function restXml(duration: number, value: NoteValue, like: NoteInfo, hasStaff: boolean): string {
  return `<note><rest/><duration>${duration}</duration><voice>${like.voice}</voice><type>${value.name}</type>${'<dot/>'.repeat(
    value.dots,
  )}${hasStaff ? `<staff>${like.staff}</staff>` : ''}</note>`;
}

export function hasStaff({ xml }: PlacedItem): boolean {
  return children(xml, 'staff').length > 0;
}
