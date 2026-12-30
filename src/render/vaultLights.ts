/**
 * Shadow-casting spot lights in the Hydroponic Vaults. `spotShadows` lights exist for as long as the quality level
 * does (the light count is part of every lit material's shader, so it never changes during play); they are only moved
 * between fixed anchors and faded. Indoor props are instanced without shadows (propBatch.ts), so this file keeps its
 * own shadow-only copies of the props around each light: they are drawn into that light's shadow map and nowhere else.
 */
import * as THREE from 'three';
import type { LevelDef, PropDef } from '../content/levelTypes';
import type { AssetLibrary, InstanceLevel } from './assets';
import { ASSETS } from '../content/assets';

/** Where a light can hang: it lights the floor around (x, z) from (lx, ly, lz), off to one side. */
export interface Anchor {
  x: number;
  z: number;
  lx: number;
  ly: number;
  lz: number;
  /** Index of the roof slab (hall) it hangs in. */
  hall: number;
}

export interface Hall {
  x: number;
  z: number;
  w: number;
  d: number;
  /** Underside of the ceiling. */
  h: number;
}

export function vaultHalls(level: LevelDef): Hall[] {
  return level.boxes
    .filter((b) => b.mat === 'vault_roof' && !b.pitch && b.size.y <= 2)
    .map((b) => ({ x: b.pos.x, z: b.pos.z, w: b.size.x, d: b.size.z, h: b.pos.y - b.size.y / 2 }));
}

/** The hall over (x, z), or -1 under open sky. */
export function hallAt(halls: readonly Hall[], x: number, y: number, z: number): number {
  for (let i = 0; i < halls.length; i++) {
    const r = halls[i]!;
    if (y < r.h && Math.abs(x - r.x) <= r.w / 2 && Math.abs(z - r.z) <= r.d / 2) return i;
  }
  return -1;
}

/** A grid of anchors, about 18 m apart, on the lamp grid of every hall that is wide and high enough. */
export function vaultAnchors(halls: readonly Hall[]): Anchor[] {
  const out: Anchor[] = [];
  const snap = (v: number) => Math.round(v / 8 - 0.5) * 8 + 4;
  const clamp = (v: number, c: number, half: number) => THREE.MathUtils.clamp(v, c - half, c + half);
  halls.forEach((r, hall) => {
    if (r.h < 5.5 || Math.min(r.w, r.d) < 8) return;
    const nx = Math.max(1, Math.round(r.w / 18));
    const nz = Math.max(1, Math.round(r.d / 18));
    for (let i = 0; i < nx; i++) {
      for (let k = 0; k < nz; k++) {
        const x = clamp(snap(r.x - r.w / 2 + ((i + 0.5) * r.w) / nx), r.x, r.w / 2 - 3);
        const z = clamp(snap(r.z - r.d / 2 + ((k + 0.5) * r.d) / nz), r.z, r.d / 2 - 3);
        const off = r.h * 0.6;
        out.push({ x, z, lx: clamp(x + off, r.x, r.w / 2 - 1.5), ly: r.h - 0.9, lz: clamp(z + off * 0.55, r.z, r.d / 2 - 1.5), hall });
      }
    }
  });
  return out;
}

/** A light keeps its anchor until another one is this much closer (m). */
const KEEP = 7;

/**
 * Which anchor each of the `current.length` lights should hang at: the nearest to the point of interest, staying put
 * while it is still close to the best, and never two lights on one spot. -1 = none.
 */
export function chooseAnchors(anchors: readonly Anchor[], x: number, z: number, hall: number, current: readonly number[]): number[] {
  const score = (i: number) => {
    const a = anchors[i]!;
    // another hall is behind a wall: only when this one has nothing left
    return Math.hypot(a.x - x, a.z - z) + (a.hall === hall ? 0 : 40);
  };
  const order = anchors.map((_, i) => i).sort((a, b) => score(a) - score(b) || a - b);
  const out = current.map(() => -1);
  const taken = new Set<number>();
  // first the lights that are still well placed, then the rest
  const good = order.slice(0, current.length);
  current.forEach((c, s) => {
    if (c < 0 || taken.has(c) || !anchors[c]) return;
    if (!good.includes(c) && score(c) > score(good[good.length - 1]!) + KEEP) return;
    out[s] = c;
    taken.add(c);
  });
  for (let s = 0; s < out.length; s++) {
    if (out[s]! >= 0) continue;
    const i = order.find((k) => !taken.has(k));
    if (i === undefined) continue;
    out[s] = i;
    taken.add(i);
  }
  return out;
}

const ANGLE = 0.72;
const RANGE = 26;
/** Irradiance wanted on the floor under the anchor; the intensity follows from the distance. */
const FLOOR_LIGHT = 5.5;
const DECAY = 1.2;
/** Seconds to fade out (and in again) when a light moves. */
const FADE = 1.1;
/** Shadow refresh with nothing moving nearby (s): catches doors and late assets. */
const IDLE_REFRESH = 0.5;
/** Props further than this from the anchor (m) cast nothing worth drawing. */
const CASTER_REACH = 13;

interface Caster {
  x: number;
  y: number;
  z: number;
  yaw: number;
  h: number;
  asset: string;
}

interface Slot {
  light: THREE.SpotLight;
  anchor: number;
  next: number;
  fade: number;
  wait: number;
  busy: boolean;
  /** Shadow-only instances around the anchor, one mesh per asset part. */
  meshes: Map<string, THREE.InstancedMesh[]>;
  /** Assets around the anchor whose model has not arrived yet. */
  pending: boolean;
}

export class VaultLights {
  readonly group = new THREE.Group();
  private readonly slots: Slot[] = [];
  private halls: Hall[] = [];
  private anchors: Anchor[] = [];
  private casters: Caster[] = [];
  private sources = new Map<string, InstanceLevel>();
  private assets: AssetLibrary | null = null;
  /** xy: anchor (x, z), z: share of the fill to take away there 0..1, w: radius. Read by the interior shader. */
  readonly fill = { value: [new THREE.Vector4(), new THREE.Vector4()] };
  private readonly dir = new THREE.Vector3();
  /** Seconds until the anchors are picked again. */
  private repick = 0;
  /** Camera is under a Vault roof. */
  inside = false;

  constructor() {
    this.group.name = 'vault:spots';
  }

  setCount(n: number): void {
    while (this.slots.length > n) {
      const s = this.slots.pop()!;
      this.dropMeshes(s);
      this.group.remove(s.light, s.light.target);
      s.light.dispose();
    }
    while (this.slots.length < n) {
      const light = new THREE.SpotLight(0xdcffd8, 0, RANGE, ANGLE, 0.7, DECAY);
      light.castShadow = true;
      light.shadow.mapSize.set(1024, 1024);
      light.shadow.camera.near = 1.5;
      light.shadow.bias = -0.0006;
      light.shadow.normalBias = 0.05;
      light.shadow.radius = 2.5;
      // rendered only on request; once now so the map exists
      light.shadow.autoUpdate = false;
      light.shadow.needsUpdate = true;
      this.group.add(light, light.target);
      this.slots.push({ light, anchor: -1, next: -1, fade: 0, wait: 0, busy: false, meshes: new Map(), pending: false });
    }
    if (n === 0) for (const f of this.fill.value) f.set(0, 0, 0, 0);
  }

  setLevel(level: LevelDef, assets: AssetLibrary): void {
    this.assets = assets;
    this.halls = vaultHalls(level);
    this.anchors = vaultAnchors(this.halls);
    this.casters = [];
    for (const p of level.props) this.addCaster(p);
  }

  private addCaster(p: PropDef): void {
    // doors are separate meshes that cast by themselves; the hanging lamps are the light, not something in its way
    if (/blast_gate|vault_door|lamp_array/.test(p.asset)) return;
    const h = p.height ?? ASSETS[p.asset]?.heightMeters ?? 1;
    if (h < 0.4 || hallAt(this.halls, p.pos.x, p.pos.y + 0.1, p.pos.z) < 0) return;
    this.casters.push({ x: p.pos.x, y: p.pos.y, z: p.pos.z, yaw: p.yaw ?? 0, h, asset: p.asset });
  }

  /** Forget the level (the lights stay). */
  clear(): void {
    for (const s of this.slots) {
      this.dropMeshes(s);
      s.anchor = s.next = -1;
      s.fade = 0;
      s.light.intensity = 0;
    }
    this.halls = [];
    this.anchors = [];
    this.casters = [];
    this.sources.clear();
    for (const f of this.fill.value) f.set(0, 0, 0, 0);
  }

  /** How much of the steady fill around (x, z) the spot lights have taken over, 0..1. */
  coverage(x: number, z: number): number {
    let k = 0;
    for (const f of this.fill.value) {
      if (f.z > 0) k = Math.max(k, f.z * THREE.MathUtils.clamp((f.w - Math.hypot(x - f.x, z - f.y)) / (f.w * 0.5), 0, 1));
    }
    return k;
  }

  private dropMeshes(s: Slot): void {
    for (const parts of s.meshes.values()) {
      for (const m of parts) {
        this.group.remove(m);
        m.dispose();
      }
    }
    s.meshes.clear();
  }

  private source(asset: string): InstanceLevel | null {
    let src = this.sources.get(asset);
    if (src) return src;
    const levels = this.assets?.instanceSource(asset);
    if (!levels) return null;
    // the middle LOD: the silhouette is what matters
    src = levels[Math.min(1, levels.length - 1)]!;
    this.sources.set(asset, src);
    return src;
  }

  /** Put the shadow copies of the props around slot `s`'s anchor into place. */
  private placeCasters(s: Slot): void {
    const a = this.anchors[s.anchor]!;
    for (const parts of s.meshes.values()) for (const m of parts) m.userData.n = 0;
    s.pending = false;
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const place = new THREE.Matrix4();
    const m4 = new THREE.Matrix4();
    for (const c of this.casters) {
      if (Math.hypot(c.x - a.x, c.z - a.z) > CASTER_REACH) continue;
      const src = this.source(c.asset);
      if (!src) {
        s.pending = true;
        continue;
      }
      let parts = s.meshes.get(c.asset);
      if (!parts) {
        const capacity = this.casters.reduce((n, o) => n + (o.asset === c.asset ? 1 : 0), 0);
        parts = src.map((part) => this.casterMesh(s, part.geometry, part.material, capacity));
        s.meshes.set(c.asset, parts);
      }
      place.compose(new THREE.Vector3(c.x, c.y, c.z), q.setFromAxisAngle(up, c.yaw), new THREE.Vector3(c.h, c.h, c.h));
      parts.forEach((mesh, i) => {
        mesh.setMatrixAt(mesh.userData.n++, m4.multiplyMatrices(place, src[i]!.matrix));
        mesh.instanceMatrix.needsUpdate = true;
      });
    }
    for (const parts of s.meshes.values()) for (const m of parts) m.visible = m.userData.n > 0;
  }

  private casterMesh(s: Slot, geometry: THREE.BufferGeometry, material: THREE.Material | THREE.Material[], capacity: number): THREE.InstancedMesh {
    const m = new THREE.InstancedMesh(geometry, material, capacity);
    m.name = 'vault:caster';
    // count stays 0 (nothing drawn) except while this light's own shadow map is rendered
    m.count = 0;
    m.userData.n = 0;
    m.userData.sharedGeo = true;
    m.castShadow = true;
    m.frustumCulled = false;
    const cam = s.light.shadow.camera;
    m.onBeforeShadow = (_r, _o, _c, shadowCamera) => {
      m.count = shadowCamera === cam ? (m.userData.n as number) : 0;
    };
    m.onAfterShadow = () => {
      m.count = 0;
    };
    this.group.add(m);
    return m;
  }

  private moveTo(s: Slot, anchor: number): void {
    s.anchor = anchor;
    const a = this.anchors[anchor]!;
    s.light.position.set(a.lx, a.ly, a.lz);
    s.light.target.position.set(a.x, 0, a.z);
    s.light.updateMatrixWorld(true);
    s.light.target.updateMatrixWorld(true);
    this.placeCasters(s);
    s.light.shadow.needsUpdate = true;
  }

  update(enemies: readonly { pos: { x: number; z: number } }[], dt: number, camera: THREE.Camera): void {
    const c = camera.position;
    const hall = hallAt(this.halls, c.x, c.y, c.z);
    this.inside = hall >= 0;
    if (!this.slots.length) return;
    this.repick -= dt;
    if (!this.inside) {
      for (const s of this.slots) s.next = -1;
      this.repick = 0;
    } else if (this.repick <= 0) {
      this.repick = 0.2;
      camera.getWorldDirection(this.dir);
      const flat = Math.hypot(this.dir.x, this.dir.z) || 1;
      // hang the light over what the player looks at, not over the player
      const fx = c.x + (this.dir.x / flat) * 13;
      const fz = c.z + (this.dir.z / flat) * 13;
      // the hall looked into, through a doorway; facing a wall, the one stood in
      const ahead = hallAt(this.halls, fx, 0, fz);
      const want = chooseAnchors(this.anchors, fx, fz, ahead >= 0 ? ahead : hall, this.slots.map((s) => s.next));
      this.slots.forEach((s, i) => (s.next = want[i]!));
    }
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i]!;
      // a light that is dark moves at once; a lit one fades out first
      if (s.next >= 0 && s.next !== s.anchor && s.fade <= 0) this.moveTo(s, s.next);
      const on = s.next >= 0 && s.next === s.anchor;
      s.fade = THREE.MathUtils.clamp(s.fade + (on ? dt : -dt) / FADE, 0, 1);
      const f = this.fill.value[i]!;
      if (s.anchor < 0 || s.fade <= 0) {
        s.light.intensity = 0;
        f.z = 0;
        continue;
      }
      const a = this.anchors[s.anchor]!;
      const dist = Math.hypot(a.lx - a.x, a.ly, a.lz - a.z);
      // a second light overlapping the first is weaker, so ultra is not twice as bright
      // eased, so neither end of the fade is seen
      const k = s.fade * s.fade * (3 - 2 * s.fade);
      s.light.intensity = FLOOR_LIGHT * Math.pow(dist, DECAY) * k * (i === 0 ? 1 : 0.55);
      f.set(a.x, a.z, k, dist * Math.tan(ANGLE));
      s.wait += dt;
      let busy = false;
      for (const e of enemies) {
        if (Math.hypot(e.pos.x - a.x, e.pos.z - a.z) < CASTER_REACH + 2) {
          busy = true;
          break;
        }
      }
      // every frame while something moves under it (and once after it has left)
      if (busy || s.busy || s.wait >= IDLE_REFRESH) {
        if (s.pending && s.wait >= IDLE_REFRESH) this.placeCasters(s);
        s.light.shadow.needsUpdate = true;
        s.wait = 0;
      }
      s.busy = busy;
    }
  }
}
