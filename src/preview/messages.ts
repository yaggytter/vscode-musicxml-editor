import type { PitchView, PreviewState, SourceProblem, SourceState } from './previewState';

export interface LoadRequest {
  readonly revision: number;
  readonly source: string;
  readonly pitchView: PitchView;
}

export interface LoadResult {
  readonly revision: number;
  readonly sourceState: SourceState;
  readonly problem?: SourceProblem;
  /** Pages of the score that is on display now, which may be older than the source. */
  readonly pageCount: number;
}

export type HostToWebview =
  | { readonly type: 'state'; readonly state: PreviewState }
  | ({ readonly type: 'load' } & LoadRequest);

export type WebviewToHost =
  | { readonly type: 'ready' }
  | ({ readonly type: 'loaded' } & LoadResult)
  | { readonly type: 'changeZoom'; readonly zoomPercent: number }
  | { readonly type: 'changePitchView'; readonly pitchView: PitchView };

export type WebviewToWorker =
  | ({ readonly type: 'load' } & LoadRequest)
  | { readonly type: 'page'; readonly pageNumber: number };

export type WorkerToWebview =
  | { readonly type: 'ready' }
  | ({ readonly type: 'loaded' } & LoadResult)
  | { readonly type: 'page'; readonly pageNumber: number; readonly svg: string }
  | { readonly type: 'loadFailed'; readonly message: string }
  | { readonly type: 'pageFailed'; readonly message: string };
