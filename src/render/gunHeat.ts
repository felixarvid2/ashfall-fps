/**
 * Heat and fouling on the held weapons. The models are one fused mesh with one texture, so the glowing parts are
 * boxes in the model's own space (u: 0 at the muzzle to 1 at the stock, v: 0 bottom to 1 top), narrowed by what the
 * texture shows there. Render only: the sim is read, never written. Compiled for the HDR frame alone, so Low is as before.
 */
import * as THREE from 'three';
import type { WeaponId } from '../sim/types';
import type { ViewmodelState } from './types';

/** What a zone lights up: any bare metal, only copper/brass, or only the orange or green already painted there. */
export const KEY = { metal: 0, copper: 1, green: 2 } as const;

export interface Zone {
  /** u0, u1, v0, v1. */
  box: readonly [number, number, number, number];
  color: number;
  key: keyof typeof KEY;
  /** Peak emissive (the bloom threshold is 1). */
  peak: number;
  /** Bands across the barrel axis per unit u: windings and cooling slots. 0 = solid. */
  bands: number;
}

export interface GunProfile {
  /** A shot keeps heating for this many seconds; heat gained per second of that. */
  hold: number;
  rise: number;
  /** Heat lost per second. */
  cool: number;
  /** Fouling gained per second of firing (1 = as dirty as it gets). */
  soot: number;
  zones: readonly [Zone, Zone];
}

const zone = (box: Zone['box'], color: number, key: Zone['key'], peak: number, bands = 0): Zone => ({ box, color, key, peak, bands });
const HOT = 0xff5a14;

export const GUN_PROFILES: Record<WeaponId, GunProfile> = {
  // copper windings around the barrel, the capacitor window behind them
  coil_carbine: { hold: 0.12, rise: 0.85, cool: 0.32, soot: 0.012, zones: [zone([0.08, 0.31, 0.6, 0.96], 0xff7a18, 'copper', 2.6), zone([0.42, 0.53, 0.72, 0.82], 0xffa030, 'metal', 1.6)] },
  // electrode barrels, the three vials on top
  arc_scattergun: { hold: 0.12, rise: 4.5, cool: 0.4, soot: 0.036, zones: [zone([0, 0.11, 0.36, 0.8], 0x58b0ff, 'metal', 1, 40), zone([0.56, 0.75, 0.77, 1], 0x58b0ff, 'metal', 1.5)] },
  // the coil on top and the emitter nozzle
  service_emitter: { hold: 0.1, rise: 1, cool: 0.7, soot: 0.0032, zones: [zone([0.37, 0.75, 0.88, 1.01], 0x6affc0, 'copper', 1.5), zone([0, 0.15, 0.55, 0.88], 0x6affc0, 'metal', 1)] },
  // the two rails, the breech
  rivet_lance: { hold: 0.14, rise: 3, cool: 0.45, soot: 0.028, zones: [zone([0, 0.42, 0.45, 0.88], 0xff8a30, 'metal', 1.4, 14), zone([0.5, 0.68, 0.45, 0.72], HOT, 'metal', 0.5, 30)] },
  // front windings, cooling fins above and below
  induction_array: { hold: 0.12, rise: 1, cool: 0.4, soot: 0.012, zones: [zone([0.02, 0.27, 0.15, 0.85], 0x9a62ff, 'copper', 2.2), zone([0.32, 0.62, 0.7, 1.01], HOT, 'metal', 0.6, 30)] },
  // the bell of the muzzle, the drum windows
  furnace_lobber: { hold: 0.14, rise: 3, cool: 0.3, soot: 0.044, zones: [zone([0, 0.07, 0.55, 1.01], HOT, 'metal', 0.7), zone([0.39, 0.52, 0, 0.72], 0xff6a10, 'copper', 2.6)] },
  // the green vial, the prongs
  lumen_splicer: { hold: 0.1, rise: 0.8, cool: 0.5, soot: 0.0048, zones: [zone([0.24, 0.54, 0.76, 0.96], 0x60ff58, 'green', 1.7), zone([0, 0.13, 0.3, 0.9], 0x60ff58, 'metal', 1)] },
  // the blade slot, the saw drum
  shear_caster: { hold: 0.14, rise: 2.4, cool: 0.35, soot: 0.024, zones: [zone([0.1, 0.33, 0.42, 0.58], 0xffa040, 'metal', 1.1), zone([0.58, 0.74, 0.74, 1.01], HOT, 'metal', 0.45, 30)] },
  // the barrel tube, the gauge
  tow_harpoon: { hold: 0.14, rise: 3.2, cool: 0.35, soot: 0.028, zones: [zone([0.2, 0.5, 0.54, 0.76], HOT, 'metal', 1.5, 22), zone([0.55, 0.61, 0.9, 1.01], 0xffc070, 'metal', 0.5)] },
  // the copper bands around the chamber, fore and aft
  undertow_driver: { hold: 0.14, rise: 3.4, cool: 0.3, soot: 0.028, zones: [zone([0.27, 0.43, 0.25, 0.75], 0x9a6cff, 'copper', 2.6), zone([0.52, 0.66, 0.25, 0.75], 0x9a6cff, 'copper', 2)] },
  // the long barrel and its muzzle brake
  flak_culverin: { hold: 0.14, rise: 2.6, cool: 0.28, soot: 0.04, zones: [zone([0, 0.14, 0.48, 0.76], HOT, 'metal', 1.6, 26), zone([0.14, 0.33, 0.5, 0.72], HOT, 'metal', 0.9)] },
};

/** Heat 0..1 after one frame. */
export function stepHeat(heat: number, p: GunProfile, sinceShot: number, dt: number): number {
  return sinceShot < p.hold ? Math.min(1, heat + p.rise * dt) : Math.max(0, heat - p.cool * dt);
}

export function stepSoot(soot: number, p: GunProfile, sinceShot: number, dt: number): number {
  return sinceShot < p.hold ? Math.min(1, soot + p.soot * dt) : soot;
}

/** Strength 0..1 of the two glow zones from the weapon's heat and whatever charge the sim reports for it. */
export function glowLevels(vm: ViewmodelState, heat: number, out: [number, number]): [number, number] {
  // warm metal only shows once it is properly hot
  const hot = heat * heat;
  let a = hot;
  let b = hot * 0.7;
  switch (vm.weapon) {
    case 'service_emitter':
      a = Math.max(vm.charge * vm.charge, hot * 0.5);
      b = vm.charge * vm.charge * 0.8;
      break;
    case 'rivet_lance':
      a = Math.max(hot, (vm.charge01 ?? 0) ** 2);
      break;
    case 'arc_scattergun':
      b = Math.max(hot, vm.slugReady ? 0.75 : 0);
      break;
    case 'induction_array': {
      const h = vm.heat ?? 0;
      a = h * h;
      b = smooth(0.45, 1, h);
      break;
    }
    case 'lumen_splicer':
      a = vm.tethering ? 0.9 : hot * 0.5;
      b = vm.tethering ? 0.6 : 0;
      break;
    case 'furnace_lobber':
      // the drum always smoulders
      b = 0.18 + 0.82 * hot;
      break;
  }
  out[0] = a;
  out[1] = b;
  return out;
}

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export interface GunUniforms {
  uGlow: { value: THREE.Vector2 };
  uSoot: { value: number };
}
export const makeGunUniforms = (): GunUniforms => ({ uGlow: { value: new THREE.Vector2() }, uSoot: { value: 0 } });

const PARS = /* glsl */ `
#ifndef TONE_MAPPING
uniform vec2 uGlow;
uniform float uSoot;
uniform vec4 uBoxA, uBoxB;
uniform vec3 uColA, uColB;
uniform vec2 uKey, uBands, uAspect;
varying vec3 vGun;
float gunHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float gunNoise(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(gunHash(i), gunHash(i + vec3(1, 0, 0)), f.x), mix(gunHash(i + vec3(0, 1, 0)), gunHash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(gunHash(i + vec3(0, 0, 1)), gunHash(i + vec3(1, 0, 1)), f.x), mix(gunHash(i + vec3(0, 1, 1)), gunHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float gunZone(vec4 b, float key, float bands, vec3 alb) {
  const float soft = 0.015;
  float m = smoothstep(b.x - soft, b.x + soft, vGun.x) * (1.0 - smoothstep(b.y - soft, b.y + soft, vGun.x))
          * smoothstep(b.z - soft, b.z + soft, vGun.y) * (1.0 - smoothstep(b.w - soft, b.w + soft, vGun.y));
  if (m <= 0.0) return 0.0;
  float lum = dot(alb, vec3(0.2126, 0.7152, 0.0722));
  float k;
  if (key < 0.5) k = (1.0 - smoothstep(0.08, 0.22, lum)) * (0.55 + 0.45 * smoothstep(0.004, 0.04, lum));
  else if (key < 1.5) k = smoothstep(1.25, 2.1, alb.r / max(alb.b, 0.002)) * smoothstep(0.006, 0.03, alb.r);
  else k = smoothstep(1.0, 1.3, alb.g / max(alb.b, 0.002)) * smoothstep(0.03, 0.1, alb.g);
  if (bands > 0.0) k *= 0.2 + 0.8 * smoothstep(-0.2, 0.6, sin(vGun.x * bands * 6.2832));
  return m * k;
}
#endif
`;

const BODY = /* glsl */ `
#ifndef TONE_MAPPING
  {
    vec3 alb = diffuseColor.rgb;
    float a = gunZone(uBoxA, uKey.x, uBands.x, alb);
    float b = gunZone(uBoxB, uKey.y, uBands.y, alb);
    if (uSoot > 0.0) {
      vec3 q = vGun * vec3(1.0, uAspect.x, uAspect.y);
      float blot = gunNoise(q * 23.0) * 0.65 + gunNoise(q * 71.0) * 0.35;
      // thickest at the muzzle and around the hot parts; more of the gun catches it as the run goes on
      float where = max(1.0 - smoothstep(0.02, 0.34, vGun.x), 0.7 * max(a, b));
      float soot = smoothstep(0.62 - 0.34 * uSoot, 0.86, blot + 0.25 * where) * where * uSoot;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.011, 0.009, 0.007), 0.82 * soot);
      roughnessFactor = mix(roughnessFactor, 0.95, soot);
    }
    // the plain tint over the whole gun only has to hint: the hot parts say the rest
    totalEmissiveRadiance *= 0.22;
    totalEmissiveRadiance += uColA * a * uGlow.x + uColB * b * uGlow.y;
  }
#endif
`;

/**
 * Patches one weapon material. `toBox` maps the mesh's local space into the model's bounding box (0..1 per axis),
 * `size` is that box. Every weapon shares the program; only uniforms differ.
 */
export function patchGun(mat: THREE.MeshStandardMaterial, p: GunProfile, u: GunUniforms, toBox: THREE.Matrix4, size: THREE.Vector3): void {
  const [a, b] = p.zones;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, {
      uGlow: u.uGlow,
      uSoot: u.uSoot,
      uToBox: { value: toBox },
      uBoxA: { value: new THREE.Vector4(...a.box) },
      uBoxB: { value: new THREE.Vector4(...b.box) },
      uColA: { value: new THREE.Color(a.color).multiplyScalar(a.peak) },
      uColB: { value: new THREE.Color(b.color).multiplyScalar(b.peak) },
      uKey: { value: new THREE.Vector2(KEY[a.key], KEY[b.key]) },
      uBands: { value: new THREE.Vector2(a.bands, b.bands) },
      uAspect: { value: new THREE.Vector2(size.y / size.x, size.z / size.x) },
    });
    sh.vertexShader = 'uniform mat4 uToBox;\nvarying vec3 vGun;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vGun = (uToBox * vec4(position, 1.0)).xyz;');
    sh.fragmentShader = PARS + sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${BODY}`);
  };
  mat.customProgramCacheKey = () => 'gunheat';
}
