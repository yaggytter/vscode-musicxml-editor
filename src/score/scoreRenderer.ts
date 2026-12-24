import type { ExcerptRequest, LoadRequest, LoadResult } from '../preview/messages';
import { excerptOf } from './excerpt';
import { inspectSource } from './inspectSource';
import { collectKeyChanges, needsKeyRepair, repairKeyChanges } from './keyChanges';
import { withDisplayIds } from './noteAddress';
import { toSoundingPitch } from './soundingPitch';

/** The part of the Verovio toolkit that the preview uses. */
export interface EngravingToolkit {
  setOptions(options: object): void;
  loadData(data: string): number | boolean;
  getMEI(options: object): string;
  getPageCount(): number;
  renderToSVG(pageNumber: number): string;
  getPageWithElement(id: string): number;
}

/** Page size in tenths of a millimetre: the width of A4, growing in height with the score. */
export const ENGRAVING_OPTIONS = {
  pageWidth: 2100,
  pageHeight: 2970,
  adjustPageHeight: true,
  breaks: 'auto',
  footer: 'none',
  svgViewBox: true,
} as const;

/**
 * Verovio merges the bars of a multi-measure rest for all parts, even when another part plays there.
 * Scores of several parts show each bar instead. A single part keeps its multi-measure rests.
 */
function expandMultipleRests(source: string): string {
  const partCount = [...source.matchAll(/<score-part\s/g)].length;
  return partCount > 1 ? source.replace(/<multiple-rest\b[^>]*>[^<]*<\/multiple-rest>/g, '') : source;
}

type Score = Pick<LoadRequest, 'source' | 'pitchView' | 'firstMeasure'>;

/** Keeps the last score that could be read, so that a broken source does not blank the preview. */
export class ScoreRenderer {
  private shown: Score | undefined;

  constructor(private readonly toolkit: EngravingToolkit, options: object = {}) {
    toolkit.setOptions({ ...ENGRAVING_OPTIONS, ...options });
  }

  // Ontology: actionTypes.refreshPreview (REQ-001, NFR-003)
  load({ revision, source, pitchView, firstMeasure }: LoadRequest): LoadResult {
    const inspection = inspectSource(source);
    if (inspection.sourceState === 'readable') {
      if (this.engrave({ source, pitchView, firstMeasure })) {
        return { revision, sourceState: 'readable', pageCount: this.pageCount };
      }
      if (this.shown) this.engrave({ ...this.shown, pitchView });
      return {
        revision,
        sourceState: 'unsupported',
        problem: { message: '楽譜として組めませんでした。パートや小節が正しいか確認してください。' },
        pageCount: this.pageCount,
      };
    }
    if (this.shown && this.shown.pitchView !== pitchView) this.engrave({ ...this.shown, pitchView });
    return { revision, ...inspection, pageCount: this.pageCount };
  }

  renderPage(pageNumber: number): string {
    return this.toolkit.renderToSVG(pageNumber);
  }

  /** The page that shows a note, or 0. */
  pageOf(noteId: string): number {
    return this.shown ? this.toolkit.getPageWithElement(noteId) : 0;
  }

  private get pageCount(): number {
    return this.shown ? this.toolkit.getPageCount() : 0;
  }

  private engrave(score: Score): boolean {
    const source = expandMultipleRests(withDisplayIds(score.source, score.firstMeasure));
    const data = score.pitchView === 'sounding' ? toSoundingPitch(source) : source;
    if (!this.loadAs('musicxml', data)) return false;
    this.correctKeys(data);
    this.shown = score;
    return true;
  }

  private loadAs(format: 'musicxml' | 'mei', data: string): boolean {
    this.toolkit.setOptions({ inputFrom: format });
    return Boolean(this.toolkit.loadData(data));
  }

  /** Loads the score a second time, so it runs only for scores whose keys would come out wrong. */
  private correctKeys(data: string): void {
    const keys = collectKeyChanges(data);
    if (!needsKeyRepair(keys)) return;
    const mei = repairKeyChanges(this.toolkit.getMEI({}), keys);
    if (mei !== undefined && !this.loadAs('mei', mei)) this.loadAs('musicxml', data);
  }
}

/** Line breaks come from the page being replaced, and its last line is as wide as the others. */
const EXCERPT_OPTIONS = { breaks: 'encoded', minLastJustification: 0 } as const;

/** Draws single pages of a changed score, while the whole score loads elsewhere. */
export class ExcerptRenderer {
  private readonly renderer: ScoreRenderer;

  constructor(toolkit: EngravingToolkit) {
    this.renderer = new ScoreRenderer(toolkit, EXCERPT_OPTIONS);
  }

  // Ontology: actionTypes.refreshPreview (NFR-004)
  render({ revision, source, pitchView, layout }: ExcerptRequest): string | undefined {
    const excerpt = excerptOf(source, layout);
    const { sourceState } = this.renderer.load({ revision, source: excerpt, pitchView, firstMeasure: layout.systemStarts[0] ?? 0 });
    return sourceState === 'readable' ? this.renderer.renderPage(1) : undefined;
  }
}
