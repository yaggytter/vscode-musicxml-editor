import * as vscode from 'vscode';
import type { HostToWebview, WebviewToHost } from './messages';
import { previewHtml } from './previewHtml';
import {
  beginRefresh,
  changePitchView,
  changeZoom,
  finishRefresh,
  openPreviewState,
  type PreviewState,
} from './previewState';

const REFRESH_DELAY_MS = 300;

/** One preview of one document. It only reads the document. */
export class PreviewPanel implements vscode.Disposable {
  private state: PreviewState = openPreviewState();
  private revision = 0;
  private timer: NodeJS.Timeout | undefined;
  private readonly disposables: vscode.Disposable[] = [];

  constructor(
    private readonly panel: vscode.WebviewPanel,
    private document: vscode.TextDocument,
    extensionUri: vscode.Uri,
    onDispose: () => void,
  ) {
    this.disposables.push(
      panel.webview.onDidReceiveMessage((message: WebviewToHost) => this.receive(message)),
      vscode.workspace.onDidOpenTextDocument((opened) => this.follow(opened)),
      vscode.workspace.onDidChangeTextDocument(({ document: changed, contentChanges }) => {
        if (contentChanges.length > 0 && this.follow(changed)) this.refreshSoon();
      }),
      panel.onDidDispose(() => {
        this.dispose();
        onDispose();
      }),
    );
    panel.webview.html = previewHtml(panel.webview, extensionUri);
  }

  get currentState(): PreviewState {
    return this.state;
  }

  reveal(): void {
    this.panel.reveal(undefined, true);
  }

  dispose(): void {
    clearTimeout(this.timer);
    for (const disposable of this.disposables.splice(0)) disposable.dispose();
  }

  /** A file closed and opened again is a new document object for the same score. */
  private follow(document: vscode.TextDocument): boolean {
    if (document.uri.toString() !== this.document.uri.toString()) return false;
    this.document = document;
    return true;
  }

  private receive(message: WebviewToHost): void {
    switch (message.type) {
      case 'ready':
        this.refresh();
        break;
      case 'loaded':
        // A newer refresh is already on its way, so the display is not current yet.
        if (message.revision !== this.revision || this.timer) return;
        this.show(finishRefresh(this.state, message.sourceState, message.problem));
        break;
      case 'changeZoom':
        this.show(changeZoom(this.state, message.zoomPercent));
        break;
      case 'changePitchView':
        this.show(changePitchView(this.state, message.pitchView));
        this.refresh();
        break;
    }
  }

  private refreshSoon(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.refresh(), REFRESH_DELAY_MS);
    this.show(beginRefresh(this.state));
  }

  // Ontology: actionTypes.refreshPreview (REQ-001)
  private refresh(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.revision += 1;
    this.show(beginRefresh(this.state));
    this.post({
      type: 'load',
      revision: this.revision,
      source: this.document.getText(),
      pitchView: this.state.pitchView,
    });
  }

  private show(state: PreviewState): void {
    this.state = state;
    this.post({ type: 'state', state });
  }

  private post(message: HostToWebview): void {
    void this.panel.webview.postMessage(message);
  }
}
