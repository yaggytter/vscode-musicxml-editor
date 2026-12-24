import { parseSvg } from './parseSvg';

/** Pages this far outside the view are drawn early and kept. */
const KEEP_MARGIN = '100% 0px';

/** Draws only the pages near the view, so that a long orchestral score stays light. */
export class PageList {
  private pages: readonly HTMLElement[] = [];
  private readonly near = new Set<Element>();
  private readonly observer: IntersectionObserver;

  constructor(
    private readonly container: HTMLElement,
    viewport: HTMLElement,
    private readonly requestPage: (pageNumber: number) => void,
  ) {
    this.observer = new IntersectionObserver((entries) => this.update(entries), {
      root: viewport,
      rootMargin: KEEP_MARGIN,
    });
  }

  /** Shows a newly loaded score. Old pages stay visible until their replacement arrives. */
  reset(pageCount: number): void {
    for (const page of this.pages.slice(pageCount)) {
      this.observer.unobserve(page);
      this.near.delete(page);
      page.remove();
    }
    const kept = this.pages.slice(0, pageCount);
    const added = Array.from({ length: pageCount - kept.length }, (_, index) => this.createPage(kept.length + index + 1));
    this.pages = [...kept, ...added];
    for (const page of kept) if (this.near.has(page)) this.requestPage(this.numberOf(page));
    for (const page of added) this.observer.observe(page);
  }

  show(pageNumber: number, svg: string): void {
    const page = this.pages[pageNumber - 1];
    const drawing = page && this.near.has(page) ? parseSvg(svg) : undefined;
    if (!page || !drawing) return;
    const { width, height } = (drawing as SVGSVGElement).viewBox.baseVal;
    if (width > 0 && height > 0) page.style.aspectRatio = `${width} / ${height}`;
    page.replaceChildren(drawing);
  }

  private createPage(pageNumber: number): HTMLElement {
    const page = document.createElement('section');
    page.className = 'page';
    page.setAttribute('aria-label', `${pageNumber} ページ`);
    // A guess until the page is drawn: the height of the page before it.
    page.style.aspectRatio = this.pages.at(-1)?.style.aspectRatio ?? '';
    this.container.append(page);
    return page;
  }

  private update(entries: readonly IntersectionObserverEntry[]): void {
    for (const { target, isIntersecting } of entries) {
      if (isIntersecting) {
        this.near.add(target);
        this.requestPage(this.numberOf(target));
      } else {
        this.near.delete(target);
        target.replaceChildren();
      }
    }
  }

  private numberOf(page: Element): number {
    return this.pages.indexOf(page as HTMLElement) + 1;
  }
}
