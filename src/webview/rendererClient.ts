import type { LoadRequest, LoadResult, WebviewToWorker, WorkerToWebview } from '../preview/messages';

interface Handlers {
  readonly onLoaded: (result: LoadResult) => void;
  readonly onPage: (pageNumber: number, svg: string) => void;
  readonly onLocated: (noteId: string, pageNumber: number) => void;
}

interface Crash {
  readonly revision: number;
  readonly message: string;
}

/** Runs the engraving off the UI thread. While one load runs, only the newest waiting load is kept. */
// Ontology: actionTypes.refreshPreview (REQ-001)
export class RendererClient {
  private worker: Worker | undefined;
  private isReady = false;
  private running: LoadRequest | undefined;
  private waiting: LoadRequest | undefined;
  /** The score on display, to draw it again after a crash. */
  private shown: LoadRequest | undefined;
  private shownPageCount = 0;
  /** The load that crashed the engine, reported once the score before it is back. */
  private crash: Crash | undefined;
  /** Set when the engine could not even start. */
  private startError: string | undefined;

  constructor(
    private readonly workerUrl: string,
    private readonly handlers: Handlers,
  ) {
    this.start();
  }

  load(request: LoadRequest): void {
    if (this.startError !== undefined) {
      this.report({ revision: request.revision, message: this.startError }, 0);
      return;
    }
    this.waiting = request;
    this.next();
  }

  requestPage(pageNumber: number): void {
    if (this.isReady && this.shown && !this.crash) this.send({ type: 'page', pageNumber });
  }

  locate(noteId: string): void {
    if (this.isReady && this.shown && !this.crash) this.send({ type: 'locate', noteId });
  }

  private start(): void {
    this.worker?.terminate();
    this.isReady = false;
    const worker = new Worker(this.workerUrl);
    this.worker = worker;
    // Messages of a worker that was replaced can still be on their way.
    worker.onmessage = ({ data }: MessageEvent<WorkerToWebview>) => {
      if (worker === this.worker) this.receive(data);
    };
    worker.onerror = ({ message }) => {
      if (worker === this.worker) this.loadCrashed(message);
    };
  }

  private next(): void {
    if (!this.isReady || this.running || !this.waiting) return;
    this.running = this.waiting;
    this.waiting = undefined;
    this.send({ type: 'load', ...this.running });
  }

  private send(message: WebviewToWorker): void {
    this.worker?.postMessage(message);
  }

  private receive(message: WorkerToWebview): void {
    switch (message.type) {
      case 'ready':
        this.isReady = true;
        break;
      case 'loaded':
        this.loaded(message);
        break;
      case 'page':
        this.handlers.onPage(message.pageNumber, message.svg);
        break;
      case 'located':
        this.handlers.onLocated(message.noteId, message.pageNumber);
        break;
      case 'loadFailed':
        this.loadCrashed(message.message);
        break;
      case 'pageFailed':
        this.pageCrashed(message.message);
        break;
    }
    this.next();
  }

  private loaded(result: LoadResult): void {
    if (result.sourceState === 'readable') this.shown = this.running;
    this.shownPageCount = result.pageCount;
    this.running = undefined;
    const crash = this.crash;
    this.crash = undefined;
    if (crash) this.report(crash, result.pageCount);
    else this.handlers.onLoaded(result);
  }

  /** The engine cannot be trusted after a crash: start it again and bring back the score before it. */
  private loadCrashed(message: string): void {
    if (!this.isReady) {
      this.startError = message;
      if (this.waiting) this.report({ revision: this.waiting.revision, message }, 0);
      return;
    }
    const failed = this.running;
    const previous = this.shown;
    // If this crash came from bringing a score back, the first crash is the one to report.
    const crash = this.crash ?? (failed && { revision: failed.revision, message });
    this.running = undefined;
    this.shown = undefined;
    this.crash = undefined;
    this.start();
    if (!crash) return;
    if (previous && failed && !this.waiting) {
      this.crash = crash;
      this.waiting = { ...previous, pitchView: failed.pitchView };
    } else {
      this.report(crash, this.shownPageCount);
    }
    // Kept for the next crash when a newer load is already waiting.
    if (this.waiting && !this.crash) this.shown = previous;
  }

  /** This score loads but cannot be drawn. It is not loaded again, since it would crash again. */
  private pageCrashed(message: string): void {
    const revision = this.shown?.revision;
    this.shown = undefined;
    this.waiting ??= this.running;
    this.running = undefined;
    this.start();
    if (revision !== undefined) this.report({ revision, message }, this.shownPageCount);
  }

  private report({ revision, message }: Crash, pageCount: number): void {
    this.handlers.onLoaded({
      revision,
      sourceState: 'unsupported',
      problem: { message: `楽譜を描画できませんでした: ${message}` },
      pageCount,
    });
  }
}
