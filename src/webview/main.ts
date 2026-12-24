import { type Intent, intentOf } from '../edit/intents';
import type { NoteValueName } from '../edit/noteValue';
import type { HostToWebview, WebviewToHost } from '../preview/messages';
import type { EntryView, PreviewState } from '../preview/previewState';
import { NoteSound } from './noteSound';
import { Player } from './player';
import { ScoreView } from './scoreView';
import { SoundSource } from './soundSource';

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
const description = byId('description');
const rejection = byId('rejection');
const dot = byId('dot');
const lengthButtons = [...document.querySelectorAll<HTMLElement>('[data-length]')];
const instrumentField = byId('instrument-field');
const instrumentSelect = byId('instrument') as HTMLSelectElement;
const playButton = byId('play');
const noteSoundButton = byId('note-sound');
const HINT = description.textContent ?? '';

let zoomPercent = 100;
let isNoteSoundOn = true;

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
  description.textContent = state.description || HINT;
  rejection.textContent = state.rejection ?? '';
  const isPlaying = state.playbackState === 'playing';
  playButton.textContent = isPlaying ? '■ 停止' : '▶ 再生';
  playButton.title = isPlaying ? '再生を止める (Space)' : '選んだ音符から再生 (Space)';
  isNoteSoundOn = state.isNoteSoundOn;
  noteSoundButton.setAttribute('aria-pressed', String(isNoteSoundOn));
  showEntry(state.entry);
}

function showEntry({ noteValue, dots, instrument, instruments }: EntryView): void {
  for (const button of lengthButtons) button.setAttribute('aria-pressed', String(button.dataset.length === noteValue));
  dot.setAttribute('aria-pressed', String(dots > 0));
  instrumentField.hidden = instruments.length === 0;
  const isSame = instruments.length === instrumentSelect.options.length && instruments.every(({ id }, index) => instrumentSelect.options[index]?.value === id);
  if (!isSame) instrumentSelect.replaceChildren(...instruments.map(({ id, name }) => new Option(name, id)));
  instrumentSelect.value = instrument ?? '';
}

function sendIntent(intent: Intent): void {
  vscode.postMessage({ type: 'intent', intent });
}

function togglePlayback(): void {
  vscode.postMessage({ type: 'togglePlayback' });
}

/** The keyboard edits the selected note. Keys without a meaning here go on to VS Code. */
function bindEditing(): void {
  // Opened from its tab, the preview has the focus but none of its elements does.
  document.addEventListener('keydown', (event) => {
    const isInToolbar = event.target instanceof Element && event.target.closest('.toolbar') !== null;
    if (event.isComposing || isInToolbar) return;
    if (event.code === 'Space' && !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey) {
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) togglePlayback();
      return;
    }
    const intent = intentOf(event);
    if (!intent) return;
    event.preventDefault();
    event.stopPropagation();
    sendIntent(intent);
  });
  for (const button of lengthButtons) {
    button.addEventListener('click', () => sendIntent({ type: 'length', name: button.dataset.length as NoteValueName }));
  }
  dot.addEventListener('click', () => sendIntent({ type: 'dot' }));
  instrumentSelect.addEventListener('change', () => {
    sendIntent({ type: 'instrument', id: instrumentSelect.value });
    viewport.focus();
  });
}

function bindToolbar(): void {
  // After a click the keyboard works on the score again. Keyboard users stay on the button.
  document.querySelector('.toolbar')?.addEventListener('click', (event) => {
    const isByMouse = event instanceof MouseEvent && event.detail > 0;
    if (isByMouse && event.target instanceof Element && event.target.closest('button')) viewport.focus();
  });
  const changeZoom = (percent: number | undefined) => {
    if (percent !== undefined) vscode.postMessage({ type: 'changeZoom', zoomPercent: percent });
  };
  playButton.addEventListener('click', togglePlayback);
  noteSoundButton.addEventListener('click', () => vscode.postMessage({ type: 'changeNoteSound', isOn: !isNoteSoundOn }));
  byId('zoom-out').addEventListener('click', () => changeZoom(ZOOM_STEPS.findLast((step) => step < zoomPercent)));
  byId('zoom-in').addEventListener('click', () => changeZoom(ZOOM_STEPS.find((step) => step > zoomPercent)));
  zoomReset.addEventListener('click', () => changeZoom(100));
  byId('written').addEventListener('click', () => vscode.postMessage({ type: 'changePitchView', pitchView: 'written' }));
  byId('sounding').addEventListener('click', () => vscode.postMessage({ type: 'changePitchView', pitchView: 'sounding' }));
}

async function start(): Promise<void> {
  bindToolbar();
  bindEditing();
  const view = new ScoreView(await createWorkerUrl(), pagesElement, viewport, (message) => vscode.postMessage(message));
  const player = new Player(new SoundSource(), {
    onSounding: (noteIds, part) => view.showPlaying(noteIds, part),
    onNeedMore: (run) => vscode.postMessage({ type: 'nextPassage', run }),
    onEnd: (run, problem) => vscode.postMessage({ type: 'playbackEnded', run, ...(problem === undefined ? {} : { problem }) }),
  });
  // A sound source of its own, so that stopping one does not cut off the other.
  const noteSound = new NoteSound(new SoundSource(), (message) => (rejection.textContent = message));
  window.addEventListener('message', ({ data }: MessageEvent<HostToWebview>) => {
    switch (data.type) {
      case 'state':
        showState(data.state);
        view.select(data.state.selected);
        if (data.state.playbackState === 'stopped') player.stop();
        break;
      case 'sound':
        void noteSound.sound(data.sound);
        break;
      case 'passage':
        player.receive(data);
        break;
      case 'reveal':
        view.reveal();
        break;
      case 'load':
        view.load(data);
        break;
      case 'edit':
        view.edit(data);
        break;
    }
  });
  vscode.postMessage({ type: 'ready' });
}

start().catch((error: unknown) => {
  problem.hidden = false;
  problem.textContent = `プレビューを開始できませんでした: ${String(error)}`;
});
