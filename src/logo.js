// Finds a project's logo. Shared by the VS Code view and the Claude Code notification hook,
// so both always show the same picture for the same project.
const fs = require('fs');
const path = require('path');

// Searched in order; the first folder holding a match wins. `.vscode/` comes first so a
// dropped-in `.vscode/logo.png` overrides whatever the project ships.
const DIRS = ['.vscode', '', 'public', 'assets', 'static', 'app', 'src/app', 'src/assets',
  'public/images', 'assets/images', 'images', 'img', 'resources', 'docs', '.github', 'build'];
const NAMES = ['logo', 'icon', 'apple-touch-icon', 'favicon', 'brand', 'mark'];
const EXTS = ['.png', '.svg', '.jpg', '.jpeg', '.webp', '.ico'];
const PATTERN = new RegExp(`^(${NAMES.join('|')})([-_.@][\\w.@-]*)?(${EXTS.map(e => '\\' + e).join('|')})$`, 'i');

function rank(file) {
  const lower = file.toLowerCase();
  const name = NAMES.findIndex(n => lower.startsWith(n));
  const ext = EXTS.indexOf(path.extname(lower));
  return name * 100 + ext * 10 + Math.min(file.length, 9);
}

function findLogo(root) {
  for (const dir of DIRS) {
    let entries;
    try { entries = fs.readdirSync(path.join(root, dir)); } catch { continue; }
    const hits = entries.filter(f => PATTERN.test(f)).sort((a, b) => rank(a) - rank(b));
    if (hits.length) return path.join(root, dir, hits[0]);
  }
  return null;
}

function colorFor(name) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.codePointAt(0)) >>> 0;
  return `hsl(${h % 360}, 62%, 46%)`;
}

function initials(name) {
  const words = name.replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean);
  if (!words.length) return '?';
  const letters = words.length > 1 ? words[0][0] + words[1][0] : words[0].slice(0, 2);
  return letters.toUpperCase();
}

// Stand-in for projects with no logo: the project's initials on a colour picked from its name,
// so every window still looks different from the others.
function monogramSvg(name) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">` +
    `<rect width="256" height="256" rx="56" fill="${colorFor(name)}"/>` +
    `<text x="128" y="128" dy=".35em" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" ` +
    `font-weight="700" font-size="112" fill="#fff">${initials(name)}</text></svg>`;
}

// A name set from the sidebar lives beside the logo override, so the notification hook reads it too.
const NAME_FILE = path.join('.vscode', 'project-name');

function readName(root, fallback) {
  try { return fs.readFileSync(path.join(root, NAME_FILE), 'utf8').trim() || fallback; } catch { return fallback; }
}

// An empty name removes the file, so the folder's own name shows again.
function writeName(root, name) {
  const file = path.join(root, NAME_FILE);
  if (!name.trim()) return fs.rmSync(file, { force: true });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, name.trim() + '\n');
}

// Copies the picture to `.vscode/logo.<ext>`, which findLogo checks first. Older `.vscode/logo.*`
// files go, or a leftover logo.png would outrank a new logo.svg. The source is read before
// anything is deleted, because it may be one of those files.
function setLogo(root, source) {
  const data = fs.readFileSync(source);
  const dir = path.join(root, '.vscode');
  fs.mkdirSync(dir, { recursive: true });
  for (const f of fs.readdirSync(dir)) {
    if (EXTS.some(e => f.toLowerCase() === 'logo' + e)) fs.rmSync(path.join(dir, f));
  }
  fs.writeFileSync(path.join(dir, 'logo' + path.extname(source).toLowerCase()), data);
}

module.exports = { findLogo, monogramSvg, initials, readName, writeName, setLogo, EXTS };
