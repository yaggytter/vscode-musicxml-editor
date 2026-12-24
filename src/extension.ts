import * as vscode from 'vscode';
import type { Intent } from './edit/intents';
import type { WebviewToHost } from './preview/messages';
import { PreviewPanel } from './preview/previewPanel';
import type { PreviewState } from './preview/previewState';

const VIEW_TYPE = 'musicxmlEditor.preview';

/** For integration tests: the preview of a document, driven as its webview does. */
export interface ExtensionApi {
  previewState(uri: vscode.Uri): PreviewState | undefined;
  revisions(uri: vscode.Uri): { readonly current: number; readonly drawn: number } | undefined;
  receive(uri: vscode.Uri, message: WebviewToHost): void;
  perform(uri: vscode.Uri, intent: Intent): Promise<void> | undefined;
  focus(uri: vscode.Uri): void;
}

export function activate(context: vscode.ExtensionContext): ExtensionApi {
  const previews = new Map<string, PreviewPanel>();
  const previewOf = (uri: vscode.Uri) => previews.get(uri.toString());
  const provider: vscode.CustomTextEditorProvider = {
    resolveCustomTextEditor: (document, panel) => {
      panel.webview.options = {
        enableScripts: true,
        localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'dist', 'webview')],
      };
      const key = document.uri.toString();
      const preview: PreviewPanel = new PreviewPanel(panel, document, context.extensionUri, () => {
        if (previews.get(key) === preview) previews.delete(key);
      });
      previews.set(key, preview);
    },
  };
  context.subscriptions.push(
    vscode.window.registerCustomEditorProvider(VIEW_TYPE, provider, {
      // Loading an orchestral score again takes seconds.
      webviewOptions: { retainContextWhenHidden: true },
      supportsMultipleEditorsPerDocument: false,
    }),
    vscode.commands.registerCommand('musicxmlEditor.openPreview', (uri?: vscode.Uri) => openPreview(previewOf, uri)),
    { dispose: () => previews.forEach((preview) => preview.dispose()) },
  );
  return {
    previewState: (uri) => previewOf(uri)?.currentState,
    revisions: (uri) => {
      const preview = previewOf(uri);
      return preview && { current: preview.currentRevision, drawn: preview.drawnRevision };
    },
    receive: (uri, message) => previewOf(uri)?.receive(message),
    perform: (uri, intent) => previewOf(uri)?.perform(intent),
    focus: (uri) => previewOf(uri)?.reveal(false),
  };
}

// Ontology: actionTypes.openPreview (REQ-001, REQ-002, REQ-003, REQ-004, NFR-002, NFR-003)
async function openPreview(previewOf: (uri: vscode.Uri) => PreviewPanel | undefined, uri: vscode.Uri | undefined): Promise<void> {
  const target = uri ?? vscode.window.activeTextEditor?.document.uri;
  if (!target) {
    void vscode.window.showInformationMessage('MusicXML ファイルを開いてから実行してください。');
    return;
  }
  const existing = previewOf(target);
  if (existing) {
    existing.reveal();
    return;
  }
  const options: vscode.TextDocumentShowOptions = { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true };
  await vscode.commands.executeCommand('vscode.openWith', target, VIEW_TYPE, options);
}
