#!/usr/bin/env node
// Claude Code Stop / Notification hook: a macOS notification carrying the project's logo.
// Never fails the hook: any error ends quietly with exit 0.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn, spawnSync } = require('child_process');
const { findLogo, monogramSvg } = require('../src/logo');

const NOTIFIER = ['/opt/homebrew/bin/terminal-notifier', '/usr/local/bin/terminal-notifier'].find(fs.existsSync);
const CACHE = path.join(os.homedir(), 'Library', 'Caches', 'project-logo');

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
  const svg = logo ? fs.readFileSync(logo, 'utf8') : monogramSvg(name);
  const key = crypto.createHash('sha1').update(svg).digest('hex').slice(0, 16);
  const png = path.join(CACHE, `${key}.png`);
  if (fs.existsSync(png)) return png;
  fs.mkdirSync(CACHE, { recursive: true });
  const svgFile = path.join(CACHE, `${key}.svg`);
  fs.writeFileSync(svgFile, svg);
  spawnSync('rsvg-convert', ['-w', '256', '-h', '256', '--keep-aspect-ratio', '-o', png, svgFile],
    { env: { ...process.env, PATH: `/opt/homebrew/bin:/usr/local/bin:${process.env.PATH}` }, timeout: 5000 });
  return fs.existsSync(png) ? png : null;
}

function clean(text, max) {
  const flat = text.replace(/[`*_#>]/g, '').replace(/\s+/g, ' ').trim().replace(/^[-\[]+/, '');
  return flat.length > max ? flat.slice(0, max - 1) + '…' : flat;
}

function main() {
  if (!NOTIFIER) return;
  const input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
  if (input.stop_hook_active) return;
  const root = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
  const name = path.basename(root);
  const isStop = input.hook_event_name !== 'Notification';
  const message = clean(isStop ? lastAssistantText(input) : input.message || '', 180) || (isStop ? 'Done' : 'Waiting for you');

  const args = ['-title', name, '-subtitle', isStop ? 'Claude finished' : 'Claude needs you',
    '-message', message, '-group', `claude:${root}`];
  const image = imageFor(root, name);
  if (image) args.push('-contentImage', image);
  // Clicking brings back the editor window this session runs in (VS Code, Cursor, ...).
  const app = process.env.__CFBundleIdentifier;
  if (app && /^[\w.-]+$/.test(app)) {
    args.push('-execute', `open -b ${app} '${root.replace(/'/g, `'\\''`)}'`);
  }
  spawn(NOTIFIER, args, { detached: true, stdio: 'ignore' }).unref();
}

try { main(); } catch {}
