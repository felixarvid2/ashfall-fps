/**
 * Photographed HDR skies (scripts/assets/sky.mjs), used from quality 'medium': one cube map per kind of weather. The
 * maps hold only clouds, relative to their mean at each height; the colour comes from a ramp per sector, so two
 * sectors can share a photo and still have their own light. Low keeps the drawn sky in shaders.ts.
 */
import * as THREE from 'three';
import { assetUrl } from '../content/assetTypes';
import { drawSkylines } from './skyline';

/** Must match RANGE in scripts/assets/sky.mjs. */
const RANGE = 6;
const FACE = 1024;

type RGB = readonly [number, number, number];
/** Linear colours by sine of elevation, lowest first. */
export type Bands = readonly (readonly [number, RGB])[];

/** Rows of the ramp and order of the weights: yard, slag, cinder, relay. */
export const SKY_BANDS: readonly Bands[] = [
  // yard: furnace smoke, orange at the horizon and soot overhead
  [[-0.1, [0.58, 0.25, 0.092]], [0.03, [0.6, 0.262, 0.098]], [0.13, [0.29, 0.145, 0.074]], [0.32, [0.125, 0.083, 0.064]], [0.65, [0.066, 0.055, 0.052]], [1, [0.045, 0.041, 0.043]]],
  // Slag Fields: a lower, redder fire under a heavy lid
  [[-0.1, [0.42, 0.13, 0.042]], [0.03, [0.38, 0.118, 0.038]], [0.12, [0.15, 0.058, 0.034]], [0.3, [0.066, 0.041, 0.036]], [0.65, [0.042, 0.034, 0.035]], [1, [0.032, 0.029, 0.031]]],
  // Cinder Flats: cold overcast
  [[-0.1, [0.15, 0.156, 0.178]], [0.04, [0.155, 0.162, 0.184]], [0.18, [0.112, 0.12, 0.142]], [0.45, [0.07, 0.078, 0.097]], [1, [0.045, 0.052, 0.067]]],
  // relay: the fires are behind, a thin ember line under steel-grey smoke
  [[-0.1, [0.36, 0.17, 0.085]], [0.025, [0.34, 0.17, 0.09]], [0.1, [0.17, 0.115, 0.09]], [0.28, [0.09, 0.083, 0.086]], [0.65, [0.055, 0.057, 0.066]], [1, [0.037, 0.041, 0.05]]],
];

/** Which cloud map a sector uses. */
const CLOUDS = ['yard', 'slag', 'cinder'] as const;
type Clouds = (typeof CLOUDS)[number];

const RAMP_W = 128;
/** Lowest sine of elevation in the ramp. */
const RAMP_LOW = -0.1;

export function bandAt(bands: Bands, s: number, c: number): number {
  let j = 1;
  while (j < bands.length - 1 && s > bands[j]![0]) j++;
  const [a, ca] = bands[j - 1]!;
  const [b, cb] = bands[j]!;
  const t = Math.min(1, Math.max(0, (s - a) / (b - a)));
  return ca[c]! + (cb[c]! - ca[c]!) * t * t * (3 - 2 * t);
}

/** One row per sector, sampled at row centres; spans `low`..1. */
export function makeRamp(rows: readonly Bands[], low = RAMP_LOW): THREE.DataTexture {
  const data = new Uint16Array(RAMP_W * rows.length * 4);
  rows.forEach((bands, y) => {
    for (let x = 0; x < RAMP_W; x++) {
      const s = low + ((x + 0.5) / RAMP_W) * (1 - low);
      for (let c = 0; c < 4; c++) data[(y * RAMP_W + x) * 4 + c] = THREE.DataUtils.toHalfFloat(c < 3 ? bandAt(bands, s, c) : 1);
    }
  });
  const t = new THREE.DataTexture(data, RAMP_W, rows.length, THREE.RGBAFormat, THREE.HalfFloatType);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** Clouds relative to the mean at their height. `d` is a unit direction. */
export const SKY_TEXEL = /* glsl */ `
vec3 skyTexel(samplerCube m, vec3 d){ vec3 c = textureLod(m, d, 0.0).rgb; return c * c * ${RANGE.toFixed(1)}; }
`;

const DOME_FRAG = /* glsl */ `
uniform float uTime; uniform vec4 uSkyW; uniform float uInside; uniform float uStorm; uniform float uMelt; uniform vec3 uHaze;
uniform sampler2D uSkyline; uniform sampler2D uWaste; uniform float uWasteMix;
uniform samplerCube uClouds0; uniform samplerCube uClouds1; uniform samplerCube uClouds2; uniform sampler2D uRamp;
varying vec3 vP;
#define TALL 0.27
${SKY_TEXEL}
vec3 skyRamp(float y, float row){ return texture2D(uRamp, vec2((y - (${RAMP_LOW.toFixed(1)})) / ${(1 - RAMP_LOW).toFixed(1)}, row)).rgb; }
// clouds drift on a flat layer above the camera; two copies half a cycle apart hide the reset
vec3 drift(samplerCube m, vec3 d){
  float up = max(d.y, 0.0) + 0.12;
  vec2 p = d.xz / up;
  float t = uTime / 90.0;
  float a = fract(t), b = fract(t + 0.5);
  vec2 wind = vec2(0.17, -0.09);
  vec3 da = vec3((p + wind * (a - 0.5)) * up, d.y), db = vec3((p + wind * (b - 0.5)) * up, d.y);
  return mix(skyTexel(m, da.xzy), skyTexel(m, db.xzy), abs(a - 0.5) * 2.0);
}
// three silhouette layers, each a tile of the skyline repeated around the horizon at its own scale
vec3 layers(sampler2D tex, float az, float y, vec3 squash){
  vec3 m = vec3(0.0);
  float v = y / TALL;
  if (v < 1.0) {
    m.r = texture2D(tex, vec2(az * 5.0 + 0.37, max(v * squash.r, 0.004))).r;
    m.g = texture2D(tex, vec2(az * 4.0 + 0.11, max(v * squash.g, 0.004))).g;
    m.b = texture2D(tex, vec2(az * 3.0 + 0.73, max(v * squash.b, 0.004))).b;
  }
  return m;
}
void main(){
  vec3 d = normalize(vP);
  float y = clamp(d.y, -0.1, 1.0);
  vec3 up = normalize(vec3(d.x, max(d.y, 0.004), d.z));
  vec3 c = vec3(0.0);
  if (uSkyW.x + uSkyW.w > 0.001) c += drift(uClouds0, up) * (uSkyW.x * skyRamp(y, 0.125) + uSkyW.w * skyRamp(y, 0.875));
  if (uSkyW.y > 0.001) c += drift(uClouds1, up) * uSkyW.y * skyRamp(y, 0.375);
  if (uSkyW.z > 0.001) c += drift(uClouds2, up) * uSkyW.z * skyRamp(y, 0.625);
  // the dome sinks into the same haze as the ground, most in the open ash and in a storm
  c = mix(c, uHaze, uMelt * (1.0 - smoothstep(0.0, 0.16 + 0.4 * uStorm, d.y)));
  if (d.y < TALL) {
    float az = atan(d.x, -d.z) / 6.2831853;
    vec3 m = mix(layers(uSkyline, az, d.y, vec3(1.75, 1.3, 1.0)), layers(uWaste, az, d.y, vec3(1.0)), uWasteMix);
    // farther layers keep more of the lit haze behind them, and the open ash is hazier than the refinery
    vec3 dark = mix(vec3(0.7, 0.42, 0.24), vec3(0.9, 0.78, 0.62), uWasteMix);
    vec3 lit = c;
    c *= mix(1.0, dark.r, m.r);
    c = mix(c, lit * dark.g, m.g);
    c = mix(c, lit * dark.b, m.b);
  }
  c = mix(c, uHaze * 1.15, 0.6 * uStorm);
  c = mix(c, uHaze, uInside);
  // hides the 8-bit steps of the map
  float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  c *= 1.0 + (n - 0.5) * 0.02;
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export interface Skies {
  clouds: Record<Clouds, THREE.CubeTexture>;
}

const load = (file: string): Promise<HTMLImageElement> =>
  new Promise((ok, fail) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = () => fail(new Error(`${file} did not load`));
    img.src = assetUrl(`textures/sky/${file}.webp`);
  });

/** One cube face; `half` picks the upper or lower half of a file that holds two sides (the horizon is the last row). */
function face(img: CanvasImageSource | null, half?: 0 | 1): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = FACE;
  const g = c.getContext('2d')!;
  if (!img) return c;
  if (half === undefined) g.drawImage(img, 0, 0);
  else {
    const h = FACE / 2;
    g.drawImage(img, 0, half * h, FACE, h, 0, 0, FACE, h);
    // below the horizon: repeat the last row, so filtering at the edge never reaches black
    g.drawImage(img, 0, (half + 1) * h - 1, FACE, 1, 0, h, FACE, h);
  }
  return c;
}

async function loadClouds(name: Clouds): Promise<THREE.CubeTexture> {
  const [a, b, t] = await Promise.all([load(`${name}_a`), load(`${name}_b`), load(`${name}_t`)]);
  const tex = new THREE.CubeTexture([face(a, 0), face(a, 1), face(t), face(null), face(b, 0), face(b, 1)]);
  tex.colorSpace = THREE.NoColorSpace;
  tex.generateMipmaps = false;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

let loading: Promise<Skies | null> | null = null;

/** Loads all skies once (0.4 MB). Resolves to null if a file is missing: the drawn sky stays. */
export function loadSkies(): Promise<Skies | null> {
  return (loading ??= Promise.all(CLOUDS.map(loadClouds)).then(
    ([yard, slag, cinder]) => ({ clouds: { yard: yard!, slag: slag!, cinder: cinder! } }),
    (err) => {
      console.warn('HDR sky not loaded', err);
      return null;
    },
  ));
}

/** The visible dome. `shared` are the drawn sky's uniforms, so the atmosphere drives both through one object. */
export function makeHdrSkyMaterial(skies: Skies, shared: Record<string, THREE.IUniform>): THREE.ShaderMaterial {
  const lines = drawSkylines();
  return new THREE.ShaderMaterial({
    uniforms: {
      ...shared,
      uClouds0: { value: skies.clouds.yard },
      uClouds1: { value: skies.clouds.slag },
      uClouds2: { value: skies.clouds.cinder },
      uRamp: { value: makeRamp(SKY_BANDS) },
      uSkyline: { value: lines.industry },
      uWaste: { value: lines.waste },
    },
    vertexShader: /* glsl */ `varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: DOME_FRAG,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
}

/** Haze colour (rgb) and strength (a) at the foot of the unfogged landmarks; strength 0 with the drawn sky. */
export const landmarkHaze = { value: new THREE.Vector4() };

/** Landmarks ignore fog to stay readable, but their feet must sink into the haze or they float above the ridges. */
export function hazeFeet(mat: THREE.Material): void {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uFeet = landmarkHaze;
    sh.vertexShader = 'varying float vFeetY;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n  vFeetY = (modelMatrix * vec4(transformed, 1.0)).y;');
    sh.fragmentShader =
      'varying float vFeetY; uniform vec4 uFeet;\n' +
      sh.fragmentShader.replace('#include <opaque_fragment>', '#include <opaque_fragment>\n  gl_FragColor.rgb = mix(gl_FragColor.rgb, uFeet.rgb, uFeet.a * (1.0 - smoothstep(6.0, 42.0, vFeetY)));');
  };
  mat.customProgramCacheKey = () => 'landmark-feet';
}

const ease = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Sky weights (yard, slag, cinder, relay; sum 1) at a depth z along the main route. `cinder`: influence of the Flats. */
export function skyWeights(z: number, cinder: number, out: { x: number; y: number; z: number; w: number }): void {
  const relay = ease(-112, -150, z);
  const slag = ease(34, 4, z) * (1 - relay);
  const rest = 1 - cinder;
  out.x = (1 - slag - relay) * rest;
  out.y = slag * rest;
  out.z = cinder;
  out.w = relay * rest;
}
