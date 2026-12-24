import type { ExcerptRequest, WorkerToWebview } from '../preview/messages';

/** Draws single pages in a second worker, so that they do not wait for the whole score. */
// Ontology: actionTypes.refreshPreview (NFR-004)
export class ExcerptClient {
  private worker: Worker | undefined;
  private isReady = false;
  private isBusy = false;
  /** The newest request of each page. */
  private readonly waiting = new Map<number, ExcerptRequest>();

  constructor(
    private readonly workerUrl: string,
    private readonly onDrawn: (pageNumber: number, revision: number, svg: string) => void,
  ) {}

  /** Starts the worker ahead of the first edit. Small scores never need it. */
  prepare(): void {
    if (this.worker) return;
    const worker = new Worker(this.workerUrl);
    this.worker = worker;
    worker.onmessage = ({ data }: MessageEvent<WorkerToWebview>) => {
      if (worker === this.worker) this.receive(data);
    };
    worker.onerror = () => {
      if (worker === this.worker) this.restart();
    };
  }

  draw(request: ExcerptRequest): void {
    this.prepare();
    this.waiting.set(request.pageNumber, request);
    this.next();
  }

  cancel(): void {
    this.waiting.clear();
  }

  private receive(message: WorkerToWebview): void {
    if (message.type === 'pageFailed') {
      this.restart();
      return;
    }
    if (message.type === 'ready') this.isReady = true;
    if (message.type === 'excerpt') {
      this.isBusy = false;
      if (message.svg !== undefined) this.onDrawn(message.pageNumber, message.revision, message.svg);
    }
    this.next();
  }

  private next(): void {
    const [request] = this.waiting.values();
    if (!this.isReady || this.isBusy || !request) return;
    this.waiting.delete(request.pageNumber);
    this.isBusy = true;
    this.worker?.postMessage({ type: 'excerpt', ...request });
  }

  /** A page that cannot be drawn alone waits for the whole score. */
  private restart(): void {
    this.worker?.terminate();
    this.worker = undefined;
    this.isReady = false;
    this.isBusy = false;
    this.waiting.clear();
  }
}
