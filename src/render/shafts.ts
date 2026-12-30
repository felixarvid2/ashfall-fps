/**
 * Light shafts: dusty air under lamps, floodlights, over hot slag and around the relay beacon. Each set of cones is
 * one merged mesh (three draw calls for the whole level). The sides fade where they turn edge-on, so there is no hard
 * cone outline, and the whole shaft fades as the camera gets close to or into it.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { LevelDef } from '../content/levelTypes';
import { hallAt, vaultHalls } from './vaultLights';

export type ShaftSet = 'vault' | 'outdoor' | 'relay';

export interface ShaftDef {
  set: ShaftSet;
  /** The light source; the shaft is brightest near it. */
  from: THREE.Vector3;
  to: THREE.Vector3;
  /** Half widths at `from` and `to`: across the first and the second side axis (x and z for a vertical shaft). */
  r0: [number, number];
  r1: [number, number];
  color: number;
  intensity: number;
}

/**
 * The grow lamps that get a shaft: in the high halls, with nothing standing or decked underneath, and well apart
 * (so the air is seen over the open aisles without hazing the whole hall).
 */
export function selectShaftLamps(lamps: readonly { x: number; z: number }[], level: LevelDef, spacing = 15): { x: number; y: number; z: number }[] {
  const halls = vaultHalls(level);
  const out: { x: number; y: number; z: number }[] = [];
  for (const l of lamps) {
    const h = hallAt(halls, l.x, 0, l.z);
    if (h < 0 || halls[h]!.h < 10) continue;
    if (level.props.some((p) => p.collider && Math.hypot(p.pos.x - l.x, p.pos.z - l.z) < 2.6)) continue;
    if (level.boxes.some((b) => b.mat === 'grate' && b.pos.y > 2 && Math.abs(l.x - b.pos.x) < b.size.x / 2 + 1 && Math.abs(l.z - b.pos.z) < b.size.z / 2 + 1)) continue;
    if (out.some((o) => Math.hypot(o.x - l.x, o.z - l.z) < spacing)) continue;
    out.push({ x: l.x, y: halls[h]!.h - 0.3, z: l.z });
  }
  return out;
}

const RADIAL = 20;
const RINGS = 6;

function shaftGeometry(d: ShaftDef): THREE.BufferGeometry {
  const axis = d.to.clone().sub(d.from).normalize();
  // side axes: world x and z for a vertical shaft
  const u = new THREE.Vector3(1, 0, 0).addScaledVector(axis, -axis.x).normalize();
  const v = new THREE.Vector3().crossVectors(u, axis).normalize();
  if (v.z < 0) v.negate();
  const count = (RADIAL + 1) * (RINGS + 1);
  const pos = new Float32Array(count * 3);
  const nor = new Float32Array(count * 3);
  const uv = new Float32Array(count * 2);
  const col = new Float32Array(count * 3);
  const from = new Float32Array(count * 3);
  const to = new Float32Array(count * 3);
  const wide = new Float32Array(count * 2);
  const color = new THREE.Color(d.color).multiplyScalar(d.intensity);
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  const index: number[] = [];
  let i = 0;
  for (let r = 0; r <= RINGS; r++) {
    const t = r / RINGS;
    const a0 = THREE.MathUtils.lerp(d.r0[0], d.r1[0], t);
    const a1 = THREE.MathUtils.lerp(d.r0[1], d.r1[1], t);
    for (let s = 0; s <= RADIAL; s++, i++) {
      const a = (s / RADIAL) * Math.PI * 2;
      p.lerpVectors(d.from, d.to, t).addScaledVector(u, Math.cos(a) * a0).addScaledVector(v, Math.sin(a) * a1);
      n.set(0, 0, 0).addScaledVector(u, Math.cos(a) / a0).addScaledVector(v, Math.sin(a) / a1).normalize();
      pos.set([p.x, p.y, p.z], i * 3);
      nor.set([n.x, n.y, n.z], i * 3);
      uv.set([s / RADIAL, t], i * 2);
      col.set([color.r, color.g, color.b], i * 3);
      from.set([d.from.x, d.from.y, d.from.z], i * 3);
      to.set([d.to.x, d.to.y, d.to.z], i * 3);
      wide.set([Math.max(...d.r0), Math.max(...d.r1)], i * 2);
      if (r < RINGS && s < RADIAL) {
        const k = i + RADIAL + 1;
        index.push(i, i + 1, k, i + 1, k + 1, k);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  const attr = (name: string, data: Float32Array, size: number) => g.setAttribute(name, new THREE.BufferAttribute(data, size));
  attr('position', pos, 3);
  attr('normal', nor, 3);
  attr('uv', uv, 2);
  attr('aColor', col, 3);
  attr('aFrom', from, 3);
  attr('aTo', to, 3);
  attr('aWide', wide, 2);
  g.setIndex(index);
  // wind the triangles outward, so only the near wall of a cone is drawn
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), a = new THREE.Vector3();
  a.fromArray(pos, index[0]! * 3);
  e1.fromArray(pos, index[1]! * 3).sub(a);
  e2.fromArray(pos, index[2]! * 3).sub(a);
  if (e1.cross(e2).dot(n.fromArray(nor, index[0]! * 3)) < 0) {
    for (let k = 0; k < index.length; k += 3) [index[k + 1], index[k + 2]] = [index[k + 2]!, index[k + 1]!];
    g.setIndex(index);
  }
  return g;
}

const VERT = /* glsl */ `
attribute vec3 aColor; attribute vec3 aFrom; attribute vec3 aTo; attribute vec2 aWide;
varying vec3 vColor; varying vec3 vWorld; varying vec3 vNormalW; varying float vAlong; varying float vOutside;
void main() {
  // positions are already in world space
  vColor = aColor;
  vWorld = position;
  vNormalW = normal;
  vAlong = uv.y;
  // how far the camera is from the shaft's axis, in shaft radii
  vec3 ab = aTo - aFrom;
  float t = clamp(dot(cameraPosition - aFrom, ab) / dot(ab, ab), 0.0, 1.0);
  float r = mix(aWide.x, aWide.y, t);
  vOutside = smoothstep(0.9, 2.2, distance(cameraPosition, aFrom + ab * t) / r);
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}`;

const FRAG = /* glsl */ `
uniform float uTime;
varying vec3 vColor; varying vec3 vWorld; varying vec3 vNormalW; varying float vAlong; varying float vOutside;
float h31(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vn3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h31(i), h31(i + vec3(1,0,0)), f.x), mix(h31(i + vec3(0,1,0)), h31(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h31(i + vec3(0,0,1)), h31(i + vec3(1,0,1)), f.x), mix(h31(i + vec3(0,1,1)), h31(i + vec3(1,1,1)), f.x), f.y), f.z); }
void main() {
  vec3 ray = cameraPosition - vWorld;
  float dist = length(ray);
  float facing = abs(dot(normalize(vNormalW), ray / max(dist, 1e-3)));
  float a = pow(facing, 2.4);
  // soft at the source, gone before it reaches the floor (or the end of the throw)
  a *= smoothstep(0.0, 0.1, vAlong) * pow(clamp(1.0 - vAlong, 0.0, 1.0), 0.9);
  a *= vOutside * smoothstep(1.5, 7.0, dist) * (1.0 - smoothstep(45.0, 95.0, dist));
  // slow dust drifting down
  vec3 q = vWorld * 0.7 + vec3(uTime * 0.05, uTime * 0.14, uTime * 0.03);
  a *= 0.55 + 0.9 * (vn3(q) * 0.65 + vn3(q * 2.7) * 0.35);
  gl_FragColor = vec4(vColor, clamp(a, 0.0, 1.0));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Shafts {
  readonly group = new THREE.Group();
  private meshes = new Map<ShaftSet, THREE.Mesh>();
  private readonly mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
  /** From the quality level. */
  enabled = false;

  constructor() {
    this.group.name = 'level:shafts';
  }

  build(defs: readonly ShaftDef[]): void {
    this.clear();
    for (const set of ['vault', 'outdoor', 'relay'] as const) {
      const parts = defs.filter((d) => d.set === set).map(shaftGeometry);
      if (!parts.length) continue;
      const geo = mergeGeometries(parts, false);
      for (const g of parts) g.dispose();
      if (!geo) continue;
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, this.mat);
      mesh.name = `shafts:${set}`;
      // before rings and markers (2 and up), so those stay on top
      mesh.renderOrder = 1;
      mesh.visible = false;
      this.meshes.set(set, mesh);
      this.group.add(mesh);
    }
  }

  clear(): void {
    for (const m of this.meshes.values()) m.geometry.dispose();
    this.meshes.clear();
    this.group.clear();
  }

  update(time: number, inVaults: boolean, sealed: boolean, relayDone: boolean): void {
    this.mat.uniforms.uTime.value = time;
    const show = (set: ShaftSet, on: boolean) => {
      const m = this.meshes.get(set);
      if (m) m.visible = this.enabled && on;
    };
    show('vault', inVaults);
    show('outdoor', !sealed);
    show('relay', !sealed && !relayDone);
  }
}
