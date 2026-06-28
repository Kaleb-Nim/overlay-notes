#!/usr/bin/env node
// Render the real validation-matrix CLI session as a terminal-style PNG.
const path = require('path'); const os = require('os'); const fs = require('fs');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');

const lines = [
  { t: '$ bun run build && bash .claude/skills/chrome-extension-dev/scripts/run-matrix.sh \\', c: '#d4d4d4' },
  { t: '      "$(pwd)/.output/chrome-mv3"', c: '#d4d4d4' },
  { t: '', c: '' },
  { t: 'Extension: .output/chrome-mv3', c: '#9cdcfe' },
  { t: 'Results:   /tmp/overlay-matrix-P9WouP', c: '#808080' },
  { t: '── scenario: permissive ──', c: '#dcdcaa' },
  { t: '    permissive-online -> captured', c: '#6a9955' },
  { t: '── scenario: github ──', c: '#dcdcaa' },
  { t: '    github-online -> captured', c: '#6a9955' },
  { t: '── scenario: offline ──', c: '#dcdcaa' },
  { t: '    offline -> captured', c: '#6a9955' },
  { t: '── scenario: shortcut ──', c: '#dcdcaa' },
  { t: '    shortcut-scoping -> captured', c: '#6a9955' },
  { t: '', c: '' },
  { t: '### Validation Matrix', c: '#c586c0' },
  { t: '', c: '' },
  { t: '| Row                | Result |', c: '#d4d4d4' },
  { t: '|--------------------|--------|', c: '#808080' },
  { t: '| permissive-online  | PASS   |', c: '#23d18b' },
  { t: '| github-online (A3) | PASS   |', c: '#23d18b' },
  { t: '| offline            | PASS   |', c: '#23d18b' },
  { t: '| z-index/sticky     | PASS   |', c: '#23d18b' },
  { t: '| shortcut-scoping   | PASS   |', c: '#23d18b' },
];

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const rows = lines.map((l) => `<div class="ln" style="color:${l.c || '#d4d4d4'}">${esc(l.t) || '&nbsp;'}</div>`).join('');
const html = `<!doctype html><html><head><meta charset="utf-8"><style>
  body{margin:0;background:#1e1e1e;font-family:'SF Mono','Cascadia Code',Menlo,Consolas,monospace}
  .win{width:760px;margin:0;border-radius:10px;overflow:hidden;box-shadow:0 10px 40px rgba(0,0,0,.5)}
  .bar{height:36px;background:#323233;display:flex;align-items:center;padding:0 14px;gap:8px}
  .dot{width:12px;height:12px;border-radius:50%}
  .title{color:#cccccc;font-size:12px;margin-left:10px}
  .body{padding:16px 18px;background:#1e1e1e}
  .ln{font-size:13px;line-height:1.55;white-space:pre}
</style></head><body>
  <div class="win">
    <div class="bar">
      <div class="dot" style="background:#ff5f56"></div>
      <div class="dot" style="background:#ffbd2e"></div>
      <div class="dot" style="background:#27c93f"></div>
      <div class="title">chrome-extension-dev — validation matrix</div>
    </div>
    <div class="body">${rows}</div>
  </div>
</body></html>`;

const tmp = path.join(os.tmpdir(), 'term-shot.html');
fs.writeFileSync(tmp, html);
(async () => {
  const b = await chromium.launch({ headless: true });
  const p = await b.newPage({ viewport: { width: 760, height: 520 }, deviceScaleFactor: 2 });
  await p.goto('file://' + tmp);
  await p.waitForTimeout(150);
  const el = await p.$('.win');
  await el.screenshot({ path: process.argv[2] });
  await b.close();
  console.log('term shot saved', process.argv[2]);
})();
