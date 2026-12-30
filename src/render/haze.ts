/**
 * Heat haze: sources are billboards drawn into a small offset buffer (depth-tested against the world), which post.ts
 * applies to the world picture before smoke and weapon are drawn over it.
 */
import * as THREE from 'three';

export const MAX_HEAT = 40;
/** x, y, z, radius, strength, floor per source; collected over one frame. */
export const heat = { data: new Float32Array(MAX_HEAT * 6), n: 0 };

/**
 * Call every frame the source is hot: `radius` in metres, `strength` 0..1. Nothing lower than `floor` shimmers, so
 * warning rings around a source on the ground hold still.
 */
export function addHeat(pos: { x: number; y: number; z: number }, radius: number, strength: number, floor = pos.y): void {
  if (heat.n >= MAX_HEAT || strength <= 0.01) return;
  const i = heat.n++ * 6;
  heat.data[i] = pos.x;
  heat.data[i + 1] = pos.y;
  heat.data[i + 2] = pos.z;
  heat.data[i + 3] = radius;
  heat.data[i + 4] = Math.min(1, strength);
  heat.data[i + 5] = floor;
}

const VERT = /* glsl */ `
attribute vec3 iPos; attribute vec3 iShape;
varying vec2 vP; varying float vZ; varying float vR; varying float vS; varying vec3 vW; varying float vFloor;
void main() {
  // the hot air stands over the source: a quad twice as tall as wide, facing the camera around the world's up axis
  vec3 toCam = cameraPosition - iPos;
  vec3 side = normalize(vec3(toCam.z, 0.0, -toCam.x) + vec3(1e-4, 0.0, 0.0));
  vec3 w = iPos + side * position.x * iShape.x * 2.0 + vec3(0.0, (position.y + 0.42) * iShape.x * 2.6, 0.0);
  vec4 mv = viewMatrix * vec4(w, 1.0);
  vP = position.xy * 2.0;
  vW = w;
  vZ = -mv.z;
  vR = iShape.x;
  vFloor = iShape.z;
  vS = iShape.y;
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = /* glsl */ `
uniform highp sampler2D tDepth; uniform vec2 uRes; uniform vec2 uNearFar; uniform float uTime;
varying vec2 vP; varying float vZ; varying float vR; varying float vS; varying vec3 vW; varying float vFloor;
float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.0), f.x), f.y);
}
void main() {
  float d = texture2D(tDepth, gl_FragCoord.xy / uRes).x;
  float sceneZ = uNearFar.x * uNearFar.y / (uNearFar.y - d * (uNearFar.y - uNearFar.x));
  // only what is behind the column of hot air shimmers
  float behind = clamp((sceneZ - vZ) / (vR * 0.6) + 0.6, 0.0, 1.0);
  float fall = (1.0 - smoothstep(0.3, 1.0, abs(vP.x))) * smoothstep(-1.0, -0.6, vP.y) * (1.0 - smoothstep(0.1, 1.0, vP.y));
  // the ground around the source stays still: warning rings and markers lie there
  float seenY = cameraPosition.y + (vW.y - cameraPosition.y) * sceneZ / vZ;
  float k = behind * fall * vS * smoothstep(0.1, 0.45, seenY - vFloor);
  if (k < 0.005) discard;
  // ripples that rise through the column
  vec2 q = vec2((vW.x + vW.z) * 4.5, vW.y * 6.0 - uTime * 5.5);
  vec2 off = vec2(noise(q) - 0.5, noise(q * 1.3 + 31.7) - 0.5) * 2.2;
  gl_FragColor = vec4(off * k, 0.0, 1.0);
}`;

export class HazePass {
  private target: THREE.WebGLRenderTarget | null = null;
  private geo = new THREE.InstancedBufferGeometry();
  private buffer = new THREE.InstancedInterleavedBuffer(heat.data, 6).setUsage(THREE.DynamicDrawUsage);
  private mat = new THREE.ShaderMaterial({
    uniforms: { tDepth: { value: null }, uRes: { value: new THREE.Vector2() }, uNearFar: { value: new THREE.Vector2(0.1, 100) }, uTime: { value: 0 } },
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
    // offsets add up; custom blending so the additive curve of the effects leaves them alone
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
  });
  private scene = new THREE.Scene();
  private warm = false;
  private clearColor = new THREE.Color();

  constructor() {
    const q = new THREE.PlaneGeometry(1, 1);
    this.geo.setIndex(q.getIndex());
    this.geo.setAttribute('position', q.getAttribute('position'));
    this.geo.setAttribute('iPos', new THREE.InterleavedBufferAttribute(this.buffer, 3, 0));
    this.geo.setAttribute('iShape', new THREE.InterleavedBufferAttribute(this.buffer, 3, 3));
    const mesh = new THREE.Mesh(this.geo, this.mat);
    mesh.frustumCulled = false;
    this.scene.add(mesh);
  }

  /** `w`, `h`: size of the world frame; the offsets are kept at a quarter of it. */
  resize(w: number, h: number): void {
    this.target?.dispose();
    this.target = new THREE.WebGLRenderTarget(Math.max(2, w >> 2), Math.max(2, h >> 2), { type: THREE.HalfFloatType, format: THREE.RGFormat, depthBuffer: false });
  }

  /** The offset buffer for this frame, or null when nothing is hot. */
  render(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera, depth: THREE.Texture, time: number): THREE.Texture | null {
    const t = this.target;
    if (!t || (heat.n === 0 && this.warm)) return null;
    // the very first frame draws once even with nothing hot, so the shader never compiles in combat
    this.warm = true;
    this.geo.instanceCount = Math.max(1, heat.n);
    this.buffer.needsUpdate = true;
    const u = this.mat.uniforms;
    u.tDepth.value = depth;
    u.uRes.value.set(t.width, t.height);
    u.uNearFar.value.set(camera.near, camera.far);
    u.uTime.value = time % 64;
    const alpha = renderer.getClearAlpha();
    renderer.getClearColor(this.clearColor);
    renderer.setRenderTarget(t);
    renderer.setClearColor(0x000000, 0);
    renderer.clear(true, false, false);
    renderer.render(this.scene, camera);
    renderer.setClearColor(this.clearColor, alpha);
    return t.texture;
  }

  dispose(): void {
    this.target?.dispose();
    this.target = null;
    this.geo.dispose();
    this.mat.dispose();
  }
}
