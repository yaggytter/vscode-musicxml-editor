import { type Item, isNote, place } from '../score/measure';
import { parseElement } from '../score/xmlTree';
import { addNotations, mapNotations, notationsOf } from './noteXml';

interface SlurPairs {
  /** Slurs of the kept note that ended on a removed one, and so are gone as a whole. */
  readonly closed: readonly string[];
  /** Ends on removed notes whose other end is still in the score. */
  readonly open: readonly string[];
}

/** Matches the ends of slurs on a kept note and on the removed notes behind it, in document order. */
export function pairSlurs(own: readonly string[], taken: readonly string[]): SlurPairs {
  const started: { readonly slur: string; readonly isOwn: boolean }[] = [];
  const closed: string[] = [];
  const stops: string[] = [];
  const read = (slur: string, isOwn: boolean) => {
    const { type, number = '1' } = parseElement(slur).attributes;
    if (type === 'start') started.push({ slur, isOwn });
    if (type !== 'stop') return;
    const partner = started.findLastIndex((item) => (parseElement(item.slur).attributes.number ?? '1') === number);
    const [found] = partner < 0 ? [] : started.splice(partner, 1);
    if (found?.isOwn) closed.push(found.slur);
    else if (!found && !isOwn) stops.push(slur);
  };
  // On one note, a slur ends before the next one starts.
  const stopsFirst = (slurs: readonly string[]) => slurs.toSorted((a, b) => Number(isStart(a)) - Number(isStart(b)));
  for (const slur of stopsFirst(own)) read(slur, true);
  for (const slur of taken) read(slur, false);
  return { closed, open: [...stops, ...started.filter(({ isOwn }) => !isOwn).map(({ slur }) => slur)] };
}

export function dropSlurs(xml: string, dropped: readonly string[]): string {
  const left = [...dropped];
  return mapNotations(xml, (notation) => {
    const position = left.indexOf(notation);
    if (position < 0) return notation;
    left.splice(position, 1);
    return undefined;
  });
}

/** Moves the ends of slurs from a removed note to the notes beside it, unless the slur only joined those two. */
export function moveSlurEnds(items: readonly Item[], slurs: readonly string[], voice: string, at: number): readonly Item[] {
  return slurs.reduce((result, slur) => {
    const notes = place(result).filter(isNote).filter(({ note }) => note.voice === voice && !note.isChordMember);
    const before = notes.findLast(({ index }) => index < at);
    const after = notes.find(({ index }) => index >= at);
    const target = (isStart(slur) ? after : before) ?? after ?? before;
    if (!target) return result;
    const number = parseElement(slur).attributes.number ?? '1';
    const partner = notationsOf(target.xml, 'slur').find((other) => {
      const { type, number: otherNumber = '1' } = parseElement(other).attributes;
      return otherNumber === number && type === (isStart(slur) ? 'stop' : 'start');
    });
    const isBetween = target === (isStart(slur) ? after : before);
    const xml = partner && isBetween ? dropSlurs(target.xml, [partner]) : addNotations(target.xml, [slur]);
    return result.map((item, index) => (index === target.index ? { ...item, xml } : item));
  }, items);
}

function isStart(slur: string): boolean {
  return parseElement(slur).attributes.type === 'start';
}
