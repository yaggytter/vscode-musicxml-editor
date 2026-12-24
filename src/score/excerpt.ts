import { ATTRIBUTES_ORDER, foldAttributes, type PartState, stateBeforeMeasure } from './partState';
import { measureXml, parseMeasure } from './measure';
import { indexScore, textOf } from './scoreIndex';

/** The measures of one drawn page: the first measure of each system, and the last measure. */
export interface PageLayout {
  readonly systemStarts: readonly number[];
  readonly last: number;
  readonly isFirstPage: boolean;
}

/**
 * Cuts the measures of one page out of a score, as a small score that looks the same.
 * Engraving it takes a fraction of the time of the whole score.
 */
// Ontology: actionTypes.refreshPreview (NFR-004)
export function excerptOf(source: string, { systemStarts, last, isFirstPage }: PageLayout): string {
  const index = indexScore(source);
  const from = systemStarts[0] ?? 0;
  const header = source.slice(0, index.parts[0]?.start ?? 0);
  const parts = index.parts.map((part, number) => {
    const open = source.slice(part.start, part.measures[0]?.start ?? part.start);
    const measures = part.measures.slice(from, last + 1).map((range, offset) => {
      const xml = textOf(index, range).replace(/<print\b[^>]*?(?:\/>|>[\s\S]*?<\/print>)/g, '');
      if (offset === 0) return from === 0 ? xml : withSettings(xml, stateBeforeMeasure(index, number, from));
      if (!systemStarts.includes(from + offset)) return xml;
      return xml.replace(/^<measure\b(?:"[^"]*"|'[^']*'|[^>"'])*>/, '$&<print new-system="yes"/>');
    });
    return `${open}${measures.join('')}</part>`;
  });
  return `${isFirstPage ? header : continuedHeader(header)}${parts.join('')}</score-partwise>`;
}

/** States everything that earlier measures set, at the start of this one. */
function withSettings(xml: string, state: PartState): string {
  const measure = parseMeasure(xml);
  const firstNote = measure.items.findIndex(({ name }) => name === 'note');
  const leading = measure.items.findIndex(({ name }) => name === 'attributes');
  const isLeading = leading >= 0 && (firstNote < 0 || leading < firstNote);
  const own = isLeading ? measure.items[leading]?.xml : undefined;
  const inherited = new Map([...state.settings].map(([key, value]) => [key, key.startsWith('time#') ? hidden(value) : value]));
  const { settings } = own ? foldAttributes({ ...state, settings: inherited }, own) : { settings: inherited };
  const ordered = [...settings].toSorted(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b));
  const attributes = { name: 'attributes', lead: '', xml: `<attributes>${ordered.map(([, value]) => value).join('')}</attributes>` };
  const others = isLeading ? measure.items.toSpliced(leading, 1) : measure.items;
  return measureXml({ ...measure, items: [attributes, ...others] });
}

/** Unlike clefs and keys, a time signature is not drawn again on every line. */
function hidden(time: string): string {
  return time.replace(/^<time\b(?![^>]*\sprint-object=)/, '<time print-object="no"');
}

function rank(key: string): number {
  return ATTRIBUTES_ORDER.findIndex((name) => name === key.split('#')[0]);
}

/** Pages after the first have no title, and abbreviated part names. */
function continuedHeader(header: string): string {
  const abbreviated = (xml: string, name: string, abbreviation: string) => {
    const short = new RegExp(`<${abbreviation}\\b[^>]*>([^<]*)</`).exec(xml)?.[1] ?? '';
    return xml.replace(new RegExp(`(<${name}\\b[^>]*>)[^<]*(?=</)`), (_, open: string) => open + short);
  };
  return header
    .replace(/<(work|movement-title|movement-number|credit|identification)\b[^>]*>[\s\S]*?<\/\1>/g, '')
    .replace(/<(part-name-display|group-name-display)\b[^>]*>[\s\S]*?<\/\1>/g, '')
    .replace(/<score-part\s[\s\S]*?<\/score-part>/g, (xml) => abbreviated(xml, 'part-name', 'part-abbreviation'))
    .replace(/<part-group\s[^>]*>[\s\S]*?<\/part-group>/g, (xml) => abbreviated(xml, 'group-name', 'group-abbreviation'));
}
