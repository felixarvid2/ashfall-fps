#!/usr/bin/env node
/**
 * Convert a raw Meshy GLB into the game's asset format (mirrors Ashfall's optimizer).
 *
 *   node scripts/meshy/optimize.mjs <raw.glb> --out public/assets/meshy/props/weapon_rack.glb [options]
 *
 * Pipeline: dedup, weld, prune -> optional rotate / uniform scale / pivot at base-centre (static only)
 *   -> optional simplify of LOD0 to --tris -> textures resized (default 1024) and re-encoded as WebP
 *   -> LOD1/LOD2 for static models (simplified copies, NO images; material names kept identical to
 *      LOD0 so the renderer can share LOD0 textures) -> meshopt (EXT_meshopt_compression +
 *      KHR_mesh_quantization).
 * Skinned / animated models: no LODs, no re-pivot, skins and animations are left intact
 * (animations are resampled to drop redundant keys).
 *
 * Rebudget mode (shipped files, in place): `--rebudget <glb...> [--max 512] [--quality 88]`
 *   resizes and re-encodes only the textures larger than --max. Geometry, LOD files, material names
 *   and compression are left as they are; files already within budget are not rewritten.
 *
 * LODs-only mode (shipped static files): `--lods-only <glb...> [--lod-ratios 0.45,0.18] [--keep-seams]` (re)writes
 *   just <name>_lod1.glb / _lod2.glb from the LOD0 on disk, which is left untouched. The simplifier weighs UVs and
 *   normals and never falls back to the sloppy mode; corners are moved to the seam copy of their position that
 *   keeps the UV triangle together, and the settings are tightened until little of the surface is torn across
 *   the atlas (at worst a LOD keeps more triangles than asked for, or is dropped for saving too little).
 *   --keep-seams never collapses across a seam (for large readable decals, e.g. props/control_terminal.glb).
 *   tests/lodUv.test.ts checks the result with the renderer's own UV test.
 *
 * Options
 *   --out <file>        output GLB (LODs are written next to it as <name>_lod1.glb, <name>_lod2.glb)
 *   --max <px>          max texture edge, default 1024 (use 2048 for viewmodel weapons)
 *   --quality <1-100>   WebP quality, default 88
 *   --height <m>        scale the model so its height (Y extent) is this many metres (static only)
 *   --scale <s>         uniform scale (static only; ignored when --height is given)
 *   --rotate-y <deg>    rotate about Y before scaling (static only), e.g. 90 or -90
 *   --stretch x,y,z     per-axis factors on top of that scale (static only), to fit a model to its collision box
 *   --tint r,g,b        multiply the base colour (linear), e.g. 0.4,0.38,0.35 to dirty a model that came out too clean
 *   --fill x0,x1,y0,y1,z0,z1  add a soot-dark box (final metres) inside an open hull, so nobody sees through a model
 *                       whose collision box stops shots
 *   --pivot <mode>      base (default for static: x/z centred, y min = 0) | center | none
 *   --tris <n>          simplify LOD0 to about n triangles first
 *   --lod-ratios a,b    LOD triangle ratios relative to LOD0, default 0.5,0.2
 *   --no-lods           skip LOD files
 *   --keep-textures     do not resize/convert textures (just copy)
 *   --json              print stats as JSON on the last line
 */
import fs from 'node:fs';
import path from 'node:path';
import { Document, NodeIO, Logger } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { compactPrimitive, dedup, getBounds, meshopt, prune, resample, textureCompress, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import * as THREE from 'three';

function parseArgs(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) o[k] = true;
      else o[k] = argv[++i];
    } else o._.push(a);
  }
  return o;
}

export function countTriangles(doc) {
  let tris = 0;
  for (const mesh of doc.getRoot().listMeshes())
    for (const prim of mesh.listPrimitives()) {
      const idx = prim.getIndices();
      const pos = prim.getAttribute('POSITION');
      tris += Math.floor((idx ? idx.getCount() : (pos?.getCount() ?? 0)) / 3);
    }
  return tris;
}

async function makeIO() {
  await MeshoptEncoder.ready;
  await MeshoptDecoder.ready;
  await MeshoptSimplifier.ready;
  return new NodeIO()
    .setLogger(new Logger(Logger.Verbosity.WARN))
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
}

/** Give every material a stable, unique name so LOD files match LOD0 by name. */
function nameMaterials(doc) {
  const seen = new Set();
  doc.getRoot().listMaterials().forEach((m, i) => {
    let n = m.getName() || `mat${i}`;
    while (seen.has(n)) n += '_';
    seen.add(n);
    m.setName(n);
  });
}

/** Wrap scene roots in one node: rotate, scale, and place the pivot. */
function placeStatic(doc, { height, scale, rotateYDeg, pivot, stretch = [1, 1, 1] }) {
  const scene = doc.getRoot().getDefaultScene() ?? doc.getRoot().listScenes()[0];
  if (!scene) return;
  const rad = ((rotateYDeg ?? 0) * Math.PI) / 180;
  const q = [0, Math.sin(rad / 2), 0, Math.cos(rad / 2)];
  const root = doc.createNode('AssetRoot');
  for (const c of scene.listChildren()) {
    scene.removeChild(c);
    root.addChild(c);
  }
  scene.addChild(root);
  root.setRotation(q);
  // measure after rotation
  let b = getBounds(scene);
  let s = scale ?? 1;
  if (height) {
    const h = b.max[1] - b.min[1];
    if (h > 0) s = height / h;
  }
  root.setScale(stretch.map((k) => k * s));
  b = getBounds(scene);
  if (pivot === 'none') return;
  const cx = (b.min[0] + b.max[0]) / 2;
  const cz = (b.min[2] + b.max[2]) / 2;
  const cy = pivot === 'center' ? (b.min[1] + b.max[1]) / 2 : b.min[1];
  const t = root.getTranslation();
  root.setTranslation([t[0] - cx, t[1] - cy, t[2] - cz]);
}

/** Append a box to the model's first primitive, every corner on the darkest texel its surface uses. */
async function addFill(doc, [x0, x1, y0, y1, z0, z1]) {
  const node = doc.getRoot().listNodes().find((n) => n.getMesh());
  const prim = node.getMesh().listPrimitives()[0];
  const uv = prim.getAttribute('TEXCOORD_0');
  const { data, info } = await sharp(prim.getMaterial().getBaseColorTexture().getImage()).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let dark = [0, 0];
  let least = Infinity;
  for (let i = 0; i < uv.getCount(); i++) {
    const [u, v] = uv.getElement(i, []);
    const at = (Math.min(info.height - 1, Math.max(0, Math.floor(v * info.height))) * info.width + Math.min(info.width - 1, Math.max(0, Math.floor(u * info.width)))) * info.channels;
    const sum = data[at] + data[at + 1] + data[at + 2];
    if (sum < least) [least, dark] = [sum, [u, v]];
  }
  const inv = new THREE.Matrix4().fromArray(node.getWorldMatrix()).invert();
  const box = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2).applyMatrix4(inv);
  const count = uv.getCount();
  for (const name of prim.listSemantics()) {
    const a = prim.getAttribute(name);
    const src = { POSITION: box.attributes.position, NORMAL: box.attributes.normal }[name];
    const n = a.getElementSize();
    const out = new Float32Array((count + 24) * n);
    for (let i = 0; i < count; i++) out.set(a.getElement(i, []), i * n);
    for (let i = 0; i < 24; i++) out.set(src ? [src.getX(i), src.getY(i), src.getZ(i)] : name === 'TEXCOORD_0' ? dark : [1, 0, 0, 1].slice(0, n), (count + i) * n);
    a.setNormalized(false).setArray(out);
  }
  prim.getIndices().setArray(Uint32Array.from([...prim.getIndices().getArray(), ...[...box.index.array].map((i) => i + count)]));
}

/**
 * Simplify towards a triangle target. Meshy meshes have many tiny UV islands that pin the plain
 * simplifier, so use meshoptimizer's Permissive mode and fall back to sloppy for aggressive targets.
 * Vertex attributes are kept (indices only change), then unused vertices are compacted away.
 */
async function simplifyTo(doc, target) {
  const total = countTriangles(doc);
  if (total <= target * 1.1) return;
  await doc.transform(weld());
  const ratio = target / countTriangles(doc);
  for (const mesh of doc.getRoot().listMeshes())
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION');
      const idx = prim.getIndices();
      if (!pos || !idx || prim.getMode() !== 4) continue;
      const positions = new Float32Array(pos.getCount() * 3);
      const el = [];
      for (let i = 0; i < pos.getCount(); i++) positions.set(pos.getElement(i, el), i * 3);
      const indices = Uint32Array.from(idx.getArray());
      const want = Math.max(3, Math.floor((indices.length / 3) * ratio) * 3);
      let [result] = MeshoptSimplifier.simplify(indices, positions, 3, want, 0.05, ['Permissive']);
      if (result.length > want * 1.25) [result] = MeshoptSimplifier.simplifySloppy(indices, positions, 3, null, want, 1);
      if (result.length < 3) continue;
      idx.setArray(new Uint32Array(result));
      compactPrimitive(prim);
    }
  await doc.transform(prune());
}

/** Simplifier settings `relod` chooses from: UV weight x shape error (relative to mesh extent). */
const LOD_SEARCH = [1.5, 3, 6, 10, 20].flatMap((uv) => [0.08, 0.2].map((error) => ({ uv, error })));

/** Vertices sharing each vertex's position (copies split by UV or normal seams). */
function seamCopies(positions) {
  const at = new Map();
  return Array.from({ length: positions.length / 3 }, (_, i) => {
    const key = `${positions[i * 3]},${positions[i * 3 + 1]},${positions[i * 3 + 2]}`;
    let list = at.get(key);
    if (!list) at.set(key, (list = []));
    list.push(i);
    return list;
  });
}

/** How far a triangle's UV edges are from the length the atlas would give edges of that size. */
function uvMisfit(a, b, c, positions, attrs, density) {
  let sum = 0;
  for (const [x, y] of [[a, b], [b, c], [c, a]]) {
    const d = Math.hypot(positions[x * 3] - positions[y * 3], positions[x * 3 + 1] - positions[y * 3 + 1], positions[x * 3 + 2] - positions[y * 3 + 2]);
    sum += Math.abs(Math.hypot(attrs[x * 5] - attrs[y * 5], attrs[x * 5 + 1] - attrs[y * 5 + 1]) - density * d);
  }
  return sum;
}

/** A triangle whose UVs are far longer (drags over other islands) or shorter (streaks) than its size calls for. */
function isTorn(a, b, c, positions, attrs, density) {
  return [[a, b], [b, c], [c, a]].some(([x, y]) => {
    const d = Math.hypot(positions[x * 3] - positions[y * 3], positions[x * 3 + 1] - positions[y * 3 + 1], positions[x * 3 + 2] - positions[y * 3 + 2]);
    const uv = Math.hypot(attrs[x * 5] - attrs[y * 5], attrs[x * 5 + 1] - attrs[y * 5 + 1]);
    return uv - 2.5 * density * d > 0.04 || 0.3 * density * d - uv > 0.04;
  });
}

/**
 * After collapses a triangle's corners may sit on unrelated UV islands. For torn triangles, pick per corner the
 * existing copy of that position (exact same point, so the same vertex UVs as LOD0) that fits the atlas best.
 */
function retarget(indices, positions, attrs, copies, density) {
  const out = Uint32Array.from(indices);
  const turn = (a, b) => 1 - (attrs[a * 5 + 2] * attrs[b * 5 + 2] + attrs[a * 5 + 3] * attrs[b * 5 + 3] + attrs[a * 5 + 4] * attrs[b * 5 + 4]);
  for (let t = 0; t < out.length; t += 3) {
    const [i, j, k] = [out[t], out[t + 1], out[t + 2]];
    if (!isTorn(i, j, k, positions, attrs, density)) continue;
    let best = Infinity;
    for (const a of copies[i])
      for (const b of copies[j])
        for (const c of copies[k]) {
          const cost = uvMisfit(a, b, c, positions, attrs, density) + 0.05 * (turn(a, i) + turn(b, j) + turn(c, k));
          if (cost < best) {
            best = cost;
            out[t] = a;
            out[t + 1] = b;
            out[t + 2] = c;
          }
        }
  }
  return out;
}

/** Median UV length per metre of an unsimplified mesh: its normal texel density. */
function uvDensity(indices, positions, attrs) {
  const r = [];
  for (let t = 0; t < indices.length; t += 3)
    for (let e = 0; e < 3; e++) {
      const a = indices[t + e], b = indices[t + ((e + 1) % 3)];
      const d = Math.hypot(positions[a * 3] - positions[b * 3], positions[a * 3 + 1] - positions[b * 3 + 1], positions[a * 3 + 2] - positions[b * 3 + 2]);
      if (d > 1e-6) r.push(Math.hypot(attrs[a * 5] - attrs[b * 5], attrs[a * 5 + 1] - attrs[b * 5 + 1]) / d);
    }
  return r.sort((x, y) => x - y)[r.length >> 1] ?? 0;
}

/** Share of the surface area whose UV triangle is torn across the atlas (it shows as a smear). */
function tornShare(indices, positions, attrs, density) {
  let torn = 0, all = 0;
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [indices[t], indices[t + 1], indices[t + 2]];
    const u = [0, 1, 2].map((i) => positions[b * 3 + i] - positions[a * 3 + i]);
    const v = [0, 1, 2].map((i) => positions[c * 3 + i] - positions[a * 3 + i]);
    const area = Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]);
    all += area;
    if (isTorn(a, b, c, positions, attrs, density)) torn += area;
  }
  return all ? torn / all : 0;
}

/**
 * Like simplifyTo, but UV/normal-aware, without the sloppy fallback, and limited by the visible result:
 * of the LOD_SEARCH settings, the fewest triangles whose torn share stays within `maxTorn`.
 */
async function simplifyClean(doc, ratio, maxTorn, flags) {
  await doc.transform(weld());
  for (const mesh of doc.getRoot().listMeshes())
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION');
      const uv = prim.getAttribute('TEXCOORD_0');
      const nor = prim.getAttribute('NORMAL');
      const idx = prim.getIndices();
      if (!pos || !idx || prim.getMode() !== 4) continue;
      const n = pos.getCount();
      const positions = new Float32Array(n * 3);
      const attrs = new Float32Array(n * 5);
      const el = [];
      for (let i = 0; i < n; i++) {
        positions.set(pos.getElement(i, el).slice(0, 3), i * 3);
        if (uv) attrs.set(uv.getElement(i, el).slice(0, 2), i * 5);
        if (nor) attrs.set(nor.getElement(i, el).slice(0, 3), i * 5 + 2);
      }
      const indices = Uint32Array.from(idx.getArray());
      const want = Math.max(3, Math.floor((indices.length / 3) * ratio) * 3);
      const copies = seamCopies(positions);
      const density = uvDensity(indices, positions, attrs);
      let pick;
      for (const s of LOD_SEARCH) {
        const [simple] = MeshoptSimplifier.simplifyWithAttributes(indices, positions, 3, attrs, 5, [s.uv, s.uv, 0.3, 0.3, 0.3], null, want, s.error, flags);
        const out = retarget(simple, positions, attrs, copies, density);
        const torn = tornShare(out, positions, attrs, density);
        const over = Math.max(0, torn - maxTorn);
        if (!pick || over < pick.over || (over === pick.over && out.length < pick.out.length)) pick = { out, over };
      }
      // The renderer scales each LOD by its own bounds, so a lost tip would shift it: keep the extreme
      // vertices alive through compaction with a zero-area triangle each.
      const lo = [0, 0, 0], hi = [0, 0, 0];
      for (let i = 1; i < n; i++)
        for (let a = 0; a < 3; a++) {
          if (positions[i * 3 + a] < positions[lo[a] * 3 + a]) lo[a] = i;
          if (positions[i * 3 + a] > positions[hi[a] * 3 + a]) hi[a] = i;
        }
      const kept = [...lo, ...hi].flatMap((i) => [i, i, i]);
      if (pick.out.length < 3) continue;
      idx.setArray(new Uint32Array([...pick.out, ...kept]));
      compactPrimitive(prim);
    }
  await doc.transform(prune({ keepAttributes: true }));
}

function stripTextures(doc) {
  for (const t of doc.getRoot().listTextures()) t.dispose();
}

function textureInfo(doc) {
  return doc.getRoot().listTextures().map((t) => {
    const s = t.getSize();
    return `${s ? s.join('x') : '?'}:${t.getMimeType().replace('image/', '')}`;
  });
}

/**
 * (Re)write <name>_lod1.glb, _lod2.glb from the LOD0 on disk. A level that saves under 15 % on the one before is
 * not worth drawing and gets no file (the levels after it move up): set the registry's `lods` to what is written.
 */
export async function relod(file, ratios = [0.45, 0.18], keepSeams = false) {
  const flags = keepSeams ? ['Prune'] : ['Permissive', 'Prune'];
  const io = await makeIO();
  const name = (n) => file.replace(/\.glb$/i, `_lod${n}.glb`);
  const out = [];
  let prev = countTriangles(await io.read(file));
  for (const [i, r] of ratios.entries()) {
    const lod = await io.read(file);
    lod.setLogger(new Logger(Logger.Verbosity.WARN));
    // Farther levels cover fewer pixels, so they may tear a little more of the atlas.
    await simplifyClean(lod, r, i ? 0.08 : 0.04, flags);
    stripTextures(lod);
    await lod.transform(prune({ keepAttributes: true }), meshopt({ encoder: MeshoptEncoder }));
    const tris = countTriangles(lod);
    if (tris > prev * 0.85) continue;
    const f = name(out.length + 1);
    await io.write(f, lod);
    out.push({ file: f, tris: (prev = tris) });
  }
  for (let n = out.length + 1; n <= ratios.length; n++) fs.rmSync(name(n), { force: true });
  return out;
}

export async function rebudget(file, { max = 512, quality = 88 } = {}) {
  const io = await makeIO();
  const doc = await io.read(file);
  const before = fs.statSync(file).size;
  let changed = 0;
  for (const t of doc.getRoot().listTextures()) {
    const size = t.getSize();
    if (!size || Math.max(...size) <= max) continue;
    const image = await sharp(t.getImage()).resize(max, max, { fit: 'inside' }).webp({ quality }).toBuffer();
    t.setImage(new Uint8Array(image)).setMimeType('image/webp');
    if (t.getURI()) t.setURI(t.getURI().replace(/\.\w+$/, '.webp'));
    changed++;
  }
  if (changed) await io.write(file, doc);
  return { file, changed, before, after: fs.statSync(file).size };
}

export async function optimize(input, opts = {}) {
  const io = await makeIO();
  const doc = await io.read(input);
  const skinned = doc.getRoot().listSkins().length > 0 || doc.getRoot().listAnimations().length > 0;
  const max = Number(opts.max ?? 1024);
  const stats = { input, rawBytes: fs.statSync(input).size, skinned, trisBefore: countTriangles(doc) };

  nameMaterials(doc);
  await doc.transform(dedup(), weld(), prune());
  if (opts.tris) await simplifyTo(doc, Number(opts.tris));
  if (!skinned && opts.pivot !== 'none') {
    placeStatic(doc, {
      height: opts.height ? Number(opts.height) : undefined,
      scale: opts.scale ? Number(opts.scale) : undefined,
      rotateYDeg: opts['rotate-y'] ? Number(opts['rotate-y']) : 0,
      pivot: opts.pivot ?? 'base',
      stretch: opts.stretch && String(opts.stretch).split(',').map(Number),
    });
  } else if (!skinned && (opts.height || opts.scale || opts['rotate-y'])) {
    placeStatic(doc, { height: opts.height && Number(opts.height), scale: opts.scale && Number(opts.scale), rotateYDeg: opts['rotate-y'] && Number(opts['rotate-y']), pivot: 'none' });
  }
  if (opts.tint) {
    const t = String(opts.tint).split(',').map(Number);
    for (const m of doc.getRoot().listMaterials()) m.setBaseColorFactor([...m.getBaseColorFactor().slice(0, 3).map((c, i) => c * t[i]), 1]);
  }
  if (opts.fill) await addFill(doc, String(opts.fill).split(',').map(Number));
  if (doc.getRoot().listAnimations().length) await doc.transform(resample());
  if (!opts['keep-textures']) {
    await doc.transform(prune(), textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [max, max], quality: Number(opts.quality ?? 88) }));
  }
  stats.trisAfter = countTriangles(doc);
  stats.textures = textureInfo(doc);
  stats.materials = doc.getRoot().listMaterials().map((m) => m.getName());
  const b = getBounds(doc.getRoot().getDefaultScene() ?? doc.getRoot().listScenes()[0]);
  stats.bounds = { min: b.min.map((v) => +v.toFixed(3)), max: b.max.map((v) => +v.toFixed(3)), size: b.max.map((v, i) => +(v - b.min[i]).toFixed(3)) };
  stats.animations = doc.getRoot().listAnimations().map((a) => a.getName());
  stats.joints = doc.getRoot().listSkins().map((s) => s.listJoints().length);

  const out = path.resolve(opts.out);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const base = out.replace(/\.glb$/i, '');

  stats.lods = [];
  if (!skinned && !opts['no-lods']) {
    const ratios = String(opts['lod-ratios'] ?? '0.5,0.2').split(',').map(Number);
    const total = countTriangles(doc);
    for (const [i, r] of ratios.entries()) {
      // clone via serialise round-trip so LOD0 stays untouched
      const lod = await io.readBinary(await io.writeBinary(doc));
      lod.setLogger(new Logger(Logger.Verbosity.WARN));
      await simplifyTo(lod, Math.max(100, Math.round(total * r)));
      stripTextures(lod); // keep UVs (prune keepAttributes below); renderer shares LOD0 textures by material name/index
      await lod.transform(prune({ keepAttributes: true }), meshopt({ encoder: MeshoptEncoder }));
      const f = `${base}_lod${i + 1}.glb`;
      await io.write(f, lod);
      stats.lods.push({ file: f, tris: countTriangles(lod), bytes: fs.statSync(f).size, materials: lod.getRoot().listMaterials().map((m) => m.getName()) });
    }
  }
  await doc.transform(meshopt({ encoder: MeshoptEncoder }));
  await io.write(out, doc);
  stats.out = out;
  stats.bytes = fs.statSync(out).size;
  return stats;
}

if (process.argv[1] && path.resolve(process.argv[1]) === new URL(import.meta.url).pathname) {
  const argv = process.argv.slice(2);
  // `--rebudget a.glb b.glb`: the files are positionals, so take the flag out before parsing.
  const inPlace = argv.includes('--rebudget');
  const lodsOnly = argv.includes('--lods-only');
  const o = parseArgs(argv.filter((a) => !['--rebudget', '--lods-only', '--keep-seams'].includes(a)));
  if (argv.includes('--keep-seams')) o['keep-seams'] = true;
  if (lodsOnly) {
    const ratios = o['lod-ratios'] ? String(o['lod-ratios']).split(',').map(Number) : undefined;
    for (const f of o._) console.log(`${path.basename(f)}: LODs ${(await relod(f, ratios, !!o['keep-seams'])).map((l) => l.tris).join(' / ') || 'none'} tris`);
  } else if (inPlace) {
    for (const f of o._) {
      const r = await rebudget(f, { max: Number(o.max ?? 512), quality: Number(o.quality ?? 88) });
      if (r.changed) console.log(`${path.basename(f)}: ${r.changed} textures -> ${o.max ?? 512}px, ${(r.before / 1024).toFixed(0)} KB -> ${(r.after / 1024).toFixed(0)} KB`);
    }
  } else if (!o._[0] || !o.out) {
    console.error('usage: node scripts/meshy/optimize.mjs <raw.glb> --out <file.glb> [--max 1024] [--height m] [--scale s] [--rotate-y deg] [--tris n] [--no-lods]');
    process.exit(1);
  } else optimize(o._[0], o).then(
    (s) => {
      console.log(
        `${path.basename(s.input)}: ${s.trisBefore} -> ${s.trisAfter} tris, ${(s.rawBytes / 1024).toFixed(0)} KB -> ${(s.bytes / 1024).toFixed(0)} KB, textures [${s.textures.join(', ')}]` +
          (s.lods.length ? `, LODs ${s.lods.map((l) => `${l.tris}t/${(l.bytes / 1024).toFixed(0)}KB`).join(' ')}` : '') +
          (s.animations.length ? `, clips [${s.animations.join(', ')}]` : ''),
      );
      if (o.json) console.log(JSON.stringify(s));
    },
    (e) => {
      console.error(e);
      process.exit(1);
    },
  );
}
