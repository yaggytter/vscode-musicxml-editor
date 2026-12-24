import type { LoadRequest, LoadResult, WebviewToWorker, WorkerToWebview } from '../preview/messages';

interface Handlers {
  readonly onLoaded: (result: LoadResult) => void;
  readonly onPage: (pageNumber: number, svg: string) => void;
}

/** Runs the engraving off the UI thread. While one load runs, only the newest waiting load is kept. */
export class RendererClient {
  private worker: Worker | undefined;
  private isReady = false;
  private running: LoadRequest | undefined;
  private waiting: LoadRequest | undefined;
  /** Set when the engine could not even start. */
  private startError: string | undefined;

  constructor(
    private readonly workerUrl: string,
    private readonly handlers: Handlers,
  ) {
    this.start();
  }

  load(request: LoadRequest): void {
    this.waiting = request;
    if (this.startError === undefined) this.next();
    else this.fail(this.startError);
  }

  requestPage(pageNumber: number): void {
    if (this.isReady) this.send({ type: 'page', pageNumber });
  }

  private start(): void {
    this.isReady = false;
    this.worker = new Worker(this.workerUrl);
    this.worker.onmessage = ({ data }: MessageEvent<WorkerToWebview>) => this.receive(data);
    this.worker.onerror = (event) => this.fail(event.message);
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
        this.running = undefined;
        this.handlers.onLoaded(message);
        break;
      case 'page':
        this.handlers.onPage(message.pageNumber, message.svg);
        break;
      case 'failed':
        this.fail(message.message);
        break;
    }
    this.next();
  }

  /** The engine cannot be trusted after a crash, so it starts again without the score that broke it. */
  private fail(message: string): void {
    const wasStarted = this.isReady;
    const failed = this.running ?? this.waiting;
    if (failed === this.waiting) this.waiting = undefined;
    this.running = undefined;
    this.worker?.terminate();
    if (wasStarted) this.start();
    else this.startError = message;
    if (!failed) return;
    this.handlers.onLoaded({
      revision: failed.revision,
      sourceState: 'unsupported',
      problem: { message: `楽譜を描画できませんでした: ${message}` },
      pageCount: 0,
    });
  }
}
