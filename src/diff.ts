import * as path from 'node:path';
import * as vscode from 'vscode';
import type { GitApi } from './gitApi';
import type { FileChange } from './shared/protocol';

const EMPTY_SCHEME = 'branch-studio-empty';

export interface DiffSides {
  uri: vscode.Uri;
  /** A side is undefined when the file does not exist there. */
  left?: vscode.Uri;
  right?: vscode.Uri;
}

/** Provides the empty side of diffs for added and deleted files. */
export function registerEmptyFiles(): vscode.Disposable {
  return vscode.workspace.registerTextDocumentContentProvider(EMPTY_SCHEME, { provideTextDocumentContent: () => '' });
}

/** Both sides of a file that changed between two commits; a root commit has no `from`. */
export function diffSides(api: Pick<GitApi, 'toGitUri'>, root: string, file: FileChange, from: string | undefined, to: string): DiffSides {
  const uri = vscode.Uri.file(path.join(root, file.path));
  const oldUri = vscode.Uri.file(path.join(root, file.oldPath ?? file.path));
  return {
    uri,
    left: file.status === 'A' || !from ? undefined : api.toGitUri(oldUri, from),
    right: file.status === 'D' ? undefined : api.toGitUri(uri, to)
  };
}

export async function openDiff({ uri, left, right }: DiffSides, label: string, options: vscode.TextDocumentShowOptions): Promise<void> {
  const empty = uri.with({ scheme: EMPTY_SCHEME });
  await vscode.commands.executeCommand('vscode.diff', left ?? empty, right ?? empty, `${path.basename(uri.fsPath)} (${label})`, options);
}
