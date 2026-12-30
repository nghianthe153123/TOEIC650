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
  :root {
    --c-bg: var(--color-background-primary, #ffffff);
    --c-surface: var(--color-background-secondary, #f8fafc);
    --c-surface2: var(--color-background-tertiary, #f1f5f9);
    --c-text: var(--color-text-primary, #0f172a);
    --c-muted: var(--color-text-secondary, #475569);
    --c-border: var(--color-border-primary, rgba(148, 163, 184, 0.35));
    --c-accent: #2563eb;
    --c-accent-fg: #ffffff;
  }
  [data-theme="dark"], .dark {
    --c-bg: var(--color-background-primary, #0f172a);
    --c-surface: var(--color-background-secondary, #1e293b);
    --c-surface2: var(--color-background-tertiary, #334155);
    --c-text: var(--color-text-primary, #f8fafc);
    --c-muted: var(--color-text-secondary, #cbd5e1);
    --c-border: var(--color-border-primary, rgba(148, 163, 184, 0.25));
    --c-accent: #3b82f6;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 0;
    background: var(--c-bg);
    color: var(--c-text);
    font-family: var(--font-sans, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif);
    font-size: 13px;
    line-height: 1.45;
  }
  .cbt-shell {
    padding: 10px 12px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .top-bar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    padding-bottom: 8px;
    border-bottom: 1px solid var(--c-border);
  }
  .tab-btn {
    background: transparent;
    color: var(--c-muted);
    border: 1px solid transparent;
    padding: 5px 10px;
    border-radius: 6px;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }
  .tab-btn:hover { background: var(--c-surface); color: var(--c-text); }
  .tab-active {
    background: var(--c-surface2);
    color: var(--c-text);
    border-color: var(--c-border);
  }
  .due-dot {
    background: #ef4444;
    color: #fff;
    font-size: 10px;
    padding: 1px 5px;
    border-radius: 999px;
  }
  .timer-pill {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    background: var(--c-surface);
    border: 1px solid var(--c-border);
    padding: 3px 8px;
    border-radius: 6px;
    font-weight: 600;
  }
  .inst-bar {
    font-size: 12px;
    background: var(--c-surface);
    border-left: 3px solid var(--c-accent);
    padding: 6px 10px;
    border-radius: 4px;
  }
  .audio-bar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    padding: 7px 10px;
    background: var(--c-surface);
    border: 1px solid var(--c-border);
    border-radius: 8px;
  }
  .transcript-box {
    font-size: 12px;
    padding: 8px 10px;
    background: var(--c-surface);
    border: 1px dashed var(--c-border);
    border-radius: 6px;
    max-height: 110px;
    overflow-y: auto;
  }
  .pal-bar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  .pal-btn {
    min-width: 28px;
    height: 26px;
    padding: 0 6px;
    border-radius: 6px;
    border: 1px solid var(--c-border);
    background: var(--c-surface);
    color: var(--c-text);
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
  }
  .pal-active { outline: 2px solid var(--c-accent); outline-offset: 1px; }
  .pal-answered { background: var(--c-accent); color: #fff; border-color: var(--c-accent); }
  .pal-uncertain { border-color: #f59e0b !important; box-shadow: inset 0 -3px 0 #f59e0b; }
  .pal-ok { background: #16a34a; color: #fff; border-color: #16a34a; }
  .pal-ok-warn { background: #d97706; color: #fff; border-color: #d97706; }
  .pal-err { background: #dc2626; color: #fff; border-color: #dc2626; }

  .split-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
  }
  @media (max-width: 640px) {
    .split-grid { grid-template-columns: 1fr; }
  }
  .passage-pane {
    background: var(--c-surface);
    border: 1px solid var(--c-border);
    border-radius: 8px;
    padding: 10px;
    max-height: 280px;
    overflow-y: auto;
  }
  .passage-label {
    font-size: 11px;
    font-weight: 700;
    text-transform: uppercase;
    opacity: 0.7;
    margin-bottom: 6px;
  }
  .passage-body { font-size: 13px; line-height: 1.55; }

  .q-card {
    background: var(--c-surface);
    border: 1px solid var(--c-border);
    border-radius: 8px;
    padding: 10px 12px;
  }
  .q-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    margin-bottom: 6px;
  }
  .q-badge {
    font-weight: 700;
    font-size: 13px;
  }
  .meta-pill {
    font-size: 11px;
    padding: 1px 7px;
    border-radius: 999px;
    border: 1px solid var(--c-border);
    background: var(--c-bg);
  }
  .photo-frame {
    margin-bottom: 9px;
    display: flex;
    justify-content: center;
    background: #ffffff;
    border: 1px solid var(--c-border);
    border-radius: 6px;
    padding: 8px;
  }
  .photo-frame img {
    max-width: 100%;
    max-height: 300px;
    object-fit: contain;
    border: 1px solid #222;
    filter: grayscale(100%) contrast(1.05);
  }
  .q-prompt {
    font-size: 14px;
    font-weight: 500;
    margin-bottom: 9px;
  }
  .opts-list {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .opt-row {
    display: flex;
    align-items: center;
    gap: 9px;
    padding: 7px 10px;
    border-radius: 7px;
    border: 1px solid var(--c-border);
    background: var(--c-bg);
    cursor: pointer;
    transition: all 0.12s ease;
  }
  .opt-row:hover { border-color: var(--c-accent); }
  .opt-picked {
    border-color: var(--c-accent);
    background: rgba(37, 99, 235, 0.1);
    font-weight: 600;
  }
  .opt-struck .opt-text {
    text-decoration: line-through;
    opacity: 0.45;
  }
  .opt-correct {
    border-color: #16a34a !important;
    background: rgba(22, 163, 74, 0.12) !important;
    font-weight: 600;
  }
  .opt-wrong {
    border-color: #dc2626 !important;
    background: rgba(220, 38, 38, 0.12) !important;
  }
  .opt-radio {
    width: 22px;
    height: 22px;
    border-radius: 999px;
    border: 1px solid var(--c-border);
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 11px;
    font-weight: 700;
    flex-shrink: 0;
  }
  .opt-picked .opt-radio {
    background: var(--c-accent);
    color: #fff;
    border-color: var(--c-accent);
  }
  .opt-text { flex: 1; }
  .strike-btn {
    background: transparent;
    border: none;
    color: var(--c-muted);
    cursor: pointer;
    font-size: 11px;
    padding: 2px 5px;
    border-radius: 4px;
    opacity: 0.55;
  }
  .strike-btn:hover { opacity: 1; background: var(--c-surface2); }

  .explain-box {
    margin-top: 9px;
    padding: 8px 10px;
    border-radius: 6px;
    font-size: 12.5px;
    border-left: 3px solid var(--c-accent);
    background: var(--c-bg);
  }
  .explain-ok { border-left-color: #16a34a; }
  .explain-warn { border-left-color: #d97706; }

  .footer-bar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    padding-top: 4px;
  }
  .quick-save-dock {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
    padding-top: 7px;
    border-top: 1px dashed var(--c-border);
  }
  .cbt-input, .cbt-select {
    background: var(--c-surface);
    color: var(--c-text);
    border: 1px solid var(--c-border);
    border-radius: 6px;
    padding: 5px 8px;
    font-size: 12px;
  }
  .cbt-input { flex: 1; min-width: 150px; }

  .sel-bar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    padding: 5px 9px;
    border-radius: 6px;
    background: rgba(37, 99, 235, 0.12);
    border: 1px solid var(--c-accent);
    font-size: 12px;
    margin-bottom: 6px;
  }
  .result-banner {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
    padding: 8px 11px;
    border-radius: 8px;
    background: rgba(22, 163, 74, 0.11);
    border: 1px solid rgba(22, 163, 74, 0.4);
    margin-bottom: 6px;
  }

  .btn {
    border-radius: 6px;
    border: 1px solid var(--c-border);
    padding: 6px 11px;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    background: var(--c-surface);
    color: var(--c-text);
  }
  .btn:disabled { opacity: 0.45; cursor: not-allowed; }
  .btn-primary { background: var(--c-accent); color: var(--c-accent-fg); border-color: var(--c-accent); }
  .btn-secondary { background: var(--c-surface2); color: var(--c-text); }
  .btn-submit { background: #16a34a; color: #ffffff; border-color: #16a34a; padding: 7px 14px; font-size: 12.5px; }
  .btn-ghost { background: transparent; }
  .btn-warn-active { background: rgba(245, 158, 11, 0.16); border-color: #f59e0b; color: #d97706; }
  .btn-sm { padding: 5px 9px; font-size: 12px; }
  .btn-xs { padding: 3px 7px; font-size: 11px; }

  .badge { font-size: 11px; padding: 1px 6px; border-radius: 4px; font-weight: 600; }
  .badge-ok { background: rgba(22, 163, 74, 0.15); color: #16a34a; }
  .badge-err { background: rgba(220, 38, 38, 0.15); color: #dc2626; }

  .toast {
    padding: 6px 10px;
    border-radius: 6px;
    font-size: 12px;
    font-weight: 600;
  }
  .toast-success { background: rgba(22, 163, 74, 0.15); border: 1px solid #16a34a; }
  .toast-warn, .toast-error { background: rgba(245, 158, 11, 0.18); border: 1px solid #f59e0b; }
  .toast-info { background: var(--c-surface2); border: 1px solid var(--c-border); }

  .dash-card, .srs-card, .empty-box {
    background: var(--c-surface);
    border: 1px solid var(--c-border);
    border-radius: 8px;
    padding: 10px 12px;
  }
  .empty-box { text-align: center; padding: 20px 12px; }
  .prog-track {
    height: 7px;
    border-radius: 999px;
    background: var(--c-surface2);
    overflow: hidden;
  }
  .prog-fill {
    height: 100%;
    background: var(--c-accent);
    border-radius: 999px;
  }
  .tag-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 4px 0;
    border-bottom: 1px solid var(--c-border);
    font-size: 12px;
  }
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
