const vscode = require('vscode');
const path = require('path');
const { findLogo, monogramSvg } = require('./logo');

class LogoView {
  resolveWebviewView(view) {
    this.view = view;
    view.onDidChangeVisibility(() => view.visible && this.render());
    this.render();
  }

  render() {
    if (!this.view) return;
    const folder = vscode.workspace.workspaceFolders?.[0];
    const name = vscode.workspace.name || (folder ? path.basename(folder.uri.fsPath) : 'No folder');
    const logo = folder && findLogo(folder.uri.fsPath);
    const webview = this.view.webview;
    webview.options = { localResourceRoots: logo ? [vscode.Uri.file(path.dirname(logo))] : [] };
    const img = logo
      ? `<img src="${webview.asWebviewUri(vscode.Uri.file(logo))}" alt="">`
      : monogramSvg(name);
    const safeName = name.replace(/[<>&"]/g, c => `&#${c.charCodeAt(0)};`);
    webview.html = `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${webview.cspSource}; style-src 'unsafe-inline';">
<style>
  body { margin: 0; padding: 8px 12px; display: flex; align-items: center; gap: 12px; }
  img, svg { width: 56px; height: 56px; flex: none; object-fit: contain; }
  .name { font-size: 15px; font-weight: 600; color: var(--vscode-sideBarTitle-foreground); word-break: break-word; }
</style></head><body>${img}<div class="name">${safeName}</div></body></html>`;
  }
}

function activate(context) {
  const view = new LogoView();
  const refresh = () => view.render();
  const watcher = vscode.workspace.createFileSystemWatcher(
    '**/{logo,icon,favicon,apple-touch-icon,brand,mark}*.{png,svg,jpg,jpeg,webp,ico}');
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider('projectLogo.view', view),
    vscode.workspace.onDidChangeWorkspaceFolders(refresh),
    watcher, watcher.onDidCreate(refresh), watcher.onDidDelete(refresh), watcher.onDidChange(refresh),
  );
  // VS Code adds extension views to the Explorer collapsed, so open it once per project.
  // After that VS Code remembers the state, including the user collapsing it again.
  if (!context.workspaceState.get('opened')) {
    setTimeout(async () => {
      if (!view.view) {
        await vscode.commands.executeCommand('projectLogo.view.focus');
        await vscode.commands.executeCommand('workbench.action.focusActiveEditorGroup');
      }
      context.workspaceState.update('opened', true);
    }, 1500);
  }
}

module.exports = { activate };
