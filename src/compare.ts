import * as vscode from 'vscode';
import { diffSides, openDiff } from './diff';
import type { FileIconProvider } from './fileIcons';
import type { Git } from './git';
import type { GitApi } from './gitApi';
import { loadPage } from './page';
import type { Comparison, FileChange, ToHost, ToWebview } from './shared/protocol';

interface Host extends Pick<GitApi, 'toGitUri'> {
  extensionUri: vscode.Uri;
  fileIcons: FileIconProvider;
  initMessage(): ToWebview;
  reportError(e: unknown): void;
}

interface Tip {
  name: string;
  hash: string;
}

/**
 * The window that compares the files of two branches: the list of changes on the right,
 * and VS Code's own diff editor on the left. It keeps the repository and the commits it
 * was opened with, whatever the other pages show later.
 */
export class CompareWindow implements vscode.Disposable {
  private panel?: vscode.WebviewPanel;
  private opening?: Promise<void>;
  private ready = false;
  private current?: { git: Git; comparison: Comparison };
  private seq = 0;

  constructor(private readonly host: Host) {}

  dispose(): void {
    this.panel?.dispose();
  }

  async open(git: Git, base: Tip, compare: Tip): Promise<void> {
    const seq = ++this.seq;
    const result = await git.compare(base.hash, compare.hash);
    if (seq !== this.seq) return;
    this.current = {
      git,
      comparison: { base: { name: base.name, commit: result.base }, compare: { name: compare.name, commit: result.compare }, files: result.files }
    };
    if (this.panel) this.panel.reveal();
    else await (this.opening ??= this.createPanel().finally(() => (this.opening = undefined)));
    await this.postComparison();
  }

  /** Call when a setting that the pages use changed. */
  updateSettings(): void {
    this.post(this.host.initMessage());
  }

  async updateFileIcons(): Promise<void> {
    await this.postComparison();
  }

  private async createPanel(): Promise<void> {
    try {
      // Both commands act on the window that has the focus, which is the new one.
      await vscode.commands.executeCommand('workbench.action.newEmptyEditorWindow');
      await this.arrange();
    } catch {
      // Without separate editor windows the panel opens beside the active editor.
    }
    const panel = vscode.window.createWebviewPanel(
      'branchStudioCompare', 'Comparing Branches', vscode.ViewColumn.Beside, { retainContextWhenHidden: true }
    );
    this.panel = panel;
    this.ready = false;
    panel.iconPath = {
      light: vscode.Uri.joinPath(this.host.extensionUri, 'media', 'branch-light.svg'),
      dark: vscode.Uri.joinPath(this.host.extensionUri, 'media', 'branch-dark.svg')
    };
    panel.onDidDispose(() => {
      this.panel = undefined;
      this.current = undefined;
      this.ready = false;
      this.seq++;
    });
    panel.webview.onDidReceiveMessage((m: ToHost) => this.onMessage(m).catch(e => this.host.reportError(e)));
    loadPage(panel.webview, this.host.extensionUri, 'compare');
  }

  private async arrange(): Promise<void> {
    await vscode.commands.executeCommand('vscode.setEditorLayout', { orientation: 0, groups: [{ size: 0.75 }, { size: 0.25 }] });
  }

  private post(message: ToWebview): void {
    if (this.ready) void this.panel?.webview.postMessage(message);
  }

  private async postComparison(): Promise<void> {
    const { current, panel } = this;
    if (!current || !panel || !this.ready) return;
    const { comparison } = current;
    panel.title = `Comparing Branches - ${comparison.base.name} with ${comparison.compare.name}`;
    const icons = await this.host.fileIcons.resolve(comparison.files);
    if (current === this.current) this.post({ type: 'comparison', comparison, icons });
  }

  private async onMessage(m: ToHost): Promise<void> {
    if (m.type === 'ready') {
      this.ready = true;
      this.post(this.host.initMessage());
      return this.postComparison();
    }
    if (!this.current) return;
    const { git, comparison } = this.current;
    const { base, compare, files } = comparison;
    switch (m.type) {
      case 'switchCompared':
        return this.open(git, { name: compare.name, hash: compare.commit.hash }, { name: base.name, hash: base.commit.hash });
      case 'openCompared': {
        const file = files[m.index];
        if (!file) return;
        const viewColumn = await this.diffColumn();
        if (viewColumn === undefined) return;
        const label = `${base.commit.hash.slice(0, 8)} ↔ ${compare.commit.hash.slice(0, 8)}`;
        return openDiff(this.sides(git, comparison, file), label, { preview: true, preserveFocus: true, viewColumn });
      }
      case 'openAllCompared': {
        const resources = files.map(file => {
          const { uri, left, right } = this.sides(git, comparison, file);
          return [uri, left, right];
        });
        // Unlike `vscode.diff`, `vscode.changes` always opens in the active group.
        if ((await this.diffColumn()) === undefined) return;
        await vscode.commands.executeCommand('workbench.action.focusLeftGroup');
        await vscode.commands.executeCommand('vscode.changes', `${base.name} ↔ ${compare.name}`, resources);
      }
    }
  }

  private sides(git: Git, { base, compare }: Comparison, file: FileChange) {
    return diffSides(this.host, git.root, file, base.commit.hash, compare.commit.hash);
  }

  /** The column to the left of the panel, which is created again when the user closed it. Undefined when the panel is gone. */
  private async diffColumn(): Promise<vscode.ViewColumn | undefined> {
    const { panel } = this;
    if (!panel) return undefined;
    panel.reveal(); // the layout commands act on the window that has the focus
    const layout = await vscode.commands.executeCommand<{ groups: unknown[] }>('vscode.getEditorLayout');
    if (panel !== this.panel) return undefined; // closed in the meantime
    if (layout.groups.length < 2) {
      await vscode.commands.executeCommand('workbench.action.newGroupLeft');
      await this.arrange();
      if (panel !== this.panel) return undefined;
      panel.reveal();
    }
    return Math.max(vscode.ViewColumn.One, (panel.viewColumn ?? vscode.ViewColumn.Two) - 1);
  }
}
