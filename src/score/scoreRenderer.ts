import type { LoadRequest, LoadResult } from '../preview/messages';
import { inspectSource } from './inspectSource';
import { collectKeyChanges, needsKeyRepair, repairKeyChanges } from './keyChanges';
import { toSoundingPitch } from './soundingPitch';

/** The part of the Verovio toolkit that the preview uses. */
export interface EngravingToolkit {
  setOptions(options: object): void;
  loadData(data: string): number | boolean;
  getMEI(options: object): string;
  getPageCount(): number;
  renderToSVG(pageNumber: number): string;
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

/** Keeps the last score that could be read, so that a broken source does not blank the preview. */
export class ScoreRenderer {
  private shown: Pick<LoadRequest, 'source' | 'pitchView'> | undefined;

  constructor(private readonly toolkit: EngravingToolkit) {
    toolkit.setOptions(ENGRAVING_OPTIONS);
  }

  // Ontology: actionTypes.refreshPreview (REQ-001, NFR-003)
  load({ revision, source, pitchView }: LoadRequest): LoadResult {
    const inspection = inspectSource(source);
    if (inspection.sourceState === 'readable') {
      if (this.engrave({ source, pitchView })) {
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

  private get pageCount(): number {
    return this.shown ? this.toolkit.getPageCount() : 0;
  }

  private engrave(score: Pick<LoadRequest, 'source' | 'pitchView'>): boolean {
    const source = expandMultipleRests(score.source);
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
