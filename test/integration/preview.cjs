// Ontology: actionTypes.openPreview
// Ontology: actionTypes.refreshPreview
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vscode = require('vscode');

const TIMEOUT_MS = 30_000;
const FIXTURE = path.resolve(__dirname, '../fixtures/band.musicxml');

async function waitFor(read, isDone, what) {
  const deadline = Date.now() + TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (isDone(read())) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.fail(`${what}: ${JSON.stringify(read())}`);
}

exports.run = async function run() {
  const extension = vscode.extensions.all.find(({ packageJSON }) => packageJSON.name === 'vscode-musicxml-editor');
  const api = await extension.activate();
  const document = await vscode.workspace.openTextDocument(FIXTURE);
  const editor = await vscode.window.showTextDocument(document, vscode.ViewColumn.One);
  const original = document.getText();
  const state = () => api.previewState(document.uri);
  const previewTabs = () =>
    vscode.window.tabGroups.all.flatMap(({ tabs }) => tabs).filter(({ input }) => input instanceof vscode.TabInputWebview);

  assert.equal(document.languageId, 'xml');
  await vscode.commands.executeCommand('musicxmlEditor.openPreview');
  await waitFor(state, (s) => s?.displayState === 'current', 'REQ-001 openPreview: draws the score in a real webview');
  assert.equal(vscode.window.activeTextEditor, editor, 'the text editor keeps the focus');

  await vscode.commands.executeCommand('musicxmlEditor.openPreview');
  assert.equal(previewTabs().length, 1, 'REQ-001 openPreview: reuses the preview of the same score');

  const end = document.positionAt(original.length);
  await editor.edit((edit) => edit.insert(end, '<broken'));
  await waitFor(state, (s) => s.displayState === 'stale' && s.sourceState === 'malformed', 'REQ-001 refreshPreview: reports broken XML');
  assert.ok(state().problem.line > 1);

  await vscode.commands.executeCommand('undo');
  await waitFor(state, (s) => s.displayState === 'current', 'REQ-001 refreshPreview: recovers');
  assert.equal(document.getText(), original, 'NFR-001: the preview does not change the source');

  await followsClosedFile(api);
};

async function followsClosedFile(api) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mxl-')), 'closed.musicxml');
  fs.copyFileSync(FIXTURE, file);
  const uri = vscode.Uri.file(file);
  const state = () => api.previewState(uri);
  // Opened without an editor, so VS Code closes the document again by itself.
  await vscode.commands.executeCommand('musicxmlEditor.openPreview', uri);
  await waitFor(state, (s) => s?.displayState === 'current', 'REQ-001 openPreview: works without an editor');

  fs.writeFileSync(file, '<broken');
  await waitFor(state, (s) => s.displayState === 'stale', 'REQ-001 refreshPreview: follows a file changed on disk');
  fs.copyFileSync(FIXTURE, file);
  await waitFor(state, (s) => s.displayState === 'current', 'REQ-001 refreshPreview: follows the repaired file');
}
