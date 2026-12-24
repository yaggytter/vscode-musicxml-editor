/** Identifies a note by its place in the document. Valid only for the source it was read from. */
// Ontology: objectTypes.Note (REQ-010, NFR-001)
export interface NoteAddress {
  readonly part: number;
  readonly measure: number;
  /** Counted through every <note> of the measure, in document order. */
  readonly note: number;
}

const NOTE_ID = /^mxl-n(\d+)-(\d+)-(\d+)$/;
const MEASURE_ID = /^mxl-m(\d+)$/;
const TAGS = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<(part|measure|note)(?=[\s>/])((?:"[^"]*"|'[^']*'|[^>"'])*)>/g;

export function noteId({ part, measure, note }: NoteAddress): string {
  return `mxl-n${part}-${measure}-${note}`;
}

export function parseNoteId(id: string): NoteAddress | undefined {
  const match = NOTE_ID.exec(id);
  return match ? { part: Number(match[1]), measure: Number(match[2]), note: Number(match[3]) } : undefined;
}

export function parseMeasureId(id: string): number | undefined {
  const match = MEASURE_ID.exec(id);
  return match ? Number(match[1]) : undefined;
}

/** Gives notes and measures ids in a copy for display. The ids are never written to the file. */
export function withDisplayIds(source: string, firstMeasure = 0): string {
  let part = -1;
  let measure = -1;
  let note = -1;
  return source.replace(TAGS, (tag: string, name: string | undefined, tail: string) => {
    if (name === 'part') {
      part += 1;
      measure = firstMeasure - 1;
      return tag;
    }
    if (name === 'measure') {
      measure += 1;
      note = -1;
      return part === 0 ? withId(name, tail, `mxl-m${measure}`) : tag;
    }
    if (name === 'note') {
      note += 1;
      return withId(name, tail, noteId({ part, measure, note }));
    }
    return tag;
  });
}

function withId(name: string, tail: string, id: string): string {
  return `<${name} id="${id}"${tail.replace(/\sid\s*=\s*("[^"]*"|'[^']*')/, '')}>`;
}
