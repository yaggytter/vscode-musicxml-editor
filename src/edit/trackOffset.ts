export interface TextChange {
  readonly rangeOffset: number;
  readonly rangeLength: number;
  readonly text: string;
}

/** Where an offset is after changes that all refer to the text before them. Undefined when its text was replaced. */
export function trackOffset(offset: number, changes: readonly TextChange[]): number | undefined {
  let shift = 0;
  for (const { rangeOffset, rangeLength, text } of changes) {
    const end = rangeOffset + rangeLength;
    if (end <= offset) shift += text.length - rangeLength;
    else if (rangeOffset <= offset) return undefined;
  }
  return offset + shift;
}
