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
