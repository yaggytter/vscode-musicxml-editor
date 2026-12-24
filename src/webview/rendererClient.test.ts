// Ontology: actionTypes.refreshPreview
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LoadRequest, LoadResult, WebviewToWorker, WorkerToWebview } from '../preview/messages';
import { RendererClient } from './rendererClient';

class FakeWorker {
  static all: FakeWorker[] = [];
  static get last(): FakeWorker {
    const worker = FakeWorker.all.at(-1);
    if (!worker) throw new Error('no worker was started');
    return worker;
  }
  readonly sent: WebviewToWorker[] = [];
  onmessage: ((event: { data: WorkerToWebview }) => void) | undefined;
  onerror: ((event: { message: string }) => void) | undefined;
  constructor() {
    FakeWorker.all.push(this);
  }
  postMessage(message: WebviewToWorker): void {
    this.sent.push(message);
  }
  terminate(): void {}
  say(data: WorkerToWebview): void {
    this.onmessage?.({ data });
  }
}

const request = (revision: number, over: Partial<LoadRequest> = {}): LoadRequest => ({
  revision,
  source: `source ${revision}`,
  pitchView: 'written',
  ...over,
});
const readable = (revision: number, pageCount = 2) => ({ type: 'loaded', revision, sourceState: 'readable', pageCount }) as const;

let results: LoadResult[];
let client: RendererClient;
beforeEach(() => {
  FakeWorker.all = [];
  vi.stubGlobal('Worker', FakeWorker);
  results = [];
  client = new RendererClient('blob:x', { onLoaded: (result) => results.push(result), onPage: () => undefined, onLocated: () => undefined });
});
afterEach(() => vi.unstubAllGlobals());

function showFirst(): void {
  FakeWorker.last.say({ type: 'ready' });
  client.load(request(1));
  FakeWorker.last.say(readable(1));
}

describe('RendererClient', () => {
  it('REQ-001 refreshPreview: skips loads that a newer one replaced', () => {
    client.load(request(1));
    client.load(request(2));
    FakeWorker.last.say({ type: 'ready' });
    client.load(request(3));
    client.load(request(4));
    FakeWorker.last.say(readable(2));
    expect(FakeWorker.last.sent).toEqual([2, 4].map((revision) => ({ type: 'load', ...request(revision) })));
  });

  it('REQ-001 refreshPreview: brings the last score back when a load crashes the engine', () => {
    showFirst();
    client.load(request(2, { pitchView: 'sounding' }));
    FakeWorker.last.say({ type: 'loadFailed', message: 'boom' });
    expect(FakeWorker.all).toHaveLength(2);
    FakeWorker.last.say({ type: 'ready' });
    expect(FakeWorker.last.sent).toEqual([{ type: 'load', ...request(1, { pitchView: 'sounding' }) }]);
    FakeWorker.last.say(readable(1));
    expect(results.at(-1)).toMatchObject({ revision: 2, sourceState: 'unsupported', pageCount: 2 });
    client.requestPage(1);
    expect(FakeWorker.last.sent.at(-1)).toEqual({ type: 'page', pageNumber: 1 });
  });

  it('REQ-001 refreshPreview: gives up when the last score crashes too', () => {
    showFirst();
    client.load(request(2));
    for (const message of ['first', 'second']) {
      FakeWorker.last.say({ type: 'loadFailed', message });
      FakeWorker.last.say({ type: 'ready' });
    }
    expect(FakeWorker.last.sent).toEqual([]);
    expect(results.at(-1)).toMatchObject({ revision: 2, problem: { message: expect.stringContaining('first') } });
  });

  it('REQ-001 refreshPreview: loads a newer source after a crash instead of the last score', () => {
    showFirst();
    client.load(request(2));
    client.load(request(3));
    FakeWorker.last.say({ type: 'loadFailed', message: 'boom' });
    FakeWorker.last.say({ type: 'ready' });
    expect(FakeWorker.last.sent).toEqual([{ type: 'load', ...request(3) }]);
    FakeWorker.last.say({ type: 'loadFailed', message: 'again' });
    FakeWorker.last.say({ type: 'ready' });
    expect(FakeWorker.last.sent).toEqual([{ type: 'load', ...request(1) }]);
  });

  it('REQ-001 refreshPreview: reports a page crash without blaming the running load', () => {
    showFirst();
    client.requestPage(1);
    client.load(request(2));
    FakeWorker.last.say({ type: 'pageFailed', message: 'boom' });
    expect(results.at(-1)).toMatchObject({ revision: 1, sourceState: 'unsupported', pageCount: 2 });
    FakeWorker.last.say({ type: 'ready' });
    expect(FakeWorker.last.sent).toEqual([{ type: 'load', ...request(2) }]);
  });

  it('REQ-001 refreshPreview: reports an engine that cannot start', () => {
    FakeWorker.last.onerror?.({ message: 'no wasm' });
    client.load(request(1));
    expect(results).toEqual([expect.objectContaining({ revision: 1, sourceState: 'unsupported' })]);
  });
});
