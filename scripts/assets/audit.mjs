#!/usr/bin/env node
/**
 * Lists every shipped GLB and image with texture sizes, file bytes, referencing registry ids and an
 * estimate of decoded RGBA memory including mips (w*h*4*4/3). Usage:
 *   node scripts/assets/audit.mjs [--summary] [--json]
 * The estimate ignores geometry and the emissive masks baked at load time.
 */
import fs from 'node:fs';
import path from 'node:path';
import { NodeIO, Logger } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import sharp from 'sharp';
import { createServer } from 'vite';

const root = path.resolve(new URL('../..', import.meta.url).pathname);
const assetDir = path.join(root, 'public/assets');

const vite = await createServer({ root, logLevel: 'error', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', optimizeDeps: { noDiscovery: true } });
const { ASSETS } = await vite.ssrLoadModule('/src/content/assets.ts');
const { REFINERY } = await vite.ssrLoadModule('/src/content/level.ts');
await vite.close();

const refs = new Map();
for (const e of Object.values(ASSETS)) for (const f of [e.file, ...(e.lods ?? [])]) refs.set(f, [...(refs.get(f) ?? []), e.id]);
const landmarkFiles = new Set(REFINERY.landmarks.flatMap((p) => (ASSETS[p.asset] ? [ASSETS[p.asset].file, ...(ASSETS[p.asset].lods ?? [])] : [])));

function category(file) {
  if (landmarkFiles.has(file) || /(cooling_tower|smelter_furnace|relay_uplink|dropship|meridian_freighter)/.test(file)) return 'landmarks';
  if (/(^|\/)weapons\//.test(file)) return 'weapons';
  if (/(^|\/)enemies\//.test(file)) return 'enemies';
  if (/(^|\/)(ui|cards)\//.test(file)) return 'ui';
  if (file.startsWith('textures/')) return 'textures';
  return 'props';
}

await MeshoptDecoder.ready;
const io = new NodeIO().setLogger(new Logger(Logger.Verbosity.ERROR)).registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const decoded = (w, h) => (w * h * 4 * 4) / 3;

const rows = [];
const walk = async (dir) => {
  for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
    if (d.name.startsWith('_')) continue;
    const p = path.join(dir, d.name);
    if (d.isDirectory()) {
      await walk(p);
      continue;
    }
    const file = path.relative(assetDir, p).split(path.sep).join('/');
    let sizes = [];
    if (d.name.endsWith('.glb')) sizes = (await io.read(p)).getRoot().listTextures().map((t) => t.getSize() ?? [0, 0]);
    else if (/\.(webp|png|jpe?g)$/i.test(d.name)) {
      const m = await sharp(p).metadata();
      sizes = [[m.width, m.height]];
    }
    rows.push({ file, category: category(file), bytes: fs.statSync(p).size, sizes, decoded: sizes.reduce((a, [w, h]) => a + decoded(w, h), 0), ids: refs.get(file) ?? [] });
  }
};
await walk(assetDir);

const mb = (b) => (b / 1024 / 1024).toFixed(1);
const args = process.argv.slice(2);
if (args.includes('--json')) console.log(JSON.stringify(rows));
else {
  if (!args.includes('--summary')) {
    for (const r of [...rows].sort((a, b) => b.decoded - a.decoded || b.bytes - a.bytes))
      console.log(`${mb(r.decoded).padStart(6)} MB  ${(r.bytes / 1024).toFixed(0).padStart(6)} KB  ${r.sizes.map((s) => s.join('x')).join(' ') || '-'}  ${r.file}  [${r.ids.join(', ')}]`);
    console.log();
  }
  const cats = {};
  for (const r of rows) {
    const c = (cats[r.category] ??= { files: 0, textures: 0, bytes: 0, decoded: 0 });
    c.files++;
    c.textures += r.sizes.length;
    c.bytes += r.bytes;
    c.decoded += r.decoded;
  }
  for (const [name, c] of Object.entries(cats).sort((a, b) => b[1].decoded - a[1].decoded))
    console.log(`${name.padEnd(10)} ${String(c.files).padStart(4)} files ${String(c.textures).padStart(4)} textures  ${mb(c.bytes).padStart(6)} MB on disk  ${mb(c.decoded).padStart(7)} MB decoded`);
  const sum = (k) => rows.reduce((a, r) => a + r[k], 0);
  console.log(`total      ${String(rows.length).padStart(4)} files ${String(rows.reduce((a, r) => a + r.sizes.length, 0)).padStart(4)} textures  ${mb(sum('bytes')).padStart(6)} MB on disk  ${mb(sum('decoded')).padStart(7)} MB decoded`);
}
