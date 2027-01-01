/**
 * Static level props drawn with one InstancedMesh per asset + LOD level (+ mesh part), with per-instance
 * frustum, distance and interior culling done here (three.js would cull an InstancedMesh as one object).
 * Visual only: colliders come from the LevelDef and are not touched.
 */
import * as THREE from 'three';
import type { LevelDef, PropDef } from '../content/levelTypes';
import type { AssetLibrary, InstanceLevel } from './assets';

/** Camera under a roof at least this high = deep inside a hall: nothing outdoors can be seen. */
const SEALED_ROOF = 6.5;
/** Small interior clutter past this distance is lost in the haze (fog density 0.016: under 5 % visible). */
const HAZE_CULL = 110;
const HAZE_CULL_SIZE = 4;
/** The sun's shadow box is ±26 m around the camera: instances further off than this never reach it. */
const SHADOW_REACH = 45;
/** Casters this close (less for low ones) stay in the buffers off screen: their shadow can still be on it. */
const CASTER_KEEP = 24;
/**
 * Horizontal run of a sun shadow per metre of height, set while the sun is cascaded (0, 0 = off): casters anywhere
 * in reach, behind the player or toward the sun, then stay in the buffers when their shadow can be on screen.
 */
export const sunSweep = { x: 0, z: 0 };

interface Item {
  x: number;
  y: number;
  z: number;
  yaw: number;
  h: number;
  indoor: boolean;
  sphere: THREE.Sphere;
  /** matrices[level][part] */
  matrices: THREE.Matrix4[][];
  /** LOD level currently in the buffers, -1 = culled. */
  level: number;
  /** Close enough to be drawn into the shadow map (those come first in the buffer). */
  near: boolean;
}

interface Batch {
  asset: string;
  castShadow: boolean;
  items: Item[];
  /** meshes[level][part]; null until the asset has arrived (branch props load lazily). */
  meshes: THREE.InstancedMesh[][] | null;
}

/** Height (bottom face) of the vault roof slab over (x, z), or 0 under open sky. */
function roofOver(level: LevelDef, x: number, y: number, z: number): number {
  let roof = 0;
  for (const b of level.boxes) {
    if (b.mat !== 'vault_roof') continue;
    const under = b.pos.y - b.size.y / 2;
    if (under > y && Math.abs(x - b.pos.x) <= b.size.x / 2 && Math.abs(z - b.pos.z) <= b.size.z / 2) roof = roof ? Math.min(roof, under) : under;
  }
  return roof;
}

export class PropBatcher {
  readonly group = new THREE.Group();
  /** True while the camera is deep inside the Vaults (callers hide outdoor scenery too). */
  sealed = false;
  private batches = new Map<string, Batch>();
  private level: LevelDef | null = null;
  private frustum = new THREE.Frustum();
  private viewProj = new THREE.Matrix4();
  private cull = new THREE.Sphere();
  private sweep = new THREE.Sphere();

  /** Casters closer than this (m) are drawn into the sun's shadow map. */
  shadowReach = SHADOW_REACH;

  constructor(private assets: AssetLibrary) {
    this.group.name = 'props:instanced';
  }

  clear(): void {
    for (const b of this.batches.values()) for (const m of b.meshes?.flat() ?? []) m.dispose();
    this.batches.clear();
    this.group.clear();
    this.level = null;
  }

  add(level: LevelDef, p: PropDef, height: number): void {
    this.level = level;
    const indoor = roofOver(level, p.pos.x, p.pos.y + 0.1, p.pos.z) > 0;
    // indoors everything is already in the roof's shadow
    const castShadow = !indoor && height < 8;
    const key = `${p.asset}|${castShadow ? 1 : 0}`;
    let b = this.batches.get(key);
    if (!b) this.batches.set(key, (b = { asset: p.asset, castShadow, items: [], meshes: null }));
    const yaw = p.yaw ?? 0;
    const o = p.modelOffset ?? { x: 0, z: 0 };
    const x = p.pos.x + o.x * Math.cos(yaw) + o.z * Math.sin(yaw);
    const z = p.pos.z - o.x * Math.sin(yaw) + o.z * Math.cos(yaw);
    b.items.push({ x, y: p.pos.y, z, yaw, h: height, indoor, sphere: new THREE.Sphere(), matrices: [], level: -1, near: false });
  }

  private realize(b: Batch, source: InstanceLevel[]): void {
    const box = new THREE.Box3();
    for (const part of source[0]) {
      part.geometry.computeBoundingBox();
      box.union(part.geometry.boundingBox!.clone().applyMatrix4(part.matrix));
    }
    const unit = box.getBoundingSphere(new THREE.Sphere());
    const place = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    for (const it of b.items) {
      place.compose(new THREE.Vector3(it.x, it.y, it.z), q.setFromAxisAngle(up, it.yaw), new THREE.Vector3(it.h, it.h, it.h));
      it.sphere.copy(unit).applyMatrix4(place);
      it.matrices = source.map((parts) => parts.map((part) => new THREE.Matrix4().multiplyMatrices(place, part.matrix)));
    }
    b.meshes = source.map((parts, li) =>
      parts.map((part) => {
        const m = new THREE.InstancedMesh(part.geometry, part.material, b.items.length);
        m.name = `prop:${b.asset}:lod${li}`;
        m.count = 0;
        m.visible = false;
        m.frustumCulled = false; // culled per instance in update()
        m.castShadow = b.castShadow;
        m.receiveShadow = true;
        if (b.castShadow) {
          m.onBeforeShadow = () => {
            m.userData.total = m.count;
            m.count = m.userData.near as number;
          };
          m.onAfterShadow = () => {
            m.count = m.userData.total as number;
          };
        }
        m.userData.sharedGeo = true; // geometry belongs to the asset library
        this.group.add(m);
        return m;
      }),
    );
  }

  /** LOD level wanted for an instance at distance `d` (-1 = not drawn). */
  private lodFor(it: Item, d: number): number {
    const size = it.sphere.radius * 2;
    if (it.indoor) {
      if (d > HAZE_CULL && size < HAZE_CULL_SIZE) return -1;
      return d < THREE.MathUtils.clamp(size * 4, 14, 48) ? 0 : d < THREE.MathUtils.clamp(size * 8, 30, 90) ? 1 : 2;
    }
    const big = it.h >= 25;
    const d1 = big ? it.h * 4 : THREE.MathUtils.clamp(it.h * 5, 16, 80);
    const d2 = big ? it.h * 9 : THREE.MathUtils.clamp(it.h * 12, 36, 160);
    return d < d1 ? 0 : d < d2 ? 1 : 2;
  }

  /** Outdoor caster whose swept shadow (sphere around caster and shadow tip) touches the view. */
  private shadowInView(b: Batch, it: Item, c: THREE.Vector3): boolean {
    if ((!sunSweep.x && !sunSweep.z) || !b.castShadow || it.indoor) return false;
    if (Math.hypot(it.x - c.x, it.z - c.z) - it.sphere.radius >= this.shadowReach) return false;
    const dx = sunSweep.x * it.h, dy = -it.h, dz = sunSweep.z * it.h;
    this.sweep.center.set(it.sphere.center.x + dx / 2, it.sphere.center.y + dy / 2, it.sphere.center.z + dz / 2);
    this.sweep.radius = it.sphere.radius + Math.hypot(dx, dy, dz) / 2;
    return this.frustum.intersectsSphere(this.sweep);
  }

  update(camera: THREE.Camera): void {
    if (!this.level) return;
    const c = camera.position;
    this.sealed = roofOver(this.level, c.x, c.y, c.z) >= SEALED_ROOF;
    this.frustum.setFromProjectionMatrix(this.viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const b of this.batches.values()) {
      if (!b.meshes) {
        const source = this.assets.instanceSource(b.asset);
        if (!source) continue;
        this.realize(b, source);
      }
      const meshes = b.meshes!;
      let dirty = false;
      for (const it of b.items) {
        let level = -1;
        if (it.indoor || !this.sealed) {
          this.cull.copy(it.sphere);
          // a caster close by may throw its shadow into view from off screen: the sun pass needs it drawn
          const caster = b.castShadow && Math.hypot(it.x - c.x, it.z - c.z) - it.sphere.radius < Math.min(CASTER_KEEP, 4 + it.h * 3);
          if (caster || this.frustum.intersectsSphere(this.cull) || this.shadowInView(b, it, c)) {
            // long interior pieces (bays, girders) keep their detail by their near end
            const d = Math.max(0, Math.hypot(it.x - c.x, it.y - c.y, it.z - c.z) - (it.indoor ? it.sphere.radius * 0.5 : 0));
            const want = this.lodFor(it, d);
            if (want >= 0) level = Math.min(want, meshes.length - 1);
          }
        }
        const near = b.castShadow && Math.hypot(it.x - c.x, it.z - c.z) - it.sphere.radius < this.shadowReach;
        if (level !== it.level || near !== it.near) {
          it.level = level;
          it.near = near;
          dirty = true;
        }
      }
      if (!dirty) continue;
      meshes.forEach((parts, li) => {
        parts.forEach((mesh, pi) => {
          let n = 0;
          for (const it of b.items) if (it.level === li && it.near) mesh.setMatrixAt(n++, it.matrices[li][pi]);
          mesh.userData.near = n;
          for (const it of b.items) if (it.level === li && !it.near) mesh.setMatrixAt(n++, it.matrices[li][pi]);
          mesh.count = n;
          mesh.visible = n > 0;
          mesh.instanceMatrix.needsUpdate = true;
        });
      });
    }
  }
}
