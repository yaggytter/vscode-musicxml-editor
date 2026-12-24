// Ontology: actionTypes.openPreview
// Ontology: actionTypes.refreshPreview
import { readFileSync } from 'node:fs';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import createVerovioModule from 'verovio/wasm';
import { VerovioToolkit } from 'verovio/esm';
import { type EngravingToolkit, ScoreRenderer } from './scoreRenderer';

const band = readFileSync('test/fixtures/band.musicxml', 'utf8');
const BROKEN = '<score-partwise><part>';
const count = (text: string, pattern: RegExp) => [...text.matchAll(pattern)].length;

let module: unknown;
let renderer: ScoreRenderer;

beforeAll(async () => {
  module = await createVerovioModule();
});
beforeEach(() => {
  renderer = new ScoreRenderer(new VerovioToolkit(module) as EngravingToolkit);
});

describe('ScoreRenderer', () => {
  it('REQ-003 openPreview: draws every part with its name', () => {
    const result = renderer.load({ revision: 1, source: band, pitchView: 'written' });
    expect(result).toEqual({ revision: 1, sourceState: 'readable', pageCount: 1 });
    const svg = renderer.renderPage(1);
    for (const name of ['Clarinet', 'Guitar', 'Bass', 'Drumset']) expect(svg).toContain(name);
    expect(count(svg, /class="measure"/g)).toBe(4);
  });

  it('REQ-002 openPreview: draws the percussion clef and x noteheads', () => {
    renderer.load({ revision: 1, source: band, pitchView: 'written' });
    const svg = renderer.renderPage(1);
    expect(svg).toMatch(/xlink:href="#E069/);
    expect(count(svg, /xlink:href="#E0A9/g)).toBe(25);
  });

  it('REQ-001 refreshPreview: keeps the last score while the source is broken', () => {
    renderer.load({ revision: 1, source: band, pitchView: 'written' });
    const result = renderer.load({ revision: 2, source: BROKEN, pitchView: 'written' });
    expect(result).toMatchObject({ revision: 2, sourceState: 'malformed', pageCount: 1 });
    expect(renderer.renderPage(1)).toContain('Clarinet');
  });

  it('REQ-001 refreshPreview: shows no pages when nothing could be read yet', () => {
    expect(renderer.load({ revision: 1, source: BROKEN, pitchView: 'written' }).pageCount).toBe(0);
  });

  it('REQ-004 refreshPreview: switches the last score to sounding pitch while the source is broken', () => {
    const sharps = () => count(renderer.renderPage(1), /xlink:href="#E262/g);
    renderer.load({ revision: 1, source: band, pitchView: 'written' });
    const written = sharps();
    renderer.load({ revision: 2, source: BROKEN, pitchView: 'sounding' });
    expect(sharps()).toBeLessThan(written);
  });
});
