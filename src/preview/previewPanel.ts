import * as vscode from 'vscode';
import type { Heard } from '../edit/editor';
import type { Intent } from '../edit/intents';
import { EditRejection } from '../edit/rejection';
import type { Replacement } from '../edit/scoreDraft';
import type { Performance } from '../playback/performance';
import { noteId, parseNoteId } from '../score/noteAddress';
import { describeEntry, describeNote } from './describe';
import type { HostToWebview, WebviewToHost } from './messages';
import { previewHtml } from './previewHtml';
import {
  beginRefresh,
  changeNoteSound,
  changePitchView,
  changeZoom,
  endPlayback,
  finishRefresh,
  openPreviewState,
  type PreviewState,
  startPlayback,
  stopPlayback,
} from './previewState';
import { type Plan, ScoreSession } from './scoreSession';

const REFRESH_DELAY_MS = 300;
/** How much of the score is read at a time while it plays. */
const PASSAGE_SECONDS = 8;

/** One preview of one document. All edits go through the document, so undo and save work as in a text editor. */
export class PreviewPanel implements vscode.Disposable {
  private state: PreviewState = openPreviewState();
  private revision = 0;
  /** The newest revision of which something is drawn. */
  private drawn = 0;
  private timer: NodeJS.Timeout | undefined;
  private readonly session: ScoreSession;
  /** Edits run one after another, each on the text that the one before it left. */
  private queue: Promise<void> = Promise.resolve();
  private applying: Plan | undefined;
  private performance: Performance | undefined;
  /** Tells the messages of one playback from those of the one before. */
  private run = 0;
  private readonly highlight = vscode.window.createTextEditorDecorationType({
    backgroundColor: new vscode.ThemeColor('editor.wordHighlightStrongBackground'),
  });
  private readonly disposables: vscode.Disposable[] = [this.highlight];

  constructor(
    private readonly panel: vscode.WebviewPanel,
    private readonly document: vscode.TextDocument,
    extensionUri: vscode.Uri,
    onDispose: () => void,
  ) {
    this.session = new ScoreSession(document.getText());
    this.disposables.push(
      panel.webview.onDidReceiveMessage((message: WebviewToHost) => this.receive(message)),
      vscode.workspace.onDidChangeTextDocument((event) => {
        if (event.document === this.document && event.contentChanges.length > 0) this.textChanged(event);
      }),
      vscode.window.onDidChangeTextEditorSelection((event) => this.cursorMoved(event)),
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

  get drawnRevision(): number {
    return this.drawn;
  }

  get currentRevision(): number {
    return this.revision;
  }

  reveal(preserveFocus = true): void {
    // Without a column, VS Code would move the preview over the text.
    this.panel.reveal(this.panel.viewColumn, preserveFocus);
  }

  dispose(): void {
    clearTimeout(this.timer);
    for (const disposable of this.disposables.splice(0)) disposable.dispose();
  }

  receive(message: WebviewToHost): void {
    switch (message.type) {
      case 'ready':
        // A webview that was loaded again knows nothing of the playing before.
        this.endPlayback();
        this.refresh();
        break;
      case 'loaded':
        // A newer refresh is already on its way, so the display is not current yet.
        if (message.revision !== this.revision || this.timer) return;
        this.show(finishRefresh(this.state, message.sourceState, message.problem));
        break;
      case 'drawn':
        this.drawn = Math.max(this.drawn, message.revision);
        break;
      case 'changeZoom':
        this.show(changeZoom(this.state, message.zoomPercent));
        break;
      case 'changePitchView':
        this.show(changePitchView(this.state, message.pitchView));
        this.refresh();
        break;
      case 'select':
        this.enqueue(async () => {
          const address = parseNoteId(message.noteId);
          if (!address) return;
          this.session.select(address, message.revision);
          this.showSelection();
          this.showSource();
          this.sound({ note: address });
        });
        break;
      case 'togglePlayback':
        void this.enqueue(async () => this.togglePlayback());
        break;
      case 'nextPassage':
        if (message.run === this.run) this.sendPassage();
        break;
      case 'playbackEnded':
        if (message.run === this.run) this.endPlayback(message.problem);
        break;
      case 'changeNoteSound':
        this.show(changeNoteSound(this.state, message.isOn));
        break;
      case 'intent':
        void this.perform(message.intent);
        break;
    }
  }

  perform(intent: Intent): Promise<void> {
    return this.enqueue(async () => {
      const plan = this.session.plan(intent, this.state.pitchView);
      if (plan.replacements.length > 0) await this.write(plan);
      else this.session.accept(plan, this.revision);
      this.showSelection();
      this.showSource();
      if (plan.heard) this.sound(plan.heard);
    });
  }

  // Ontology: actionTypes.selectNote (REQ-031)
  private sound(heard: Heard): void {
    if (!this.state.isNoteSoundOn || this.performance) return;
    const sound = this.session.soundOf(heard);
    if (sound) this.post({ type: 'sound', sound });
  }

  private togglePlayback(): void {
    if (this.performance) {
      this.performance = undefined;
      this.show(stopPlayback(this.state));
      return;
    }
    this.performance = this.session.startPerformance();
    this.run += 1;
    this.show(startPlayback(this.state));
    this.sendPassage();
  }

  private sendPassage(): void {
    const passage = this.performance?.next(PASSAGE_SECONDS);
    if (passage) this.post({ type: 'passage', run: this.run, passage, part: this.session.selected?.part ?? 0 });
  }

  private endPlayback(problem?: string): void {
    if (!this.performance) return;
    this.performance = undefined;
    this.show(endPlayback(this.state, problem));
  }

  private enqueue(task: () => Promise<void>): Promise<void> {
    this.queue = this.queue.then(task).catch((error: unknown) => {
      if (!(error instanceof EditRejection)) console.error('MusicXML Editor:', error);
      const rejection = error instanceof EditRejection ? error.message : `編集できませんでした: ${String(error)}`;
      this.show({ ...this.state, rejection });
    });
    return this.queue;
  }

  /** Writes one edit as one undo step. The change event accepts the plan. */
  private async write(plan: Plan): Promise<void> {
    const edit = new vscode.WorkspaceEdit();
    for (const { start, end, text } of plan.replacements) {
      const range = new vscode.Range(this.document.positionAt(start), this.document.positionAt(end));
      edit.replace(this.document.uri, range, text);
    }
    this.applying = plan;
    try {
      const isApplied = await vscode.workspace.applyEdit(edit);
      if (!isApplied) throw new EditRejection('このファイルには書き込めませんでした。');
    } finally {
      this.applying = undefined;
    }
  }

  private textChanged({ contentChanges, reason }: vscode.TextDocumentChangeEvent): void {
    this.endPlayback();
    const source = this.document.getText();
    const plan = this.applying;
    this.applying = undefined;
    const isPending = this.timer !== undefined;
    if (plan && plan.source === source) {
      this.revision += 1;
      this.sendEdit(plan.replacements, this.session.accept(plan, this.revision), isPending);
      return;
    }
    const changes = contentChanges.map(({ rangeOffset, rangeLength, text }): Replacement => ({ start: rangeOffset, end: rangeOffset + rangeLength, text }));
    if (reason !== undefined && !isPending && this.session.isKnownReadable(source)) {
      const measures = this.session.stepBack(source, changes, this.revision + 1);
      if (measures) {
        this.revision += 1;
        this.sendEdit(changes, measures, false);
        this.showSelection();
        this.showSource();
        return;
      }
    }
    this.session.replaceText(source, changes, this.revision + 1);
    this.refreshSoon();
  }

  // Ontology: actionTypes.refreshPreview (REQ-001, NFR-004)
  private sendEdit(replacements: readonly Replacement[], measures: readonly number[], isPending: boolean): void {
    if (isPending) {
      // The webview has not seen the text before this edit.
      this.refresh();
      return;
    }
    this.show(beginRefresh(this.state));
    this.post({ type: 'edit', revision: this.revision, replacements, measures, pitchView: this.state.pitchView });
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
    this.showSelection(beginRefresh(this.state));
    this.post({ type: 'load', revision: this.revision, source: this.session.text, pitchView: this.state.pitchView });
  }

  // Ontology: actionTypes.followSourceCursor (REQ-011)
  private cursorMoved({ textEditor, selections, kind }: vscode.TextEditorSelectionChangeEvent): void {
    const isByUser = kind === vscode.TextEditorSelectionChangeKind.Mouse || kind === vscode.TextEditorSelectionChangeKind.Keyboard;
    // Typing also moves the cursor. Its text is not read until the refresh.
    if (textEditor.document !== this.document || !isByUser || this.timer) return;
    const [selection] = selections;
    if (!selection || !this.session.followCursor(this.document.offsetAt(selection.active))) return;
    this.showSelection();
    this.post({ type: 'reveal' });
    this.markSource();
  }

  /** Shows where the selected note is in the text editors, without taking the focus. */
  // Ontology: actionTypes.selectNote (REQ-011)
  private showSource(): void {
    const range = this.markSource();
    if (!range) return;
    for (const editor of this.textEditors) {
      editor.selection = new vscode.Selection(range.start, range.start);
      editor.revealRange(range, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
    }
  }

  private markSource(): vscode.Range | undefined {
    const place = this.session.selectedRange;
    const range = place && new vscode.Range(this.document.positionAt(place.start), this.document.positionAt(place.end));
    for (const editor of this.textEditors) editor.setDecorations(this.highlight, range ? [range] : []);
    return range;
  }

  private get textEditors(): readonly vscode.TextEditor[] {
    return vscode.window.visibleTextEditors.filter(({ document }) => document === this.document);
  }

  private showSelection(state = this.state): void {
    const { selected, index, entry } = this.session;
    this.show({
      ...state,
      selected: selected && noteId(selected),
      description: selected && index ? describeNote(index, selected, state.pitchView) : '',
      entry: describeEntry(index, selected?.part, entry),
      rejection: undefined,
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
