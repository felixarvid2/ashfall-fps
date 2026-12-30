import * as THREE from 'three';

/**
 * Shared shader for the level's box surfaces (ground, walls, decks, ramps): normal + ORM maps (derived by
 * scripts/assets/surface-maps.mjs), tiling break-up, world-space macro variation, grime and a close-range
 * detail normal. Patched into MeshStandardMaterial; one program, everything per material is a uniform.
 *
 * Geometry: needs `uv` (metres / tile) and `aEdge` = (height above the box's bottom, depth below its top).
 * Tangent frames come from three's derivative-based getTangentFrame, which `normalMap` switches on, so every
 * box face, yaw and ramp pitch works without tangents.
 *
 * Fetches per fragment: lattice materials albedo + normal + ORM + detail = 4; free materials 2+2+2+1 = 7.
 */

/**
 * How repetition is hidden.
 * `lattice`: the art has joints on a grid; each cell (between joints) shows another cell of the same texture,
 * possibly mirrored. Switching happens on the joint, so nothing ghosts.
 * `free`: unstructured ground; a second rotated and scaled sample is blended in by world noise.
 */
export type Breakup =
  | { mode: 'free' }
  | { mode: 'lattice'; size: [number, number]; phase: [number, number]; count: [number, number]; mirrorY: boolean; keepColumn?: number };

export interface SurfaceLook {
  breakup: Breakup;
  /** Multiplies the albedo. */
  tint: number;
  /** 0 = grey, 1 = as authored. */
  saturation: number;
  /** Scales the ORM metalness (the environment is dim, so full metal goes black). */
  metal: number;
  /** Strength of the derived normal map. */
  normal: number;
  /** Rinse/rust streaks down vertical faces: colour and strength. */
  streak: number;
  streakColor: number;
  /** Soot and dust: foot of walls and patches on upward faces. */
  grime: number;
  /** Oil stains on upward faces. */
  oil: number;
  /** Extra rust bloom, in patches larger than the texture (breaks up its own repeats). */
  corrosion: number;
  /** Upward faces (floors, decks, ramps) read differently from walls: they are walked on. */
  floor: FloorLook;
}

export interface FloorLook {
  /** Albedo multiplier and saturation, replacing the wall values. */
  tint: number;
  saturation: number;
  /** Opacity of the dust patches. */
  dust: number;
  /** Scales specular: low sun seen at grazing angles otherwise turns dry floors into a pale wet-looking veil. */
  spec: number;
  /** Scales metalness (metal takes the albedo out of the diffuse, hiding rust and paint). */
  metal: number;
  minRough: number;
}

const FREE: Breakup = { mode: 'free' };
// measured in the source art; v counts from the bottom of the image (flipY)
const SLABS: Breakup = { mode: 'lattice', size: [0.25, 0.25], phase: [167 / 1024, 1 - 61 / 1024], count: [4, 4], mirrorY: true };
const PLATES: Breakup = { mode: 'lattice', size: [0.25, 0.5], phase: [0, 0], count: [4, 2], mirrorY: false, keepColumn: 1 };
const PANELS: Breakup = { mode: 'lattice', size: [0.25, 0.25], phase: [0, 0], count: [4, 4], mirrorY: true };

const base = { tint: 1, saturation: 0.9, metal: 0.55, normal: 1, streak: 0.6, streakColor: 0x2a1508, grime: 1, oil: 0, corrosion: 0 };
const DECK: FloorLook = { tint: 1.05, saturation: 1, dust: 0.5, spec: 0.45, metal: 0.3, minRough: 0.55 };

/** Looks by level surface material; materials not listed keep the plain standard shader. */
export const SURFACE_LOOKS: Partial<Record<string, SurfaceLook>> = {
  grit: { ...base, breakup: FREE, tint: 0.9, saturation: 0.72, streak: 0, oil: 1, floor: { tint: 0.9, saturation: 0.75, dust: 0.55, spec: 0.35, metal: 1, minRough: 0.85 } },
  slag: { ...base, breakup: FREE, saturation: 0.85, streak: 0, grime: 0.6, oil: 0.4, floor: { tint: 1, saturation: 0.9, dust: 0.45, spec: 0.55, metal: 1, minRough: 0.62 } },
  concrete: { ...base, breakup: SLABS, normal: 0.75, streakColor: 0x1d130c, streak: 0.85, floor: { tint: 0.7, saturation: 0.65, dust: 0.35, spec: 0.3, metal: 1, minRough: 0.87 } },
  metal: { ...base, breakup: PLATES, tint: 0.8, metal: 0.38, streak: 0.8, streakColor: 0x2e1407, oil: 0.3, corrosion: 0.75, floor: DECK },
  rust: { ...base, breakup: PLATES, tint: 1.05, metal: 0.25, streak: 0.8, streakColor: 0x140a05, corrosion: 0.55, floor: DECK },
  conveyor: { ...base, breakup: PANELS, streak: 0.3, grime: 0.5, oil: 0.4, floor: { tint: 1, saturation: 0.9, dust: 0.5, spec: 0.6, metal: 0.8, minRough: 0.45 } },
};

export interface SurfaceMaps {
  normal: THREE.Texture;
  orm: THREE.Texture;
  /** Fine grain sampled at a fixed world scale (a normal map). */
  detail: THREE.Texture;
}

const VERT_PARS = /* glsl */ `
attribute vec2 aEdge;
varying vec2 vEdge;
varying vec3 vSurfW;
varying vec3 vSurfN;
flat varying vec3 vSurfFace;
`;
const VERT = /* glsl */ `#include <project_vertex>
  vEdge = aEdge;
  vSurfW = (modelMatrix * vec4(transformed, 1.0)).xyz;
  vSurfN = mat3(modelMatrix) * objectNormal;
  vSurfFace = vSurfN;`;

const FRAG_PARS = /* glsl */ `
varying vec2 vEdge;
varying vec3 vSurfW;
varying vec3 vSurfN;
flat varying vec3 vSurfFace;
uniform sampler2D uOrm;
uniform sampler2D uDetail;
uniform float uTile;
uniform vec4 uCell;      // lattice: cell size.xy, phase.xy (size.x = 0: free mode)
uniform vec3 uCount;     // lattice: cells per texture, mirrorY
uniform float uKeepCol;
uniform vec4 uTone;      // tint, saturation, metal, normal strength
uniform vec4 uGrime;     // streak, grime, oil, corrosion
uniform vec3 uStreakColor;
uniform vec4 uFloor;     // tint, saturation, dust, spec
uniform vec2 uFloor2;    // metal, minRough

float sfHash(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float sfNoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(sfHash(i), sfHash(i + vec2(1.0, 0.0)), f.x), mix(sfHash(i + vec2(0.0, 1.0)), sfHash(i + vec2(1.0)), f.x), f.y); }
// noise that settles to its mean once a cell gets close to pixel size (no far shimmer)
float sfNoiseAA(vec2 p){ vec2 w = fwidth(p); return mix(sfNoise(p), 0.5, clamp(max(w.x, w.y) * 1.6 - 0.35, 0.0, 1.0)); }
`;

/** Replaces <map_fragment>: everything is evaluated here, the later chunks only pick up the results. */
const SURFACE_GLSL = /* glsl */ `
  vec3 sfN;          // tangent-space normal
  vec3 sfOrm;
  vec4 sfAlbedo;
  if (uCell.x > 0.0) {
    vec2 g = (vMapUv - uCell.zw) / uCell.xy;
    vec2 cell = floor(g), f = g - cell;
    float column = mod(floor((vMapUv.x - uCell.z) / uCell.x), uCount.x);
    float h1 = sfHash(cell + 7.1), h2 = sfHash(cell.yx + 19.7), h3 = sfHash(cell + 41.3), h4 = sfHash(cell.yx + 3.9);
    vec2 src = floor(vec2(h1, h2) * uCount.xy);
    vec2 flip = vec2(h3 < 0.5 ? -1.0 : 1.0, (uCount.z > 0.5 && h4 < 0.5) ? -1.0 : 1.0);
    if (uKeepCol >= 0.0) {
      // one column has its own joint layout: it keeps its place, the others swap among themselves
      if (column == uKeepCol) src = vec2(column, cell.y);
      else { src.x = floor(h1 * (uCount.x - 1.0)); src.x += step(uKeepCol, src.x); }
    }
    vec2 local = mix(f, 1.0 - f, step(flip, vec2(0.0)));
    vec2 uvS = uCell.zw + (src + local) * uCell.xy;
    vec2 dx = dFdx(vMapUv) * flip, dy = dFdy(vMapUv) * flip;
    sfAlbedo = textureGrad(map, uvS, dx, dy);
    sfN = textureGrad(normalMap, uvS, dx, dy).xyz * 2.0 - 1.0;
    sfN.xy *= flip;
    sfOrm = textureGrad(uOrm, uvS, dx, dy).rgb;
  } else {
    // second sample: turned about 110 degrees and 0.73 times the scale
    mat2 R = mat2(-0.34, 0.94, -0.94, -0.34);
    vec2 uv2 = R * vMapUv * 0.73 + vec2(0.37, 0.71);
    vec4 a1 = texture2D(map, vMapUv), a2 = texture2D(map, uv2);
    float k = sfNoise(vSurfW.xz * 0.37 + vSurfW.y * 0.29) * 0.7 + sfNoise(vSurfW.xz * 1.1 + 17.0) * 0.22 + sfNoiseAA(vSurfW.xz * 4.7) * 0.08;
    // a narrow, grain-following edge: one sample or the other, never a half-and-half average
    k += (a2.g - a1.g) * 0.9;
    float kw = max(0.015, fwidth(k) * 0.7);   // widens with distance so the edge does not crawl
    k = smoothstep(0.5 - kw, 0.5 + kw, k);
    sfAlbedo = mix(a1, a2, k);
    vec3 n1 = texture2D(normalMap, vMapUv).xyz * 2.0 - 1.0;
    vec3 n2 = texture2D(normalMap, uv2).xyz * 2.0 - 1.0;
    n2.xy = n2.xy * R;
    sfN = mix(n1, n2, k);
    sfOrm = mix(texture2D(uOrm, vMapUv).rgb, texture2D(uOrm, uv2).rgb, k);
  }
  vec3 wN = normalize(vSurfN);
  float upness = smoothstep(0.55, 0.9, wN.y);
  diffuseColor *= sfAlbedo;
  {
    float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
    diffuseColor.rgb = mix(vec3(lum), diffuseColor.rgb, mix(uTone.y, uFloor.y, upness)) * mix(uTone.x, uFloor.x, upness);
  }
  float sfRough = sfOrm.g;
  float sfMetal = sfOrm.b * uTone.z * mix(1.0, uFloor2.x, upness);
  float sfAo = sfOrm.r;
  sfN.xy *= uTone.w;
  // how deep in a joint / how much on a raised edge, both from the derived height
  float sfGroove = clamp((1.0 - sfOrm.r) * 4.0, 0.0, 1.0);
  float sfRidge = smoothstep(0.16, 0.42, length(sfN.xy)) * (1.0 - sfGroove);
  float wallness = 1.0 - smoothstep(0.35, 0.75, abs(wN.y));
  // horizontal coordinate along a vertical face, and the plane used for noise on this face
  // the face's own direction: the smooth normal swings across a chamfered corner and would sweep the noise
  float along = dot(vSurfW.xz, normalize(vec2(-vSurfFace.z, vSurfFace.x) + 1e-5));
  vec2 facePos = wallness > 0.5 ? vec2(along, vSurfW.y) : vSurfW.xz;

  // macro variation: broad light/dark and warm/cool drift
  float m1 = sfNoise(facePos * 0.085 + 31.0), m2 = sfNoiseAA(facePos * 0.27 + 5.0);
  diffuseColor.rgb *= 1.0 + mix(0.52, 0.26, upness) * (m1 * 0.65 + m2 * 0.35 - 0.5);
  diffuseColor.rgb *= mix(vec3(1.0), mix(vec3(0.93, 0.97, 1.03), vec3(1.09, 0.99, 0.88), smoothstep(0.3, 0.7, sfNoise(facePos * 0.05 + 77.0))), 1.0 - 0.6 * upness);

  float breakN = sfNoiseAA(facePos * 1.9);
  float fineN = sfNoiseAA(facePos * 7.0 + 2.0);
  float dirt = 0.0;   // matte earthy cover (dust, soot): flattens, roughens, de-metals
  float sfSpec = mix(1.0, uFloor.w, upness); // scales all specular

  if (uGrime.w > 0.0) {
    float n = sfNoise(facePos * 0.62 + 63.0) * 0.6 + breakN * 0.27 + fineN * 0.13;
    float bloom = smoothstep(0.52, 0.66, n) * uGrime.w * (1.0 - upness);
    diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.05, 0.018, 0.007), vec3(0.15, 0.055, 0.015), fineN) * (0.55 + 2.5 * dot(sfAlbedo.rgb, vec3(0.33))), bloom * 0.85);
    sfRough = mix(sfRough, 0.95, bloom);
    sfMetal *= 1.0 - bloom;
  }

  if (wallness > 0.01) {
    float g = uGrime.y * wallness;
    // splash line and dust piled against the foot of the wall
    float reach = 0.35 + 1.1 * sfNoiseAA(vec2(along * 0.55, 3.0)) + 0.5 * breakN;
    float foot = (1.0 - smoothstep(0.1 * reach, reach, vEdge.x)) * g;
    float soot = smoothstep(0.52, 0.8, sfNoise(facePos * vec2(0.23, 0.31) + 13.0) * 0.7 + breakN * 0.3) * g;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012, 0.009, 0.007), soot * 0.55);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.085, 0.052, 0.031) * (0.7 + 0.6 * fineN), foot * 0.85);
    // streaks running down from the top edge and from a few seams lower down
    float col = sfNoiseAA(vec2(along * 3.1, 0.5)) * 0.65 + sfNoiseAA(vec2(along * 9.0, vSurfW.y * 0.35)) * 0.35;
    float len = 0.4 + 4.2 * sfNoise(vec2(along * 0.9, 8.0));
    float fromTop = (1.0 - smoothstep(0.2 * len, len, vEdge.y)) * smoothstep(0.52, 0.74, col);
    float mid = smoothstep(0.6, 0.82, sfNoiseAA(vec2(along * 2.3, vSurfW.y * 0.32 + 40.0))) * smoothstep(0.45, 0.65, col);
    float streak = max(fromTop, mid * 0.6) * wallness * uGrime.x;
    float rim = (1.0 - smoothstep(0.02, 0.22 + 0.2 * breakN, vEdge.y)) * wallness * uGrime.x;
    diffuseColor.rgb = mix(diffuseColor.rgb, uStreakColor, clamp(streak * 0.82 + rim * 0.5, 0.0, 0.9));
    sfRough = mix(sfRough, 0.92, streak);
    sfMetal *= 1.0 - streak;
    dirt = max(foot, soot * 0.6);
  }

  if (upness > 0.01) {
    float g = uGrime.y * upness;
    sfRough = max(sfRough, uFloor2.y * upness);
    // dust: patches with torn, speckled edges, plus what collects in the joints; raised tread stays clean
    float speck = (fineN - 0.5) * 0.22 + (breakN - 0.5) * 0.18;
    float patchD = smoothstep(0.645, 0.695, sfNoise(vSurfW.xz * 0.31 + 51.0) * 0.72 + sfNoiseAA(vSurfW.xz * 1.15) * 0.28 + speck);
    float joint = sfGroove * smoothstep(0.34, 0.5, sfNoise(vSurfW.xz * 0.8 + 29.0) + speck);
    float dust = max(patchD * (1.0 - 0.85 * sfRidge), joint) * g;
    float soot = smoothstep(0.66, 0.73, sfNoise(vSurfW.xz * 0.24 + 91.0) * 0.72 + sfNoiseAA(vSurfW.xz * 1.6) * 0.28 + speck) * g;
    // scuffed bright metal / chipped stone on the raised edges of the clean areas
    diffuseColor.rgb *= 1.0 + 0.55 * sfRidge * upness * (1.0 - dust) * (1.0 - soot);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.072, 0.044, 0.027) * (0.6 + 0.8 * fineN) * (0.45 + 3.2 * min(dot(sfAlbedo.rgb, vec3(0.33)), 0.4)), dust * uFloor.z);
    diffuseColor.rgb *= 1.0 - 0.38 * soot;
    dirt = max(dirt, max(dust, soot * 0.4) * uFloor.z);
    if (uGrime.z > 0.0) {
      // oil: small ragged drips, mostly a change in sheen
      vec2 q = vSurfW.xz * 1.15 + (vec2(sfNoise(vSurfW.xz * 2.7), sfNoise(vSurfW.xz * 2.7 + 9.0)) - 0.5) * 1.1;
      float blob = sfNoiseAA(q + 123.0) * 0.8 + breakN * 0.2;
      float where = smoothstep(0.55, 0.72, sfNoise(vSurfW.xz * 0.14 + 7.0)) * uGrime.z * upness;
      float oil = smoothstep(0.62, 0.8, blob + (fineN - 0.5) * 0.15) * where;
      diffuseColor.rgb *= 1.0 - 0.28 * oil;
      sfRough = mix(sfRough, 0.5, oil);
      sfSpec = mix(sfSpec, 0.6, oil);
      sfMetal *= 1.0 - oil;
      sfN.xy *= 1.0 - 0.5 * oil;
      dirt *= 1.0 - oil;
    }
  }
  sfRough = mix(sfRough, 0.96, dirt);
  sfMetal *= 1.0 - dirt;
  sfN.xy *= 1.0 - 0.3 * dirt;

  // close-range grain at a fixed world scale, gone by 18 m
  {
    float near = 1.0 - smoothstep(6.0, 18.0, length(vViewPosition));
    vec2 d = texture2D(uDetail, vMapUv * (uTile / 0.9)).xy * 2.0 - 1.0;
    sfN.xy += d * 0.5 * near;
  }
`;

/** Turn the surface shader on for a level material. */
export function applySurface(mat: THREE.MeshStandardMaterial, look: SurfaceLook, maps: SurfaceMaps, tile: number): void {
  const b = look.breakup;
  const lat = b.mode === 'lattice' ? b : null;
  const uniforms = {
    uOrm: { value: maps.orm },
    uDetail: { value: maps.detail },
    uTile: { value: tile },
    uCell: { value: lat ? new THREE.Vector4(...lat.size, ...lat.phase) : new THREE.Vector4() },
    uCount: { value: lat ? new THREE.Vector3(...lat.count, lat.mirrorY ? 1 : 0) : new THREE.Vector3() },
    uKeepCol: { value: lat?.keepColumn ?? -1 },
    uTone: { value: new THREE.Vector4(look.tint, look.saturation, look.metal, look.normal) },
    uGrime: { value: new THREE.Vector4(look.streak, look.grime, look.oil, look.corrosion) },
    uStreakColor: { value: new THREE.Color(look.streakColor) },
    uFloor: { value: new THREE.Vector4(look.floor.tint, look.floor.saturation, look.floor.dust, look.floor.spec) },
    uFloor2: { value: new THREE.Vector2(look.floor.metal, look.floor.minRough) },
  };
  // drop cached programs and uniform sets: on a re-enable three would otherwise keep the plain uniforms
  mat.dispose();
  mat.normalMap = maps.normal;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = VERT_PARS + sh.vertexShader.replace('#include <project_vertex>', VERT);
    sh.fragmentShader = sh.fragmentShader
      // after the common chunks, where map, normalMap and vViewPosition are already declared
      .replace('#include <clipping_planes_pars_fragment>', '#include <clipping_planes_pars_fragment>\n' + FRAG_PARS)
      .replace('#include <map_fragment>', SURFACE_GLSL)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = sfRough;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = sfMetal;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize(tbn * normalize(sfN));')
      // the glowing slag materials use the albedo as their glow mask: follow the blended sample
      .replace('#include <emissivemap_fragment>', '#ifdef USE_EMISSIVEMAP\n  totalEmissiveRadiance *= sfAlbedo.rgb;\n#endif')
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= sfAo;\n  reflectedLight.indirectSpecular *= sfSpec * sfAo;\n  reflectedLight.directSpecular *= sfSpec;');
  };
  mat.customProgramCacheKey = () => 'levelsurface';
  mat.needsUpdate = true;
}

/** Back to the plain standard material. */
export function removeSurface(mat: THREE.MeshStandardMaterial): void {
  if (!mat.normalMap) return;
  mat.dispose();
  mat.normalMap = null;
  const m = mat as Partial<Pick<THREE.Material, 'onBeforeCompile' | 'customProgramCacheKey'>>;
  delete m.onBeforeCompile;
  delete m.customProgramCacheKey;
  mat.needsUpdate = true;
}
