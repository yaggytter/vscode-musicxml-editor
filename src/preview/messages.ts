import type { Intent } from '../edit/intents';
import type { Replacement } from '../edit/scoreDraft';
import type { Passage } from '../playback/performance';
import type { PageLayout } from '../score/excerpt';
import type { MidiSound } from '../score/midiSound';
import type { PitchView, PreviewState, SourceProblem, SourceState } from './previewState';

export interface LoadRequest {
  readonly revision: number;
  readonly source: string;
  readonly pitchView: PitchView;
  /** The number of the first measure, when the source is an excerpt. */
  readonly firstMeasure?: number;
}

/** One page to draw from a source that is newer than the loaded score. */
export interface ExcerptRequest extends LoadRequest {
  readonly pageNumber: number;
  readonly layout: PageLayout;
}

export interface LoadResult {
  readonly revision: number;
  readonly sourceState: SourceState;
  readonly problem?: SourceProblem;
  /** Pages of the score that is on display now, which may be older than the source. */
  readonly pageCount: number;
}

/** A piece of the score to play. The first one of a run starts it. */
export interface PassageMessage {
  readonly run: number;
  readonly passage: Passage;
  /** The part whose notes the view follows. */
  readonly part: number;
}

export type HostToWebview =
  /** Sounds one note for a moment. */
  | { readonly type: 'sound'; readonly sound: MidiSound }
  | ({ readonly type: 'passage' } & PassageMessage)
  /** Scrolls to the selected note, also when it was selected before. */
  | { readonly type: 'reveal' }
  | { readonly type: 'state'; readonly state: PreviewState }
  | ({ readonly type: 'load' } & LoadRequest)
  /** An edit made in the score. Sent as a difference, since a score can be several megabytes. */
  | {
      readonly type: 'edit';
      readonly revision: number;
      readonly replacements: readonly Replacement[];
      readonly measures: readonly number[];
      readonly pitchView: PitchView;
    };

export type WebviewToHost =
  | { readonly type: 'ready' }
  | ({ readonly type: 'loaded' } & LoadResult)
  | { readonly type: 'changeZoom'; readonly zoomPercent: number }
  | { readonly type: 'changePitchView'; readonly pitchView: PitchView }
  | { readonly type: 'select'; readonly noteId: string; readonly revision: number }
  | { readonly type: 'intent'; readonly intent: Intent }
  | { readonly type: 'togglePlayback' }
  | { readonly type: 'nextPassage'; readonly run: number }
  /** The last note has ended, or the sound source failed. */
  | { readonly type: 'playbackEnded'; readonly run: number; readonly problem?: string }
  | { readonly type: 'changeNoteSound'; readonly isOn: boolean }
  /** The first new drawing after an edit, for measuring how fast edits show. */
  | { readonly type: 'drawn'; readonly revision: number };

export type WebviewToWorker =
  | ({ readonly type: 'load' } & LoadRequest)
  | { readonly type: 'page'; readonly pageNumber: number }
  | { readonly type: 'locate'; readonly noteId: string }
  | ({ readonly type: 'excerpt' } & ExcerptRequest);

export type WorkerToWebview =
  | { readonly type: 'ready' }
  | ({ readonly type: 'loaded' } & LoadResult)
  | { readonly type: 'page'; readonly pageNumber: number; readonly svg: string }
  | { readonly type: 'located'; readonly noteId: string; readonly pageNumber: number }
  | { readonly type: 'excerpt'; readonly pageNumber: number; readonly revision: number; readonly svg: string | undefined }
  | { readonly type: 'loadFailed'; readonly message: string }
  | { readonly type: 'pageFailed'; readonly message: string };
