export interface Range {
  readonly start: number;
  readonly end: number;
}

export interface MeasureRange extends Range {
  readonly attributes: readonly Range[];
}

export interface PartRange extends Range {
  readonly id: string;
  readonly measures: readonly MeasureRange[];
}

/** Where the parts and measures of a readable score are. Fast enough to rebuild after every edit. */
export interface ScoreIndex {
  readonly source: string;
  readonly parts: readonly PartRange[];
}

/** Comments and CDATA are matched first, so that tags inside them do not count. */
const TAGS = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<(\/?)(part|measure|attributes)(?=[\s>/])((?:"[^"]*"|'[^']*'|[^>"'])*)>/g;

export function indexScore(source: string): ScoreIndex {
  const parts: PartRange[] = [];
  let measures: MeasureRange[] = [];
  let attributes: Range[] = [];
  let partStart = 0;
  let partId = '';
  let measureStart = 0;
  let attributesStart = 0;

  const open = (name: string, start: number, tail: string) => {
    if (name === 'part') {
      partStart = start;
      partId = /\sid\s*=\s*["']([^"']*)["']/.exec(tail)?.[1] ?? '';
      measures = [];
    } else if (name === 'measure') {
      measureStart = start;
      attributes = [];
    } else {
      attributesStart = start;
    }
  };
  const close = (name: string, end: number) => {
    if (name === 'part') parts.push({ start: partStart, end, id: partId, measures });
    else if (name === 'measure') measures.push({ start: measureStart, end, attributes });
    else attributes.push({ start: attributesStart, end });
  };
  for (const match of source.matchAll(TAGS)) {
    const [text, slash, name, tail = ''] = match;
    if (!name) continue;
    if (!slash) open(name, match.index, tail);
    if (slash || tail.endsWith('/')) close(name, match.index + text.length);
  }
  return { source, parts };
}

export function textOf({ source }: ScoreIndex, { start, end }: Range): string {
  return source.slice(start, end);
}
