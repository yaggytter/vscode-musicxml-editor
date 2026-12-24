import { randomBytes } from 'node:crypto';
import * as vscode from 'vscode';

export function previewHtml(webview: vscode.Webview, extensionUri: vscode.Uri): string {
  const asset = (name: string) => webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'dist', 'webview', name)).toString();
  const nonce = randomBytes(16).toString('base64');
  // cspSource is where VS Code serves local extension files, so scores stay on the machine (NFR-003).
  // The engraved SVG embeds its music font for text, such as metronome marks, as a data: URL.
  const policy = [
    "default-src 'none'",
    `script-src 'nonce-${nonce}' 'wasm-unsafe-eval'`,
    'worker-src blob:',
    `connect-src ${webview.cspSource}`,
    `style-src ${webview.cspSource} 'unsafe-inline'`,
    `font-src ${webview.cspSource} data:`,
  ].join('; ');

  return `<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="${policy}">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="stylesheet" href="${asset('preview.css')}">
  <title>楽譜プレビュー</title>
</head>
<body data-verovio="${asset('verovio-toolkit-wasm.js')}" data-worker="${asset('renderWorker.js')}">
  <div class="toolbar" role="toolbar" aria-label="楽譜の表示">
    <div class="group" role="group" aria-label="拡大率">
      <button id="zoom-out" type="button" aria-label="縮小">−</button>
      <button id="zoom-reset" type="button" title="100% に戻す">100%</button>
      <button id="zoom-in" type="button" aria-label="拡大">+</button>
    </div>
    <div class="group" role="group" aria-label="音高の表示">
      <button id="written" type="button" aria-pressed="true" title="奏者が読む音で表示">記譜音</button>
      <button id="sounding" type="button" aria-pressed="false" title="実際に鳴る音で表示">実音</button>
    </div>
    <span id="status" role="status"></span>
  </div>
  <div id="problem" role="alert" hidden></div>
  <main id="viewport" tabindex="0"><div id="pages"></div></main>
  <script nonce="${nonce}" src="${asset('main.js')}"></script>
</body>
</html>`;
}
