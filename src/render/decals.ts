/**
 * Marks left by weapons: one instanced, lit mesh for the whole pool, with an atlas of four kinds. Fading and the
 * cooling of molten slag happen in the shader from each mark's birth time, so nothing is uploaded between hits.
 */
import * as THREE from 'three';
import type { WeaponId } from '../sim/types';

export const DECAL_SCORCH = 0;
export const DECAL_HOLE = 1;
export const DECAL_SPATTER = 2;
export const DECAL_SLAG = 3;
export const MAX_DECALS = 192;
export const DECAL_LIFE = 25;

export interface DecalShape {
  kind: number;
  /** Half-width in metres. */
  size: number;
  /** 0 = cold mark; else how strongly it glows at first. */
  glow: number;
  /** Width / height: a saw leaves a gash. */
  stretch?: number;
}

/** What a weapon leaves on a wall or floor. */
export function decalFor(weapon: WeaponId | null): DecalShape {
  switch (weapon) {
    case 'arc_scattergun':
      return { kind: DECAL_SCORCH, size: 0.17, glow: 0 };
    case 'rivet_lance':
      return { kind: DECAL_HOLE, size: 0.24, glow: 1.2 };
    case 'induction_array':
      return { kind: DECAL_SLAG, size: 0.15, glow: 0.8 };
    case 'furnace_lobber':
      return { kind: DECAL_SLAG, size: 0.22, glow: 1 };
    case 'lumen_splicer':
      return { kind: DECAL_SCORCH, size: 0.1, glow: 0 };
    case 'shear_caster':
      return { kind: DECAL_HOLE, size: 0.11, glow: 0.35, stretch: 3 };
    case 'tow_harpoon':
      return { kind: DECAL_HOLE, size: 0.17, glow: 0 };
    case 'undertow_driver':
    case 'flak_culverin':
      return { kind: DECAL_SCORCH, size: 0.2, glow: 0 };
    default:
      return { kind: DECAL_HOLE, size: 0.11, glow: 0.3 };
  }
}

function makeNoise(seed: number): (x: number, y: number) => number {
  const hash = (x: number, y: number) => {
    let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  };
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    let u = x - xi, v = y - yi;
    u = u * u * (3 - 2 * u);
    v = v * v * (3 - 2 * v);
    const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
}

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/**
 * 2 x 2 atlas (scorch, hole / spatter, slag), `cell` pixels each. RGB: sRGB colour, A: coverage. The redder crust
 * of the molten kind is what glows.
 */
export function makeDecalAtlas(cell = 256): Uint8Array<ArrayBuffer> {
  const W = cell * 2;
  const out = new Uint8Array(W * W * 4);
  const noise = makeNoise(5);
  const fbm = (x: number, y: number) => noise(x, y) * 0.55 + noise(x * 2.3 + 7, y * 2.3 + 3) * 0.3 + noise(x * 5.1 + 1, y * 5.1 + 9) * 0.15;
  // drops thrown out from the spatter's middle
  const drops: [number, number, number][] = [];
  for (let i = 0; i < 46; i++) {
    const a = noise(i * 7.7, 3.1) * 12.6;
    const r = 0.25 + 0.66 * noise(i * 3.3, 8.2);
    drops.push([Math.cos(a) * r, Math.sin(a) * r, 0.02 + 0.075 * (1 - r) * (0.4 + noise(i * 5.9, 1.4))]);
  }
  for (let kind = 0; kind < 4; kind++) {
    const ox = (kind % 2) * cell, oy = Math.floor(kind / 2) * cell;
    for (let y = 0; y < cell; y++) {
      for (let x = 0; x < cell; x++) {
        const px = ((x + 0.5) / cell) * 2 - 1, py = ((y + 0.5) / cell) * 2 - 1;
        const r = Math.hypot(px, py);
        const ang = Math.atan2(py, px);
        const n = fbm(px * 4 + kind * 9, py * 4);
        const fine = fbm(px * 13, py * 13 + kind * 5);
        let cr = 0, cg = 0, cb = 0, a = 0;
        if (kind === DECAL_SCORCH) {
          // sampled on a circle, so the rays have no seam
          const rays = noise(Math.cos(ang) * 4 + 20, Math.sin(ang) * 4 + 2.5);
          const reach = 0.55 + 0.4 * rays + (n - 0.5) * 0.5;
          a = clamp01((1 - smooth(reach * 0.55, reach + 0.08, r)) * (0.85 + 0.4 * fine));
          const ash = smooth(0.45, 0.75, n) * smooth(0.15, 0.55, r);
          cr = 14 + 34 * ash;
          cg = 10 + 27 * ash;
          cb = 8 + 22 * ash;
        } else if (kind === DECAL_HOLE) {
          const rr = r + (n - 0.5) * 0.28;
          const pit = 1 - smooth(0.22, 0.34, rr);
          const lip = smooth(0.24, 0.34, rr) * (1 - smooth(0.4, 0.62, rr));
          const soot = (1 - smooth(0.3, 0.92, rr)) * 0.6 * (0.5 + fine);
          a = clamp01(Math.max(pit * 0.96, lip * 0.85, soot));
          // chipped material catches light on the lip
          const chip = lip * smooth(0.4, 0.7, fine);
          cr = 8 + 100 * chip;
          cg = 6 + 84 * chip;
          cb = 5 + 68 * chip;
        } else if (kind === DECAL_SPATTER) {
          let d = 1 - smooth(0.26, 0.5, r + (n - 0.5) * 0.6);
          for (const [dx, dy, dr] of drops) d = Math.max(d, 1 - smooth(dr * 0.7, dr, Math.hypot(px - dx, py - dy)));
          a = d * 0.88;
          cr = 30 + 26 * fine;
          cg = 11 + 9 * fine;
          cb = 7 + 6 * fine;
        } else {
          const rr = r + (n - 0.5) * 0.7;
          a = (1 - smooth(0.5, 0.82, rr)) * 0.95 * (1 - smooth(0.88, 1, r));
          // a pool under a broken crust: the hot metal shows between the plates, most in the middle
          const gap = 1 - smooth(0.02, 0.14, Math.abs(noise(px * 4.5 + 3, py * 4.5 + 8) - 0.5));
          const hot = Math.max(gap * 0.75, (1 - smooth(0.05, 0.5, rr)) * (0.45 + 0.55 * smooth(0.3, 0.7, fine))) * (1 - smooth(0.3, 0.7, rr));
          // cold it is all but black; red over blue marks where the glow sits
          cr = 14 + 46 * hot + 10 * fine;
          cg = 11 + 8 * hot + 9 * fine;
          cb = 10 + 8 * fine;
        }
        const o = ((oy + y) * W + ox + x) * 4;
        out[o] = cr;
        out[o + 1] = cg;
        out[o + 2] = cb;
        // fade out before the quad's edge
        out[o + 3] = Math.round(255 * clamp01(a) * (kind === DECAL_SCORCH ? 0.74 : 1) * (1 - smooth(0.86, 0.96, r)));
      }
    }
  }
  return out;
}

export class Decals {
  readonly mesh: THREE.InstancedMesh;
  /** born, glow, kind */
  private data = new THREE.InstancedBufferAttribute(new Float32Array(MAX_DECALS * 4), 4);
  private time = { value: 0 };
  private next = 0;
  private size = 128;
  private dummy = new THREE.Object3D();
  private zAxis = new THREE.Vector3(0, 0, 1);
  private n = new THREE.Vector3();

  constructor() {
    const map = new THREE.DataTexture(makeDecalAtlas(), 512, 512);
    map.colorSpace = THREE.SRGBColorSpace;
    map.magFilter = THREE.LinearFilter;
    map.minFilter = THREE.LinearMipmapLinearFilter;
    map.generateMipmaps = true;
    map.anisotropy = 4;
    map.needsUpdate = true;
    const mat = new THREE.MeshStandardMaterial({ map, roughness: 0.92, metalness: 0, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    const time = this.time;
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uDecalTime = time;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec4 aData; uniform float uDecalTime; varying vec3 vDecal;')
        .replace(
          '#include <uv_vertex>',
          `#include <uv_vertex>
  float age = max(uDecalTime - aData.x, 0.0);
  // slag cools over a few seconds, a struck edge at once
  vDecal = vec3(1.0 - smoothstep(${(DECAL_LIFE - 4).toFixed(1)}, ${DECAL_LIFE.toFixed(1)}, age), aData.y * exp(-age * (aData.z > 2.5 ? 0.7 : 3.0)), aData.z);
  vMapUv = vMapUv * 0.5 + vec2(mod(aData.z, 2.0), floor(aData.z * 0.5)) * 0.5;`,
        );
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vDecal;')
        // soot and crust are matt: a sheen at grazing angles would wash the dark marks out
        .replace('#include <opaque_fragment>', 'outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;\n#include <opaque_fragment>')
        .replace('#include <map_fragment>', '#include <map_fragment>\n  diffuseColor.a *= vDecal.x;\n  float crust = sampledDiffuseColor.r;')
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
  if (vDecal.y > 0.01) {
    // slag glows where its crust is bright, a fresh hole around its middle; both sink from orange to dull red
    float rim = (length(fract(vMapUv * 2.0) - 0.5) * 2.0 - 0.3) * 9.0;
    float where = vDecal.z > 2.5 ? smoothstep(0.008, 0.055, crust) : exp(-rim * rim) * 0.6;
    float h = min(vDecal.y, 1.2) * where;
    totalEmissiveRadiance += vec3(2.0 * h, 0.7 * h * h, 0.14 * h * h * h);
  }`,
        );
    };
    const geo = new THREE.PlaneGeometry(2, 2);
    geo.setAttribute('aData', this.data);
    this.mesh = new THREE.InstancedMesh(geo, mat, MAX_DECALS);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.clear();
  }

  /** Pool size from the quality level. */
  setSize(n: number): void {
    n = Math.max(1, Math.min(MAX_DECALS, n));
    if (n === this.size) return;
    this.size = n;
    this.clear();
  }

  /** Unused slots are zero-sized, so the mesh is always drawn and its shader compiles with the level. */
  clear(): void {
    this.dummy.position.set(0, 0, 0);
    this.dummy.scale.setScalar(0);
    this.dummy.updateMatrix();
    for (let i = 0; i < MAX_DECALS; i++) this.mesh.setMatrixAt(i, this.dummy.matrix);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.count = this.size;
    this.next = 0;
  }

  add(p: { x: number; y: number; z: number }, n: { x: number; y: number; z: number }, s: DecalShape, now: number): void {
    const i = this.next;
    this.next = (this.next + 1) % this.size;
    const d = this.dummy;
    this.n.set(n.x, n.y, n.z).normalize();
    d.position.set(p.x + n.x * 0.012, p.y + n.y * 0.012, p.z + n.z * 0.012);
    d.quaternion.setFromUnitVectors(this.zAxis, this.n);
    d.rotateZ(Math.random() * Math.PI * 2);
    const k = s.size * (0.8 + Math.random() * 0.6);
    const stretch = Math.sqrt(s.stretch ?? 1);
    d.scale.set(k * stretch, k / stretch, 1);
    d.updateMatrix();
    this.mesh.setMatrixAt(i, d.matrix);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.data.setXYZW(i, now, s.glow, s.kind, 0);
    this.data.needsUpdate = true;
  }

  update(now: number): void {
    this.time.value = now;
  }
}
