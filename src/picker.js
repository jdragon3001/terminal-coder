// The colour picker shown inside the Terminal Coder view: a saturation/brightness square, a hue
// strip, a hex box and the preset swatches. It posts `preview` while you drag (the extension
// paints the title bar live), then `apply` or `cancel`.

const css = `
  .picker { display: grid; gap: 6px; }
  .sv { position: relative; height: 64px; border-radius: 4px; cursor: crosshair; touch-action: none;
    background-image: linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, transparent); }
  .hue { position: relative; height: 10px; border-radius: 5px; cursor: pointer; touch-action: none;
    background: linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00); }
  .knob { position: absolute; width: 12px; height: 12px; margin: -6px 0 0 -6px; border-radius: 50%;
    border: 2px solid #fff; box-shadow: 0 0 0 1px rgba(0,0,0,.5); pointer-events: none; box-sizing: border-box; }
  .hue .knob { top: 50%; }
  .swatches { display: flex; flex-wrap: wrap; gap: 4px; }
  .swatches button { width: 14px; height: 14px; border-radius: 50%; border: none; padding: 0; cursor: pointer;
    box-shadow: inset 0 0 0 1px rgba(0,0,0,.25); }
  .swatches button:focus-visible { outline: 2px solid var(--vscode-focusBorder); outline-offset: 1px; }
  .row { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; }
  .chip { width: 20px; height: 20px; border-radius: 4px; flex: none; box-shadow: inset 0 0 0 1px rgba(128,128,128,.4); }
  input.hex { width: 64px; flex: 1 1 64px; min-width: 0; font: 11px var(--vscode-editor-font-family); padding: 2px 4px;
    color: var(--vscode-input-foreground); background: var(--vscode-input-background);
    border: 1px solid var(--vscode-input-border, transparent); border-radius: 3px; }
  input.hex.bad { border-color: var(--vscode-inputValidation-errorBorder, #c33); }
  button.act { font: 11px inherit; padding: 2px 6px; border-radius: 3px; border: none; cursor: pointer;
    color: var(--vscode-button-secondaryForeground); background: var(--vscode-button-secondaryBackground); }
  button.act.primary { color: var(--vscode-button-foreground); background: var(--vscode-button-background); }
`;

function html(palette) {
  const swatches = palette.map(p =>
    `<button title="${p.name}" data-hex="${p.hex}" style="background:${p.hex}"></button>`).join('');
  return `<div class="picker">
  <div class="sv" id="sv"><div class="knob" id="svKnob"></div></div>
  <div class="hue" id="hue"><div class="knob" id="hueKnob"></div></div>
  <div class="swatches" id="swatches">${swatches}</div>
  <div class="row">
    <div class="chip" id="chip"></div><input class="hex" id="hex" spellcheck="false" maxlength="7" aria-label="Hex colour">
    <button class="act" id="auto" title="Go back to the colour picked from the project name">Auto</button>
    <button class="act" id="cancel">Cancel</button>
    <button class="act primary" id="apply">Done</button>
  </div>
</div>`;
}

// Runs in the webview. `start` is the colour the picker opens on.
function script(start) {
  return `(() => {
  const vscode = acquireVsCodeApi();
  const $ = id => document.getElementById(id);
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  function hsvHex(h, s, v) {
    const f = n => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
    return '#' + [f(5), f(3), f(1)].map(x => Math.round(x * 255).toString(16).padStart(2, '0')).join('');
  }
  function hexHsv(hex) {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
    const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
    let h = 0;
    if (d) h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [h * 60, max ? d / max : 0, max];
  }
  let [h, s, v] = hexHsv(${JSON.stringify(start)});
  let last = 0, timer;
  function preview(hex) {
    clearTimeout(timer);
    const wait = 120 - (Date.now() - last);
    timer = setTimeout(() => { last = Date.now(); vscode.postMessage({ type: 'preview', hex }); }, Math.max(0, wait));
  }
  function draw(fromHexBox) {
    const hex = hsvHex(h, s, v);
    $('sv').style.backgroundColor = hsvHex(h, 1, 1);
    $('svKnob').style.left = s * 100 + '%';
    $('svKnob').style.top = (1 - v) * 100 + '%';
    $('svKnob').style.background = hex;
    $('hueKnob').style.left = h / 360 * 100 + '%';
    $('hueKnob').style.background = hsvHex(h, 1, 1);
    $('chip').style.background = hex;
    if (!fromHexBox) { $('hex').value = hex; $('hex').classList.remove('bad'); }
    return hex;
  }
  function drag(el, onMove) {
    el.addEventListener('pointerdown', e => {
      el.setPointerCapture(e.pointerId);
      const move = ev => { const r = el.getBoundingClientRect(); onMove(clamp((ev.clientX - r.left) / r.width, 0, 1), clamp((ev.clientY - r.top) / r.height, 0, 1)); preview(draw()); };
      move(e);
      el.onpointermove = move;
      el.onpointerup = () => { el.onpointermove = el.onpointerup = null; };
    });
  }
  drag($('sv'), (x, y) => { s = x; v = 1 - y; });
  drag($('hue'), x => { h = Math.min(x * 360, 359.9); });
  $('hex').addEventListener('input', e => {
    const t = e.target.value.trim(), hex = (t.startsWith('#') ? t : '#' + t).toLowerCase();
    const ok = /^#[0-9a-f]{6}$/.test(hex);
    e.target.classList.toggle('bad', !ok);
    if (ok) { [h, s, v] = hexHsv(hex); preview(draw(true)); }
  });
  $('hex').addEventListener('keydown', e => { if (e.key === 'Enter') $('apply').click(); });
  $('swatches').addEventListener('click', e => {
    const hex = e.target.dataset?.hex;
    if (hex) { [h, s, v] = hexHsv(hex); preview(draw()); }
  });
  const send = msg => { clearTimeout(timer); vscode.postMessage(msg); };
  $('apply').onclick = () => send({ type: 'apply', hex: hsvHex(h, s, v) });
  $('auto').onclick = () => send({ type: 'apply', hex: null });
  $('cancel').onclick = () => send({ type: 'cancel' });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') $('cancel').click(); });
  draw();
})();`;
}

module.exports = { css, html, script };
