import type { WebviewToWorker, WorkerToWebview } from '../preview/messages';
import { type EngravingToolkit, ScoreRenderer } from '../score/scoreRenderer';

/** Defined by Verovio's own script, which is loaded in front of this one. */
declare const verovio: {
  module: { onRuntimeInitialized?: () => void };
  toolkit: new () => EngravingToolkit;
};

const send = (message: WorkerToWebview) => self.postMessage(message);

verovio.module.onRuntimeInitialized = () => {
  const renderer = new ScoreRenderer(new verovio.toolkit());
  self.onmessage = ({ data }: MessageEvent<WebviewToWorker>) => {
    try {
      if (data.type === 'load') {
        send({ type: 'loaded', ...renderer.load(data) });
      } else {
        send({ type: 'page', pageNumber: data.pageNumber, svg: renderer.renderPage(data.pageNumber) });
      }
    } catch (error) {
      send({ type: data.type === 'load' ? 'loadFailed' : 'pageFailed', message: String(error) });
    }
  };
  send({ type: 'ready' });
};
