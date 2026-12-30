import esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const result = await esbuild.build({
  entryPoints: [path.join(__dirname, 'src', 'app.js')],
  bundle: true,
  minify: true,
  format: 'iife',
  write: false,
  target: ['es2020']
});

const jsBundle = result.outputFiles[0].text;

const html = `<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>TOEIC 650 Interactive CBT Exam</title>
<style>
  /* Trắng đen: chỉ dùng thang xám. Đúng/sai phân biệt bằng nét viền và chữ, không bằng màu. */
  :root {
    --c-bg: #ffffff;
    --c-surface2: #f2f2f2;
    --c-text: #111111;
    --c-muted: #595959;
    --c-border: #d4d4d4;
    --c-accent: #111111;
    --c-accent-fg: #ffffff;
  }
  [data-theme="dark"], .dark {
    --c-bg: #111111;
    --c-surface2: #242424;
    --c-text: #f2f2f2;
    --c-muted: #b0b0b0;
    --c-border: #444444;
    --c-accent: #f2f2f2;
    --c-accent-fg: #111111;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 0;
    background: var(--c-bg);
    color: var(--c-text);
    font-family: var(--font-sans, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif);
    font-size: 14px;
    line-height: 1.5;
  }
  button:focus-visible, input:focus-visible, select:focus-visible {
    outline: 2px solid var(--c-accent);
    outline-offset: 2px;
  }
  .cbt-shell {
    padding: 12px 14px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .tab-body {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .muted { color: var(--c-muted); font-size: 12px; }

  .top-bar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    border-bottom: 1px solid var(--c-border);
  }
  .top-bar .btn { margin-bottom: 4px; }
  .tab-btn {
    background: transparent;
    color: var(--c-muted);
    border: none;
    border-bottom: 2px solid transparent;
    margin-bottom: -1px;
    padding: 6px 2px;
    margin-right: 12px;
    font: inherit;
    font-size: 13px;
    cursor: pointer;
  }
  .tab-btn:hover { color: var(--c-text); }
  .tab-active { color: var(--c-text); border-bottom-color: var(--c-accent); font-weight: 600; }
  .timer-pill { font-variant-numeric: tabular-nums; }

  .inst-bar { font-size: 13px; color: var(--c-muted); }

  .audio-bar, .pal-bar, .footer-bar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
  }
  .transcript-box {
    font-size: 13px;
    padding: 8px 12px;
    border: 1px solid var(--c-border);
    border-radius: 4px;
    max-height: 140px;
    overflow-y: auto;
  }

  .pal-btn {
    min-width: 32px;
    height: 28px;
    padding: 0 8px;
    border-radius: 4px;
    border: 1px solid var(--c-border);
    background: var(--c-bg);
    color: var(--c-text);
    font: inherit;
    font-size: 13px;
    cursor: pointer;
  }
  .pal-answered, .pal-ok, .pal-ok-warn { background: var(--c-accent); color: var(--c-accent-fg); border-color: var(--c-accent); }
  .pal-err { border: 1px dashed var(--c-text); }
  .pal-active { outline: 2px solid var(--c-accent); outline-offset: 2px; }

  .split-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 16px;
  }
  @media (max-width: 640px) {
    .split-grid { grid-template-columns: 1fr; }
  }
  .passage-pane {
    border: 1px solid var(--c-border);
    border-radius: 4px;
    padding: 12px;
    max-height: 320px;
    overflow-y: auto;
  }
  .passage-label { font-size: 12px; color: var(--c-muted); margin-bottom: 6px; }
  .passage-body { line-height: 1.6; }

  .q-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    margin-bottom: 6px;
  }
  .q-card + .q-card { border-top: 1px solid var(--c-border); padding-top: 12px; }
  .q-badge { font-weight: 600; }
  .scene-frame { margin-bottom: 10px; display: flex; justify-content: center; }
  .photo-frame {
    margin-bottom: 10px;
    display: flex;
    justify-content: center;
    background: #ffffff;
    color: #111111;
    border: 1px solid var(--c-border);
    border-radius: 4px;
    padding: 8px;
  }
  .photo-frame img {
    max-width: 100%;
    max-height: 300px;
    object-fit: contain;
    filter: grayscale(100%) contrast(1.05);
  }
  .scene-frame > svg { filter: grayscale(100%); background: #ffffff; color: #111111; }
  .q-prompt { font-size: 15px; font-weight: 600; margin-bottom: 10px; }

  .opts-list { display: flex; flex-direction: column; gap: 6px; }
  .opt-row {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 10px;
    border-radius: 4px;
    border: 1px solid var(--c-border);
    background: var(--c-bg);
    cursor: pointer;
  }
  .opt-row:hover { border-color: var(--c-accent); }
  .opt-picked { border-color: var(--c-accent); font-weight: 600; }
  .opt-struck .opt-text { text-decoration: line-through; color: var(--c-muted); }
  .opts-done .opt-row { cursor: default; }
  .opts-done .opt-row:hover { border-color: var(--c-border); }
  .opts-done .opt-correct, .opts-done .opt-correct:hover {
    border-color: var(--c-accent);
    box-shadow: inset 0 0 0 1px var(--c-accent);
    font-weight: 600;
  }
  .opts-done .opt-wrong, .opts-done .opt-wrong:hover { border: 1px dashed var(--c-text); }
  .opt-wrong .opt-text { text-decoration: line-through; }
  .opt-radio {
    width: 24px;
    height: 24px;
    border-radius: 50%;
    border: 1px solid var(--c-border);
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 12px;
    font-weight: 600;
    flex-shrink: 0;
  }
  .opt-picked .opt-radio, .opt-correct .opt-radio {
    background: var(--c-accent);
    color: var(--c-accent-fg);
    border-color: var(--c-accent);
  }
  .opt-text { flex: 1; }
  .opt-note { font-size: 12px; font-weight: 600; white-space: nowrap; }
  .strike-btn {
    background: transparent;
    border: none;
    color: var(--c-muted);
    cursor: pointer;
    font-size: 14px;
    line-height: 1;
    padding: 4px 6px;
  }
  .strike-btn:hover { color: var(--c-text); }

  .explain-box {
    margin-top: 14px;
    padding-top: 12px;
    border-top: 1px solid var(--c-border);
    display: flex;
    flex-direction: column;
    gap: 10px;
    font-size: 13.5px;
  }
  .explain-box ul { margin: 2px 0 0 18px; padding: 0; }
  .explain-label { font-weight: 600; }

  .quick-save-dock {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
    padding-top: 12px;
    border-top: 1px solid var(--c-border);
  }
  .cbt-input, .cbt-select {
    background: var(--c-bg);
    color: var(--c-text);
    border: 1px solid var(--c-border);
    border-radius: 4px;
    padding: 5px 8px;
    font: inherit;
    font-size: 12.5px;
  }
  .cbt-input::placeholder { color: var(--c-muted); opacity: 1; }
  .cbt-input { flex: 1; min-width: 150px; }

  .report-block { font-size: 13px; line-height: 1.5; margin-bottom: 10px; }
  .report-parts { display: flex; flex-direction: column; gap: 5px; margin: 0 0 12px; }
  .sel-bar, .result-banner, .toast {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
    padding: 8px 12px;
    border: 1px solid var(--c-accent);
    border-radius: 4px;
    font-size: 13px;
  }
  .result-title { font-weight: 600; font-size: 15px; }

  .btn {
    border-radius: 4px;
    border: 1px solid var(--c-border);
    padding: 6px 12px;
    font: inherit;
    font-size: 13px;
    cursor: pointer;
    background: var(--c-bg);
    color: var(--c-text);
  }
  .btn:hover:not(:disabled) { border-color: var(--c-accent); }
  .btn:disabled { opacity: 0.4; cursor: not-allowed; }
  .btn-primary, .btn-submit, .btn-warn-active {
    background: var(--c-accent);
    color: var(--c-accent-fg);
    border-color: var(--c-accent);
  }
  .btn-submit { padding: 7px 16px; font-weight: 600; }
  .btn-sm { padding: 5px 10px; font-size: 12.5px; }
  .btn-xs { padding: 3px 8px; font-size: 12px; }

  .dash-card, .srs-card, .empty-box {
    border: 1px solid var(--c-border);
    border-radius: 4px;
    padding: 12px;
  }
  .empty-box { text-align: center; padding: 24px 12px; }
  .prog-track { height: 6px; background: var(--c-surface2); border: 1px solid var(--c-border); }
  .prog-fill { height: 100%; background: var(--c-accent); }
  .tag-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
    padding: 5px 0;
    border-bottom: 1px solid var(--c-border);
    font-size: 13px;
  }
  .tag-row:last-child { border-bottom: none; }
</style>
</head>
<body>
  <div id="app"></div>
  <script>${jsBundle}</script>
</body>
</html>`;

const distDir = path.join(__dirname, 'dist');
fs.mkdirSync(distDir, { recursive: true });
const outPath = path.join(distDir, 'exam.html');
fs.writeFileSync(outPath, html, 'utf8');
console.log('Built interactive CBT exam bundle:', outPath, 'Size:', Math.round(html.length / 1024), 'KB');
