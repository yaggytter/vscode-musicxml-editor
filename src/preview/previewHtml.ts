import { randomBytes } from 'node:crypto';
import * as vscode from 'vscode';

/** Digits 7 to 1 choose these lengths. */
const LENGTHS = [
  ['whole', '1', '全音符'],
  ['half', '1/2', '二分音符'],
  ['quarter', '1/4', '四分音符'],
  ['eighth', '1/8', '八分音符'],
  ['16th', '1/16', '16分音符'],
  ['32nd', '1/32', '32分音符'],
  ['64th', '1/64', '64分音符'],
] as const;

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
    <div class="group" role="group" aria-label="再生">
      <button id="play" type="button" title="選んだ音符から再生 (Space)">▶ 再生</button>
      <button id="note-sound" type="button" aria-pressed="true" title="選んだ音符、編集した音符の音を鳴らす">音を確認</button>
    </div>
    <div class="group" role="group" aria-label="拡大率">
      <button id="zoom-out" type="button" aria-label="縮小">−</button>
      <button id="zoom-reset" type="button" title="100% に戻す">100%</button>
      <button id="zoom-in" type="button" aria-label="拡大">+</button>
    </div>
    <div class="group" role="group" aria-label="音高の表示">
      <button id="written" type="button" aria-pressed="true" title="奏者が読む音で表示">記譜音</button>
      <button id="sounding" type="button" aria-pressed="false" title="実際に鳴る音で表示">実音</button>
    </div>
    <div class="group" role="group" aria-label="音符の長さ">${LENGTHS.map(
      ([name, label, title], index) => `
      <button type="button" data-length="${name}" aria-pressed="false" title="${title} (${LENGTHS.length - index})">${label}</button>`,
    ).join('')}
      <button id="dot" type="button" aria-pressed="false" title="付点 (.)">付点</button>
    </div>
    <label id="instrument-field" hidden>打楽器 <select id="instrument" title="入力する打楽器 ([ と ])"></select></label>
    <span id="status" role="status"></span>
  </div>
  <div class="selection"><span id="description" role="status">音符をクリックするか、矢印キーで選びます。</span> <span id="rejection" role="alert"></span></div>
  <div id="problem" role="alert" hidden></div>
  <main id="viewport" tabindex="0" aria-label="楽譜"><div id="pages"></div></main>
  <script nonce="${nonce}" src="${asset('main.js')}"></script>
</body>
</html>`;
}
