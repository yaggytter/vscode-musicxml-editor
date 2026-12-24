// Ontology: actionTypes.openPreview
import { beforeAll, describe, expect, it } from 'vitest';
import createVerovioModule from 'verovio/wasm';
import { VerovioToolkit } from 'verovio/esm';
import { collectKeyChanges, needsKeyRepair } from './keyChanges';
import { type EngravingToolkit, ScoreRenderer } from './scoreRenderer';

const NOTE = '<note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><type>whole</type></note>';
const key = (fifths: number | undefined) => (fifths === undefined ? '' : `<key><fifths>${fifths}</fifths></key>`);

interface Bar {
  readonly key?: number;
  readonly time?: string;
}

/** Each part is a list of bars; a bar gives the key and time that start there. */
function score(...parts: (readonly Bar[])[]): string {
  const bars = (part: readonly Bar[]) =>
    part.map((bar, index) => {
      const time = bar.time ?? (index === 0 ? '4' : undefined);
      return `<measure number="${index + 1}"><attributes>${index === 0 ? '<divisions>1</divisions>' : ''}${key(bar.key)}${
        time ? `<time><beats>${time}</beats><beat-type>4</beat-type></time>` : ''
      }${index === 0 ? '<clef><sign>G</sign><line>2</line></clef>' : ''}</attributes>${NOTE}</measure>`;
    });
  return `<score-partwise version="4.0"><part-list>${parts
    .map((_, index) => `<score-part id="P${index}"><part-name>${index}</part-name></score-part>`)
    .join('')}</part-list>${parts.map((part, index) => `<part id="P${index}">${bars(part).join('')}</part>`).join('')}</score-partwise>`;
}

/** The key signature drawn on each staff, bar by bar, such as "##" or "-" for none. */
function drawnKeys(svg: string): string[] {
  return svg.split('class="staff"').slice(1).map((staff) => {
    const signature = /class="keySig"[\s\S]*?(?=class="(?:layer|clef|meterSig|note)")/.exec(staff)?.[0] ?? '';
    return [...signature.matchAll(/xlink:href="#E26([012])/g)].map(([, glyph]) => 'bn#'.charAt(Number(glyph))).join('') || '-';
  });
}

let module: unknown;
beforeAll(async () => {
  module = await createVerovioModule();
});
function draw(source: string): string {
  const renderer = new ScoreRenderer(new VerovioToolkit(module) as EngravingToolkit);
  expect(renderer.load({ revision: 1, source, pitchView: 'written' }).sourceState).toBe('readable');
  return renderer.renderPage(1);
}

describe('key changes', () => {
  it('REQ-003 openPreview: gives each part its own new key', () => {
    const svg = draw(score([{ key: 2 }, { key: -1 }, {}], [{ key: 0 }, { key: -3 }, {}]));
    expect(drawnKeys(svg)).toEqual(['##', '-', 'b', 'bbb', '-', '-']);
  });

  it('REQ-003 openPreview: draws a change in a later part only', () => {
    const svg = draw(score([{ key: 1 }, {}], [{ key: 1 }, { key: -2 }]));
    expect(drawnKeys(svg)).toEqual(['#', '#', '-', 'bb']);
  });

  it('REQ-002 openPreview: draws no key on a drum part without one', () => {
    const svg = draw(score([{ key: 1 }, { key: 3 }], [{}, {}]));
    expect(drawnKeys(svg)).toEqual(['#', '-', '###', '-']);
  });

  it('REQ-003 openPreview: keeps a time change in the same bar', () => {
    const svg = draw(score([{ key: 1 }, { key: 3, time: '3' }], [{ key: 0 }, { time: '3' }]));
    expect(drawnKeys(svg)).toEqual(['#', '-', '###', '-']);
    expect([...svg.matchAll(/class="meterSig"/g)]).toHaveLength(4);
  });

  it('REQ-003 openPreview: keeps the other parts when the first one writes its key again', () => {
    const svg = draw(score([{ key: 2 }, { key: 2 }], [{ key: -1 }, {}]));
    expect(drawnKeys(svg)).toEqual(['##', 'b', '-', '-']);
  });

  it('needs no repair when every staff changes to the same key', () => {
    const changes = collectKeyChanges(score([{ key: 1 }, { key: 3 }], [{ key: 1 }, { key: 3 }]));
    expect(needsKeyRepair(changes)).toBe(false);
  });

  it('counts the staves of a piano part', () => {
    const source = score([{ key: 0 }, { key: 1 }], [{ key: 0 }, { key: 2 }]).replace('</key>', '</key><staves>2</staves>');
    expect(collectKeyChanges(source)).toEqual({
      staffCount: 3,
      measureCount: 2,
      changes: [
        { measureIndex: 1, staff: 1, fifths: 1 },
        { measureIndex: 1, staff: 2, fifths: 1 },
        { measureIndex: 1, staff: 3, fifths: 2 },
      ],
    });
  });

  it('REQ-003 openPreview: shows every bar when parts have multi-measure rests', () => {
    const rest = '<attributes><measure-style><multiple-rest>3</multiple-rest></measure-style></attributes>';
    const source = score([{ key: 0 }, {}, {}, { key: -1 }], [{ key: 0 }, {}, {}, { key: -3 }]);
    const svg = draw(source.replace(NOTE, `${rest}${NOTE}`));
    expect([...svg.matchAll(/class="note"/g)]).toHaveLength(8);
    expect(drawnKeys(svg).slice(-2)).toEqual(['b', 'bbb']);
  });

  it('REQ-003 openPreview: reads a key after <backup> as the start of the bar', () => {
    const source = score([{ key: 0 }, {}, {}]).replace(
      '<measure number="2"><attributes></attributes>' + NOTE,
      `<measure number="2">${NOTE}<backup><duration>4</duration></backup><attributes>${key(2)}</attributes>${NOTE}`,
    );
    expect(collectKeyChanges(source).changes).toEqual([{ measureIndex: 1, staff: 1, fifths: 2 }]);
  });
});
