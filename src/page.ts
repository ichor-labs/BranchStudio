import { randomBytes } from 'node:crypto';
import * as vscode from 'vscode';

/** Loads one of the pages in `dist`. Listen for its messages before calling this. */
export function loadPage(webview: vscode.Webview, extensionUri: vscode.Uri, name: 'sidebar' | 'history' | 'compare'): void {
  const dist = vscode.Uri.joinPath(extensionUri, 'dist');
  const uri = (file: string) => webview.asWebviewUri(vscode.Uri.joinPath(dist, file));
  const nonce = randomBytes(16).toString('hex');
  webview.options = { enableScripts: true, localResourceRoots: [dist] };
  webview.html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; font-src ${webview.cspSource} data:; img-src data:; script-src 'nonce-${nonce}'">
  <link rel="stylesheet" href="${uri('style.css')}">
  <title>Branch Studio</title>
</head>
<body class="${name}-page" data-vscode-context='{"preventDefaultContextMenuItems": true}'>
  <script nonce="${nonce}" src="${uri(`${name}.js`)}"></script>
</body>
</html>`;
}
