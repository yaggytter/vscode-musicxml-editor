import type { HostToWebview, WebviewToHost } from '../preview/messages';
import type { PreviewState } from '../preview/previewState';
import { PageList } from './pageList';
import { RendererClient } from './rendererClient';

declare function acquireVsCodeApi(): { postMessage(message: WebviewToHost): void };

const ZOOM_STEPS = [25, 50, 75, 100, 125, 150, 200, 300, 400] as const;

const vscode = acquireVsCodeApi();
const byId = (id: string): HTMLElement => {
  const element = document.getElementById(id);
  if (!element) throw new Error(`#${id} is missing from the preview page`);
  return element;
};
const viewport = byId('viewport');
const pagesElement = byId('pages');
const status = byId('status');
const problem = byId('problem');
const zoomReset = byId('zoom-reset');
const pitchButtons = [byId('written'), byId('sounding')];

let zoomPercent = 100;

async function createWorkerUrl(): Promise<string> {
  // Webviews can only start workers from blobs. Verovio stays a separate, unmodified file.
  const urls = [document.body.dataset.verovio, document.body.dataset.worker];
  const scripts = await Promise.all(
    urls.map(async (url) => {
      const response = await fetch(url ?? '');
      if (!response.ok) throw new Error(`${response.status} ${url}`);
      return response.text();
    }),
  );
  return URL.createObjectURL(new Blob(scripts.map((script) => `${script}\n`), { type: 'text/javascript' }));
}

function showState(state: PreviewState): void {
  const zoomRatio = state.zoomPercent / zoomPercent;
  zoomPercent = state.zoomPercent;
  const { scrollLeft, scrollTop } = viewport;
  pagesElement.style.setProperty('--zoom', String(state.zoomPercent / 100));
  if (zoomRatio !== 1) viewport.scrollTo(scrollLeft * zoomRatio, scrollTop * zoomRatio);
  zoomReset.textContent = `${state.zoomPercent}%`;
  for (const button of pitchButtons) button.setAttribute('aria-pressed', String(button.id === state.pitchView));

  status.textContent = state.displayState === 'updating' ? '更新中…' : '';
  const place = state.problem?.line ? `${state.problem.line} 行 ${state.problem.column ?? 1} 列: ` : '';
  const isKept = pagesElement.childElementCount > 0 ? ' 直前の楽譜を表示しています。' : '';
  problem.hidden = !state.problem;
  problem.textContent = state.problem ? `${place}${state.problem.message}${isKept}` : '';
}

function bindToolbar(): void {
  const changeZoom = (percent: number | undefined) => {
    if (percent !== undefined) vscode.postMessage({ type: 'changeZoom', zoomPercent: percent });
  };
  byId('zoom-out').addEventListener('click', () => changeZoom(ZOOM_STEPS.findLast((step) => step < zoomPercent)));
  byId('zoom-in').addEventListener('click', () => changeZoom(ZOOM_STEPS.find((step) => step > zoomPercent)));
  zoomReset.addEventListener('click', () => changeZoom(100));
  byId('written').addEventListener('click', () => vscode.postMessage({ type: 'changePitchView', pitchView: 'written' }));
  byId('sounding').addEventListener('click', () => vscode.postMessage({ type: 'changePitchView', pitchView: 'sounding' }));
}

async function start(): Promise<void> {
  bindToolbar();
  const client = new RendererClient(await createWorkerUrl(), {
    onLoaded: (result) => {
      pages.reset(result.pageCount);
      vscode.postMessage({ type: 'loaded', ...result });
    },
    onPage: (pageNumber, svg) => pages.show(pageNumber, svg),
  });
  const pages = new PageList(pagesElement, viewport, (pageNumber) => client.requestPage(pageNumber));
  window.addEventListener('message', ({ data }: MessageEvent<HostToWebview>) => {
    if (data.type === 'state') showState(data.state);
    else client.load(data);
  });
  vscode.postMessage({ type: 'ready' });
}

start().catch((error: unknown) => {
  problem.hidden = false;
  problem.textContent = `プレビューを開始できませんでした: ${String(error)}`;
});
