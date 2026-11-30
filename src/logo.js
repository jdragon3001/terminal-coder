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

function hueFor(name) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.codePointAt(0)) >>> 0;
  return h % 360;
}

// VS Code colour settings take hex, not hsl().
function hslHex(h, s, l) {
  s /= 100; l /= 100;
  const f = n => {
    const k = (n + h / 30) % 12;
    const v = l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(v * 255).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

const PALETTE = [
  ['Red', '#c62f3b'], ['Orange', '#d9661f'], ['Amber', '#c99a12'], ['Lime', '#6f9e1d'],
  ['Green', '#2e9d4f'], ['Teal', '#178f8a'], ['Cyan', '#1f8fbf'], ['Blue', '#2f62c9'],
  ['Indigo', '#4d47c4'], ['Purple', '#8040c0'], ['Magenta', '#b5359b'], ['Pink', '#d1456f'],
  ['Brown', '#8a5a3a'], ['Slate', '#4f5f73'], ['Graphite', '#2b2f36'],
].map(([name, hex]) => ({ name, hex }));

const COLOR_FILE = path.join('.vscode', 'project-color');
const isHex = v => /^#[0-9a-f]{6}$/i.test(v);

const nameColor = name => hslHex(hueFor(name), 62, 46);

// The colour chosen in the sidebar, else one picked from the name.
function projectColor(root, name) {
  try {
    const chosen = fs.readFileSync(path.join(root, COLOR_FILE), 'utf8').trim();
    if (isHex(chosen)) return chosen.toLowerCase();
  } catch {}
  return nameColor(name);
}

function readColor(root) {
  try { const v = fs.readFileSync(path.join(root, COLOR_FILE), 'utf8').trim(); return isHex(v) ? v : null; } catch { return null; }
}

// null goes back to the colour picked from the name.
function writeColor(root, hex) {
  const file = path.join(root, COLOR_FILE);
  if (!hex) return fs.rmSync(file, { force: true });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, hex.toLowerCase() + '\n');
}

// Black text on light colours, white on the rest.
function textOn(hex) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  return (r * 299 + g * 587 + b * 114) / 1000 > 160 ? '#1b1b1b' : '#ffffff';
}

// The title bar wears the project colour; unfocused windows get a darker, duller shade of it
// so they still read as the same project.
function titleBarColors(hex) {
  const fg = textOn(hex);
  return {
    'titleBar.activeBackground': hex,
    'titleBar.activeForeground': fg,
    'titleBar.inactiveBackground': hex,
    'titleBar.inactiveForeground': fg,
  };
}

function initials(name) {
  const words = name.replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean);
  if (!words.length) return '?';
  const letters = words.length > 1 ? words[0][0] + words[1][0] : words[0].slice(0, 2);
  return letters.toUpperCase();
}

// Stand-in for projects with no logo: the project's initials on a colour picked from its name,
// so every window still looks different from the others.
function monogramSvg(name, color = nameColor(name)) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">` +
    `<rect width="256" height="256" rx="56" fill="${color}"/>` +
    `<text x="128" y="128" dy=".35em" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" ` +
    `font-weight="700" font-size="112" fill="${textOn(color)}">${initials(name)}</text></svg>`;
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

const MIME = { '.png': 'image/png', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.ico': 'image/x-icon' };

// The logo (or monogram) wrapped in one self-contained SVG, so a fixed file name such as
// `slot-3.svg` can hold any project's picture whatever format it came in.
function badgeSvg(root, name, color) {
  const logo = findLogo(root);
  const href = logo
    ? `data:${MIME[path.extname(logo).toLowerCase()]};base64,${fs.readFileSync(logo).toString('base64')}`
    : `data:image/svg+xml;base64,${Buffer.from(monogramSvg(name, color)).toString('base64')}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="32" height="32" viewBox="0 0 32 32">` +
    `<image width="32" height="32" preserveAspectRatio="xMidYMid meet" href="${href}" xlink:href="${href}"/></svg>`;
}

module.exports = { findLogo, monogramSvg, initials, readName, writeName, setLogo, titleBarColors, hslHex,
  projectColor, nameColor, readColor, writeColor, badgeSvg, PALETTE, EXTS };
