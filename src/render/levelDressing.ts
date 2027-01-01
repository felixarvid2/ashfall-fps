/**
 * Builds the kit and edge pieces, ground banks, roots and decals into a few merged meshes per material and map chunk,
 * and drops the small stuff at long range.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { LevelDef } from '../content/levelTypes';
import { chamferData } from './boxForm';
import { planEdges } from './edgeKit';
import { decalGeometry, planDecals, type Quad } from './levelDecals';
import { pileGeometry, planGround, planRoots } from './groundDecor';
import { makeDecalAtlas } from './textures';
import { planSignFrames } from './signFrames';
import { planKit, type KitMat, type Piece } from './wallKit';
import { makeSite, rng } from './wallPlan';

/** Merge cell (m): small enough to cull what is behind the player, big enough to keep the draw count low. */
const CHUNK = 88;
/** Ground banks, thin steel and decals further off than this (to the chunk's edge) are not worth their draw call. */
const DETAIL_RANGE = 45;
const DECAL_RANGE = 65;
/** Past this a rib's or crown's shadow is a few pixels: the chunk stays drawn but leaves the shadow passes. */
const SHADOW_RANGE = 24;
/** Ribs, crowns and rocks this far off are lost in the haze. */
const BULK_RANGE = 130;
/** Under a Vaults roof the outdoors is only seen through a doorway. */
const ROOFED_RANGE = 30;
/** The bulky materials: their ribs, crowns and rocks cast sun shadows and never drop out. */
const CASTERS = new Set<KitMat>(['concrete', 'ash']);

const WIDTHS = new Map<number, Float32Array>();
function bevel(r: number): Float32Array {
  let w = WIDTHS.get(r);
  if (!w) WIDTHS.set(r, (w = new Float32Array(12).fill(r)));
  return w;
}

/** A shape once, at unit size: every sharp box, pipe and rock of a level is a scaled copy. */
interface Template {
  pos: ArrayLike<number>;
  nor: ArrayLike<number>;
  /** Shared by every copy: merging only reads it. */
  index: THREE.BufferAttribute;
  /** Rocks: which corner each vertex is, so the facets stay joined when it is jittered. */
  corner?: number[];
}

const TEMPLATES = new Map<string, Template>();
function template(key: string, make: () => Template): Template {
  let t = TEMPLATES.get(key);
  if (!t) TEMPLATES.set(key, (t = make()));
  return t;
}

const solidShape = (g: THREE.BufferGeometry): Template => {
  const pos = g.getAttribute('position').array, nor = g.getAttribute('normal').array;
  const index = g.index ? Array.from(g.index.array) : Array.from({ length: pos.length / 3 }, (_, i) => i);
  g.dispose();
  return { pos, nor, index: new THREE.Uint16BufferAttribute(index, 1) };
};

/** Detail -1 is a block: eight corners, twelve faces. */
const rockShape = (detail: number): Template => {
  const t = solidShape(detail < 0 ? new THREE.BoxGeometry(1, 1, 1).toNonIndexed() : new THREE.IcosahedronGeometry(0.5, detail));
  const seen = new Map<string, number>();
  t.corner = [];
  for (let i = 0; i < t.pos.length; i += 3) {
    const key = `${t.pos[i]!.toFixed(3)},${t.pos[i + 1]!.toFixed(3)},${t.pos[i + 2]!.toFixed(3)}`;
    let k = seen.get(key);
    if (k === undefined) seen.set(key, (k = seen.size));
    t.corner.push(k);
  }
  return t;
};

/** A rock's own corners (squared-off a little: strata and blocks rather than balls; never past the piece's extents). */
function lump(p: Piece): Template {
  // rubble laid by the hundred is split blocks; scrap-sized lumps need no more than twenty faces
  const detail = p.coarse ? -1 : Math.max(p.w, p.h, p.d) < 0.45 ? 0 : 1;
  const t = template(`rock${detail}`, () => rockShape(detail));
  const rand = rng(p.seed * 1000);
  const jit: number[] = [];
  const pos = new Float32Array(t.pos.length), nor = new Float32Array(t.pos.length);
  for (let i = 0; i < pos.length; i++) {
    const c = t.corner![(i / 3) | 0]!;
    // a block's corners are only ever pulled in, each axis on its own
    const k = detail < 0 ? (jit[c * 3 + (i % 3)] ??= (0.6 + rand() * 0.4) / 1.35) : (jit[c] ??= 0.45 + rand() * 0.95);
    pos[i] = THREE.MathUtils.clamp(t.pos[i]! * k * 1.35, -0.5, 0.5) * (i % 3 === 0 ? p.w : i % 3 === 1 ? p.h : p.d);
  }
  // flat facets
  for (let f = 0; f < pos.length; f += 9) {
    const ux = pos[f + 3]! - pos[f]!, uy = pos[f + 4]! - pos[f + 1]!, uz = pos[f + 5]! - pos[f + 2]!;
    const vx = pos[f + 6]! - pos[f]!, vy = pos[f + 7]! - pos[f + 1]!, vz = pos[f + 8]! - pos[f + 2]!;
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    const l = Math.hypot(x, y, z) || 1;
    for (let v = 0; v < 9; v += 3) nor.set([x / l, y / l, z / l], f + v);
  }
  return { pos, nor, index: t.index };
}

const EULER = new THREE.Euler();
const TURN = new THREE.Matrix4();

/** A piece as world-space triangles with metre UVs and the host wall's `aEdge`. */
export function pieceGeometry(p: Piece, tile: number, chamfer = true): THREE.BufferGeometry {
  let t: Template;
  // the template's size: rocks and chamfered boxes are already built to measure
  let sx = 1, sy = 1, sz = 1;
  if (p.shape === 'rock') t = lump(p);
  else if (p.shape === 'pipe') {
    t = template('pipe', () => solidShape(new THREE.CylinderGeometry(0.5, 0.5, 1, 8).rotateZ(Math.PI / 2)));
    [sx, sy, sz] = [p.w, p.h, p.h];
  } else {
    const thin = Math.min(p.w, p.h, p.d);
    // slivers stay sharp: their chamfer would be subpixel
    const r = !chamfer || thin < 0.12 ? 0 : Math.round(Math.min(0.035, thin * 0.2) * 1000) / 1000;
    const make = (size: THREE.Vector3Like): Template => {
      const d = chamferData(size, bevel(r));
      return { pos: d.position, nor: d.normal, index: new THREE.Uint16BufferAttribute(d.index, 1) };
    };
    if (r) t = make({ x: p.w, y: p.h, z: p.d });
    else {
      t = template('box', () => make({ x: 1, y: 1, z: 1 }));
      [sx, sy, sz] = [p.w, p.h, p.d];
    }
  }
  const e = TURN.makeRotationFromEuler(EULER.set(p.tilt, p.yaw, p.roll, 'YXZ')).elements;
  const n = t.pos.length;
  const pos = new Float32Array(n), nor = new Float32Array(n);
  for (let i = 0; i < n; i += 3) {
    const x = t.pos[i]! * sx, y = t.pos[i + 1]! * sy, z = t.pos[i + 2]! * sz;
    const nx = t.nor[i]!, ny = t.nor[i + 1]!, nz = t.nor[i + 2]!;
    pos[i] = e[0]! * x + e[4]! * y + e[8]! * z + p.x;
    pos[i + 1] = e[1]! * x + e[5]! * y + e[9]! * z + p.y;
    pos[i + 2] = e[2]! * x + e[6]! * y + e[10]! * z + p.z;
    nor[i] = e[0]! * nx + e[4]! * ny + e[8]! * nz;
    nor[i + 1] = e[1]! * nx + e[5]! * ny + e[9]! * nz;
    nor[i + 2] = e[2]! * nx + e[6]! * ny + e[10]! * nz;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setIndex(t.index);
  worldAttributes(g, tile, p.y0, p.y1);
  return g;
}

/** Planar UVs by the facing of each vertex, matching the level boxes, and `aEdge` against [y0, y1]. */
function worldAttributes(g: THREE.BufferGeometry, tile: number, y0: number, y1: number): void {
  const pos = g.getAttribute('position').array, nor = g.getAttribute('normal').array;
  const count = pos.length / 3;
  const uv = new Float32Array(count * 2), edge = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const x = pos[i * 3]!, y = pos[i * 3 + 1]!, z = pos[i * 3 + 2]!;
    const ax = Math.abs(nor[i * 3]!), ay = Math.abs(nor[i * 3 + 1]!), az = Math.abs(nor[i * 3 + 2]!);
    uv[i * 2] = (ay >= ax && ay >= az ? x : ax >= az ? z : x) / tile;
    uv[i * 2 + 1] = (ay >= ax && ay >= az ? z : y) / tile;
    edge[i * 2] = y - y0;
    edge[i * 2 + 1] = Math.max(0, y1 - y);
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('aEdge', new THREE.BufferAttribute(edge, 2));
}

interface Bin {
  geos: THREE.BufferGeometry[];
  mat: KitMat;
}

interface Chunk {
  mesh: THREE.Mesh;
  range: number;
  casts: boolean;
}

export interface DressingMaterials {
  material(m: KitMat): THREE.Material;
  tile(m: KitMat): number;
}

export class LevelDressing {
  readonly group = new THREE.Group();
  private chunks: Chunk[] = [];
  private decalMat: THREE.MeshStandardMaterial | null = null;
  private roofs: LevelDef['boxes'] = [];

  constructor() {
    this.group.name = 'level:dressing';
  }

  clear(): void {
    for (const c of this.chunks) c.mesh.geometry.dispose();
    this.chunks = [];
    this.roofs = [];
    this.group.clear();
    this.decalMat?.map?.dispose();
    this.decalMat?.dispose();
    this.decalMat = null;
  }

  build(level: LevelDef, mats: DressingMaterials): void {
    this.clear();
    this.roofs = level.boxes.filter((b) => b.mat === 'vault_roof' && !b.yaw && !b.pitch);
    const site = makeSite(level);
    const kit = planKit(site);
    const ground = planGround(site);
    const edges = planEdges(site);
    const bins = new Map<string, Bin>();
    const add = (mat: KitMat, x: number, z: number, geo: THREE.BufferGeometry): void => {
      const key = `${mat}|${Math.floor(x / CHUNK)},${Math.floor(z / CHUNK)}`;
      let bin = bins.get(key);
      if (!bin) bins.set(key, (bin = { geos: [], mat }));
      bin.geos.push(geo);
    };
    // only the masonry and rock are big enough on screen for a chamfer to be worth 44 triangles a box
    for (const p of [...kit.pieces, ...edges.pieces, ...ground.scrap]) add(p.mat, p.x, p.z, pieceGeometry(p, mats.tile(p.mat), CASTERS.has(p.mat)));
    for (const p of ground.piles) add(p.mat, p.rows[0]![0]!, p.rows[0]![2]!, pileGeometry(p, mats.tile(p.mat)));
    for (const curve of planRoots(site)) {
      const at = curve.getPoint(0);
      const g = new THREE.TubeGeometry(curve, 14, 0.06, 5);
      worldAttributes(g, mats.tile('roots'), -8, 16);
      add('roots', at.x, at.z, g);
    }
    for (const bin of bins.values()) {
      const cast = CASTERS.has(bin.mat);
      // rust carries container ribs and cabinets, which should not pop in close by
      this.mesh(bin.geos, mats.material(bin.mat), cast, cast ? BULK_RANGE : bin.mat === 'rust' || bin.mat === 'vault_roof' ? DECAL_RANGE + 10 : DETAIL_RANGE, `dressing:${bin.mat}`);
    }
    // signs are readable from afar, so what holds them never drops out
    this.mesh(planSignFrames(level).map((p) => pieceGeometry(p, mats.tile(p.mat), false)), mats.material('rust'), false, Infinity, 'dressing:signs');
    const cells = new Map<string, Quad[]>();
    for (const q of planDecals(site, kit.marks)) {
      const key = `${Math.floor(q.p[0]! / CHUNK)},${Math.floor(q.p[2]! / CHUNK)}`;
      let list = cells.get(key);
      if (!list) cells.set(key, (list = []));
      list.push(q);
    }
    this.decalMat = new THREE.MeshStandardMaterial({ map: makeDecalAtlas(), transparent: true, depthWrite: false, roughness: 0.9, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
    for (const list of cells.values()) {
      const mesh = this.mesh([decalGeometry(list)], this.decalMat, false, DECAL_RANGE, 'dressing:decals');
      // under the hazard discs and other floor glows
      mesh.renderOrder = 1;
    }
  }

  private mesh(geos: THREE.BufferGeometry[], mat: THREE.Material, cast: boolean, range: number, name: string): THREE.Mesh {
    const merged = geos.length === 1 ? geos[0]! : mergeGeometries(geos, false)!;
    if (geos.length > 1) for (const g of geos) g.dispose();
    merged.computeBoundingSphere();
    merged.computeBoundingBox();
    const mesh = new THREE.Mesh(merged, mat);
    mesh.name = name;
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    this.chunks.push({ mesh, range, casts: cast });
    return mesh;
  }

  /** Range culling; `sealed` = deep inside the Vaults, where nothing outdoors can be seen. */
  update(camera: THREE.Vector3, sealed: boolean): void {
    if (!this.group.visible) return;
    let roofed = false;
    for (const b of this.roofs) {
      if (b.pos.y > camera.y && Math.abs(camera.x - b.pos.x) <= b.size.x / 2 && Math.abs(camera.z - b.pos.z) <= b.size.z / 2) roofed = true;
    }
    for (const c of this.chunks) {
      const box = c.mesh.geometry.boundingBox!;
      // flat distance to the chunk's footprint (its sphere would reach far past a long, thin one)
      const d = Math.hypot(Math.max(box.min.x - camera.x, 0, camera.x - box.max.x), Math.max(box.min.z - camera.z, 0, camera.z - box.max.z));
      // the Vaults start at x 36; chunks wholly outside them are never seen from deep inside
      c.mesh.visible = d < (roofed && !sealed && c.range < Infinity ? ROOFED_RANGE : c.range) && !(sealed && box.max.x < 36);
      if (c.casts) c.mesh.castShadow = !roofed && d < SHADOW_RANGE;
    }
  }
}
