const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { findLogo, monogramSvg, initials, readName, writeName, setLogo } = require('../src/logo');

function project(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'logo-'));
  for (const f of files) {
    fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
    fs.writeFileSync(path.join(root, f), '');
  }
  return root;
}

test('finds a Next.js style logo in public/', () => {
  const root = project(['public/favicon.ico', 'public/logo.svg', 'public/next.svg']);
  assert.strictEqual(findLogo(root), path.join(root, 'public/logo.svg'));
});

test('a .vscode/logo override beats the project files', () => {
  const root = project(['logo.png', '.vscode/logo.jpg']);
  assert.strictEqual(findLogo(root), path.join(root, '.vscode/logo.jpg'));
});

test('ignores look-alike names such as iconography.png', () => {
  const root = project(['iconography.png', 'markdown.svg']);
  assert.strictEqual(findLogo(root), null);
});

test('prefers logo over favicon in the same folder', () => {
  const root = project(['assets/favicon.png', 'assets/logo-dark.png']);
  assert.strictEqual(findLogo(root), path.join(root, 'assets/logo-dark.png'));
});

test('projects without a logo get initials on a stable colour', () => {
  assert.strictEqual(initials('terminal coder'), 'TC');
  assert.strictEqual(initials('alpha'), 'AL');
  assert.strictEqual(monogramSvg('alpha'), monogramSvg('alpha'));
  assert.notStrictEqual(monogramSvg('alpha'), monogramSvg('bravo'));
  assert.strictEqual(initials('<script>'), 'SC');
});

test('a logo chosen in the sidebar replaces the old override and beats project files', () => {
  const root = project(['public/logo.png', '.vscode/logo.png', 'pick/new.SVG']);
  setLogo(root, path.join(root, 'pick/new.SVG'));
  assert.strictEqual(findLogo(root), path.join(root, '.vscode/logo.svg'));
  assert.ok(!fs.existsSync(path.join(root, '.vscode/logo.png')));
});

test('re-choosing the current override keeps the picture', () => {
  const root = project([]);
  fs.mkdirSync(path.join(root, '.vscode'));
  fs.writeFileSync(path.join(root, '.vscode/logo.png'), 'img');
  setLogo(root, path.join(root, '.vscode/logo.png'));
  assert.strictEqual(fs.readFileSync(path.join(root, '.vscode/logo.png'), 'utf8'), 'img');
});

test('a name set in the sidebar wins, and an empty one restores the folder name', () => {
  const root = project([]);
  assert.strictEqual(readName(root, 'folder'), 'folder');
  writeName(root, '  Terminal Coder ');
  assert.strictEqual(readName(root, 'folder'), 'Terminal Coder');
  writeName(root, '');
  assert.strictEqual(readName(root, 'folder'), 'folder');
});

test('each project gets its own title bar colour, as hex VS Code accepts', () => {
  const { titleBarColors, hslHex, nameColor } = require('../src/logo');
  assert.strictEqual(hslHex(0, 100, 50), '#ff0000');
  assert.strictEqual(hslHex(120, 100, 25), '#008000');
  assert.notStrictEqual(nameColor('alpha'), nameColor('bravo'));
  const a = titleBarColors(nameColor('alpha'));
  assert.strictEqual(a['titleBar.activeBackground'], nameColor('alpha'));
  for (const v of Object.values(a)) assert.match(v, /^#[0-9a-f]{6}([0-9a-f]{2})?$/);
  assert.strictEqual(titleBarColors('#f5e663')['titleBar.activeForeground'], '#1b1b1b');
});

test('a colour chosen in the sidebar wins, and clearing it goes back to the name colour', () => {
  const { projectColor, writeColor, readColor, nameColor } = require('../src/logo');
  const root = project([]);
  assert.strictEqual(projectColor(root, 'x'), nameColor('x'));
  writeColor(root, '#2F62C9');
  assert.strictEqual(projectColor(root, 'x'), '#2f62c9');
  fs.writeFileSync(path.join(root, '.vscode/project-color'), 'not a colour');
  assert.strictEqual(projectColor(root, 'x'), nameColor('x'));
  writeColor(root, null);
  assert.strictEqual(readColor(root), null);
});

test('the title bar badge embeds the logo, or the monogram when there is none', () => {
  const { badgeSvg } = require('../src/logo');
  const root = project([]);
  assert.match(badgeSvg(root, 'Alpha', '#2f62c9'), /data:image\/svg\+xml;base64,/);
  fs.writeFileSync(path.join(root, 'logo.png'), 'png-bytes');
  assert.ok(badgeSvg(root, 'Alpha', '#2f62c9').includes(`data:image/png;base64,${Buffer.from('png-bytes').toString('base64')}`));
});
