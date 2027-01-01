/**
 * Reflection and fill-light maps per sector, rendered once from tiny scenes: a dome (the photographed clouds under this
 * file's own colour ramp, or a plain gradient without them) and a few unlit emitters. Surroundings are dark and the emitters small and bright: metal gets something to mirror without
 * the ambient level rising.
 */
import * as THREE from 'three';
import type { LevelDef } from '../content/levelTypes';
import { makeRamp, SKY_TEXEL, type Bands, type Skies } from './sky';

export type Sector = 'refinery' | 'slag' | 'cinder' | 'relay' | 'vaults';

export interface SectorEnv {
  texture: THREE.Texture;
  /** `scene.environmentIntensity` for this map. */
  intensity: number;
}
export type SectorEnvs = Record<Sector, SectorEnv>;

type RGB = readonly [number, number, number];

/** An unlit box at azimuth/elevation (radians) on a 14 m shell, facing the centre. */
interface Glow {
  az: number;
  el: number;
  w: number;
  h: number;
  color: RGB;
}

const DOME_R = 20;
const GLOW_R = 14;

function dome(bands: Bands): THREE.Mesh {
  const geo = new THREE.SphereGeometry(DOME_R, 48, 32);
  const pos = geo.getAttribute('position');
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) / DOME_R, y = pos.getY(i) / DOME_R, z = pos.getZ(i) / DOME_R;
    // uneven smoke: brightness varies around the horizon, so a turning barrel catches changing light
    const k = 1 + 0.25 * Math.sin(Math.atan2(z, x) * 3 + y * 5) + 0.15 * Math.sin(Math.atan2(z, x) * 7 - y * 11);
    let j = 1;
    while (j < bands.length - 1 && y > bands[j][0]) j++;
    const [y0, a] = bands[j - 1];
    const [y1, b] = bands[j];
    const t = Math.min(1, Math.max(0, (y - y0) / (y1 - y0)));
    for (let c = 0; c < 3; c++) col[i * 3 + c] = (a[c] + (b[c] - a[c]) * t) * k;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide }));
}

/**
 * Clouds over the same ramp as the plain dome, so the mean light is unchanged. The sun behind them is capped: the
 * directional light already brings it.
 */
function cloudDome(clouds: THREE.CubeTexture, bands: Bands): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    uniforms: { uClouds: { value: clouds }, uRamp: { value: makeRamp([bands], -1) } },
    vertexShader: /* glsl */ `varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `uniform samplerCube uClouds; uniform sampler2D uRamp; varying vec3 vP;
      ${SKY_TEXEL}
      void main(){
        vec3 d = normalize(vP);
        vec3 k = min(skyTexel(uClouds, vec3(d.x, max(d.y, 0.004), d.z)), vec3(3.0));
        gl_FragColor = vec4(texture2D(uRamp, vec2(d.y * 0.5 + 0.5, 0.5)).rgb * mix(vec3(1.0), k, smoothstep(0.0, 0.05, d.y)), 1.0);
      }`,
    side: THREE.BackSide,
  });
  return new THREE.Mesh(new THREE.SphereGeometry(DOME_R, 48, 32), mat);
}

function glow(g: Glow): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(g.w, g.h, 0.2), new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(...g.color) }));
  m.position.set(Math.cos(g.el) * Math.sin(g.az), Math.sin(g.el), Math.cos(g.el) * Math.cos(g.az)).multiplyScalar(GLOW_R);
  m.lookAt(0, 0, 0);
  return m;
}

/** Azimuth of the sun (atmosphere.ts), for the bright patch behind the smoke. */
const SUN_AZ = Math.atan2(-0.62, 0.5);

const REFINERY: Bands = [
  [-1, [0.036, 0.028, 0.022]],
  [-0.08, [0.07, 0.048, 0.033]],
  [0.05, [0.44, 0.24, 0.12]],
  [0.25, [0.2, 0.15, 0.125]],
  // cold smoke overhead against the warm horizon: steel turned upward stays grey-blue
  [0.55, [0.115, 0.125, 0.155]],
  [1, [0.085, 0.1, 0.135]],
];
const SLAG: Bands = [
  [-1, [0.045, 0.024, 0.014]],
  [-0.08, [0.1, 0.045, 0.02]],
  [0.05, [0.5, 0.2, 0.075]],
  [0.25, [0.2, 0.125, 0.095]],
  [0.55, [0.12, 0.115, 0.13]],
  [1, [0.085, 0.092, 0.118]],
];
const RELAY: Bands = [
  [-1, [0.034, 0.03, 0.028]],
  [-0.08, [0.065, 0.054, 0.048]],
  [0.05, [0.36, 0.235, 0.165]],
  [0.25, [0.175, 0.16, 0.16]],
  [0.55, [0.115, 0.13, 0.165]],
  [1, [0.085, 0.104, 0.145]],
];

function refineryScene(bands: Bands, clouds?: THREE.CubeTexture): THREE.Scene {
  const s = new THREE.Scene();
  s.add(
    clouds ? cloudDome(clouds, bands) : dome(bands),
    // furnace mouths and flare stacks
    glow({ az: 0.7, el: 0.06, w: 3.2, h: 1.6, color: [7, 2.2, 0.45] }),
    glow({ az: 3.4, el: 0.12, w: 1.6, h: 2.4, color: [6, 1.7, 0.3] }),
    glow({ az: -2.1, el: 0.02, w: 4, h: 0.8, color: [3.5, 1.1, 0.25] }),
  );
  // the photograph has its own bright break there
  if (!clouds) s.add(glow({ az: SUN_AZ, el: 0.65, w: 5, h: 4, color: [1.9, 1.35, 0.9] }));
  return s;
}

function cinderScene(level: LevelDef, clouds?: THREE.CubeTexture): THREE.Scene {
  const zone = level.zones?.find((z) => !z.interior);
  const top = new THREE.Color(zone?.skyTop ?? 0x10131c);
  const hor = new THREE.Color(zone?.skyHorizon ?? 0x6a6a70);
  const s = new THREE.Scene();
  const bands: Bands = [
      [-1, [0.075, 0.072, 0.07]],
      [-0.05, [0.17, 0.168, 0.17]],
      [0.04, [hor.r * 3, hor.g * 3.15, hor.b * 3.4]],
      [0.4, [hor.r * 1.5, hor.g * 1.65, hor.b * 2]],
      [1, [top.r * 9, top.g * 10, top.b * 11]],
  ];
  s.add(clouds ? cloudDome(clouds, bands) : dome(bands));
  if (!clouds) s.add(glow({ az: SUN_AZ, el: 0.65, w: 6, h: 5, color: [2.2, 2.6, 3.4] }));
  return s;
}

function vaultsScene(level: LevelDef): THREE.Scene {
  const zone = level.zones?.find((z) => z.interior);
  const haze = new THREE.Color(zone?.fogColor ?? 0x23463a);
  const s = new THREE.Scene();
  s.add(
    dome([
      // wet floor: near black, with a thin sheen line below the horizon
      [-1, [0.006, 0.01, 0.008]],
      [-0.2, [0.01, 0.018, 0.013]],
      [-0.06, [haze.r * 3, haze.g * 2.4, haze.b * 2.4]],
      [0.05, [haze.r * 3.5, haze.g * 2.6, haze.b * 2.6]],
      [0.35, [0.03, 0.075, 0.052]],
      [1, [0.025, 0.045, 0.035]],
    ]),
  );
  // rows of lamp strips overhead
  const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(3.6, 6.2, 4.6) });
  for (let row = -2; row <= 2; row++) {
    for (let seg = -1; seg <= 1; seg++) {
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.15, 5), mat);
      lamp.position.set(row * 4.5, 7, seg * 6.5);
      s.add(lamp);
    }
  }
  return s;
}

export function makeSectorEnvs(renderer: THREE.WebGLRenderer, level: LevelDef, skies: Skies | null): SectorEnvs {
  const pm = new THREE.PMREMGenerator(renderer);
  // default size (256), the same as the studio room's map: swapping them never changes a shader
  const bake = (scene: THREE.Scene, intensity: number): SectorEnv => {
    const texture = pm.fromScene(scene, 0.04).texture;
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.geometry.dispose();
        const mat = m.material as THREE.ShaderMaterial;
        mat.uniforms?.uRamp?.value.dispose();
        mat.dispose();
      }
    });
    return { texture, intensity };
  };
  const envs: SectorEnvs = {
    refinery: bake(refineryScene(REFINERY, skies?.clouds.yard), 1.35),
    slag: bake(refineryScene(SLAG, skies?.clouds.slag), 1.35),
    cinder: bake(cinderScene(level, skies?.clouds.cinder), 0.85),
    relay: bake(refineryScene(RELAY, skies?.clouds.yard), 1.35),
    vaults: bake(vaultsScene(level), 0.75),
  };
  pm.dispose();
  return envs;
}
