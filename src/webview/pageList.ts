import type { PageLayout } from '../score/excerpt';
import { parseMeasureId } from '../score/noteAddress';
import { parseSvg } from './parseSvg';

/** Pages this far outside the view are drawn early and kept. */
const KEEP_MARGIN = '100% 0px';

interface Page {
  readonly element: HTMLElement;
  /** The revision of the source that the drawing shows. */
  revision: number;
  /** Drawn from an excerpt that is newer than the loaded score. */
  isAhead: boolean;
}

/** Draws only the pages near the view, so that a long orchestral score stays light. */
export class PageList {
  private pages: readonly Page[] = [];
  private loadedRevision = 0;
  private readonly near = new Set<Element>();
  private readonly observer: IntersectionObserver;

  constructor(
    private readonly container: HTMLElement,
    viewport: HTMLElement,
    private readonly requestPage: (pageNumber: number) => void,
    private readonly onShown: (revision: number) => void,
  ) {
    this.observer = new IntersectionObserver((entries) => this.update(entries), {
      root: viewport,
      rootMargin: KEEP_MARGIN,
    });
  }

  /** Shows a newly loaded score. Old pages stay visible until their replacement arrives. */
  reset(pageCount: number, revision = this.loadedRevision): void {
    this.loadedRevision = revision;
    for (const { element } of this.pages.slice(pageCount)) {
      this.observer.unobserve(element);
      this.near.delete(element);
      element.remove();
    }
    const kept = this.pages.slice(0, pageCount);
    const added = Array.from({ length: pageCount - kept.length }, (_, index) => this.createPage(kept.length + index + 1));
    this.pages = [...kept, ...added];
    kept.forEach((page, index) => {
      page.isAhead = false;
      if (this.near.has(page.element)) this.requestPage(index + 1);
      // Its old notes must not be taken for new ones.
      else page.element.replaceChildren();
    });
    for (const { element } of added) this.observer.observe(element);
  }

  /** Shows a page of the loaded score. */
  show(pageNumber: number, svg: string): void {
    const page = this.pages[pageNumber - 1];
    if (page && !page.isAhead && this.near.has(page.element)) this.draw(page, svg, this.loadedRevision);
  }

  /** Shows a page that was drawn from a newer source than the loaded score. */
  showAhead(pageNumber: number, revision: number, svg: string): void {
    const page = this.pages[pageNumber - 1];
    if (!page || revision <= page.revision || revision <= this.loadedRevision) return;
    page.isAhead = true;
    this.draw(page, svg, revision);
  }

  revisionAt(element: Element): number | undefined {
    return this.pages.find((page) => page.element.contains(element))?.revision;
  }

  /** The page that shows a measure and the measures on it, when it is drawn. */
  layoutOf(measure: number): { readonly pageNumber: number; readonly layout: PageLayout } | undefined {
    const index = this.pages.findIndex(({ element }) => element.querySelector(`#mxl-m${measure}`));
    const systems = [...(this.pages[index]?.element.querySelectorAll('g.system') ?? [])].map((system) =>
      [...system.querySelectorAll('g.measure')].flatMap(({ id }) => parseMeasureId(id) ?? []),
    );
    const last = systems.at(-1)?.at(-1);
    if (index < 0 || last === undefined) return undefined;
    const systemStarts = systems.flatMap(([first]) => first ?? []);
    return { pageNumber: index + 1, layout: { systemStarts, last, isFirstPage: index === 0 } };
  }

  scrollTo(pageNumber: number): void {
    this.pages[pageNumber - 1]?.element.scrollIntoView({ block: 'start' });
  }

  private draw(page: Page, svg: string, revision: number): void {
    const drawing = parseSvg(svg);
    if (!drawing) return;
    const { width, height } = (drawing as SVGSVGElement).viewBox.baseVal;
    if (width > 0 && height > 0) page.element.style.aspectRatio = `${width} / ${height}`;
    page.element.replaceChildren(drawing);
    page.revision = revision;
    this.onShown(revision);
  }

  private createPage(pageNumber: number): Page {
    const element = document.createElement('section');
    element.className = 'page';
    element.setAttribute('aria-label', `${pageNumber} ページ`);
    // A guess until the page is drawn: the height of the page before it.
    element.style.aspectRatio = this.pages.at(-1)?.element.style.aspectRatio ?? '';
    this.container.append(element);
    return { element, revision: 0, isAhead: false };
  }

  private update(entries: readonly IntersectionObserverEntry[]): void {
    for (const { target, isIntersecting } of entries) {
      const index = this.pages.findIndex(({ element }) => element === target);
      const page = this.pages[index];
      if (!page) continue;
      if (isIntersecting) {
        this.near.add(target);
        if (!page.isAhead) this.requestPage(index + 1);
      } else {
        this.near.delete(target);
        // Pages ahead of the loaded score could not be drawn again from it.
        if (!page.isAhead) target.replaceChildren();
      }
    }
  }
}
