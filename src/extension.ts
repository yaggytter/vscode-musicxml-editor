import { posix } from 'node:path';
import * as vscode from 'vscode';
import { PreviewPanel } from './preview/previewPanel';
import type { PreviewState } from './preview/previewState';

/** For integration tests: the state of a document's preview. */
export interface ExtensionApi {
  previewState(uri: vscode.Uri): PreviewState | undefined;
}

export function activate(context: vscode.ExtensionContext): ExtensionApi {
  const previews = new Map<string, PreviewPanel>();
  context.subscriptions.push(
    vscode.commands.registerCommand('musicxmlEditor.openPreview', (uri?: vscode.Uri) => openPreview(context, previews, uri)),
    { dispose: () => previews.forEach((preview) => preview.dispose()) },
  );
  return { previewState: (uri) => previews.get(uri.toString())?.currentState };
}

// Ontology: actionTypes.openPreview (REQ-001, REQ-002, REQ-003, REQ-004, NFR-003)
async function openPreview(
  context: vscode.ExtensionContext,
  previews: Map<string, PreviewPanel>,
  uri: vscode.Uri | undefined,
): Promise<void> {
  const target = uri ?? vscode.window.activeTextEditor?.document.uri;
  if (!target) {
    void vscode.window.showInformationMessage('MusicXML ファイルを開いてから実行してください。');
    return;
  }
  const document = await vscode.workspace.openTextDocument(target);
  const key = document.uri.toString();
  const existing = previews.get(key);
  if (existing) {
    existing.reveal();
    return;
  }
  const panel = vscode.window.createWebviewPanel(
    'musicxmlEditor.preview',
    `プレビュー: ${posix.basename(document.uri.path)}`,
    { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true },
    {
      enableScripts: true,
      // Loading an orchestral score again takes seconds.
      retainContextWhenHidden: true,
      localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'dist', 'webview')],
    },
  );
  previews.set(key, new PreviewPanel(panel, document, context.extensionUri, () => previews.delete(key)));
}
