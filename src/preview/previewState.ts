/** Shared by the extension host and the webview. Nothing here is written to the score's file. */
export type SourceState = 'readable' | 'malformed' | 'unsupported';
export type DisplayState = 'current' | 'updating' | 'stale';
export type PitchView = 'written' | 'sounding';
export type PlaybackState = 'stopped' | 'playing';

export interface EntryView {
  readonly noteValue: string | undefined;
  readonly dots: number;
  readonly instrument: string | undefined;
  /** The instruments of the selected part, from the top of the staff down. Empty for pitched parts. */
  readonly instruments: readonly { readonly id: string; readonly name: string }[];
}

export interface SourceProblem {
  readonly message: string;
  /** 1-based, when the position is known. */
  readonly line?: number;
  readonly column?: number;
}

// Ontology: objectTypes.ScorePreview (REQ-001, REQ-004, REQ-030, REQ-031)
export interface PreviewState {
  readonly displayState: DisplayState;
  readonly pitchView: PitchView;
  readonly zoomPercent: number;
  readonly sourceState: SourceState | undefined;
  readonly problem: SourceProblem | undefined;
  /** The display id of the selected note. */
  readonly selected: string | undefined;
  /** The selected note in words. */
  readonly description: string;
  readonly entry: EntryView;
  /** Why the last edit was rejected. */
  readonly rejection: string | undefined;
  readonly playbackState: PlaybackState;
  /** Whether selected and edited notes sound. */
  readonly isNoteSoundOn: boolean;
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
    selected: undefined,
    description: '',
    entry: { noteValue: undefined, dots: 0, instrument: undefined, instruments: [] },
    rejection: undefined,
    playbackState: 'stopped',
    isNoteSoundOn: true,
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

// Ontology: actionTypes.startPlayback (REQ-030)
export function startPlayback(state: PreviewState): PreviewState {
  return { ...state, playbackState: 'playing', rejection: undefined };
}

// Ontology: actionTypes.stopPlayback (REQ-030)
export function stopPlayback(state: PreviewState): PreviewState {
  return { ...state, playbackState: 'stopped' };
}

/** The end of the score, a change of the source, or a sound source that failed. */
// Ontology: actionTypes.endPlayback (REQ-030)
export function endPlayback(state: PreviewState, problem?: string): PreviewState {
  return { ...state, playbackState: 'stopped', rejection: problem ?? state.rejection };
}

// Ontology: actionTypes.changeNoteSound (REQ-031)
export function changeNoteSound(state: PreviewState, isNoteSoundOn: boolean): PreviewState {
  return { ...state, isNoteSoundOn };
}

// Ontology: actionTypes.changeZoom (REQ-001)
export function changeZoom(state: PreviewState, zoomPercent: number): PreviewState {
  if (!Number.isFinite(zoomPercent)) return state;
  const clamped = Math.min(MAX_ZOOM_PERCENT, Math.max(MIN_ZOOM_PERCENT, Math.round(zoomPercent)));
  return { ...state, zoomPercent: clamped };
}
