import { applyReplacements } from '../edit/scoreDraft';
import type { HostToWebview, LoadRequest, LoadResult, WebviewToHost } from '../preview/messages';
import { ExcerptClient } from './excerptClient';
import { PageList } from './pageList';
import { RendererClient } from './rendererClient';

/** Scores that load faster than this are simply loaded again after an edit. */
const FAST_LOAD_MS = 150;
/** How long to wait after the last edit before loading a slow score again. */
const IDLE_MS = 1000;
const NOTES = 'g.note, g.rest, g.mRest';
const CLICK_RADIUS_PX = 14;
const SCROLL_MARGIN_PX = 60;

/** The drawn score: keeps it up to date with the source, and shows and picks the selected note. */
export class ScoreView {
  private readonly client: RendererClient;
  private readonly excerpts: ExcerptClient;
  private readonly pages: PageList;
  private latest: LoadRequest | undefined;
  private loadStarted = 0;
  private loadMs = 0;
  private idleTimer: number | undefined;
  private selected: string | undefined;
  /** The selection still has to be scrolled into view. */
  private isSeeking = false;

  constructor(
    workerUrl: string,
    private readonly container: HTMLElement,
    private readonly viewport: HTMLElement,
    private readonly send: (message: WebviewToHost) => void,
  ) {
    this.client = new RendererClient(workerUrl, {
      onLoaded: (result) => this.loaded(result),
      onPage: (pageNumber, svg) => this.pages.show(pageNumber, svg),
      onLocated: (noteId, pageNumber) => {
        if (noteId === this.selected && this.isSeeking && pageNumber > 0) this.pages.scrollTo(pageNumber);
      },
    });
    this.excerpts = new ExcerptClient(workerUrl, (pageNumber, revision, svg) => this.pages.showAhead(pageNumber, revision, svg));
    this.pages = new PageList(
      container,
      viewport,
      (pageNumber) => this.client.requestPage(pageNumber),
      (revision) => {
        this.markSelected();
        this.send({ type: 'drawn', revision });
      },
    );
    container.addEventListener('click', (event) => this.pick(event));
  }

  load(request: LoadRequest): void {
    this.latest = request;
    this.excerpts.cancel();
    this.reload();
  }

  // Ontology: actionTypes.refreshPreview (NFR-004)
  edit({ revision, replacements, measures, pitchView }: Extract<HostToWebview, { type: 'edit' }>): void {
    if (!this.latest) return;
    const request = { revision, source: applyReplacements(this.latest.source, replacements), pitchView };
    this.latest = request;
    if (this.loadMs < FAST_LOAD_MS) {
      this.reload();
      return;
    }
    const drawn = new Set<number>();
    for (const measure of measures) {
      const page = this.pages.layoutOf(measure);
      if (!page || drawn.has(page.pageNumber)) continue;
      drawn.add(page.pageNumber);
      this.excerpts.draw({ ...request, ...page });
    }
    clearTimeout(this.idleTimer);
    this.idleTimer = window.setTimeout(() => this.reload(), IDLE_MS);
  }

  select(noteId: string | undefined): void {
    if (noteId === this.selected) return;
    this.selected = noteId;
    this.reveal();
  }

  /** Marks the selected note and scrolls to it, or to its page when that is not drawn yet. */
  reveal(): void {
    this.isSeeking = this.selected !== undefined;
    this.markSelected();
    if (this.selected && this.isSeeking) this.client.locate(this.selected);
  }

  private reload(): void {
    clearTimeout(this.idleTimer);
    if (!this.latest) return;
    this.loadStarted = performance.now();
    this.client.load(this.latest);
  }

  private loaded(result: LoadResult): void {
    this.loadMs = performance.now() - this.loadStarted;
    if (this.loadMs >= FAST_LOAD_MS) this.excerpts.prepare();
    // An older score must not replace the pages that show newer edits.
    if (result.revision === this.latest?.revision) {
      this.excerpts.cancel();
      // A score that could not be read leaves the drawings of the one before it.
      this.pages.reset(result.pageCount, result.sourceState === 'readable' ? result.revision : undefined);
      if (this.isSeeking && this.selected) this.client.locate(this.selected);
    }
    this.send({ type: 'loaded', ...result });
  }

  private markSelected(): void {
    for (const element of this.container.querySelectorAll('.selected')) element.classList.remove('selected');
    const element = this.selected && this.container.querySelector(`#${this.selected}`);
    if (!element) return;
    element.classList.add('selected');
    if (this.isSeeking) this.scrollTo(element);
  }

  private scrollTo(element: Element): void {
    this.isSeeking = false;
    const box = element.getBoundingClientRect();
    const view = this.viewport.getBoundingClientRect();
    const distance = (start: number, end: number, from: number, to: number) =>
      start < from + SCROLL_MARGIN_PX ? start - from - SCROLL_MARGIN_PX : Math.max(0, end - to + SCROLL_MARGIN_PX);
    this.viewport.scrollBy(distance(box.left, box.right, view.left, view.right), distance(box.top, box.bottom, view.top, view.bottom));
  }

  private pick({ target, clientX, clientY }: MouseEvent): void {
    if (!(target instanceof Element)) return;
    const page = target.closest('.page');
    const note = target.closest(NOTES) ?? (page && nearest([...page.querySelectorAll(NOTES)], clientX, clientY));
    const revision = note ? this.pages.revisionAt(note) : undefined;
    if (note && revision !== undefined) this.send({ type: 'select', noteId: note.id, revision });
  }
}

function nearest(elements: readonly Element[], x: number, y: number): Element | undefined {
  let best: Element | undefined;
  let bestDistance = CLICK_RADIUS_PX;
  for (const element of elements) {
    // The head decides, because the box of a note also covers its stem.
    const { left, right, top, bottom } = (element.querySelector('.notehead') ?? element).getBoundingClientRect();
    const distance = Math.hypot(Math.max(left - x, 0, x - right), Math.max(top - y, 0, y - bottom));
    if (distance < bestDistance) [best, bestDistance] = [element, distance];
  }
  return best;
}
