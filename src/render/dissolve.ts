/**
 * Corpses burn away: a noise threshold with a thin glowing edge, driven by the sim's corpse fade. Compiled into
 * the enemy materials from the start (a death only moves a uniform, nothing recompiles) and only in the HDR frame,
 * so Low keeps the plain shrink-and-sink.
 */
import * as THREE from 'three';
import type { EnemyKind } from '../sim/types';

const EMBER = 0xff6412;
const SECTOR = 0x58ff3c;
/** Natives of the Vaults burn sap green, the Signal Warden cold blue, everything else ember orange. */
const EDGE_COLOR: Partial<Record<EnemyKind, number>> = {
  vine_stalker: SECTOR, spore_carrier: SECTOR, root_hound: SECTOR, matriarch: SECTOR, graft_tender: SECTOR, crawler: SECTOR,
  warden: 0x3c8cff,
};
export const dissolveColor = (kind: EnemyKind): number => EDGE_COLOR[kind] ?? EMBER;

/** Shader progress for a corpse fade of 0..1: done a little before the corpse is recycled, so nothing pops. */
export function dissolveProgress(fade: number): number {
  return Math.max(0, Math.min(1, fade / 0.92));
}

/** Per instance. */
export interface Dissolve {
  uDissolve: { value: number };
  uDissolveColor: { value: THREE.Color };
  /** Holes per body, so a four-metre boss burns with the same grain as a man. */
  grain: number;
}
export const makeDissolve = (kind: EnemyKind, height: number): Dissolve => ({ uDissolve: { value: 0 }, uDissolveColor: { value: new THREE.Color(dissolveColor(kind)) }, grain: Math.max(1, height / 1.75) });

const PARS = /* glsl */ `
#ifndef TONE_MAPPING
uniform float uDissolve;
uniform vec3 uDissolveColor;
varying vec3 vDis;
float disHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float disNoise(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(disHash(i), disHash(i + vec3(1, 0, 0)), f.x), mix(disHash(i + vec3(0, 1, 0)), disHash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(disHash(i + vec3(0, 0, 1)), disHash(i + vec3(1, 0, 1)), f.x), mix(disHash(i + vec3(0, 1, 1)), disHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
#endif
`;

/** The body is cut away where the noise falls under the threshold; `disLeft` is how far above it a pixel is. */
const CUT = /* glsl */ `
#ifndef TONE_MAPPING
  float disLeft = 1.0;
  if (uDissolve > 0.0) {
    float n = disNoise(vDis * 11.0) * 0.68 + disNoise(vDis * 27.0) * 0.32;
    // stretched to fill 0..1; the threshold starts below it and ends above it
    disLeft = clamp((n - 0.15) / 0.7, 0.0, 1.0) - mix(-0.03, 1.01, uDissolve);
    if (disLeft < 0.0) discard;
  }
#endif
`;

/** Placed after the rim light: a corpse loses it, chars, and keeps only the burning edge. */
const EDGE = /* glsl */ `
#ifndef TONE_MAPPING
  if (uDissolve > 0.0) {
    float charred = smoothstep(0.0, 0.3, uDissolve);
    diffuseColor.rgb *= 1.0 - 0.55 * charred;
    totalEmissiveRadiance *= 1.0 - 0.85 * charred;
    float edge = 1.0 - smoothstep(0.0, 0.035, disLeft);
    // stays under the bloom threshold: embers, never a tell
    totalEmissiveRadiance += uDissolveColor * edge * 0.75 * smoothstep(0.0, 0.08, uDissolve) * (1.0 - 0.6 * uDissolve);
  }
#endif
`;

/**
 * Adds the dissolve to a standard material's program inside `onBeforeCompile`. `glow` is GLSL run before the edge
 * (flash, rim light), so those are dimmed along with the body.
 */
export function patchDissolve(sh: { uniforms: Record<string, THREE.IUniform>; vertexShader: string; fragmentShader: string }, d: Dissolve, geometry: THREE.BufferGeometry, glow = ''): void {
  // Noise space: the bind pose scaled to the body's own size, so it sticks to the skin whatever the mesh units are.
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const box = geometry.boundingBox!;
  const size = box.getSize(new THREE.Vector3());
  sh.uniforms.uDissolve = d.uDissolve;
  sh.uniforms.uDissolveColor = d.uDissolveColor;
  sh.uniforms.uDisMin = { value: box.min.clone() };
  sh.uniforms.uDisScale = { value: d.grain / Math.max(1e-6, size.x, size.y, size.z) };
  sh.vertexShader = 'uniform vec3 uDisMin;\nuniform float uDisScale;\nvarying vec3 vDis;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vDis = (position - uDisMin) * uDisScale;');
  sh.fragmentShader = PARS + sh.fragmentShader
    .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n${CUT}`)
    .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${glow}\n${EDGE}`);
}
