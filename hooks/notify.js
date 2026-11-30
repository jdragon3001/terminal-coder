#!/usr/bin/env node
// Claude Code Stop / Notification hook: a macOS notification carrying the project's logo.
// Never fails the hook: any error ends quietly with exit 0.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn, spawnSync } = require('child_process');
const { findLogo, monogramSvg, readName, projectColor } = require('../src/logo');

const BASE_APP = ['/opt/homebrew/opt/terminal-notifier/terminal-notifier.app',
  '/usr/local/opt/terminal-notifier/terminal-notifier.app'].find(fs.existsSync);
const CACHE = path.join(os.homedir(), 'Library', 'Caches', 'project-logo');
const APPS = path.join(os.homedir(), 'Library', 'Application Support', 'project-logo');
const run = (cmd, args) => spawnSync(cmd, args, { stdio: 'ignore', timeout: 15000 });

function lastAssistantText(input) {
  if (input.last_assistant_message) return input.last_assistant_message;
  try {
    const lines = fs.readFileSync(input.transcript_path, 'utf8').trimEnd().split('\n');
    for (let i = lines.length - 1; i >= 0; i--) {
      const entry = JSON.parse(lines[i]);
      if (entry.type !== 'assistant') continue;
      const text = (entry.message?.content || []).filter(c => c.type === 'text').map(c => c.text).join(' ');
      if (text.trim()) return text;
    }
  } catch {}
  return '';
}

// Notifications need a raster picture, so SVG logos and the monogram become a cached PNG.
function imageFor(root, name) {
  const logo = findLogo(root);
  if (logo && !logo.toLowerCase().endsWith('.svg')) return logo;
  const svg = logo ? fs.readFileSync(logo, 'utf8') : monogramSvg(name, projectColor(root, name));
  const key = crypto.createHash('sha1').update(svg).digest('hex').slice(0, 16);
  const png = path.join(CACHE, `${key}-512.png`);
  if (fs.existsSync(png)) return png;
  fs.mkdirSync(CACHE, { recursive: true });
  const svgFile = path.join(CACHE, `${key}.svg`);
  fs.writeFileSync(svgFile, svg);
  spawnSync('rsvg-convert', ['-w', '512', '-h', '512', '--keep-aspect-ratio', '-o', png, svgFile],
    { env: { ...process.env, PATH: `/opt/homebrew/bin:/usr/local/bin:${process.env.PATH}` }, timeout: 5000 });
  return fs.existsSync(png) ? png : null;
}

// macOS 26 shrinks any app icon that is not its rounded-square shape onto a grey tile in
// notifications. A full-bleed opaque square is the one input it trims into that shape itself,
// so the logo goes on a solid square of the notification banner's own grey (#F0F0F0). Changing ICON_STYLE rebuilds every project's app.
const ICON_STYLE = 'f0-square-2';
function squircleIcon(image, icon) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'project-logo-'));
  try {
    const png = path.join(tmp, 'logo.png');
    run('sips', ['-s', 'format', 'png', image, '--out', png]);
    const data = fs.readFileSync(png).toString('base64');
    const svg = path.join(tmp, 'icon.svg');
    fs.writeFileSync(svg, `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1024" height="1024">` +
      `<rect width="1024" height="1024" fill="#F0F0F0"/>` +
      `<image x="62" y="62" width="900" height="900" preserveAspectRatio="xMidYMid meet" xlink:href="data:image/png;base64,${data}"/></svg>`);
    const out = path.join(tmp, 'icon.png');
    spawnSync('rsvg-convert', ['-w', '1024', '-h', '1024', '-o', out, svg],
      { env: { ...process.env, PATH: `/opt/homebrew/bin:/usr/local/bin:${process.env.PATH}` }, timeout: 15000 });
    run('sips', ['-s', 'format', 'icns', '-z', '512', '512', out, '--out', icon]);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

// macOS draws a notification's left icon from the app that sends it, so each project gets its
// own copy of terminal-notifier whose app icon is the project's logo. macOS stores that icon
// once per bundle id and never refreshes it, so the id carries a hash of the icon: a new logo
// means a new id, and macOS asks once to allow it.
function notifierFor(root, name, image) {
  const key = crypto.createHash('sha1').update(root).digest('hex').slice(0, 12);
  const look = crypto.createHash('sha1').update(image ? fs.readFileSync(image) : '').update(name + ICON_STYLE)
    .digest('hex').slice(0, 8);
  const app = path.join(APPS, `${key}-${look}.app`);
  const bin = path.join(app, 'Contents', 'MacOS', 'terminal-notifier');
  if (fs.existsSync(bin)) return bin;
  fs.mkdirSync(APPS, { recursive: true });
  for (const old of fs.readdirSync(APPS)) {
    if (old.startsWith(key)) fs.rmSync(path.join(APPS, old), { recursive: true, force: true });
  }
  run('cp', ['-R', BASE_APP, app]);
  fs.rmSync(path.join(app, 'Contents', 'Resources', 'Terminal.icns'), { force: true });
  if (image) squircleIcon(image, path.join(app, 'Contents', 'Resources', 'AppIcon.icns'));
  run('/usr/libexec/PlistBuddy', ['-c', `Set :CFBundleIdentifier com.projectlogo.project-logo.${key}.${look}`,
    '-c', 'Set :CFBundleIconFile AppIcon', '-c', `Set :CFBundleName ${name}`, path.join(app, 'Contents', 'Info.plist')]);
  run('codesign', ['--force', '--deep', '--sign', '-', app]);
  run('/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister', ['-f', app]);
  return bin;
}

function clean(text, max) {
  const flat = text.replace(/[`*_#>]/g, '').replace(/\s+/g, ' ').trim().replace(/^[-\[]+/, '');
  return flat.length > max ? flat.slice(0, max - 1) + '…' : flat;
}

function main() {
  // Headless runs (`claude -p`, the Agent SDK) have nobody watching, so they stay silent.
  if ((process.env.CLAUDE_CODE_ENTRYPOINT || '').startsWith('sdk-')) return;
  if (!BASE_APP) return;
  const input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
  if (input.stop_hook_active) return;
  const root = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
  const name = readName(root, path.basename(root));
  const isStop = input.hook_event_name !== 'Notification';
  const message = clean(isStop ? lastAssistantText(input) : input.message || '', 180) || (isStop ? 'Done' : 'Waiting for you');

  const args = ['-title', name, '-subtitle', isStop ? 'Claude finished' : 'Claude needs you',
    '-message', message, '-group', `claude:${root}`];
  const notifier = notifierFor(root, name, imageFor(root, name));
  // Clicking brings back the editor window this session runs in (VS Code, Cursor, ...).
  const app = process.env.__CFBundleIdentifier;
  if (app && /^[\w.-]+$/.test(app)) {
    args.push('-execute', `open -b ${app} '${root.replace(/'/g, `'\\''`)}'`);
  }
  spawn(notifier, args, { detached: true, stdio: 'ignore' }).unref();
}

try { main(); } catch {}
