#!/usr/bin/env node
// Claude Code status line: the project's name beside a block of its colour, under the prompt.
// Given another status line command as its argument, it runs that too and shows its output on
// the lines below, so a project's own bar (like another tool's) keeps working.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { readName, projectColor } = require('../src/logo');

function line(input, env = process.env) {
  const root = input.workspace?.project_dir || env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
  const name = readName(root, path.basename(root));
  const [r, g, b] = projectColor(root, name).match(/[0-9a-f]{2}/gi).map(h => parseInt(h, 16));
  return `\x1b[38;2;${r};${g};${b}m██\x1b[0m \x1b[1m${name.replace(/[\x00-\x1f\x7f]/g, '')}\x1b[0m`;
}

const shellQuote = s => `'${s.replace(/'/g, `'\\''`)}'`;

// A project's own status line in .claude/settings.local.json beats the user's global one, so this
// one never runs there. Wrapping it puts this line on top and the project's bar under it. Returns
// the new statusLine, or null when there is nothing to wrap or it is already wrapped.
function wrapStatusLine(projectStatus, ourCommand) {
  const theirs = projectStatus?.command;
  if (typeof theirs !== 'string' || !theirs || theirs.includes('statusline.js')) return null;
  return { ...projectStatus, command: `${ourCommand} ${shellQuote(theirs)}` };
}

if (require.main === module) {
  let raw = '';
  let input = {};
  try { raw = fs.readFileSync(0, 'utf8'); input = JSON.parse(raw || '{}'); } catch {}
  let out = '';
  try { out = line(input); } catch {}
  const inner = process.argv[2];
  if (inner) {
    const res = spawnSync('/bin/sh', ['-c', inner], { input: raw, encoding: 'utf8', timeout: 5000 });
    const below = (res.stdout || '').replace(/\n+$/, '');
    if (below) out += `\n${below}`;
  }
  process.stdout.write(out);
}

module.exports = { line, wrapStatusLine };
