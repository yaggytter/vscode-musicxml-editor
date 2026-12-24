/** Shared by the extension host and the webview. Nothing here is written to the score's file. */
export type SourceState = 'readable' | 'malformed' | 'unsupported';
export type DisplayState = 'current' | 'updating' | 'stale';
export type PitchView = 'written' | 'sounding';

export interface SourceProblem {
  readonly message: string;
  /** 1-based, when the position is known. */
  readonly line?: number;
  readonly column?: number;
}

// Ontology: objectTypes.ScorePreview (REQ-001, REQ-004)
export interface PreviewState {
  readonly displayState: DisplayState;
  readonly pitchView: PitchView;
  readonly zoomPercent: number;
  readonly sourceState: SourceState | undefined;
  readonly problem: SourceProblem | undefined;
}

export const MIN_ZOOM_PERCENT = 25;
export const MAX_ZOOM_PERCENT = 400;
const DEFAULT_ZOOM_PERCENT = 100;

// Ontology: actionTypes.openPreview (REQ-001, REQ-004)
export function openPreviewState(): PreviewState {
  return {
    displayState: 'updating',
    pitchView: 'written',
    zoomPercent: DEFAULT_ZOOM_PERCENT,
    sourceState: undefined,
    problem: undefined,
  };
}

export function beginRefresh(state: PreviewState): PreviewState {
  return { ...state, displayState: 'updating' };
}

// Ontology: actionTypes.refreshPreview (REQ-001)
export function finishRefresh(state: PreviewState, sourceState: SourceState, problem?: SourceProblem): PreviewState {
  return {
    ...state,
    sourceState,
    displayState: sourceState === 'readable' ? 'current' : 'stale',
    problem: sourceState === 'readable' ? undefined : problem,
  };
}

// Ontology: actionTypes.changePitchView (REQ-004)
export function changePitchView(state: PreviewState, pitchView: PitchView): PreviewState {
  return { ...state, pitchView };
}

// Ontology: actionTypes.changeZoom (REQ-001)
export function changeZoom(state: PreviewState, zoomPercent: number): PreviewState {
  if (!Number.isFinite(zoomPercent)) return state;
  const clamped = Math.min(MAX_ZOOM_PERCENT, Math.max(MIN_ZOOM_PERCENT, Math.round(zoomPercent)));
  return { ...state, zoomPercent: clamped };
}
