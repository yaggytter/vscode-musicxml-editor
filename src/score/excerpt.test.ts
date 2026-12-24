// Ontology: actionTypes.refreshPreview
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import createVerovioModule from 'verovio/wasm';
import { VerovioToolkit } from 'verovio/esm';
import type { PageLayout } from './excerpt';
import { type EngravingToolkit, ExcerptRenderer, ScoreRenderer } from './scoreRenderer';

const band = readFileSync('test/fixtures/band.musicxml', 'utf8');
/** The band score played ten times in a row, so that it fills several pages. */
const long = band.replace(/(<part id="[^"]*">)([\s\S]*?)(<\/part>)/g, (_, open: string, body: string, close: string) => {
  const again = body.replace(/<attributes>[\s\S]*?<\/attributes>/, '');
  return open + body + again.repeat(9) + close;
});

let toolkit: () => EngravingToolkit;
beforeAll(async () => {
  const module = await createVerovioModule();
  toolkit = () => new VerovioToolkit(module) as EngravingToolkit;
});

const layoutOf = (svg: string, isFirstPage: boolean): PageLayout => {
  const systems = svg.split(/class="system"/).slice(1).map((system) => [...system.matchAll(/id="mxl-m(\d+)"/g)].map(([, number]) => Number(number)));
  return { systemStarts: systems.map(([first]) => first ?? 0), last: systems.at(-1)?.at(-1) ?? 0, isFirstPage };
};
const shape = (svg: string) => ({
  notes: [...svg.matchAll(/id="(mxl-[^"]*)"/g)].map(([, id]) => id).join(' '),
  glyphs: [...svg.matchAll(/xlink:href="#(E[0-9A-F]{3})/g)].map(([, glyph]) => glyph).join(' '),
  systems: layoutOf(svg, false).systemStarts,
});

describe('excerpts', () => {
  it.each([
    [1, 'written'],
    [2, 'written'],
    [3, 'sounding'],
  ] as const)('NFR-004 refreshPreview: page %i alone looks as in the whole score at %s pitch', (pageNumber, pitchView) => {
    const whole = new ScoreRenderer(toolkit());
    expect(whole.load({ revision: 1, source: long, pitchView }).pageCount).toBeGreaterThan(3);
    const page = whole.renderPage(pageNumber);
    const layout = layoutOf(page, pageNumber === 1);
    const alone = new ExcerptRenderer(toolkit()).render({ revision: 2, source: long, pitchView, pageNumber, layout });
    expect(shape(alone ?? '')).toEqual(shape(page));
  });

  it('NFR-004 refreshPreview: draws nothing from a broken source', () => {
    const layout = { systemStarts: [0], last: 0, isFirstPage: true };
    const source = long.replace('</note>', '');
    expect(new ExcerptRenderer(toolkit()).render({ revision: 1, source, pitchView: 'written', pageNumber: 1, layout })).toBeUndefined();
  });
});
