#!/usr/bin/env node
/**
 * Builds the scripted industrial props from nothing but code and the repo's own ground textures: no downloads,
 * no generators, deterministic. Writes LOD0 and then LOD1/LOD2 (scripts/meshy/optimize.mjs relod).
 *
 *   node scripts/assets/build-props.mjs [pipe_cluster] [coolant_valve] [spore_nest] [explosive_barrel]
 *
 * Every model is base-centred (y min 0) and fits the collider of its placements in src/content/level.ts.
 */
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { relod } from '../meshy/optimize.mjs';
import { V, Model, along, bake, bendPath, box, clamp, cyl, fbm, lathe, mix, noise, pipe, rgb, rng, smooth, sweep, uvError, writeGlb } from './props-kit.mjs';

const root = path.resolve(new URL('../..', import.meta.url).pathname);
const X = V(1, 0, 0), Y = V(0, 1, 0), Z = V(0, 0, 1);

// ------------------------------------------------------------------ paint
const RUST_DARK = rgb(0x3a1f12), RUST = rgb(0x7a3d1a), RUST_LIGHT = rgb(0xa9602a), SOIL = rgb(0x5a3d28), BARE = rgb(0x8d857a);

/** Painted or bare industrial steel with chips, rust in the creases, edge wear, drip stains, soot and floor dirt. */
function steel(t, model, { color, rust = 0.5, chip = 0.5, rough = 0.55, metal = 0.25, bare = false, dirt = 0.34, weather = 0 }) {
  const { p, n, ao, edge } = t;
  const crease = clamp((0.92 - ao) * 1.9);
  const big = fbm(p.x * 2.3 + 5, p.y * 2.3, p.z * 2.3);
  const mid = fbm(p.x * 9, p.y * 9 + 3, p.z * 9);
  const fine = noise(p.x * 46, p.y * 46, p.z * 46);
  const lum = t.lum('steel_plating', 1.7);
  const grit = t.tex('industrial_grit', 0.9);
  let c = color.map((v) => v * (0.8 + 0.2 * lum) * (0.86 + 0.28 * big));
  let ro = rough + (mid - 0.5) * 0.25;
  let me = metal;

  // rust: blooms where big noise, creases and undersides agree
  const bloom = smooth(1 - 0.34 * rust, 1.12 - 0.34 * rust, big * 0.75 + mid * 0.45 + crease * 0.34 + Math.max(0, -n.y) * 0.08);
  // paint chips: small flakes, more of them on edges
  const flake = smooth(0.775 - chip * 0.06, 0.795 - chip * 0.06, mid * 0.72 + fine * 0.22 + edge * 0.2 + crease * 0.06);
  const rustCol = mix(mix(RUST_DARK, RUST, smooth(0.3, 0.7, mid)), RUST_LIGHT, smooth(0.62, 0.85, fine * 0.5 + big * 0.5)).map((v, i) => v * 0.55 + grit[i] * 0.75);
  if (!bare) c = mix(c, c.map((v) => v * 0.55), smooth(0.02, 0.0, Math.abs(flake - 0.5) - 0.42)); // dark rim of a chip
  c = mix(c, rustCol, clamp(Math.max(bloom, flake) * (bare ? 0.85 : 1)));
  // heavy weathering (drums left out in the ash): faded paint, broad rust patches and rain streaks
  let worn = 0;
  if (weather) {
    const patch = smooth(0.56, 0.66, fbm(p.x * 4.1 + 13, p.y * 3.3, p.z * 4.1) + (noise(p.x * 21, p.y * 21, p.z * 21) - 0.5) * 0.16 + crease * 0.12);
    const streak = smooth(0.55, 0.75, noise(p.x * 24, p.y * 1.7, p.z * 24)) * smooth(0.35, 0.65, fbm(p.x * 3, p.y * 2 + 5, p.z * 3));
    const fade = smooth(0.4, 0.7, fbm(p.x * 1.9 + 71, p.y * 1.9, p.z * 1.9));
    c = mix(c, c.map((v) => v * 0.62 + 0.04), fade * weather);
    c = mix(c, mix(RUST_DARK, RUST, streak), streak * 0.65 * weather);
    worn = patch * weather;
    c = mix(c, rustCol, worn);
    ro = ro + (0.9 - ro) * worn;
    me *= 1 - 0.7 * worn;
  }
  ro = ro + (0.88 - ro) * Math.max(bloom, flake);
  me *= 1 - 0.7 * Math.max(bloom, flake);

  // edge wear down to the metal
  const wear = edge * smooth(0.42, 0.62, fbm(p.x * 14 + 9, p.y * 14, p.z * 14));
  c = mix(c, BARE, wear * 0.75);
  ro = ro + (0.38 - ro) * wear;
  me = me + (0.85 - me) * wear;

  // drips below flanges and valves
  let drip = 0;
  for (const d of model.drips) {
    const dy = d.p.y - p.y;
    if (dy < -0.02 || dy > d.len) continue;
    const h = Math.hypot(p.x - d.p.x, p.z - d.p.z);
    if (h > d.r) continue;
    const streak = smooth(0.42, 0.66, noise(p.x * 34, p.y * 2.2, p.z * 34));
    drip = Math.max(drip, streak * (1 - clamp(dy / d.len)) * smooth(d.r, d.r * 0.5, h));
  }
  c = mix(c, rgb(0x27140b), drip * 0.8);
  ro = ro + (0.35 - ro) * drip * 0.6;

  // soot under things, soil near the floor, dust on top
  const soot = smooth(0.6, 0.85, fbm(p.x * 1.4 + 41, p.y * 2.6, p.z * 1.4)) * 0.45;
  c = c.map((v) => v * (1 - soot * 0.55));
  const low = smooth(dirt, 0.02, p.y + (mid - 0.5) * 0.3);
  const dust = smooth(0.6, 0.95, n.y) * smooth(0.45, 0.75, big * 0.5 + mid * 0.5) * 0.55;
  const soil = SOIL.map((v, i) => v * 0.5 + grit[i] * 0.8);
  c = mix(c, soil, clamp(Math.max(low * 0.85, dust)));
  ro = ro + (0.92 - ro) * Math.max(low, dust);
  me *= 1 - Math.max(low, dust) * 0.8;

  c = c.map((v) => v * (0.5 + 0.5 * ao));
  const h = -0.0014 * flake + 0.0022 * Math.max(bloom, flake, worn) * fine + 0.0006 * mid + 0.0004 * t.lum('industrial_grit', 0.5);
  return { c, rough: ro, metal: me, h };
}

const PALETTE = {
  frame: { color: rgb(0x55594e), rust: 0.85, chip: 0.6, rough: 0.6, metal: 0.3 },
  oxide: { color: rgb(0x8c3f2a), rust: 0.6, chip: 0.5, rough: 0.55, weather: 0.45 },
  ochre: { color: rgb(0xa07c30), rust: 0.55, chip: 0.6, rough: 0.55, weather: 0.6 },
  sage: { color: rgb(0x66796a), rust: 0.55, chip: 0.45, rough: 0.55, weather: 0.45 },
  grey: { color: rgb(0x85837b), rust: 0.6, chip: 0.45, rough: 0.5, metal: 0.45, weather: 0.45 },
  iron: { color: rgb(0x4b4440), rust: 0.9, chip: 0.5, rough: 0.55, metal: 0.55, bare: true },
  bolt: { color: rgb(0x6f675e), rust: 0.7, chip: 0.4, rough: 0.45, metal: 0.7, bare: true },
  redwheel: { color: rgb(0xa82a1c), rust: 0.4, chip: 0.5, rough: 0.42 },
  bluewheel: { color: rgb(0x2668a8), rust: 0.35, chip: 0.45, rough: 0.4 },
  valvebody: { color: rgb(0x5d6668), rust: 0.65, chip: 0.5, rough: 0.5, metal: 0.45 },
  brass: { color: rgb(0xb58a3c), rust: 0.15, chip: 0.1, rough: 0.35, metal: 0.85 },
  rubber: { color: rgb(0x1c1a19), rust: 0.05, chip: 0.0, rough: 0.85, metal: 0 },
};

/** White instrument dial painted in the chart's own metre coordinates (chart centre = needle pivot). */
function dial(t, radius) {
  const [s, v] = t.st;
  // the disc is rotated to face +z, so the chart's second coordinate runs downwards
  const x = s / radius, y = -v / radius;
  const r = Math.hypot(x, y), a = Math.atan2(x, y);
  let c = rgb(0xd9d2bd).map((k) => k * (0.86 + 0.14 * noise(x * 4 + 3, y * 4, 0)));
  if (Math.abs(a) < 2.3 && r > 0.66 && r < 0.86 && Math.abs(((a / 0.46 + 10.5) % 1) - 0.5) < 0.07) c = [0.08, 0.07, 0.06];
  if (a > 1.35 && a < 2.3 && r > 0.72 && r < 0.84) c = rgb(0xb3261a);
  const na = -0.75, dx = Math.sin(na), dy = Math.cos(na);
  const k = x * dx + y * dy, side = Math.abs(x * dy - y * dx);
  if (k > -0.15 && k < 0.74 && side < 0.055 * (1 - k * 0.7)) c = [0.1, 0.04, 0.03];
  if (r < 0.09) c = [0.12, 0.1, 0.09];
  if (r > 0.93) c = c.map((q) => q * 0.45);
  return { c: c.map((q) => q * (0.7 + 0.3 * t.ao)), rough: 0.18, metal: 0, h: 0 };
}

// ------------------------------------------------------------------ parts
const P = { boltSeg: 4 };
function bolt(m, pos, dir, r = 0.02) {
  const h = r * 1.1;
  m.add(lathe([[r, 0], [r, h], [0, h * 1.15]], P.boltSeg, 'bolt', { shade: 'flat', density: 0.7 }), pos, along(dir), `bolt${r}`);
}
/** Bolted pipe flange centred on `c`, facing `axis`; faces: which sides get bolt heads. */
function flange(m, c, axis, r, { faces = [1, -1], bolts = 6, thick = 0.05, seg = 16, mat = 'iron', back = true, outer = r * 1.36 + 0.028 } = {}) {
  const t = thick / 2, b = Math.min(0.009, t * 0.4);
  // a joint pair hides its mating faces: leave them out
  const near = back ? [[r * 0.9, -t], [outer, -t]] : [[outer, -t]];
  const q = along(axis);
  const disc = lathe([...near, [outer, t - b], [outer - b, t], [r * 0.9, t]], seg, mat);
  m.add(disc, c, back || faces[0] > 0 ? q : along(axis.clone().negate()));
  const br = Math.max(0.014, Math.min(0.024, (outer - r) * 0.3));
  for (const f of faces)
    for (let i = 0; i < bolts; i++) {
      const a = ((i + 0.5) / bolts) * Math.PI * 2;
      const rad = (outer + r) / 2 + 0.004;
      const p = V(Math.cos(a) * rad, f * t, Math.sin(a) * rad).applyQuaternion(q).add(c);
      bolt(m, p, V(0, f, 0).applyQuaternion(q), br);
    }
}
/** Spoked hand wheel in the plane normal to `axis`. */
function handwheel(m, c, axis, R, tube, mat, { spokes = 5, seg = 32, sides = 9, spoke = 7 } = {}) {
  const q = along(axis);
  const ring = Array.from({ length: seg }, (_, i) => V(Math.cos((i / seg) * Math.PI * 2) * R, 0, Math.sin((i / seg) * Math.PI * 2) * R));
  m.add(sweep(ring, tube, sides, mat, { closed: true, chunk: R * 2.2 }), c, q);
  for (let i = 0; i < spokes; i++) {
    const a = (i / spokes) * Math.PI * 2 + 0.3;
    const dir = V(Math.cos(a), 0, Math.sin(a));
    m.add(sweep([dir.clone().multiplyScalar(R * 0.12), dir.clone().multiplyScalar(R * 0.55).setY(-tube * 0.5), dir.clone().multiplyScalar(R - tube * 0.4)], tube * 0.62, spoke, mat), c, q);
  }
  m.add(lathe([[0, -tube * 1.5], [R * 0.15, -tube * 1.5], [R * 0.18, -tube * 0.7], [R * 0.18, tube * 0.6], [R * 0.12, tube * 1.1], [0, tube * 1.1]], 14, mat), c, q);
  m.add(lathe([[R * 0.06, 0], [R * 0.06, tube * 0.9], [0, tube * 0.9]], 6, 'bolt', { shade: 'flat' }), c.clone().addScaledVector(axis.clone().normalize(), tube * 1.1), q);
}
/** Gauge with brass bezel facing +z, rotated by `yaw` about +y. */
function gauge(m, c, radius, yaw = 0, seg = 22) {
  const rot = new THREE.Quaternion().setFromAxisAngle(Y, yaw);
  const face = along(V(0, 0, 1).applyQuaternion(rot));
  const R = radius, d = R * 0.42;
  m.add(lathe([[0, -d], [R * 0.85, -d], [R, -d * 0.6], [R, d * 0.75], [R * 0.95, d], [R * 0.84, d], [R * 0.82, d * 0.5]], seg, 'brass'), c, face);
  const disc = lathe([[R * 0.83, d * 0.55], [0, d * 0.55]], seg, `dial:${(R * 0.83).toFixed(3)}`, { density: 3.5 });
  m.add(disc, c, new THREE.Quaternion().setFromUnitVectors(Y, V(0, 0, 1).applyQuaternion(rot)));
}
/** Globe-valve body on a run along `axis`: swollen centre with a flange at both ends. */
function valveBody(m, c, axis, pipeR, len, mat = 'valvebody', seg = 20, bolts = 6) {
  const R = pipeR * 1.55, h = len / 2;
  m.add(lathe([[pipeR, -h], [pipeR * 1.08, -h * 0.82], [R * 0.82, -h * 0.55], [R, -h * 0.2], [R, h * 0.2], [R * 0.82, h * 0.55], [pipeR * 1.08, h * 0.82], [pipeR, h]], seg, mat), c, along(axis));
  for (const s of [-1, 1]) flange(m, c.clone().addScaledVector(axis.clone().normalize(), s * (h + 0.02)), axis, pipeR, { faces: [-s], seg, bolts, thick: 0.042 });
}

// ------------------------------------------------------------------ pipe rack
function pipeCluster() {
  const m = new Model();
  const ibeam = (a, b, w, d, mat = 'frame', bev = 0.008) => {
    // strong axis: web between two flanges, built along x/y/z according to the longest delta
    const mid = a.clone().add(b).multiplyScalar(0.5), L = a.distanceTo(b);
    const axis = b.clone().sub(a).normalize();
    if (Math.abs(axis.y) > 0.9) {
      for (const s of [-1, 1]) m.add(box(w, L, 0.022, mat, 0.008), mid.clone().add(V(0, 0, (s * d) / 2)));
      m.add(box(0.022, L, d - 0.01, mat, 0), mid);
    } else {
      const along_x = Math.abs(axis.x) > 0.9;
      for (const s of [-1, 1]) m.add(box(along_x ? L : w, 0.022, along_x ? w : L, mat, bev), mid.clone().add(V(0, (s * d) / 2, 0)));
      m.add(box(along_x ? L : 0.022, d - 0.01, along_x ? 0.022 : L, mat, 0), mid);
    }
  };
  const CX = 1.42, CZ = 0.7, Y1 = 1.04, Y2 = 2.14;
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      const x = sx * CX, z = sz * CZ;
      ibeam(V(x, 0.03, z), V(x, Y2 + 0.2, z), 0.15, 0.13);
      m.add(box(0.36, 0.035, 0.36, 'iron', 0.01), V(x, 0.0175, z), null, 'plate');
      for (const bx of [-1, 1]) for (const bz of [-bx]) bolt(m, V(x + bx * 0.13, 0.035, z + bz * 0.13), Y, 0.024);
      // gussets under the cross beams
      for (const y of [Y1, Y2]) m.add(box(0.014, 0.16, 0.16, 'frame', 0), V(x, y - 0.13, z - sz * 0.13), new THREE.Euler(Math.PI / 4, 0, 0), 'gusset');
    }
  for (const sx of [-1, 1]) {
    ibeam(V(sx * CX, Y1, -CZ - 0.1), V(sx * CX, Y1, CZ + 0.1), 0.12, 0.13);
    ibeam(V(sx * CX, Y2, -CZ - 0.1), V(sx * CX, Y2, CZ + 0.1), 0.12, 0.13);
    // diagonal brace on the end frames
    const a = V(sx * (CX + 0.085), 0.16, -CZ), b = V(sx * (CX + 0.085), Y1 - 0.1, CZ);
    m.add(box(0.016, a.distanceTo(b), 0.075, 'frame', 0.005), a.clone().add(b).multiplyScalar(0.5), along(b.clone().sub(a)));
    bolt(m, b.clone().add(V(sx * 0.008, 0, 0)), V(sx, 0, 0), 0.022);
  }
  for (const z of [-CZ, CZ]) ibeam(V(-CX + 0.07, Y2 - 0.005, z), V(CX - 0.07, Y2 - 0.005, z), 0.1, 0.11, 'frame', 0);
  ibeam(V(-CX + 0.07, 0.42, -CZ), V(CX - 0.07, 0.42, -CZ), 0.07, 0.08, 'frame', 0);

  const on1 = Y1 + 0.076, on2 = Y2 + 0.076;
  const run = (y, z, r, mat, { x0 = -1.95, x1 = 1.95, joints = [], seg = 16 } = {}) => {
    m.add(pipe(V(x0, y, z), V(x1, y, z), r, seg, mat));
    for (const [x, s] of [[x0, 1], [x1, -1]]) {
      if (Math.abs(x) < 1.9) continue;
      flange(m, V(x + s * 0.026, y, z), X, r, { faces: [-s], seg: r > 0.09 ? 12 : 9, bolts: 4 });
      m.add(lathe([[r * 0.62, 0], [r * 0.55, 0.014], [0, 0.02]], seg, 'iron'), V(x + s * 0.002, y, z), along(V(-s, 0, 0)));
    }
    for (const x of joints) {
      for (const s of [-1, 1]) flange(m, V(x + s * 0.028, y, z), X, r, { faces: [s], seg: r > 0.09 ? 12 : 9, bolts: s < 0 ? 4 : 0, thick: 0.045, back: false });
      m.drips.push({ p: V(x, y - r, z), r: r * 0.9 + 0.04, len: 1.3 });
    }
    // U-bolts over the cross beams
    for (const sx of r > 0.12 ? [-1, 1] : [z > 0 ? 1 : -1]) {
      const rr = r + 0.014;
      const arc = [V(0, -r - 0.01, -rr)];
      for (let i = 0; i <= 5; i++) arc.push(V(0, Math.sin((i / 5) * Math.PI) * rr, -Math.cos((i / 5) * Math.PI) * rr));
      arc.push(V(0, -r - 0.01, rr));
      m.add(sweep(arc, 0.016, 4, 'bolt'), V(sx * CX, y, z));
    }
  };
  // lower deck
  run(on1 + 0.235, -0.37, 0.235, 'oxide', { joints: [0.3], seg: 18 });
  run(on1 + 0.14, 0.17, 0.14, 'grey', { joints: [-0.95], seg: 14 });
  run(on1 + 0.07, 0.53, 0.07, 'ochre', { joints: [1.0], seg: 10 });
  // upper deck
  run(on2 + 0.18, 0.34, 0.18, 'ochre', { joints: [-0.55], seg: 16 });
  run(on2 + 0.105, -0.12, 0.105, 'sage', { joints: [0.75], seg: 12 });

  // upper back line that turns up into the top valve
  const fy = on2 + 0.11;
  m.add(sweep(bendPath([V(-1.95, fy, -0.5), V(0.62, fy, -0.5), V(0.62, 2.72, -0.5)], 0.2, 4), 0.11, 14, 'oxide'));
  flange(m, V(-1.924, fy, -0.5), X, 0.11, { faces: [-1], seg: 12, bolts: 5 });
  flange(m, V(0.62, 2.72, -0.5), Y, 0.11, { faces: [1], seg: 12, bolts: 5 });
  m.add(lathe([[0.1, 0], [0.085, 0.07], [0.045, 0.1], [0.045, 0.14], [0.022, 0.15], [0.022, 0.235]], 12, 'valvebody'), V(0.62, 2.745, -0.5));
  handwheel(m, V(0.62, 2.965, -0.5), Y, 0.2, 0.025, 'redwheel', { spokes: 4, seg: 16, sides: 5, spoke: 4 });
  m.drips.push({ p: V(0.62, 2.7, -0.5), r: 0.2, len: 0.7 });

  // front riser from the floor into the grey line, with a globe valve and wheel
  const rx = 0.55, ry = on1 + 0.14;
  m.add(sweep(bendPath([V(rx, 0.02, 0.82), V(rx, ry, 0.82), V(rx, ry, 0.17)], 0.19, 4), 0.095, 12, 'grey'));
  flange(m, V(rx, 0.03, 0.82), Y, 0.095, { faces: [1], seg: 12, bolts: 5, thick: 0.06 });
  valveBody(m, V(rx, 0.64, 0.82), Y, 0.095, 0.34, 'valvebody', 12, 4);
  m.add(cyl(0.05, 0.13, 12, 'valvebody'), V(rx, 0.64, 0.92), along(Z));
  m.add(cyl(0.022, 0.07, 8, 'bolt'), V(rx, 0.64, 1.02), along(Z));
  handwheel(m, V(rx, 0.64, 1.06), Z, 0.2, 0.024, 'redwheel', { seg: 18, sides: 6, spoke: 4 });
  m.drips.push({ p: V(rx, 0.55, 0.9), r: 0.2, len: 0.6 });

  // drop leg from the big pipe down into the ground at the back
  m.add(sweep(bendPath([V(-0.78, on1 + 0.235, -0.37), V(-0.78, on1 + 0.235, -0.84), V(-0.78, 0.02, -0.84)], 0.24, 4), 0.13, 12, 'oxide'));
  flange(m, V(-0.78, 0.85, -0.84), Y, 0.13, { faces: [1], seg: 14 });
  flange(m, V(-0.78, 0.03, -0.84), Y, 0.13, { faces: [1], seg: 14, thick: 0.06 });
  m.drips.push({ p: V(-0.78, 0.83, -0.84), r: 0.24, len: 0.9 });

  // small bore line clipped along the front columns, with a tap
  m.add(sweep(bendPath([V(-1.95, 0.72, 0.83), V(-0.2, 0.72, 0.83), V(-0.2, 0.02, 0.83)], 0.1, 3), 0.038, 7, 'sage'));
  for (const x of [-1.9, -CX, -0.42]) m.add(box(0.06, 0.11, 0.13, 'iron', 0.008), V(x, 0.72, 0.79), null, 'clip');
  flange(m, V(-0.2, 0.025, 0.83), Y, 0.038, { faces: [1], bolts: 4, seg: 12, thick: 0.04 });
  m.add(cyl(0.05, 0.11, 10, 'valvebody'), V(-0.82, 0.665, 0.83));
  handwheel(m, V(-0.82, 0.83, 0.83), Y, 0.085, 0.013, 'redwheel', { spokes: 3, seg: 14, sides: 5, spoke: 4 });

  // gauge on the grey line
  m.add(cyl(0.025, 0.2, 8, 'bolt'), V(-0.33, on1 + 0.26, 0.17));
  m.add(cyl(0.045, 0.06, 8, 'brass'), V(-0.33, on1 + 0.27, 0.17));
  gauge(m, V(-0.33, on1 + 0.56, 0.19), 0.125, 0, 18);

  // junction box with conduit on the front left column
  m.add(box(0.27, 0.36, 0.13, 'sage', 0.02), V(-CX, 1.63, CZ + 0.13));
  m.add(box(0.2, 0.28, 0.015, 'grey', 0.006), V(-CX, 1.63, CZ + 0.2));
  for (const [bx, by] of [[-1, -1], [1, 1]]) bolt(m, V(-CX + bx * 0.075, 1.63 + by * 0.11, CZ + 0.207), Z, 0.014);
  m.add(sweep(bendPath([V(-CX, 1.45, CZ + 0.12), V(-CX, 0.05, CZ + 0.12)], 0.1), 0.022, 7, 'iron'));

  return { m, height: 3, size: [3.95, 3, 2.12], aoDist: 0.55 };
}

// ------------------------------------------------------------------ coolant valve
function coolantValve() {
  const m = new Model();
  const bx = -0.2, by = 0.66, R = 0.15;
  const c = V(bx, by, 0);
  // body: a fat cast ball between two bolted flanges
  m.add(lathe([[R, -0.34], [R * 1.12, -0.3], [R * 1.55, -0.24], [R * 1.92, -0.13], [R * 2.02, 0], [R * 1.92, 0.13], [R * 1.55, 0.24], [R * 1.12, 0.3], [R, 0.34]], 32, 'valvebody', { density: 1.2 }), c, along(Z));
  for (const s of [-1, 1]) {
    flange(m, V(bx, by, s * 0.37), Z, R, { faces: [-s], bolts: 8, seg: 28, thick: 0.055, outer: 0.255 });
    flange(m, V(bx, by, s * 0.426), Z, R, { faces: [s], bolts: 8, seg: 28, thick: 0.05, outer: 0.255 });
  }
  m.add(lathe([[0.284, -0.028], [0.318, -0.028], [0.33, -0.014], [0.33, 0.014], [0.318, 0.028], [0.284, 0.028]], 32, 'iron'), c, along(Z));
  // back run into the wall
  m.add(pipe(V(bx, by, -0.43), V(bx, by, -0.875), R, 22, 'oxide'));
  flange(m, V(bx, by, -0.875), Z, R, { faces: [1], bolts: 8, seg: 28, thick: 0.05, outer: 0.265 });
  // front run elbowing down into the floor
  m.add(sweep(bendPath([V(bx, by, 0.43), V(bx, by, 0.7), V(bx, 0.02, 0.7)], 0.2, 8), R, 22, 'oxide'));
  flange(m, V(bx, 0.29, 0.7), Y, R, { faces: [1, -1], bolts: 6, seg: 24, outer: 0.215 });
  flange(m, V(bx, 0.028, 0.7), Y, R, { faces: [1], bolts: 6, seg: 24, thick: 0.055, outer: 0.2 });
  m.drips.push({ p: V(bx, 0.27, 0.7), r: 0.24, len: 0.4 }, { p: V(bx, by - 0.2, 0.4), r: 0.27, len: 0.6 }, { p: V(bx, by - 0.2, -0.4), r: 0.27, len: 0.6 });

  // saddle and pedestal under the body
  m.add(box(0.4, 0.04, 0.36, 'iron', 0.012), V(bx, 0.02, 0));
  for (const x of [-1, 1]) for (const z of [-1, 1]) bolt(m, V(bx + x * 0.15, 0.04, z * 0.13), Y, 0.024);
  m.add(box(0.13, 0.34, 0.13, 'frame', 0.012), V(bx, 0.2, 0));
  for (const s of [-1, 1]) m.add(box(0.014, 0.19, 0.11, 'frame', 0.005), V(bx + s * 0.1, 0.11, 0), new THREE.Euler(0, 0, s * 0.45), 'rib');
  m.add(box(0.36, 0.05, 0.22, 'iron', 0.012), V(bx, 0.375, 0));

  // side plug
  m.add(cyl(0.11, 0.11, 20, 'valvebody'), V(bx - 0.25, by, 0), along(V(-1, 0, 0)));
  flange(m, V(bx - 0.362, by, 0), X, 0.08, { faces: [-1], bolts: 6, seg: 20, thick: 0.04, outer: 0.14 });

  // spindle, yoke and the big blue wheel on +x
  m.add(cyl(0.135, 0.1, 24, 'valvebody'), V(bx + 0.27, by, 0), along(X));
  flange(m, V(bx + 0.37, by, 0), X, 0.085, { faces: [1], bolts: 6, seg: 24, thick: 0.045, outer: 0.165 });
  for (const s of [-1, 1]) m.add(sweep(bendPath([V(bx + 0.36, by + s * 0.12, 0), V(0.36, by + s * 0.085, 0), V(0.45, by + s * 0.045, 0)], 0.05), 0.022, 8, 'valvebody'));
  m.add(cyl(0.06, 0.07, 16, 'valvebody'), V(0.42, by, 0), along(X));
  m.add(cyl(0.03, 0.22, 12, 'bolt'), V(0.32, by, 0), along(X));
  handwheel(m, V(0.54, by, 0), X, 0.47, 0.046, 'bluewheel', { spokes: 6, seg: 48, sides: 12 });

  // bonnet and gauge on top
  m.add(lathe([[0.15, 0], [0.135, 0.07], [0.09, 0.11], [0.08, 0.17], [0.1, 0.18], [0.1, 0.215], [0.05, 0.235], [0.035, 0.26]], 24, 'valvebody'), V(bx, by + 0.27, 0));
  for (let i = 0; i < 6; i++) bolt(m, V(bx + Math.cos(i * 1.047) * 0.135, by + 0.335, Math.sin(i * 1.047) * 0.135), Y, 0.018);
  m.add(cyl(0.024, 0.18, 10, 'brass'), V(bx, by + 0.5, 0));
  m.add(cyl(0.042, 0.035, 6, 'brass', { shade: 'flat' }), V(bx, by + 0.54, 0));
  gauge(m, V(bx, 1.245, 0.02), 0.155);

  return { m, height: 1.4, size: [1.234, 1.4, 1.8], aoDist: 0.4 };
}

// ------------------------------------------------------------------ explosive barrel
function explosiveBarrel() {
  const m = new Model();
  const R = 0.568;
  const rib = (y) => [[R, y - 0.04], [R + 0.022, y - 0.022], [R + 0.03, y - 0.006], [R + 0.03, y + 0.006], [R + 0.022, y + 0.022], [R, y + 0.04]];
  const wall = (a, b, n) => Array.from({ length: n }, (_, i) => [R, a + ((b - a) * (i + 1)) / (n + 1)]);
  const profile = [
    [0, 0.025], [0.53, 0.025], [0.545, 0.002], [0.585, 0], [0.6, 0.018], [0.598, 0.04], [R, 0.065],
    ...wall(0.065, 0.3, 3), ...rib(0.345), ...wall(0.385, 0.71, 5), ...rib(0.75), ...wall(0.79, 1.02, 3),
    [R, 1.025], [0.598, 1.048], [0.6, 1.078], [0.588, 1.098], [0.565, 1.1], [0.552, 1.085], [0.545, 1.052], [0.525, 1.042], [0.39, 1.046], [0.37, 1.062], [0.34, 1.064], [0, 1.072],
  ];
  const body = lathe(profile, 48, 'barrel');
  // a few real dents
  const dents = [[0.6, 0.55, 0.19, 0.028], [2.9, 0.88, 0.14, 0.022], [4.4, 0.2, 0.15, 0.02]];
  const dent = (a, y) => {
    let k = 0;
    for (const [at, cy, size, depth] of dents) {
      const da = Math.atan2(Math.sin(a - at), Math.cos(a - at)) * R;
      const d = Math.hypot(da, y - cy) / size;
      if (d < 1) k += depth * (1 - d * d) ** 2;
    }
    return k;
  };
  for (const c of body)
    c.pos.forEach((p, i) => {
      const r = Math.hypot(p.x, p.z);
      if (r < 0.5 || p.y < 0.06 || p.y > 1.02) return;
      const a = Math.atan2(p.z, p.x), k = dent(a, p.y);
      const dy = (dent(a, p.y + 0.01) - dent(a, p.y - 0.01)) / 0.02;
      const da = (dent(a + 0.01, p.y) - dent(a - 0.01, p.y)) / 0.02 / r;
      c.nrm[i] = c.nrm[i].clone().add(V(-Math.sin(a) * da, dy, Math.cos(a) * da)).normalize();
      c.pos[i] = V(p.x * (1 - k / r), p.y, p.z * (1 - k / r));
    });
  m.add(body);
  // bungs, carry handles and the clamp ring lever
  for (const [a, rad, r] of [[0.7, 0.24, 0.085], [3.7, 0.27, 0.05]]) {
    const p = V(Math.cos(a) * rad, 1.066, Math.sin(a) * rad);
    m.add(lathe([[r * 1.25, 0], [r * 1.25, 0.008], [r, 0.012], [r, 0.028], [r * 0.9, 0.033], [0, 0.033]], 20, 'iron'), p);
    m.add(lathe([[r * 0.55, 0], [r * 0.55, 0.016], [0, 0.016]], 6, 'bolt', { shade: 'flat' }), p.clone().add(V(0, 0.033, 0)));
  }
  for (const a of [2.0, 5.2]) {
    const dir = V(Math.cos(a), 0, Math.sin(a)), side = V(-dir.z, 0, dir.x);
    const at = (k, out, y) => dir.clone().multiplyScalar(out).addScaledVector(side, k).setY(y);
    m.add(sweep(bendPath([at(-0.1, 0.43, 1.055), at(-0.09, 0.43, 1.095), at(0.09, 0.43, 1.095), at(0.1, 0.43, 1.055)], 0.035), 0.014, 8, 'iron'));
  }
  const lever = V(R + 0.02, 1.035, 0);
  m.add(box(0.03, 0.1, 0.07, 'iron', 0.01), lever.clone().add(V(0, -0.02, 0)));
  m.add(sweep(bendPath([V(0.595, 1.07, -0.14), V(0.6, 1.0, -0.02), V(0.6, 0.99, 0.11)], 0.04), 0.014, 8, 'iron'));
  bolt(m, V(0.605, 1.02, 0.0), X, 0.02);
  m.drips.push({ p: V(0.39, 1.0, 0.44), r: 0.22, len: 0.8 }, { p: V(-0.55, 1.02, -0.16), r: 0.2, len: 0.55 });
  return { m, height: 1.1, size: [1.21, 1.1, 1.2], aoDist: 0.35 };
}

/** Red drum paint with the hazard band and two flame placards. */
function barrelPaint(t, model) {
  const { p, n } = t;
  const side = Math.abs(n.y) < 0.55 && Math.hypot(p.x, p.z) > 0.52;
  let color = rgb(0x9c2419);
  let chip = 0.72;
  if (side && p.y > 0.43 && p.y < 0.665) {
    const a = Math.atan2(p.z, p.x);
    const stripe = (((a * 0.568 + p.y) / 0.19) % 1 + 1) % 1;
    color = stripe < 0.5 ? rgb(0xd9a41c) : rgb(0x17120f);
    for (const centre of [Math.PI / 2, -Math.PI / 2]) {
      const u = Math.atan2(Math.sin(a - centre), Math.cos(a - centre)) * -0.568, v = p.y - 0.548;
      const d = Math.abs(u) + Math.abs(v);
      if (Math.abs(u) < 0.19) color = d < 0.2 ? rgb(0x17120f) : Math.abs(u) < 0.175 ? rgb(0x9c2419) : color;
      if (d < 0.185) color = rgb(0xe2b123);
      if (d < 0.168) color = d > 0.152 ? rgb(0x17120f) : rgb(0xe2b123);
      // flame: a round base with three tongues
      const body = Math.hypot(u, (v + 0.035) * 1.15) < 0.052;
      const tongue = (du, h, w) => v > -0.035 && v < h && Math.abs(u - du - Math.sin((v + 0.035) * 26) * 0.008) < w * (1 - (v + 0.035) / (h + 0.035));
      if (body || tongue(0.0, 0.11, 0.05) || tongue(-0.035, 0.055, 0.03) || tongue(0.036, 0.065, 0.03)) color = rgb(0x1a100c);
      if (Math.hypot(u, (v + 0.052) * 1.1) < 0.022) color = rgb(0xe2b123);
      if (Math.abs(v + 0.098) < 0.008 && Math.abs(u) < 0.045) color = rgb(0x17120f);
    }
  }
  return steel(t, model, { color, rust: 0.62, chip, rough: 0.55, metal: 0.2, dirt: 0.36, weather: 0.9 });
}

// ------------------------------------------------------------------ spore nest
/** Swollen egg-shaped pod with a puckered mouth. Local +y is the pod axis, base at y = 0. */
function pod(r, h, seed, { seg = 19, rows = 13, mouth = true, mat = 'pod' } = {}) {
  const rand = rng(seed);
  const ribs = 5 + Math.floor(rand() * 3), phase = rand() * 7;
  const prof = (v) => {
    if (mouth && v > 0.86) {
      // shoulder, lip and the hollow inside
      const k = (v - 0.86) / 0.14;
      const pts = [[0.48, 0.9], [0.36, 0.97], [0.26, 0.975], [0.17, 0.92], [0.02, 0.84]];
      const i = Math.min(3, Math.floor(k * 4)), f = k * 4 - i;
      return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f];
    }
    const k = mouth ? v / 0.86 : v;
    const ang = -1.25 + k * (mouth ? 2.28 : 2.82);
    return [Math.cos(ang) * (1 - 0.08 * Math.sin(ang)), ((Math.sin(ang) + 0.949) / (mouth ? 1.806 : 1.949)) * (mouth ? 0.9 : 1)];
  };
  const c = { pos: [], nrm: [], st: [], tri: [], mat, density: 1 };
  const grid = [];
  for (let i = 0; i <= rows; i++) {
    const v = i / rows;
    const [pr, py] = prof(v);
    const row = [];
    for (let j = 0; j <= seg; j++) {
      const a = ((j % seg) / seg) * Math.PI * 2;
      const rib = 1 + 0.075 * Math.pow(Math.abs(Math.sin((a * ribs) / 2 + phase + Math.sin(v * 5) * 0.4)), 0.5) * (1 - v * 0.4) - 0.04;
      const lump = 1 + 0.2 * (fbm(Math.cos(a) * 2.2 + seed, v * 4, Math.sin(a) * 2.2) - 0.5);
      const rr = i === rows ? 0 : r * pr * rib * lump;
      c.pos.push(V(rr * Math.cos(a), py * h, -rr * Math.sin(a)));
      c.nrm.push(V());
      c.st.push([(j / seg) * Math.PI * 2 * r * 0.85, v * (h + r)]);
      row.push(c.pos.length - 1);
    }
    grid.push(row);
  }
  // smooth normals from the faces, shared across the seam
  const acc = grid.map(() => Array.from({ length: seg }, () => V()));
  const faces = [];
  for (let i = 0; i < rows; i++)
    for (let j = 0; j < seg; j++)
      for (const [a, b, d] of [[[i, j], [i, j + 1], [i + 1, j + 1]], [[i, j], [i + 1, j + 1], [i + 1, j]]]) {
        const [A, B, C] = [a, b, d].map(([x, y]) => c.pos[grid[x][y]]);
        const fn = B.clone().sub(A).cross(C.clone().sub(A));
        if (fn.lengthSq() < 1e-14) continue;
        for (const [x, y] of [a, b, d]) acc[x][y % seg].add(fn);
        faces.push([grid[a[0]][a[1]], grid[b[0]][b[1]], grid[d[0]][d[1]], 0]);
      }
  for (let i = 0; i <= rows; i++) for (let j = 0; j <= seg; j++) c.nrm[grid[i][j]] = i === 0 ? V(0, -1, 0) : acc[i][j % seg].clone().normalize();
  c.tri = faces;
  return [c];
}

function sporeNest() {
  const m = new Model();
  const rand = rng(20260);
  const place = (r, h, ang, rad, y, lean, seed, opts) => {
    const dir = V(Math.cos(ang), 0, Math.sin(ang));
    const axis = V(0, 1, 0).addScaledVector(dir, lean).normalize();
    const at = dir.clone().multiplyScalar(rad).setY(y);
    m.add(pod(r, h, seed, opts), at, along(axis));
  };
  // the pillar (and the spore vent's own pod) stand in the middle: the big pods ring it
  const big = [
    [0.4, 0.95, 0.15, 0.66, 0.34],
    [0.34, 0.72, 1.2, 0.8, 0.5],
    [0.36, 1.55, 2.1, 0.62, 0.1],
    [0.42, 0.86, 3.15, 0.76, 0.42],
    [0.3, 1.18, 4.05, 0.64, 0.2],
    [0.39, 0.78, 4.95, 0.76, 0.48],
    [0.29, 0.62, 5.75, 0.86, 0.55],
  ];
  big.forEach(([r, h, a, rad, lean], i) => place(r, h, a, rad, 0.0, lean, 11 + i * 7, {}));
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + 0.55 + rand() * 0.3, r = 0.12 + rand() * 0.07;
    place(r, r * (1.7 + rand() * 0.6), a, 0.98 + rand() * 0.1, -0.02, 0.6, 200 + i, { seg: 11, rows: 8, mouth: i % 3 === 0, mat: 'bud' });
  }
  place(0.6, 0.22, 0, 0, -0.04, 0, 5, { seg: 18, rows: 6, mouth: false, mat: 'mound' });
  // tendrils crawling over the floor
  const ends = 16;
  for (let i = 0; i < ends; i++) {
    const a = (i / ends) * Math.PI * 2 + (i % 4 === 0 ? 0 : (rand() - 0.5) * 0.3);
    const reach = i % 4 === 0 ? 1.29 : 1.02 + rand() * 0.22;
    const bendA = (rand() - 0.5) * 0.7;
    const at = (rad, da, y) => V(Math.cos(a + da) * rad, y, Math.sin(a + da) * rad);
    const path = new THREE.CatmullRomCurve3([at(0.34, -bendA, 0.3), at(0.62, -bendA * 0.5, 0.17), at(reach * 0.72, bendA * 0.6, 0.045), at(reach * 0.88, bendA * 0.2, 0.05), at(reach, 0, 0.012)]).getPoints(13);
    const thick = 0.1 + rand() * 0.05;
    m.add(sweep(path, (t) => thick * (1 - t * 0.86), 7, 'root', { chunk: 3 }));
  }
  // and a few climbing the pillar
  for (let i = 0; i < 4; i++) {
    const a0 = i * 1.7 + 0.6, turn = i % 2 ? 1.5 : -1.3, top = 0.75 + rand() * 0.55;
    const path = new THREE.CatmullRomCurve3(Array.from({ length: 6 }, (_, k) => {
      const t = k / 5, a = a0 + turn * t, rad = 0.5 - 0.09 * t + (k === 0 ? 0.3 : 0);
      return V(Math.cos(a) * rad, 0.1 + top * t, Math.sin(a) * rad);
    })).getPoints(18);
    m.add(sweep(path, (t) => 0.05 * (1 - t * 0.8), 6, 'root', { chunk: 3 }));
  }
  return { m, height: 1.6, size: [2.58, 1.6, 2.58], aoDist: 0.5 };
}

function organic(t) {
  const { p, n, ao, mat, st } = t;
  const big = fbm(p.x * 2.6, p.y * 2.6 + 9, p.z * 2.6);
  const mid = fbm(p.x * 8 + 2, p.y * 8, p.z * 8);
  const fine = noise(p.x * 40, p.y * 40, p.z * 40);
  const moss = t.tex('fungal_moss', 1.1);
  const rootLum = t.lum('root_mat', 0.9);
  // veins: thin ridges of a warped noise field
  const w = fbm(p.x * 3 + 7, p.y * 3, p.z * 3);
  const vein = 1 - smooth(0.012, 0.06, Math.abs(fbm(p.x * 5.5 + w * 2, p.y * 3.6 + w * 2, p.z * 5.5) - 0.5));
  const fineVein = 1 - smooth(0.01, 0.045, Math.abs(noise(p.x * 17 + w * 3, p.y * 13, p.z * 17) - 0.5));
  let c, rough, h, emit = null;
  if (mat === 'root') {
    c = mix(rgb(0x45432a), rgb(0x7a8a4c), smooth(0.35, 0.7, big)).map((v) => v * (0.65 + 0.4 * rootLum));
    c = mix(c, rgb(0x7f9a48), vein * 0.25);
    rough = 0.72;
    h = 0.004 * fbm(p.x * 26, p.y * 9, p.z * 26) + 0.001 * fine;
  } else {
    const top = smooth(0.15, 1.25, p.y + (big - 0.5) * 0.6);
    c = mix(rgb(0x335c24), rgb(0x86a93e), top);
    if (mat === 'mound') c = mix(rgb(0x1f3418), rgb(0x3d5a26), mid);
    c = mix(c, c.map((v, i) => v * 0.45 + moss[i] * 0.75), smooth(0.45, 0.75, mid) * 0.65);
    c = mix(c, rgb(0x173016), Math.max(vein, fineVein * 0.55) * 0.85);
    // pale blisters
    const blister = smooth(0.72, 0.8, noise(p.x * 13 + 3, p.y * 13, p.z * 13)) * (1 - vein);
    c = mix(c, rgb(0xc2d66c), blister * 0.8);
    // the mouth is dark inside with a glowing throat
    let throat = 0;
    if (mat === 'pod') {
      const v = st[1];
      throat = smooth(0.965, 0.99, v / t.vmax);
      const lip = smooth(0.86, 0.9, v / t.vmax) * (1 - smooth(0.93, 0.95, v / t.vmax));
      c = mix(c, rgb(0xb7a94e), lip * 0.7);
      c = mix(c, rgb(0x14220f), smooth(0.935, 0.965, v / t.vmax));
    }
    rough = 0.36 + 0.3 * mid + 0.2 * vein;
    h = 0.006 * vein + 0.002 * fineVein + 0.007 * blister + 0.002 * mid + 0.0008 * fine;
    const glow = Math.max(blister * smooth(0.5, 0.7, big), throat);
    emit = [glow * 0.45, glow * 1.0, glow * 0.45];
    if (throat) c = mix(c, rgb(0x9dff8a), throat * 0.6);
  }
  const low = smooth(0.16, 0.0, p.y);
  c = mix(c, rgb(0x231d10), low * 0.6);
  c = c.map((v) => v * (0.34 + 0.66 * ao));
  return { c, rough: clamp(rough + Math.max(0, -n.y) * 0.1), metal: 0, h, emit };
}

// ------------------------------------------------------------------ build
const PROPS = {
  pipe_cluster: { file: 'environment/pipe_cluster.glb', make: pipeCluster, size: 1024, quality: 72 },
  coolant_valve: { file: 'props/coolant_valve.glb', make: coolantValve, size: 1024, quality: 72 },
  explosive_barrel: { file: 'props/explosive_barrel.glb', make: explosiveBarrel, size: 1024, quality: 72 },
  spore_nest: { file: 'props/spore_nest.glb', make: sporeNest, size: 512, quality: 80, emissive: [0.55, 0.9, 0.55] },
};

function painter(t, model) {
  const [kind, arg] = t.mat.split(':');
  if (kind === 'dial') return dial(t, Number(arg));
  if (kind === 'barrel') return barrelPaint(t, model);
  if (kind === 'pod' || kind === 'bud' || kind === 'root' || kind === 'mound') return organic(t);
  return steel(t, model, PALETTE[kind]);
}

const names = process.argv.slice(2);
for (const name of names.length ? names : Object.keys(PROPS)) {
  const spec = PROPS[name];
  const { m, height, size, aoDist } = spec.make();
  m.normalise(height);
  const got = m.bounds().getSize(V());
  for (const [i, v] of [got.x, got.y, got.z].entries())
    if (Math.abs(v / size[i] - 1) > 0.05) console.warn(`${name}: size ${'xyz'[i]} ${v.toFixed(3)} wanted ${size[i]}`);
  // chart height of each pod, for the mouth colouring
  const vmax = new Map(m.parts.map((c) => [c, Math.max(...c.st.map((s) => s[1]))]));
  const maps = await bake(m, (t, model) => painter(t.mat === 'pod' && t.vmax === undefined ? Object.assign(t, { vmax: vmax.get(t.chart) }) : t, model), {
    size: spec.size, small: 512, aoDist, textures: ['steel_plating', 'industrial_grit', 'fungal_moss', 'root_mat'],
  });
  const file = path.join(root, 'public/assets', spec.file);
  await writeGlb(file, name, m, maps, spec);
  const lods = await relod(file);
  const err = [];
  for (const l of lods) err.push((await uvError(file, l.file)).toFixed(4));
  console.log(
    `${name}: ${m.triangles} tris, LOD ${lods.map((l) => l.tris).join('/')} (uv error ${err.join('/')}), ` +
      `size ${got.x.toFixed(2)} x ${got.y.toFixed(2)} x ${got.z.toFixed(2)}, ${[file, ...lods.map((l) => l.file)].map((f) => `${(fs.statSync(f).size / 1024).toFixed(0)} KB`).join(' + ')}, ${maps.density.toFixed(0)} texels/m`,
  );
}
