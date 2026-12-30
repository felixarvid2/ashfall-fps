import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { HazePass } from './haze';
import { softPass } from './particles';

/**
 * HDR frame: world (MSAA, half float) -> ambient occlusion and heat haze -> soft particles -> weapon -> bloom ->
 * tone map, grade, vignette, dither.
 * Shaders that include <tonemapping_fragment>/<colorspace_fragment> need no change: three.js turns both into no-ops
 * while it renders to a target, so tone mapping happens once, in the final pass.
 */

const VERT = /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

/** Colour look of a sector. Applied after tone mapping, on display-linear colour. */
export interface Grade {
  /** Multiplies highlights / shadows (linear RGB). */
  gain: THREE.Color;
  shade: THREE.Color;
  sat: number;
  contrast: number;
}
const grade = (gain: [number, number, number], shade: [number, number, number], sat: number, contrast: number): Grade => ({
  gain: new THREE.Color().setRGB(...gain),
  shade: new THREE.Color().setRGB(...shade),
  sat,
  contrast,
});
/** Dirty industry: muted overall, rust-warm lights over sooty, slightly cold shadows. */
export const GRADES = {
  refinery: grade([1.04, 1.0, 0.92], [0.98, 0.98, 1.0], 1.12, 1.13),
  cinder: grade([1.03, 1.0, 0.95], [0.94, 0.98, 1.06], 0.95, 1.14),
  vaults: grade([1.03, 1.02, 0.94], [0.95, 1.02, 0.99], 0.95, 1.13),
} as const;

/**
 * Ground-truth AO (Jimenez et al. 2016): per slice, find both horizons in the depth buffer and integrate the visible,
 * cosine-weighted arc. Own pass because three's GTAOPass drops the slice weighting, which leaves floors seen at a
 * grazing angle fully lit even right next to a wall. Normals are rebuilt from depth, so the scene is drawn once.
 * Output: r = visibility, g = view depth (m).
 */
const AO_FRAG = /* glsl */ `
uniform highp sampler2D tDepth; uniform vec2 uProj; uniform vec2 uSize; uniform float uNear; uniform float uFar; uniform float uRadius;
varying vec2 vUv;
#define PI 3.14159265
float lin(float d){ return uNear * uFar / (uFar - d * (uFar - uNear)); }
vec3 pos(vec2 uv, float z){ return vec3((uv * 2.0 - 1.0) / uProj * z, -z); }
float inside(vec2 uv){ vec2 q = step(vec2(0.0), uv) * step(uv, vec2(1.0)); return q.x * q.y; }
vec3 at(vec2 uv){ return pos(uv, lin(textureLod(tDepth, uv, 0.0).x)); }
void main(){
  // At half resolution vUv lies exactly between depth texels; snap it, or rounding picks a different one per row.
  vec2 full = vec2(textureSize(tDepth, 0));
  vec2 px = 1.0 / full;
  vec2 uv = (floor(vUv * full + 0.01) + 0.5) * px;
  float d = textureLod(tDepth, uv, 0.0).x;
  if (d >= 1.0) { gl_FragColor = vec4(1.0, uFar, 0.0, 1.0); return; }
  vec3 P = pos(uv, lin(d));
  vec3 l = at(uv - vec2(px.x, 0.0)), rr = at(uv + vec2(px.x, 0.0)), b = at(uv - vec2(0.0, px.y)), t = at(uv + vec2(0.0, px.y));
  vec3 dx = abs(l.z - P.z) < abs(rr.z - P.z) ? P - l : rr - P;
  vec3 dy = abs(b.z - P.z) < abs(t.z - P.z) ? P - b : t - P;
  vec3 N = normalize(cross(dx, dy));
  vec3 V = normalize(-P);
  // radius on screen, in uv; capped so close surfaces do not sample the whole frame
  float ruv = min(uRadius * uProj.y / (2.0 * -P.z), 0.22);
  // 4x4 rotation/offset pattern, removed again by the 4x4 blur
  vec2 c = mod(gl_FragCoord.xy, 4.0);
  float n1 = (mod(floor(c.x) + 4.0 * floor(c.y) * 1.0, 16.0) * 7.0);
  float rot = fract(n1 / 16.0), jit = fract(n1 * 0.4375 + floor(c.y) * 0.25 + 0.125);
  float vis = 0.0;
  for (int s = 0; s < SLICES; s++) {
    float phi = (float(s) + rot) * PI / float(SLICES);
    vec2 om = vec2(cos(phi), sin(phi));
    vec3 dir = vec3(om, 0.0);
    vec3 ortho = dir - dot(dir, V) * V;
    vec3 axis = normalize(cross(ortho, V));
    vec3 pn = N - axis * dot(N, axis);
    float pl = max(length(pn), 1e-4);
    float cn = clamp(dot(pn, V) / pl, 0.0, 1.0);
    float n = sign(dot(ortho, pn)) * acos(cn);
    float low0 = cos(n + PI * 0.5), low1 = cos(n - PI * 0.5);
    float h0 = low0, h1 = low1;
    vec2 stepUv = om * ruv * vec2(uSize.y / uSize.x, 1.0);
    for (int j = 0; j < STEPS; j++) {
      float k = (float(j) + jit) / float(STEPS);
      k = k * k + 1.5 / (uSize.y * ruv);
      vec2 u0 = uv + stepUv * k, u1 = uv - stepUv * k;
      vec3 a0 = at(u0) - P, a1 = at(u1) - P;
      float l0 = length(a0), l1 = length(a1);
      // fade by distance: far samples fall back to the open hemisphere
      float w0 = clamp(2.0 - 2.0 * l0 / uRadius, 0.0, 1.0), w1 = clamp(2.0 - 2.0 * l1 / uRadius, 0.0, 1.0);
      // nothing is known outside the frame
      w0 *= inside(u0); w1 *= inside(u1);
      h0 = max(h0, mix(low0, dot(a0 / max(l0, 1e-4), V), w0));
      h1 = max(h1, mix(low1, dot(a1 / max(l1, 1e-4), V), w1));
    }
    float g0 = -acos(clamp(h1, -1.0, 1.0)), g1 = acos(clamp(h0, -1.0, 1.0));
    vis += pl * 0.25 * ((cn + 2.0 * g0 * sin(n) - cos(2.0 * g0 - n)) + (cn + 2.0 * g1 * sin(n) - cos(2.0 * g1 - n)));
  }
  gl_FragColor = vec4(clamp(vis / float(SLICES), 0.0, 1.0), -P.z, 0.0, 1.0);
}`;

/** 4x4 box that only mixes pixels at a similar depth. */
const AO_BLUR_FRAG = /* glsl */ `
uniform sampler2D tSrc; uniform vec2 uTexel; varying vec2 vUv;
void main(){
  vec2 c = texture2D(tSrc, vUv).rg;
  float sum = 0.0, wt = 0.0;
  for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) {
    vec2 s = texture2D(tSrc, vUv + (vec2(float(x), float(y)) - 1.5) * uTexel).rg;
    float w = exp(-abs(s.g - c.g) / (0.04 * c.g + 0.02));
    sum += s.r * w; wt += w;
  }
  gl_FragColor = vec4(wt > 0.0 ? sum / wt : c.r, c.g, 0.0, 1.0);
}`;

const COMPOSITE_FRAG = /* glsl */ `
uniform sampler2D tScene; uniform sampler2D tAO; uniform highp sampler2D tDepth; uniform vec2 uTexel;
uniform float uPower; uniform float uFog; uniform float uNear; uniform float uFar; uniform float uDebug;
uniform float uAOOn; uniform sampler2D tHaze; uniform float uHaze; uniform float uDebugHeat; uniform float uAspectWH;
varying vec2 vUv;
/** Largest heat offset, as a share of the frame height (a couple of pixels at 1080p). */
#define HAZE_MAX 0.0022
/** Where the world is read from: shifted by the hot air, never near the crosshair. */
vec2 hazeUv(){
  vec2 o = texture2D(tHaze, vUv).rg;
  o /= max(1.0, length(o));
  o *= smoothstep(0.035, 0.14, length((vUv - 0.5) * vec2(uAspectWH, 1.0)));
  vec2 uv = vUv + o * HAZE_MAX * vec2(1.0 / uAspectWH, 1.0);
  // glowing markers, tracers and eyes hold still
  vec3 a = texture2D(tScene, vUv).rgb, b = texture2D(tScene, uv).rgb;
  float lum = max(max(a.r, max(a.g, a.b)), max(b.r, max(b.g, b.b)));
  return mix(uv, vUv, smoothstep(0.8, 1.8, lum));
}
void main(){
  vec2 uv = uHaze > 0.5 ? hazeUv() : vUv;
  vec4 c = texture2D(tScene, uv);
  if (uDebugHeat > 0.5) { gl_FragColor = vec4(c.rgb * 0.4 + vec3(abs(uv - vUv) * 500.0, 0.0), 1.0); return; }
  if (uAOOn < 0.5) { gl_FragColor = vec4(c.rgb, 1.0); return; }
  float d = texture2D(tDepth, vUv).x;
  float z = uNear * uFar / (uFar - d * (uFar - uNear));
  // depth-aware upsample of the smaller AO buffer: no halos around silhouettes
  vec2 f = fract(vUv / uTexel - 0.5), base = (floor(vUv / uTexel - 0.5) + 0.5) * uTexel;
  float sum = 0.0, wt = 1e-4;
  for (int i = 0; i < 4; i++) {
    vec2 o = vec2(float(i & 1), float(i >> 1));
    vec2 s = texture2D(tAO, base + o * uTexel).rg;
    vec2 b = mix(1.0 - f, f, o);
    float w = (b.x * b.y + 0.01) * exp(-abs(s.g - z) / (0.03 * z + 0.02));
    sum += s.r * w; wt += w;
  }
  float ao = pow(sum / wt, uPower);
  if (wt < 0.001) ao = 1.0;
  // haze in front of a surface hides its creases; glowing pixels are not shaded
  float g = uFog * z;
  float k = exp(-g * g) * (1.0 - smoothstep(0.8, 2.0, max(c.r, max(c.g, c.b))));
  if (d >= 1.0) k = 0.0;
  ao = mix(1.0, ao, k);
  gl_FragColor = uDebug > 0.5 ? vec4(vec3(ao), 1.0) : vec4(c.rgb * ao, 1.0);
}`;

/** 13-tap downsample; the first level also applies a soft threshold and a per-block luma weight against fireflies. */
const DOWN_FRAG = /* glsl */ `
uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uThreshold;
varying vec2 vUv;
vec3 s(vec2 o){ return min(texture2D(tSrc, vUv + o * uTexel).rgb, vec3(40.0)); }
float w(vec3 c){
#ifdef FIRST
  return 1.0 / (1.0 + max(c.r, max(c.g, c.b)));
#else
  return 1.0;
#endif
}
void main(){
  vec3 a=s(vec2(-2,-2)), b=s(vec2(0,-2)), c=s(vec2(2,-2)), d=s(vec2(-2,0)), e=s(vec2(0)), f=s(vec2(2,0)), g=s(vec2(-2,2)), h=s(vec2(0,2)), i=s(vec2(2,2));
  vec3 j=s(vec2(-1,-1)), k=s(vec2(1,-1)), l=s(vec2(-1,1)), m=s(vec2(1,1));
  vec3 q0=(j+k+l+m)*0.25, q1=(a+b+d+e)*0.25, q2=(b+c+e+f)*0.25, q3=(d+e+g+h)*0.25, q4=(e+f+h+i)*0.25;
  float w0=0.5*w(q0), w1=0.125*w(q1), w2=0.125*w(q2), w3=0.125*w(q3), w4=0.125*w(q4);
  vec3 o=(q0*w0+q1*w1+q2*w2+q3*w3+q4*w4)/(w0+w1+w2+w3+w4);
#ifdef FIRST
  float br = max(o.r, max(o.g, o.b));
  float knee = uThreshold * 0.5;
  float soft = clamp(br - uThreshold + knee, 0.0, 2.0 * knee);
  soft = soft * soft / (4.0 * knee + 1e-4);
  o *= max(soft, br - uThreshold) / max(br, 1e-4);
#endif
  gl_FragColor = vec4(o, 1.0);
}`;

/** 3x3 tent upsample, added onto the next larger level. */
const UP_FRAG = /* glsl */ `
uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uWeight;
varying vec2 vUv;
vec3 s(vec2 o){ return texture2D(tSrc, vUv + o * uTexel).rgb; }
void main(){
  vec3 o = s(vec2(0)) * 4.0 + (s(vec2(-1,0)) + s(vec2(1,0)) + s(vec2(0,-1)) + s(vec2(0,1))) * 2.0 + s(vec2(-1,-1)) + s(vec2(1,-1)) + s(vec2(-1,1)) + s(vec2(1,1));
  gl_FragColor = vec4(o / 16.0 * uWeight, 1.0);
}`;

const FINAL_FRAG = /* glsl */ `
uniform sampler2D tScene; uniform sampler2D tBloom; uniform float uBloom; uniform float uTime; uniform float uVignette;
uniform vec3 uGain; uniform vec3 uShade; uniform float uSat; uniform float uContrast; uniform vec2 uAspect;
varying vec2 vUv;
#include <common>
#include <tonemapping_pars_fragment>
float rnd(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main(){
  vec3 c = texture2D(tScene, vUv).rgb;
  c += texture2D(tBloom, vUv).rgb * uBloom;
  c = TONEMAP(c);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c *= mix(uShade, uGain, smoothstep(0.02, 0.55, l));
  c = max(mix(vec3(l), c, uSat), 0.0);
  c = 0.18 * pow(c / 0.18, vec3(uContrast));
  vec2 p = (vUv - 0.5) * uAspect;
  c *= 1.0 - uVignette * smoothstep(0.25, 1.05, dot(p, p) * 1.6);
  c = clamp(c, 0.0, 1.0);
  c = mix(pow(c, vec3(0.41666)) * 1.055 - vec3(0.055), c * 12.92, vec3(lessThanEqual(c, vec3(0.0031308))));
  // triangular noise: hides banding in the sky and the haze, reads as faint film grain
  vec2 g = gl_FragCoord.xy + fract(uTime * 7.13) * 311.0;
  c += (rnd(g) + rnd(g + 17.7) - 1.0) * (1.6 / 255.0);
  gl_FragColor = vec4(c, 1.0);
}`;

/**
 * Additive effects were tuned for blending in sRGB. In a linear buffer their soft edges turn into hard discs, so while
 * no tone mapping is compiled in (= drawing to the HDR target) their alpha follows the display curve instead.
 * Installed on the prototype because effect materials are created all over the renderer.
 */
export function installAdditiveCurve(): void {
  const P = THREE.Material.prototype;
  // Plain untextured additive shapes are ground markers (warning rings, lanes, cones). Opacity tells the player idle
  // from danger, so it needs the curve too (0.08 must stay faint); the boost keeps strong markers as bright as before.
  const marker = (m: THREE.Material) => (m as THREE.MeshBasicMaterial).isMeshBasicMaterial === true && !(m as THREE.MeshBasicMaterial).map && !m.vertexColors;
  P.onBeforeCompile = function (this: THREE.Material, sh) {
    if (this.blending !== THREE.AdditiveBlending) return;
    const code = marker(this) ? 'gl_FragColor = vec4(gl_FragColor.rgb * 2.0, pow(clamp(gl_FragColor.a, 0.0, 1.0), 1.6));' : 'gl_FragColor.a = pow(clamp(gl_FragColor.a, 0.0, 1.0), 1.5);';
    sh.fragmentShader = sh.fragmentShader.replace(
      '#include <colorspace_fragment>',
      `#ifndef TONE_MAPPING\n  ${code}\n#endif\n#include <colorspace_fragment>`,
    );
  };
  P.customProgramCacheKey = function (this: THREE.Material) {
    if (this.blending === THREE.AdditiveBlending) return marker(this) ? 'additive-marker' : 'additive';
    return this.onBeforeCompile === P.onBeforeCompile ? '' : this.onBeforeCompile.toString();
  };
}

const LEVELS = 6;

export interface PostOptions {
  msaa: number;
  ao: boolean;
  aoScale: number;
  aoSamples: number;
  /** 0..1, 0 = off. */
  bloom: number;
}

const quadMat = (frag: string, uniforms: Record<string, THREE.IUniform>, extra: THREE.ShaderMaterialParameters = {}) =>
  new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending, ...extra });

export class PostPipeline {
  private world!: THREE.WebGLRenderTarget;
  private frame!: THREE.WebGLRenderTarget;
  private down: THREE.WebGLRenderTarget[] = [];
  private aoRaw: THREE.WebGLRenderTarget | null = null;
  private aoSoft: THREE.WebGLRenderTarget | null = null;
  private quad = new FullScreenQuad();
  private opts: PostOptions = { msaa: 4, ao: true, aoScale: 0.5, aoSamples: 16, bloom: 0.6 };
  private w = 0;
  private h = 0;
  /** Sector look, blended by the atmosphere's zone weights. */
  private look: Grade = grade([1, 1, 1], [1, 1, 1], 1, 1);
  /** Dev: show the AO term only. */
  debugAO = false;
  /** Dev: show where the heat haze moves the picture. */
  debugHeat = false;
  private haze = new HazePass();

  private composite = quadMat(COMPOSITE_FRAG, {
    tScene: { value: null }, tAO: { value: null }, tDepth: { value: null },
    uTexel: { value: new THREE.Vector2() }, uPower: { value: 2.2 }, uFog: { value: 0 }, uNear: { value: 0.1 }, uFar: { value: 100 }, uDebug: { value: 0 },
    uAOOn: { value: 1 }, tHaze: { value: null }, uHaze: { value: 0 }, uDebugHeat: { value: 0 }, uAspectWH: { value: 1 },
  });
  private ao = quadMat(AO_FRAG, {
    tDepth: { value: null }, uProj: { value: new THREE.Vector2() }, uSize: { value: new THREE.Vector2() }, uNear: { value: 0.1 }, uFar: { value: 100 }, uRadius: { value: 1.6 },
  }, { defines: { SLICES: 2, STEPS: 4 } });
  private aoBlur = quadMat(AO_BLUR_FRAG, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } });
  private first = quadMat(DOWN_FRAG, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 1 } }, { defines: { FIRST: 1 } });
  private next = quadMat(DOWN_FRAG, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 0 } });
  private up = quadMat(UP_FRAG, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uWeight: { value: 1 } }, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendEquation: THREE.AddEquation, transparent: true });
  private final = quadMat(FINAL_FRAG, {
    tScene: { value: null }, tBloom: { value: null }, uBloom: { value: 0 }, uTime: { value: 0 }, uVignette: { value: 0.32 }, toneMappingExposure: { value: 1 },
    uGain: { value: this.look.gain }, uShade: { value: this.look.shade }, uSat: { value: 1 }, uContrast: { value: 1 }, uAspect: { value: new THREE.Vector2(1, 1) },
  }, { defines: { TONEMAP: 'AgXToneMapping' } });
  private black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);

  constructor(private renderer: THREE.WebGLRenderer) {
    this.black.needsUpdate = true;
  }

  /** Internal frame height in pixels (point sprites scale with it). */
  get height(): number {
    return this.h;
  }
  get width(): number {
    return this.w;
  }

  configure(o: PostOptions, w: number, h: number): void {
    w = Math.max(2, Math.round(w));
    h = Math.max(2, Math.round(h));
    const p = this.opts;
    const same = this.world && w === this.w && h === this.h && o.msaa === p.msaa && o.ao === p.ao && o.aoScale === p.aoScale && o.aoSamples === p.aoSamples;
    this.opts = { ...o };
    if (same) return;
    this.w = w;
    this.h = h;
    this.release();
    const depth = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    this.world = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: o.msaa, depthTexture: depth });
    // always its own target: the soft particles drawn into it read the world's depth and colour
    this.frame = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: o.msaa });
    this.haze.resize(w, h);
    if (o.ao) {
      const aw = Math.max(2, Math.round(w * o.aoScale)), ah = Math.max(2, Math.round(h * o.aoScale));
      const t: THREE.RenderTargetOptions = { type: THREE.HalfFloatType, format: THREE.RGFormat, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter };
      this.aoRaw = new THREE.WebGLRenderTarget(aw, ah, t);
      this.aoSoft = new THREE.WebGLRenderTarget(aw, ah, t);
      // samples = slices x steps x 2 sides
      this.ao.defines.SLICES = o.aoSamples > 8 ? 3 : 2;
      this.ao.defines.STEPS = o.aoSamples > 8 ? 5 : 4;
      this.ao.needsUpdate = true;
    }
    let bw = w, bh = h;
    for (let i = 0; i < LEVELS; i++) {
      bw = Math.max(2, bw >> 1);
      bh = Math.max(2, bh >> 1);
      this.down.push(new THREE.WebGLRenderTarget(bw, bh, { type: THREE.HalfFloatType, depthBuffer: false }));
    }
  }

  private release(): void {
    if (this.world) {
      this.world.depthTexture?.dispose();
      this.world.dispose();
      this.frame.dispose();
    }
    for (const d of this.down) d.dispose();
    this.down = [];
    this.aoRaw?.dispose();
    this.aoSoft?.dispose();
    this.aoRaw = this.aoSoft = null;
  }

  private draw(mat: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null): void {
    this.renderer.setRenderTarget(target);
    this.quad.material = mat;
    this.quad.render(this.renderer);
  }

  private runAO(camera: THREE.PerspectiveCamera): THREE.Texture {
    const raw = this.aoRaw!, soft = this.aoSoft!;
    const u = this.ao.uniforms, e = camera.projectionMatrix.elements;
    u.tDepth.value = this.world.depthTexture;
    u.uProj.value.set(e[0], e[5]);
    u.uSize.value.set(raw.width, raw.height);
    u.uNear.value = camera.near;
    u.uFar.value = camera.far;
    this.draw(this.ao, raw);
    this.aoBlur.uniforms.tSrc.value = raw.texture;
    this.aoBlur.uniforms.uTexel.value.set(1 / raw.width, 1 / raw.height);
    this.draw(this.aoBlur, soft);
    return soft.texture;
  }

  /** Blend target for the sector look; weights 0..1. */
  setLook(cinder: number, vaults: number): void {
    const l = this.look, a = GRADES.refinery;
    l.gain.copy(a.gain).lerp(GRADES.cinder.gain, cinder).lerp(GRADES.vaults.gain, vaults);
    l.shade.copy(a.shade).lerp(GRADES.cinder.shade, cinder).lerp(GRADES.vaults.shade, vaults);
    const mix = (k: 'sat' | 'contrast') => THREE.MathUtils.lerp(THREE.MathUtils.lerp(a[k], GRADES.cinder[k], cinder), GRADES.vaults[k], vaults);
    this.final.uniforms.uSat.value = mix('sat');
    this.final.uniforms.uContrast.value = mix('contrast');
  }

  /** Draws the frame to the canvas. `soft` is drawn over the world with a depth fade, `fog` = exp2 density. */
  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, soft: THREE.Scene, weapon: { scene: THREE.Scene; camera: THREE.Camera } | null, time: number, fog: number): void {
    const r = this.renderer;
    r.setRenderTarget(this.world);
    r.clear(true, true, true);
    r.render(scene, camera);

    const u = this.composite.uniforms;
    const offsets = this.haze.render(r, camera, this.world.depthTexture!, time);
    u.tHaze.value = offsets ?? this.black;
    u.uHaze.value = offsets ? 1 : 0;
    u.uDebugHeat.value = this.debugHeat ? 1 : 0;
    u.uAspectWH.value = this.w / this.h;
    u.uAOOn.value = this.opts.ao ? 1 : 0;
    if (this.opts.ao) {
      u.tAO.value = this.runAO(camera);
      u.uTexel.value.set(1 / this.aoSoft!.width, 1 / this.aoSoft!.height);
    } else u.tAO.value = this.black;
    u.tScene.value = this.world.texture;
    u.tDepth.value = this.world.depthTexture;
    u.uFog.value = fog;
    u.uNear.value = camera.near;
    u.uFar.value = camera.far;
    u.uDebug.value = this.debugAO ? 1 : 0;
    r.setRenderTarget(this.frame);
    r.clear(true, true, true);
    this.draw(this.composite, this.frame);

    softPass.tDepth.value = this.world.depthTexture;
    softPass.tColor.value = this.world.texture;
    softPass.uRes.value.set(this.w, this.h);
    softPass.uNearFar.value.set(camera.near, camera.far);
    r.setRenderTarget(this.frame);
    r.render(soft, camera);
    if (weapon) {
      r.setRenderTarget(this.frame);
      r.clearDepth();
      r.render(weapon.scene, weapon.camera);
    }

    const f = this.final.uniforms;
    f.tBloom.value = this.black;
    if (this.opts.bloom > 0.01) {
      let src: THREE.WebGLRenderTarget = this.frame;
      this.down.forEach((d, i) => {
        const m = i === 0 ? this.first : this.next;
        m.uniforms.tSrc.value = src.texture;
        m.uniforms.uTexel.value.set(1 / src.width, 1 / src.height);
        this.draw(m, d);
        src = d;
      });
      for (let i = LEVELS - 1; i > 0; i--) {
        const s = this.down[i];
        this.up.uniforms.tSrc.value = s.texture;
        this.up.uniforms.uTexel.value.set(1 / s.width, 1 / s.height);
        this.up.uniforms.uWeight.value = 0.85;
        this.draw(this.up, this.down[i - 1]);
      }
      f.tBloom.value = this.down[0].texture;
    }
    f.tScene.value = this.frame.texture;
    f.uBloom.value = this.opts.bloom * 0.35;
    f.uTime.value = time % 64;
    f.toneMappingExposure.value = r.toneMappingExposure * 1.12; // AgX maps mid grey a little darker than the direct path
    f.uAspect.value.set(this.w / this.h > 1 ? 1.15 : 1, 1);
    this.draw(this.final, null);
  }

  /** Dev: swap the tone mapping operator ('ACESFilmicToneMapping' | 'AgXToneMapping' | 'NeutralToneMapping'). */
  setToneMap(fn: string): void {
    this.final.defines.TONEMAP = fn;
    this.final.needsUpdate = true;
  }

  dispose(): void {
    this.release();
    this.haze.dispose();
    for (const m of [this.ao, this.aoBlur, this.composite, this.first, this.next, this.up, this.final]) m.dispose();
    this.black.dispose();
    this.quad.dispose();
  }
}
