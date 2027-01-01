#!/usr/bin/env node
/**
 * One PNG per benchmark view, from any build of the game that exposes window.__ashfall.
 *
 *   node scripts/bench/capture.mjs --url http://localhost:5173/ --out shots [--quality low|medium|high|ultra] [--views a,b]
 *
 * The camera is moved by wrapping the renderer in the page, so older commits can be photographed too.
 * Needs Playwright (preinstalled) and Node 22.18+ (imports benchViews.ts directly).
 */
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { BENCH_VIEWS } from '../../src/game/benchViews.ts';

const require = createRequire(import.meta.url);
let playwright;
try {
  playwright = require('playwright');
} catch {
  const { execSync } = await import('node:child_process');
  playwright = require(path.join(execSync('npm root -g').toString().trim(), 'playwright'));
}

const args = {};
for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].replace(/^--/, '')] = process.argv[i + 1];
if (!args.url || !args.out) {
  console.error('usage: capture.mjs --url <url> --out <dir> [--quality low|medium|high|ultra] [--views a,b] [--frames n]');
  process.exit(2);
}
const wanted = args.views ? args.views.split(',') : null;
const unknown = wanted?.filter((id) => !BENCH_VIEWS.some((v) => v.id === id)) ?? [];
if (unknown.length) {
  console.error(`unknown view(s): ${unknown.join(', ')}; known: ${BENCH_VIEWS.map((v) => v.id).join(', ')}`);
  process.exit(2);
}
const views = BENCH_VIEWS.filter((v) => !wanted || wanted.includes(v.id));
const FRAMES = Number(args.frames ?? 10);
const TIMEOUT = 15 * 60 * 1000;
/** What each preset writes (src/render/quality.ts); older builds ignore the unknown keys. */
const PRESETS = {
  low: { ao: false, bloom: 0, shadows: 'low' },
  medium: { ao: true, bloom: 0.6, shadows: 'medium' },
  high: { ao: true, bloom: 0.6, shadows: 'high' },
  ultra: { ao: true, bloom: 0.6, shadows: 'high' },
};
if (args.quality && !PRESETS[args.quality]) {
  console.error(`unknown quality ${args.quality}`);
  process.exit(2);
}

mkdirSync(args.out, { recursive: true });
const browser = await playwright.chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.setDefaultTimeout(TIMEOUT);
  page.on('pageerror', (e) => console.error('[page]', e.message));
  const settings = { autoScale: false, ...(args.quality ? { quality: args.quality, ...PRESETS[args.quality] } : {}) };
  await page.addInitScript((s) => {
    localStorage.setItem('slagwire.profile.v1', JSON.stringify({ version: 1, settings: s }));
  }, settings);
  const url = new URL(args.url);
  for (const [k, v] of [['seed', '9'], ['autostart', '1'], ['nolock', '1']]) url.searchParams.set(k, v);
  await page.goto(url.href, { timeout: TIMEOUT });
  await page.waitForFunction(() => window.__ashfall && !['loading', 'menu'].includes(window.__ashfall.currentMode), null, { polling: 500 });
  console.log(`quality in page: ${await page.evaluate(() => window.__ashfall.profile?.settings?.quality ?? 'n/a (build without quality settings)')}`);
  await page.addStyleTag({ content: '#ui { display: none !important; }' });
  await page.evaluate(() => {
    const r = window.__ashfall.renderer;
    const original = r.render.bind(r);
    window.__benchFrames = 0;
    r.render = (frame, dt) => {
      const v = window.__benchCam;
      if (v) {
        frame = {
          ...frame,
          camera: { ...frame.camera, pos: { ...v.pos }, yaw: v.yaw, pitch: v.pitch, roll: 0, shake: 0 },
          flash: { amount: 0, color: 0 },
          storm: 0,
        };
        window.__benchFrames++;
      }
      original(frame, dt);
    };
    r.preloadBranches?.(null);
  });
  await page.waitForFunction(() => (window.__ashfall.renderer.debug.assets.pendingAssets?.() ?? 0) === 0, null, { polling: 1000 });
  for (const v of views) {
    await page.evaluate((view) => {
      window.__benchCam = view;
      window.__benchFrames = 0;
    }, v);
    await page.waitForFunction((n) => window.__benchFrames >= n, FRAMES, { polling: 250 });
    const file = path.join(args.out, `${v.id}.png`);
    await page.screenshot({ path: file, timeout: TIMEOUT });
    console.log(file);
  }
} finally {
  await browser.close();
}
