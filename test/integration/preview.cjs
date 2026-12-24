// Ontology: actionTypes.openPreview
// Ontology: actionTypes.refreshPreview
// Ontology: actionTypes.selectNote
// Ontology: actionTypes.followSourceCursor
// Ontology: actionTypes.changePitch
// Ontology: actionTypes.startPlayback
// Ontology: actionTypes.stopPlayback
// Ontology: actionTypes.endPlayback
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vscode = require('vscode');

const TIMEOUT_MS = 15_000;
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
    vscode.window.tabGroups.all.flatMap(({ tabs }) => tabs).filter(({ input }) => input instanceof vscode.TabInputCustom);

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

  await editsAndUndoes(api, document, editor);
  await syncsWithSource(api, document, editor);
  await plays(api, document, editor);
  await followsClosedFile(api);
};

const select = (api, uri, noteId) => api.receive(uri, { type: 'select', noteId, revision: api.revisions(uri).current });

async function editsAndUndoes(api, document, editor) {
  const { uri } = document;
  const original = document.getText();
  const state = () => api.previewState(uri);
  const text = () => document.getText();
  select(api, uri, 'mxl-n0-0-0');
  await waitFor(state, (s) => s.selected === 'mxl-n0-0-0', 'REQ-010 selectNote: selects from the score');
  assert.equal(document.offsetAt(editor.selection.active), original.indexOf('<note'), 'REQ-011 selectNote: shows the source');

  api.focus(uri);
  const focused = () => vscode.window.tabGroups.activeTabGroup.activeTab;
  await waitFor(focused, (tab) => tab?.input instanceof vscode.TabInputCustom, 'the score has the focus');
  // Pressed faster than edits are written: each one builds on the one before.
  await Promise.all([1, 2, 3].map(() => api.perform(uri, { type: 'shift', unit: 'step', direction: 1 })));
  assert.equal(text(), original.replace('<step>F</step>\n          <alter>1</alter>', '<step>B</step>'), 'REQ-020 changePitch: three steps up');
  await waitFor(() => api.revisions(uri), ({ current, drawn }) => drawn === current, 'NFR-004 refreshPreview: draws the edit');
  assert.equal(state().selected, 'mxl-n0-0-0');

  for (let count = 0; count < 3; count += 1) await vscode.commands.executeCommand('undo');
  await waitFor(text, (now) => now === original, 'NFR-002 changePitch: one undo for each edit, with the score focused');
  await vscode.commands.executeCommand('redo');
  await waitFor(text, (now) => now !== original, 'NFR-002 changePitch: redo with the score focused');
  await vscode.commands.executeCommand('undo');
  await waitFor(text, (now) => now === original, 'NFR-002 changePitch: undo after redo');
  await waitFor(state, (s) => s.displayState === 'current' && s.selected === 'mxl-n0-0-0', 'keeps the selection');

  await api.perform(uri, { type: 'shift', unit: 'octave', direction: 1 });
  await api.perform(uri, { type: 'shift', unit: 'octave', direction: 1 });
  for (let count = 0; count < 4; count += 1) await api.perform(uri, { type: 'shift', unit: 'octave', direction: 1 });
  assert.match(state().rejection, /これ以上/, 'REQ-020 changePitch: says why it was rejected');
  while (text() !== original) await vscode.commands.executeCommand('undo');
}

async function syncsWithSource(api, document, editor) {
  const { uri } = document;
  const state = () => api.previewState(uri);
  await vscode.window.showTextDocument(document, vscode.ViewColumn.One);
  await waitFor(state, (s) => s.displayState === 'current', 'settles');
  const second = document.getText().indexOf('<note', document.getText().indexOf('<note') + 5);
  const position = document.positionAt(second);
  vscode.window.activeTextEditor.selection = new vscode.Selection(position, position);
  // A cursor moved by a program is not followed. A key press is.
  await vscode.commands.executeCommand('cursorMove', { to: 'right', value: 3 });
  await waitFor(state, (s) => s.selected === 'mxl-n0-0-1', 'REQ-011 followSourceCursor: selects the note at the cursor');
}

async function plays(api, document, editor) {
  const { uri } = document;
  const original = document.getText();
  const state = () => api.previewState(uri);
  const toggle = () => api.receive(uri, { type: 'togglePlayback' });
  const isPlaying = (s) => s.playbackState === 'playing';
  const isStopped = (s) => s.playbackState === 'stopped';

  // Webviews keep audio off until the user clicks or presses a key in them, which this test cannot do.
  toggle();
  await waitFor(state, isPlaying, 'REQ-030 startPlayback: starts');
  await waitFor(state, isStopped, 'REQ-030 endPlayback: ends without sound');
  assert.match(state().rejection, /再生できませんでした/, 'REQ-030 endPlayback: says why');

  toggle();
  await waitFor(state, isPlaying, 'REQ-030 startPlayback: starts again');
  toggle();
  await waitFor(state, isStopped, 'REQ-030 stopPlayback: stops');

  toggle();
  await waitFor(state, isPlaying, 'REQ-030 startPlayback: starts a third time');
  await editor.edit((edit) => edit.insert(document.positionAt(original.length), ' '));
  await waitFor(state, isStopped, 'REQ-030 endPlayback: stops when the source changes');
  await vscode.commands.executeCommand('undo');
  assert.equal(document.getText(), original, 'NFR-001 startPlayback: does not change the source');
  await waitFor(state, (s) => s.displayState === 'current', 'settles');
}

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

  select(api, uri, 'mxl-n0-0-0');
  await api.perform(uri, { type: 'delete' });
  const edited = (await vscode.workspace.openTextDocument(uri)).getText();
  assert.match(edited, /<rest\/>/);
  api.focus(uri);
  await vscode.commands.executeCommand('workbench.action.files.save');
  await waitFor(() => fs.readFileSync(file, 'utf8'), (saved) => saved === edited, 'NFR-002 save works with the score focused');
}
