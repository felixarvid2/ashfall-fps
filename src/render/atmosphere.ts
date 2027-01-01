import * as THREE from 'three';
import { SunLight } from 'three/examples/jsm/lights/SunLight.js';
import type { AtmosphereZone } from '../content/levelTypes';
import { ParticleSystem } from './particles';
import { makeGlowTexture } from './textures';
import { SHADOWS, type QualityDef, type ShadowQuality } from './quality';
import { sceneLight } from './sceneLight';
import type { SectorEnvs } from './sectorEnv';
import { makeSkyMaterial } from './shaders';
import { landmarkHaze, makeHdrSkyMaterial, skyWeights, type Skies } from './sky';

/** Everything an atmosphere zone can change. Colours are linear THREE.Colors; intensities are absolute for this renderer. */
interface Look {
  fog: THREE.Color;
  fogD: number;
  amb: THREE.Color;
  ambI: number;
  sun: THREE.Color;
  sunI: number;
  top: THREE.Color;
  hor: THREE.Color;
  pCol: THREE.Color;
  pDen: number;
}
const newLook = (): Look => ({ fog: new THREE.Color(), fogD: 0, amb: new THREE.Color(), ambI: 0, sun: new THREE.Color(), sunI: 0, top: new THREE.Color(), hor: new THREE.Color(), pCol: new THREE.Color(), pDen: 1 });
const lerpLook = (a: Look, z: AtmosphereZone, w: number, tmp: THREE.Color): void => {
  a.fog.lerp(tmp.setHex(z.fogColor), w);
  a.fogD += (z.fogDensity - a.fogD) * w;
  a.amb.lerp(tmp.setHex(z.ambientColor), w);
  a.ambI += (z.ambientIntensity - a.ambI) * w;
  a.sun.lerp(tmp.setHex(z.sunColor), w);
  a.sunI += (z.sunIntensity - a.sunI) * w;
  a.top.lerp(tmp.setHex(z.skyTop), w);
  a.hor.lerp(tmp.setHex(z.skyHorizon), w);
  a.pCol.lerp(tmp.setHex(z.particleColor), w);
  a.pDen += (z.particleDensity - a.pDen) * w;
};
const smooth01 = (x: number): number => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

/**
 * Suggested Cinder Flats zone look (for level authors). Source: Ashfall src/data/zones/cinderFlats.ts
 * (fog #16161a / 0.022, ambient #5a6170, moon #8fa3c0), lifted so the cold ash haze reads against the
 * refinery's warm smoke; ambient/sun intensities are absolute (hemisphere / directional light).
 */
export const CINDER_LOOK = {
  fogColor: 0x343842,
  fogDensity: 0.0125,
  ambientColor: 0x7d8799,
  ambientIntensity: 2.2,
  sunColor: 0xa9b8d2,
  sunIntensity: 2.0,
  skyTop: 0x10131c,
  skyHorizon: 0x5b6070,
  particleColor: 0xb8bfcc,
  particleDensity: 1.5,
} as const;

/**
 * Suggested Hydroponic Vaults zone look (interior). Source: Ashfall src/data/zones/hydroponicVaults.ts
 * (fog #0d1a13 / 0.022, ambient #4e6e5c, moon #a8e0bc, particles #8aff6a), lifted to a lamp-lit green-white
 * haze; no sun indoors, the sky dome is fog-coloured so any gap reads as haze. Use a short `blend` (≈6 m).
 */
export const VAULTS_LOOK = {
  fogColor: 0x23463a,
  fogDensity: 0.016,
  ambientColor: 0xb4e4c8,
  ambientIntensity: 1.5,
  sunColor: 0xa8e0bc,
  sunIntensity: 0,
  skyTop: 0x23463a,
  skyHorizon: 0x23463a,
  particleColor: 0x8aff6a,
  particleDensity: 1,
  interior: true,
} as const;

/**
 * Height fog per sector (extra density at ground level in 1/m, falloff with height in 1/m) and the colour of the glow
 * toward the sun. Ground is y = 0 in every sector. At eye height and 40 m the total fog stays near 40 %.
 */
const HAZE = {
  refinery: { d: 0.005, fall: 0.18, glow: new THREE.Color().setRGB(0.16, 0.075, 0.03) },
  cinder: { d: 0.0085, fall: 0.1, glow: new THREE.Color().setRGB(0.17, 0.185, 0.23) },
  vaults: { d: 0.001, fall: 0.25 },
};
/**
 * Outdoor light balance with the cascaded sun: a lower, stronger sun and a colder fill, so walls, dunes and
 * machinery get a lit and a shaded side. The bake (scripts/assets/light-volume.mjs) uses the same sun direction.
 */
const CASCADE_SUN = new THREE.Vector3(-0.62, 0.6, 0.5).normalize();
const SUN_GAIN = 2.2;
/** Paler than the haze, so stone and steel keep their own colour where the sun hits. */
const SUN_PALE = new THREE.Color(0xe6cdb0);
const FILL_GAIN = 1.5;
const FILL_COLD = new THREE.Color(0x66707e);
/** Share of the plain exp2 density kept outdoors where the height fog takes over. */
const PLAIN_KEEP = 0.84;

/** Fog, lights, sky dome, ash/ember drift; blends toward LevelDef atmosphere zones. */

export class Atmosphere {
  readonly sky: THREE.Mesh;
  readonly skyMat: THREE.ShaderMaterial;
  private hdrMat: THREE.ShaderMaterial | null = null;
  private skyW = new THREE.Vector4(1, 0, 0, 0);
  readonly sun: THREE.DirectionalLight;
  /** Cascaded sun, in the scene instead of `sun` while cascades are on (never both: the light count is in every shader). */
  readonly sunCascade = new SunLight(0xd09a72, 2.8);
  private cascades = false;
  private heightFog = false;
  private envs: SectorEnvs | null = null;
  private roomEnv: THREE.Texture | null;
  readonly hemi: THREE.HemisphereLight;
  readonly ambient: ParticleSystem;
  private spawnAcc = 0;
  private ashTex = makeGlowTexture('rgba(255,255,255,0.9)', 'rgba(255,255,255,0.35)');
  private sunDir = new THREE.Vector3(-0.45, 0.78, 0.42).normalize();
  private tmp = new THREE.Vector3();
  private snap = new THREE.Matrix4();
  private snapInv = new THREE.Matrix4();
  private fog: THREE.FogExp2;
  private bg: THREE.Color;
  private base = newLook();
  private cur = newLook();
  private tmpC = new THREE.Color();
  private zones: AtmosphereZone[] = [];
  private weights: number[] = [];
  private snapNext = true;
  private lastFocus = new THREE.Vector3();
  private stormS = 0;
  /** Smoothed influence 0..1 of interior zones (spores, no sun-shadow pass, dimmer environment map). */
  interiorMix = 0;
  private envBase: number;
  private spore = new THREE.Color();
  /** Smoothed zone influence 0..1 (max over zones), exposed for other systems. */
  zoneMix = 0;
  /** Smoothed influence 0..1 of open-air zones (Cinder Flats). */
  outdoorMix = 0;
  /** Half-extent (m) of the sun's shadow box. */
  shadowHalf = 26;

  /** Plain density that fogs about as much as both terms at 30 m and eye height (the AO pass fades with it). */
  get fogDensity(): number {
    const h = sceneLight.heightFog;
    return Math.sqrt(this.fog.density * this.fog.density + (h[0] * Math.exp(-h[1] * 1.7)) / 30);
  }

  private get activeDir(): THREE.Vector3 {
    return this.cascades ? CASCADE_SUN : this.sunDir;
  }

  private get activeSun(): THREE.DirectionalLight | SunLight {
    return this.cascades ? this.sunCascade : this.sun;
  }

  /** Horizontal run of a sun shadow per metre of caster height (world x, z). */
  get shadowSweep(): THREE.Vector2 {
    return new THREE.Vector2(-this.activeDir.x / this.activeDir.y, -this.activeDir.z / this.activeDir.y);
  }

  /** Cascaded sun and height fog on/off. */
  setQuality(q: Pick<QualityDef, 'cascades' | 'heightFog'>): void {
    this.heightFog = q.heightFog;
    if (!q.heightFog) this.clearHaze();
    if (q.cascades === this.cascades) return;
    const old = this.activeSun;
    this.cascades = q.cascades;
    const next = this.activeSun;
    this.scene.remove(old, this.sun.target);
    old.shadow.map?.dispose();
    old.shadow.map = null;
    this.scene.add(next);
    if (next === this.sun) this.scene.add(this.sun.target);
    // one render even indoors, so the light never lacks a map
    next.shadow.needsUpdate = true;
  }

  /** Per-sector environment maps, or null for the studio room. */
  setEnvironments(envs: SectorEnvs | null): void {
    this.envs = envs;
    if (!envs) this.scene.environment = this.roomEnv;
  }

  /** The photographed sky, or null for the drawn one. */
  setSky(skies: Skies | null): void {
    if (skies) this.hdrMat ??= makeHdrSkyMaterial(skies, this.skyMat.uniforms);
    this.sky.material = skies ? this.hdrMat! : this.skyMat;
  }

  private get hdrSky(): boolean {
    return this.sky.material !== this.skyMat;
  }

  private clearHaze(): void {
    sceneLight.heightFog[0] = 0;
    sceneLight.sunFog[3] = 0;
    this.skyMat.uniforms.uMelt.value = 0;
  }

  /** Shadow map size and reach. */
  setShadowQuality(q: ShadowQuality): void {
    const { size, half, cascadeSize, cascadeFar } = SHADOWS[q];
    const cs = this.sunCascade.shadow;
    if (cs.mapSize.x !== cascadeSize || cs.camera.far !== cascadeFar) {
      cs.mapSize.set(cascadeSize, cascadeSize);
      cs.camera.far = cascadeFar;
      cs.map?.dispose();
      cs.map = null;
      cs.needsUpdate = true;
    }
    const s = this.sun.shadow;
    if (s.mapSize.x === size && this.shadowHalf === half) return;
    this.shadowHalf = half;
    s.mapSize.set(size, size);
    s.camera.left = s.camera.bottom = -half;
    s.camera.right = s.camera.top = half;
    s.camera.updateProjectionMatrix();
    s.map?.dispose();
    s.map = null;
    s.needsUpdate = true;
  }

  constructor(private scene: THREE.Scene) {
    this.envBase = scene.environmentIntensity;
    this.roomEnv = scene.environment;
    this.bg = new THREE.Color(0x1c1410);
    scene.background = this.bg;
    this.fog = new THREE.FogExp2(0x1c1410, 0.0185);
    scene.fog = this.fog;

    this.skyMat = makeSkyMaterial();
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(450, 24, 16), this.skyMat);
    this.sky.renderOrder = -10;
    this.sky.frustumCulled = false;
    scene.add(this.sky);

    this.hemi = new THREE.HemisphereLight(0x8a6a58, 0x3a2012, 1.7);
    scene.add(this.hemi);

    this.sun = new THREE.DirectionalLight(0xd09a72, 2.8);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1536, 1536);
    const c = this.sun.shadow.camera;
    c.left = c.bottom = -26;
    c.right = c.top = 26;
    c.near = 1;
    c.far = 140;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.05;
    scene.add(this.sun, this.sun.target);

    // no target: it shines from its position toward the origin, and snaps its own texels
    this.sunCascade.position.copy(CASCADE_SUN).multiplyScalar(100);
    this.sunCascade.castShadow = true;
    this.sunCascade.shadow.mapSize.set(1024, 1024);
    this.sunCascade.shadow.camera.far = 45;
    this.sunCascade.shadow.bias = -0.0002;
    this.sunCascade.shadow.normalBias = 0.06;

    this.base.fog.set(0x1c1410);
    this.base.fogD = 0.0185;
    this.base.amb.set(0x8a6a58);
    this.base.ambI = 1.7;
    this.base.sun.set(0xd09a72);
    this.base.sunI = 2.8;
    this.base.top.set(0x000000);
    this.base.hor.set(0x000000);
    this.base.pCol.setRGB(0.846, 0.769, 0.708);
    this.base.pDen = 1;

    this.ambient = new ParticleSystem(900, this.ashTex, { additive: true, drag: 0, smooth: true });
    scene.add(this.ambient.points);
  }

  /** Install the level's atmosphere zones (call on level build); the next update snaps to the camera's zone. */
  setZones(zones: AtmosphereZone[] | undefined): void {
    this.zones = zones ?? [];
    this.weights = this.zones.map(() => 0);
    this.snapNext = true;
    this.stormS = 0;
  }

  /** Metres from the zone AABB (0 inside) mapped to a 0..1 smooth weight over `blend`. */
  private target(z: AtmosphereZone, p: THREE.Vector3): number {
    const dx = Math.max(z.min.x - p.x, 0, p.x - z.max.x);
    const dy = Math.max(z.min.y - p.y, 0, p.y - z.max.y);
    const dz = Math.max(z.min.z - p.z, 0, p.z - z.max.z);
    const d = Math.hypot(dx, dy, dz);
    if (d <= 0) return 1;
    return z.blend > 0 ? smooth01(1 - d / z.blend) : 0;
  }

  private tmpTop = new THREE.Color();
  private tmpHor = new THREE.Color();
  private groundBase = new THREE.Color(0x3a2012);
  private stormDust = new THREE.Color(0x5a4a38);

  /** `storm` 0..1: ash-storm gust intensity from the sim (absent = 0). */
  update(dt: number, time: number, focus: THREE.Vector3, pixelScale: number, storm = 0): void {
    // --- zone blend (smoothed over time, snapped on level build / teleport)
    const c = this.cur;
    c.fog.copy(this.base.fog); c.fogD = this.base.fogD;
    c.amb.copy(this.base.amb); c.ambI = this.base.ambI;
    c.sun.copy(this.base.sun); c.sunI = this.base.sunI;
    c.pCol.copy(this.base.pCol); c.pDen = this.base.pDen;
    let zoneMix = 0;
    let inside = 0;
    let outside = 0;
    if (this.zones.length) {
      const snap = this.snapNext || focus.distanceToSquared(this.lastFocus) > 30 * 30;
      this.snapNext = false;
      const k = snap ? 1 : 1 - Math.exp(-dt * 2.6);
      let sumW = 0;
      this.tmpTop.setRGB(0, 0, 0);
      this.tmpHor.setRGB(0, 0, 0);
      for (let i = 0; i < this.zones.length; i++) {
        const z = this.zones[i];
        this.weights[i] += (this.target(z, focus) - this.weights[i]) * k;
        const w = this.weights[i];
        if (w < 0.0005) continue;
        lerpLook(c, z, w, this.tmpC);
        this.tmpTop.add(this.tmpC.setHex(z.skyTop).multiplyScalar(w));
        this.tmpHor.add(this.tmpC.setHex(z.skyHorizon).multiplyScalar(w));
        sumW += w;
        zoneMix = Math.max(zoneMix, w);
        if (z.interior) {
          inside = Math.max(inside, w);
          this.spore.setHex(z.particleColor);
        } else outside = Math.max(outside, w);
      }
      if (sumW > 0) {
        this.skyMat.uniforms.uZTop.value.copy(this.tmpTop).multiplyScalar(1 / sumW);
        this.skyMat.uniforms.uZHorizon.value.copy(this.tmpHor).multiplyScalar(1 / sumW);
      }
    }
    this.lastFocus.copy(focus);
    this.zoneMix = zoneMix;
    this.interiorMix = inside;
    this.outdoorMix = outside;
    skyWeights(focus.z, outside, this.skyW);
    if (this.envs) {
      // the dominant sector's map, dimmed through the zone border so the swap does not show
      const w = this.skyW;
      const open = w.y >= 0.5 ? 'slag' : w.w >= 0.5 ? 'relay' : 'refinery';
      const e = this.envs[inside >= 0.5 ? 'vaults' : outside >= 0.5 ? 'cinder' : open];
      const border = 1 - Math.abs(2 * Math.max(inside, outside) - 1);
      this.scene.environment = e.texture;
      this.scene.environmentIntensity = e.intensity * (1 - 0.55 * border * border);
    } else this.scene.environmentIntensity = this.envBase * (1 - 0.3 * inside);
    // indoors the sun is at zero: skip its shadow pass (one last render keeps the map valid; toggling castShadow would recompile)
    const shadowOn = inside < 0.99;
    const shadow = this.activeSun.shadow;
    if (shadow.autoUpdate !== shadowOn) {
      shadow.autoUpdate = shadowOn;
      shadow.needsUpdate = true;
    }
    this.skyMat.uniforms.uZone.value = zoneMix;
    if (this.hdrSky) {
      const u = this.skyMat.uniforms;
      u.uSkyW.value.copy(this.skyW);
      u.uInside.value = inside;
      u.uWasteMix.value = outside;
    }

    // --- storm gusts: thicker, dustier fog, dimmer light; no extra passes
    this.stormS += (Math.min(1, Math.max(0, storm)) - this.stormS) * (1 - Math.exp(-dt * 1.3));
    const st = this.stormS < 0.003 ? 0 : this.stormS * (1 - inside);
    this.skyMat.uniforms.uStorm.value = st;
    if (this.cascades) {
      const out = 1 - inside;
      c.sunI *= 1 + (SUN_GAIN * (1 + 0.25 * outside) - 1) * out;
      c.ambI *= 1 - (1 - FILL_GAIN) * out;
      // the Vaults' shadowed lamps need a darker hall around them
      c.ambI *= 1 - 0.3 * inside;
      c.amb.lerp(FILL_COLD, 0.6 * out);
      c.sun.lerp(SUN_PALE, 0.8 * out * (1 - outside));
    }
    if (this.heightFog) c.fogD *= PLAIN_KEEP + (1 - PLAIN_KEEP) * inside;
    if (st > 0) {
      c.fog.lerp(this.stormDust, st * 0.65);
      c.fogD += st * (this.heightFog ? 0.027 : 0.03);
      c.sunI *= 1 - 0.4 * st;
      c.ambI *= 1 - 0.12 * st;
    }
    this.fog.color.copy(c.fog);
    this.fog.density = c.fogD;
    this.bg.copy(c.fog);
    this.hemi.color.copy(c.amb);
    this.hemi.groundColor.copy(this.groundBase).lerp(this.tmpC.copy(c.amb).multiplyScalar(0.4), zoneMix);
    this.hemi.intensity = c.ambI;
    this.sun.color.copy(c.sun);
    this.sun.intensity = c.sunI;
    this.sunCascade.color.copy(c.sun);
    this.sunCascade.intensity = c.sunI;

    if (this.heightFog) {
      const r = HAZE.refinery, o = HAZE.cinder, i = HAZE.vaults;
      const mix = THREE.MathUtils.lerp;
      const h = sceneLight.heightFog;
      h[0] = mix(mix(r.d, o.d, outside), i.d, inside) * (1 + 0.6 * st);
      h[1] = mix(mix(r.fall, o.fall, outside), i.fall, inside);
      h[2] = 0;
      const glow = this.tmpC.copy(r.glow).lerp(o.glow, outside);
      const w = (1 - inside) * (1 - 0.7 * st);
      const dir = this.activeDir;
      sceneLight.sunFog.set([dir.x, dir.y, dir.z, w]);
      sceneLight.sunFogColor.set([glow.r, glow.g, glow.b]);
      const u = this.skyMat.uniforms;
      // the refinery keeps most of its bright horizon band behind the dark silhouettes; Cinder Flats melts away
      u.uMelt.value = mix(0.35, 1, outside);
      u.uHaze.value.copy(c.fog);
      u.uSunDir.value.copy(dir);
      u.uGlow.value.copy(glow).multiplyScalar(w);
    }

    this.skyMat.uniforms.uTime.value = time;
    // in the open ash the haze is thick; the refinery's landmarks keep more of their shape
    landmarkHaze.value.set(c.fog.r, c.fog.g, c.fog.b, this.hdrSky ? 0.45 + 0.5 * outside : 0);
    this.sky.position.copy(focus);

    // the single shadow box follows the player, snapped to shadow texels to avoid shimmer (unused by the cascades)
    const size = (2 * this.shadowHalf) / this.sun.shadow.mapSize.x;
    this.snap.lookAt(this.sunDir, new THREE.Vector3(), new THREE.Vector3(0, 1, 0));
    this.snapInv.copy(this.snap).invert();
    this.tmp.copy(focus).applyMatrix4(this.snapInv);
    this.tmp.x = Math.round(this.tmp.x / size) * size;
    this.tmp.y = Math.round(this.tmp.y / size) * size;
    this.tmp.applyMatrix4(this.snap);
    this.sun.target.position.copy(this.tmp);
    this.sun.position.copy(this.tmp).addScaledVector(this.sunDir, 70);
    this.sun.target.updateMatrixWorld();

    // drifting ash + embers: tinted/denser in the zone, driven sideways by storm gusts
    this.ambient.setScale(pixelScale);
    const density = c.pDen * (1 + 2.2 * st);
    this.spawnAcc += dt * 55 * density;
    const emberFrac = 0.3 * (1 - 0.65 * zoneMix) * (1 - 0.7 * st);
    const gust = 0.6 + 0.4 * Math.sin(time * 0.7) * Math.sin(time * 0.31 + 1);
    const wa = 0.6 + 0.25 * Math.sin(time * 0.13);
    const wind = st * (9 + 8 * gust) + zoneMix * 0.8;
    const wx = Math.cos(wa) * wind, wz = Math.sin(wa) * wind;
    const lifeK = 1 - 0.55 * st;
    const ar = c.pCol.r * 0.65, ag = c.pCol.g * 0.65, ab = c.pCol.b * 0.65;
    let guard = 0;
    while (this.spawnAcc >= 1 && guard++ < 400) {
      this.spawnAcc -= 1;
      if (Math.random() < inside) {
        // spores: slow glowing motes hanging in the humid air
        const k2 = 0.5 + Math.random() * 0.5;
        this.ambient.emit(focus.x + (Math.random() - 0.5) * 22, focus.y - 1.4 + Math.random() * 4.5, focus.z + (Math.random() - 0.5) * 22, (Math.random() - 0.5) * 0.3, (Math.random() - 0.4) * 0.16, (Math.random() - 0.5) * 0.3, 5 + Math.random() * 5, this.spore.r * k2, this.spore.g * k2, this.spore.b * k2, 0.75, 0.035 + Math.random() * 0.03, 0.03);
        continue;
      }
      const r = 16;
      const x = focus.x + (Math.random() - 0.5) * 2 * r - wx * 0.9 * lifeK;
      const z = focus.z + (Math.random() - 0.5) * 2 * r - wz * 0.9 * lifeK;
      const y = focus.y + Math.random() * 9 - 1;
      if (Math.random() < emberFrac) {
        // ember: rises and flickers
        this.ambient.emit(x, y, z, (Math.random() - 0.5) * 0.7 + wx * 0.5, 0.35 + Math.random() * 0.7, (Math.random() - 0.5) * 0.7 + wz * 0.5, (5 + Math.random() * 4) * lifeK, 1, 0.38 + Math.random() * 0.2, 0.08, 0.9, 0.05, 0.035);
      } else {
        // ash: slow fall, streaking sideways in gusts
        const v = 0.8 + Math.random() * 0.4;
        this.ambient.emit(x, y, z, (Math.random() - 0.5) * 0.5 + wx * v, (-0.25 - Math.random() * 0.25) * (1 - 0.7 * st), (Math.random() - 0.5) * 0.5 + wz * v, (6 + Math.random() * 5) * lifeK, ar, ag, ab, 0.4, 0.06 + 0.02 * st, 0.06);
      }
    }
    if (this.spawnAcc > 4) this.spawnAcc = 4;
    this.ambient.update(dt);
  }
}
