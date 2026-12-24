import { SaxesParser } from 'saxes';

interface KeyChange {
  readonly measureIndex: number;
  /** 1-based, counted through all parts. */
  readonly staff: number;
  readonly fifths: number;
  /** The key was already in force and is only written again. */
  readonly isRepeated?: boolean;
}

export interface KeyChanges {
  readonly staffCount: number;
  readonly measureCount: number;
  /** Keys written after the first measure. */
  readonly changes: readonly KeyChange[];
}

/** Reads where each staff of a readable score-partwise document changes its key. */
export function collectKeyChanges(source: string): KeyChanges {
  const parser = new SaxesParser();
  const found: KeyChange[] = [];
  let staffCount = 0;
  let measureCount = 0;
  let partStaves = 1;
  let measureIndex = -1;
  /** Position in the measure, in divisions. */
  let position = 0;
  let duration = 0;
  let isChordNote = false;
  let keyStaff: number | undefined;
  let partKeys: { measureIndex: number; staff: number | undefined; fifths: number }[] = [];
  let text = '';

  parser.on('opentag', ({ name, attributes }) => {
    text = '';
    if (name === 'part') {
      partStaves = 1;
      measureIndex = -1;
      partKeys = [];
    } else if (name === 'measure') {
      measureIndex += 1;
      position = 0;
    } else if (name === 'note') {
      duration = 0;
      isChordNote = false;
    } else if (name === 'chord') {
      isChordNote = true;
    } else if (name === 'key') {
      keyStaff = attributes.number ? Number(attributes.number) : undefined;
    }
  });
  const addText = (chunk: string) => {
    text += chunk;
  };
  parser.on('text', addText);
  parser.on('cdata', addText);
  parser.on('closetag', ({ name }) => {
    if (name === 'staves') partStaves = Math.max(partStaves, Number(text) || 1);
    if (name === 'duration') duration = Number(text) || 0;
    if ((name === 'note' && !isChordNote) || name === 'forward') position += duration;
    if (name === 'backup') position -= duration;
    // Only bar lines can take a new key here, so a change inside a measure is drawn at the next one.
    if (name === 'fifths') partKeys.push({ measureIndex: measureIndex + (position > 0 ? 1 : 0), staff: keyStaff, fifths: Number(text) });
    if (name !== 'part') return;
    measureCount = Math.max(measureCount, measureIndex + 1);
    for (let staff = 1; staff <= partStaves; staff += 1) {
      let current: number | undefined;
      for (const change of partKeys) {
        if (change.staff !== undefined && change.staff !== staff) continue;
        if (change.measureIndex > 0) {
          const { fifths } = change;
          found.push({ measureIndex: change.measureIndex, staff: staffCount + staff, fifths, ...(fifths === current && { isRepeated: true }) });
        }
        current = change.fifths;
      }
    }
    staffCount += partStaves;
  });
  parser.write(source).close();
  return { staffCount, measureCount, changes: found };
}

/** Verovio 6.5 gives a key change of the first part to every staff, and drops those of the others. */
export function needsKeyRepair({ changes, staffCount }: KeyChanges): boolean {
  return [...groupByMeasure(changes).values()].some(
    (group) => group.length !== staffCount || new Set(group.map(({ fifths }) => fifths)).size > 1,
  );
}

/** Replaces the key changes in Verovio's MEI by one per staff. Returns undefined when the measures do not match. */
export function repairKeyChanges(mei: string, { changes, measureCount }: KeyChanges): string | undefined {
  const bodyStart = mei.indexOf('<section');
  if (bodyStart < 0) return undefined;
  const body = mei
    .slice(bodyStart)
    .replace(/<scoreDef\b[^>]*?(?:\/>|>[\s\S]*?<\/scoreDef>)/g, removeKey);
  if ([...body.matchAll(/<measure\b/g)].length !== measureCount) return undefined;

  const groups = groupByMeasure(changes.filter(({ isRepeated }) => !isRepeated));
  let measureIndex = -1;
  const repaired = body.replace(/<measure\b/g, (measure) => {
    measureIndex += 1;
    const group = groups.get(measureIndex);
    return group ? `${staffKeys(group)}${measure}` : measure;
  });
  return mei.slice(0, bodyStart) + repaired;
}

function removeKey(scoreDef: string): string {
  const rest = scoreDef.replace(/<keySig\b[^>]*?(?:\/>|>[\s\S]*?<\/keySig>)/g, '');
  return /^<scoreDef\b[^>]*>\s*<\/scoreDef>$/.test(rest) ? '' : rest;
}

function staffKeys(changes: readonly KeyChange[]): string {
  const staves = changes.map(({ staff, fifths }) => `<staffDef n="${staff}"><keySig sig="${signature(fifths)}"/></staffDef>`);
  return `<scoreDef><staffGrp>${staves.join('')}</staffGrp></scoreDef>`;
}

function signature(fifths: number): string {
  if (fifths === 0) return '0';
  return `${Math.abs(fifths)}${fifths > 0 ? 's' : 'f'}`;
}

function groupByMeasure(changes: readonly KeyChange[]): ReadonlyMap<number, readonly KeyChange[]> {
  const groups = new Map<number, KeyChange[]>();
  for (const change of changes) groups.set(change.measureIndex, [...(groups.get(change.measureIndex) ?? []), change]);
  return groups;
}
