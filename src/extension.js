const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');
const { findLogo, monogramSvg, readName, writeName, setLogo, titleBarColors, projectColor, nameColor,
  writeColor, badgeSvg, PALETTE, EXTS } = require('./logo');
const picker = require('./picker');
const { wrapStatusLine } = require('../hooks/statusline');

const root = () => vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;

function projectName() {
  const fallback = vscode.workspace.name || (root() ? path.basename(root()) : 'No folder');
  return root() ? readName(root(), fallback) : fallback;
}

const currentColor = () => root() ? projectColor(root(), projectName()) : nameColor(projectName());

// Colours the window's title bar by project, through this workspace's own settings, so every
// window shows its project even with the sidebar closed. A title bar colour this extension did
// not write is the user's own and stays.
async function paintTitleBar(context, hex = currentColor()) {
  if (!root()) return;
  const config = vscode.workspace.getConfiguration('workbench');
  const current = config.inspect('colorCustomizations')?.workspaceValue || {};
  const colors = titleBarColors(hex);
  const key = 'titleBar.activeBackground';
  const ours = context.workspaceState.get('titleBar');
  if (current[key] && current[key] !== ours?.[key]) return;
  if (Object.keys(colors).every(k => current[k] === colors[k])) return;
  await context.workspaceState.update('titleBar', colors);
  await config.update('colorCustomizations', { ...current, ...colors }, vscode.ConfigurationTarget.Workspace);
}

// A title bar button's icon is a fixed file named in package.json, so the extension ships SLOTS
// of them and each project takes one, rewriting that file with its own logo. A `when` clause on
// the window's slot number shows only that window's button. With more projects than slots, the
// one used longest ago gives its slot up.
const SLOTS = 12;
const slotFile = (context, n) => path.join(context.extensionPath, 'media', 'slots', `slot-${n}.svg`);

async function claimSlot(context) {
  const key = crypto.createHash('sha1').update(root()).digest('hex').slice(0, 12);
  const slots = context.globalState.get('slots', {});
  let slot = slots[key]?.slot;
  if (!slot) {
    const taken = new Set(Object.values(slots).map(v => v.slot));
    slot = Array.from({ length: SLOTS }, (_, i) => i + 1).find(n => !taken.has(n));
    if (!slot) {
      const [oldKey, old] = Object.entries(slots).sort((a, b) => a[1].used - b[1].used)[0];
      slot = old.slot;
      delete slots[oldKey];
    }
  }
  slots[key] = { slot, used: Date.now() };
  await context.globalState.update('slots', slots);
  return slot;
}

async function drawBadge(context, slot) {
  fs.writeFileSync(slotFile(context, slot), badgeSvg(root(), projectName(), currentColor()));
  await vscode.commands.executeCommand('setContext', 'projectLogo.slot', slot);
}

// New terminals in this window open with the project's logo on their tab, through a terminal
// profile set as this workspace's default. A default profile the user picked stays. The active
// terminal's logo also stays in the panel header once a second terminal opens the tab list.
async function useLogoTerminals() {
  const config = vscode.workspace.getConfiguration('terminal.integrated');
  if (config.inspect('tabs.showActiveTerminal')?.workspaceValue === undefined) {
    await config.update('tabs.showActiveTerminal', 'always', vscode.ConfigurationTarget.Workspace);
  }
  if (config.inspect('defaultProfile.osx')?.workspaceValue) return;
  await config.update('defaultProfile.osx', 'Terminal Coder', vscode.ConfigurationTarget.Workspace);
}

// A project with its own Claude Code status line (another tool may write one) hides the user's
// global project-name line, so that project's line gets wrapped by the global one.
function wrapClaudeStatusLine() {
  const readJson = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
  const ours = readJson(path.join(os.homedir(), '.claude', 'settings.json'))?.statusLine?.command;
  if (typeof ours !== 'string' || !ours.includes('statusline.js')) return;
  const localFile = path.join(root(), '.claude', 'settings.local.json');
  const local = readJson(localFile) || {};
  const shared = readJson(path.join(root(), '.claude', 'settings.json')) || {};
  const wrapped = wrapStatusLine(local.statusLine || shared.statusLine, ours);
  if (!wrapped) return;
  fs.mkdirSync(path.dirname(localFile), { recursive: true });
  fs.writeFileSync(localFile, JSON.stringify({ ...local, statusLine: wrapped }, null, 2) + '\n');
}

// The logo (or monogram) and the project name, as shown at the top of the view and the picker.
function headHtml(webview, color) {
  const name = projectName();
  const logo = root() && findLogo(root());
  webview.options = { ...webview.options, localResourceRoots: logo ? [vscode.Uri.file(path.dirname(logo))] : [] };
  const img = logo
    ? `<img src="${webview.asWebviewUri(vscode.Uri.file(logo))}" alt="">`
    : monogramSvg(name, color);
  const safeName = name.replace(/[<>&"]/g, c => `&#${c.charCodeAt(0)};`);
  return `<div class="head">${img}<div class="name">${safeName}</div></div>`;
}

const headCss = `
  .head { display: flex; align-items: center; gap: 12px; }
  .head img, .head svg { width: 56px; height: 56px; flex: none; object-fit: contain; }
  .name { font-size: 15px; font-weight: 600; color: var(--vscode-sideBarTitle-foreground); word-break: break-word; }`;

// The view shows the logo and name. The palette button swaps it, in place, for the colour picker:
// dragging previews on the title bar, and Done, Cancel or hiding the view puts the view back
// (anything but Done or Automatic restores the old colour).
class LogoView {
  constructor(context, onApplied) {
    this.context = context;
    this.onApplied = onApplied;
    this.editing = false;
  }

  resolveWebviewView(view) {
    this.view = view;
    view.webview.options = { enableScripts: true };
    view.onDidChangeVisibility(() => {
      if (!view.visible && this.editing) this.stopEditing();
      else if (view.visible) this.render();
    });
    view.onDidDispose(() => {
      if (this.editing) this.stopEditing();
      this.view = null;
    });
    view.webview.onDidReceiveMessage(msg => this.onMessage(msg));
    this.render();
  }

  async editColor() {
    this.editing = true;
    if (this.view) {
      this.view.show(false);
      this.render();
    } else {
      await vscode.commands.executeCommand('projectLogo.view.focus');
    }
  }

  async stopEditing() {
    this.editing = false;
    await paintTitleBar(this.context);
    this.render();
  }

  async onMessage(msg) {
    if (!this.editing || !root()) return;
    if (msg.type === 'preview') {
      if (/^#[0-9a-f]{6}$/.test(msg.hex)) await paintTitleBar(this.context, msg.hex);
      return;
    }
    if (msg.type === 'apply' && (msg.hex === null || /^#[0-9a-f]{6}$/.test(msg.hex))) {
      writeColor(root(), msg.hex);
      this.editing = false;
      await this.onApplied();
    }
    await this.stopEditing();
  }

  render() {
    if (!this.view) return;
    const color = currentColor();
    const webview = this.view.webview;
    const head = headHtml(webview, color);
    const nonce = crypto.randomBytes(16).toString('base64');
    const body = this.editing
      ? `${picker.html(PALETTE)}<script nonce="${nonce}">${picker.script(color)}</script>`
      : head;
    webview.html = `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${webview.cspSource}; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';">
<style>
  body { margin: 0; padding: ${this.editing ? '6px 10px' : '8px 12px'}; border-left: 4px solid ${color}; }
  ${headCss}
  ${picker.css}
</style></head><body>${body}</body></html>`;
  }
}

async function activate(context) {
  let slot = null;
  const refresh = async () => {
    view.render();
    if (slot) await drawBadge(context, slot);
  };
  const view = new LogoView(context, refresh);
  const watcher = vscode.workspace.createFileSystemWatcher(
    '**/{logo,icon,favicon,apple-touch-icon,brand,mark}*.{png,svg,jpg,jpeg,webp,ico}');
  const focusView = () => vscode.commands.executeCommand('projectLogo.view.focus');
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider('projectLogo.view', view),
    ...Array.from({ length: SLOTS }, (_, i) => vscode.commands.registerCommand(`projectLogo.slot${i + 1}`, focusView)),
    vscode.window.registerTerminalProfileProvider('projectLogo.terminal', {
      provideTerminalProfile: () => new vscode.TerminalProfile({
        shellPath: process.env.SHELL || '/bin/zsh', shellArgs: ['-l'],
        iconPath: slot ? vscode.Uri.file(slotFile(context, slot)) : undefined,
      }),
    }),
    vscode.commands.registerCommand('projectLogo.changeLogo', async () => {
      if (!root()) return;
      const [file] = await vscode.window.showOpenDialog({
        canSelectMany: false, openLabel: 'Use as logo',
        filters: { Images: EXTS.map(e => e.slice(1)) },
      }) || [];
      if (!file) return;
      setLogo(root(), file.fsPath);
      refresh();
    }),
    vscode.commands.registerCommand('projectLogo.changeColor', () => root() && view.editColor()),
    vscode.commands.registerCommand('projectLogo.rename', async () => {
      if (!root()) return;
      const name = await vscode.window.showInputBox({
        prompt: 'Name shown beside the logo and on notifications. Leave empty to use the folder name.',
        value: readName(root(), ''),
      });
      if (name === undefined) return;
      writeName(root(), name);
      await paintTitleBar(context);
      refresh();
    }),
    watcher, watcher.onDidCreate(refresh), watcher.onDidDelete(refresh), watcher.onDidChange(refresh),
  );
  if (root()) {
    slot = await claimSlot(context);
    await drawBadge(context, slot);
    await paintTitleBar(context);
    await useLogoTerminals();
    try { wrapClaudeStatusLine(); } catch {}
  }
  // VS Code adds extension views to the Explorer collapsed, so open it once per project.
  // After that VS Code remembers the state, including the user collapsing it again.
  if (!context.workspaceState.get('opened')) {
    setTimeout(async () => {
      if (!view.view) {
        await focusView();
        await vscode.commands.executeCommand('workbench.action.focusActiveEditorGroup');
      }
      context.workspaceState.update('opened', true);
    }, 1500);
  }
}

module.exports = { activate };
