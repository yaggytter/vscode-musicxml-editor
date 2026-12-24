import type { WebviewToWorker, WorkerToWebview } from '../preview/messages';
import { type EngravingToolkit, ExcerptRenderer, ScoreRenderer } from '../score/scoreRenderer';

/** Defined by Verovio's own script, which is loaded in front of this one. */
declare const verovio: {
  module: { onRuntimeInitialized?: () => void };
  toolkit: new () => EngravingToolkit;
};

const send = (message: WorkerToWebview) => self.postMessage(message);

/** A worker is used either for the whole score or for excerpts, so each kind starts when first needed. */
class Engine {
  private score: ScoreRenderer | undefined;
  private excerpt: ExcerptRenderer | undefined;

  answer(message: WebviewToWorker): WorkerToWebview {
    if (message.type === 'excerpt') {
      this.excerpt ??= new ExcerptRenderer(new verovio.toolkit());
      const { pageNumber, revision } = message;
      return { type: 'excerpt', pageNumber, revision, svg: this.excerpt.render(message) };
    }
    this.score ??= new ScoreRenderer(new verovio.toolkit());
    switch (message.type) {
      case 'load':
        return { type: 'loaded', ...this.score.load(message) };
      case 'page':
        return { type: 'page', pageNumber: message.pageNumber, svg: this.score.renderPage(message.pageNumber) };
      case 'locate':
        return { type: 'located', noteId: message.noteId, pageNumber: this.score.pageOf(message.noteId) };
    }
  }
}

verovio.module.onRuntimeInitialized = () => {
  const engine = new Engine();
  self.onmessage = ({ data }: MessageEvent<WebviewToWorker>) => {
    try {
      send(engine.answer(data));
    } catch (error) {
      send({ type: data.type === 'load' ? 'loadFailed' : 'pageFailed', message: String(error) });
    }
  };
  send({ type: 'ready' });
};
