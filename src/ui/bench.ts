/** Screens of the graphics benchmark: a small progress box while it runs, then the result panel. */
import { lightingSummary, type BenchResult } from '../game/benchReport';
import { el } from './dom';

export function buildBenchProgress(cancel: () => void): { root: HTMLElement; label: HTMLElement } {
  const root = el('div', 'sw-screen sw-bench-run');
  const box = el('div', 'sw-panel sw-bench-box', undefined, root);
  el('div', 'sw-label', 'Graphics benchmark: keep this tab in front', box);
  const label = el('div', 'sw-bench-step', undefined, box);
  const btn = el('button', 'sw-btn small', 'Cancel [Esc]', box);
  btn.onclick = cancel;
  return { root, label };
}

const ms = (s: { p50: number; p95: number; p99: number } | null): string => (s ? `${s.p50.toFixed(1)} / ${s.p95.toFixed(1)} / ${s.p99.toFixed(1)}` : 'n/a');

export function buildBenchResult(r: BenchResult, report: string, close: () => void): HTMLElement {
  const root = el('div', 'sw-screen sw-dim sw-bench-result');
  const panel = el('div', 'sw-panel sw-bench-panel', undefined, root);
  el('h2', undefined, 'Benchmark result', panel);
  el('div', 'sw-bench-gpu', r.gpuName, panel);
  if (r.gpuWarning) el('div', 'sw-bench-warn', r.gpuWarning, panel);
  if (!r.timerQuery) el('div', 'sw-bench-note', 'This browser does not expose GPU timing. Frame times are capped by the display refresh.', panel);
  if (r.missingAssets) el('div', 'sw-bench-warn', `${r.missingAssets} assets had not loaded; some views are incomplete.`, panel);
  el(
    'div',
    'sw-bench-note',
    `Canvas ${r.buffer.width}×${r.buffer.height}, 3D frame ${r.frame.width}×${r.frame.height} · quality ${r.quality}, render scale ${r.renderScale}, AO ${r.ao ? 'on' : 'off'}, bloom ${r.bloom}, shadows ${r.shadows}`,
    panel,
  );
  const lighting = lightingSummary(r.quality, r.shadows);
  if (lighting) el('div', 'sw-bench-note', `Lighting: ${lighting}`, panel);

  const table = el('table', 'sw-bench-table', undefined, panel);
  const head = el('tr', undefined, undefined, table);
  for (const h of ['View', 'Frame ms p50 / p95 / p99', 'GPU ms p50 / p95 / p99', 'Draws', 'Triangles']) el('th', undefined, h, head);
  for (const v of r.views) {
    const row = el('tr', undefined, undefined, table);
    for (const c of [v.label, ms(v.frame), ms(v.gpu), String(v.drawCalls), v.triangles.toLocaleString('en-US')]) el('td', undefined, c, row);
  }

  // the buttons sit above the text so they are on screen on a small laptop display
  const row = el('div', 'sw-modal-row sw-bench-actions');
  const text = el('textarea', 'sw-bench-text');
  text.value = report;
  text.readOnly = true;
  text.rows = 8;
  text.spellcheck = false;
  el('div', 'sw-label', 'Copy the result and send it back', panel);
  panel.append(row, text);

  const copy = el('button', 'sw-btn primary', 'Copy', row);
  copy.onclick = () => {
    // Sandboxed iframes may refuse the clipboard API (asynchronously): try the old command first.
    text.focus({ preventScroll: true });
    text.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    const fallback = (): void => {
      copy.textContent = 'Selected: press Ctrl+C';
    };
    if (ok) copy.textContent = 'Copied';
    else if (navigator.clipboard?.writeText) navigator.clipboard.writeText(report).then(() => (copy.textContent = 'Copied'), fallback);
    else fallback();
  };
  const done = el('button', 'sw-btn', 'Close [Esc]', row);
  done.onclick = close;
  return root;
}
