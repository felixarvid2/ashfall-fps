import * as THREE from 'three';
import type { GameEvent } from '../sim/types';
import type { LevelDef } from '../content/levelTypes';
import type { Settings } from '../ui/types';
import type { RenderFrame } from './types';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { AssetLibrary } from './assets';
import { assetSetsFor } from './areaAssets';
import { Atmosphere } from './atmosphere';
import { EmergeView } from './emerge';
import { EnemiesView } from './enemies';
import { Fx } from './fx';
import { heat } from './haze';
import { LevelView } from './level';
import { loadLightVolume, setLightVolumeStrength } from './lightVolume';
import { installSceneLight } from './sceneLight';
import { loadSkies, type Skies } from './sky';
import { makeSectorEnvs, type SectorEnvs } from './sectorEnv';
import { sunSweep } from './propBatch';
import { smokeLight } from './particles';
import { installAdditiveCurve, PostPipeline } from './post';
import { QUALITY, SHADOWS } from './quality';
import { Viewmodel } from './viewmodel';

const DEFAULT_SETTINGS: Settings = {
  mouseSensitivity: 1,
  invertY: false,
  fov: 90,
  masterVolume: 1,
  sfxVolume: 1,
  ambienceVolume: 1,
  musicVolume: 1,
  cameraBob: 1,
  screenShake: 1,
  flashIntensity: 1,
  renderScale: 1,
  quality: 'high',
  ao: true,
  bloom: 0.6,
  shadows: 'high',
  autoScale: true,
  showDebug: false,
};

const OVERLAY_VERT = /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const OVERLAY_FRAG = /* glsl */ `
uniform float uAmount; uniform vec3 uColor; varying vec2 vUv;
void main(){
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p * vec2(0.9, 1.0));
  float v = 0.1 + 0.9 * smoothstep(0.3, 1.25, r);
  gl_FragColor = vec4(uColor, clamp(uAmount * 0.38 * v, 0.0, 0.32));
}`;

export class GameRenderer {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.08, 700);
  private assets = new AssetLibrary();
  private atmosphere: Atmosphere;
  private level: LevelView;
  private enemies: EnemiesView;
  private fx: Fx;
  private emerge: EmergeView;
  private viewmodel: Viewmodel | null = null;
  private settings: Settings = { ...DEFAULT_SETTINGS };
  private width = 1280;
  private height = 720;
  private overlayScene = new THREE.Scene();
  private overlayCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private overlayMat: THREE.ShaderMaterial;
  private euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private loaded = false;
  private tmpV = new THREE.Vector3();
  private tmpV2 = new THREE.Vector2();
  private lastFov = 90;
  private env: THREE.Texture;
  private sectorEnvs: SectorEnvs | null = null;
  private skies: Skies | null = null;
  private skyAsked = false;
  private levelDef: LevelDef | null = null;
  private post: PostPipeline | null = null;
  /** Extra resolution factor from the frame-time controller (game/autoScale.ts). */
  private dynamicScale = 1;

  constructor(private canvas: HTMLCanvasElement) {
    installAdditiveCurve();
    installSceneLight();
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', alpha: false });
    this.renderer.autoClear = false;
    this.renderer.info.autoReset = false;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.setClearColor(0x1c1410, 1);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

    const pm = new THREE.PMREMGenerator(this.renderer);
    this.env = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    pm.dispose();
    this.scene.environment = this.env;
    this.scene.environmentIntensity = 0.4;
    this.atmosphere = new Atmosphere(this.scene);
    this.fx = new Fx(this.assets);
    this.level = new LevelView(this.assets, this.fx);
    this.enemies = new EnemiesView(this.assets);
    this.emerge = new EmergeView(this.fx);
    this.scene.add(this.level.group, this.enemies.group, this.fx.group, this.emerge.group);
    this.fx.setMuzzleProvider((w) => {
      if (!this.viewmodel) return this.camera.position.clone();
      this.viewmodel.muzzleCameraSpace(w, this.tmpV);
      return this.camera.localToWorld(this.tmpV.clone());
    });

    this.overlayMat = new THREE.ShaderMaterial({
      uniforms: { uAmount: { value: 0 }, uColor: { value: new THREE.Color(0xff2010) } },
      vertexShader: OVERLAY_VERT,
      fragmentShader: OVERLAY_FRAG,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.overlayMat);
    quad.frustumCulled = false;
    this.overlayScene.add(quad);

    this.camera.rotation.order = 'YXZ';
    this.resize(canvas.clientWidth || 1280, canvas.clientHeight || 720);
  }

  /** Loads all models/textures. Never rejects: failed assets fall back to placeholders. */
  async load(onProgress: (f: number, label: string) => void, level?: LevelDef, startArenas: readonly string[] = []): Promise<void> {
    // Without a level (dev viewers) everything is loaded up front.
    if (level) await this.assets.loadCore(assetSetsFor(level), startArenas, onProgress);
    else await this.assets.loadAll(onProgress);
    this.viewmodel = new Viewmodel(this.assets, this.env);
    this.viewmodel.setAspect(this.width / this.height);
    this.loaded = true;
    onProgress(1, 'ready');
  }

  /** Background-load the branch-only assets (see assetSets.ts). */
  preloadBranches(first: string | null = null): void {
    this.assets.preloadBranches(first);
  }

  /** An encounter started; if it is a branch arena, drop the sibling branches. */
  enterArena(arena: string): void {
    this.assets.commitBranch(arena);
  }

  buildLevel(level: LevelDef): void {
    this.level.build(level);
    this.atmosphere.setZones(level.zones);
    this.fx.reset();
    this.levelDef = level;
    this.applyEnvironment();
  }

  /** Sector maps are rendered once, the first time a level and a preset that wants them meet. */
  private applyEnvironment(): void {
    const on = QUALITY[this.settings.quality].sectorEnv;
    if (on && this.levelDef) this.sectorEnvs ??= makeSectorEnvs(this.renderer, this.levelDef, this.skies);
    this.atmosphere.setEnvironments(on ? this.sectorEnvs : null);
    const vaults = on ? this.sectorEnvs?.vaults : null;
    this.level.setInteriorEnvironment(vaults?.texture ?? null, vaults?.intensity ?? 1);
  }

  /** Fetches the photographed sky once a preset wants it, then renders the reflections again from it. */
  private async applySky(): Promise<void> {
    const wanted = QUALITY[this.settings.quality].hdrSky;
    if (wanted && !this.skyAsked) {
      this.skyAsked = true;
      this.skies = await loadSkies();
      if (this.skies && this.sectorEnvs) {
        const old = this.sectorEnvs;
        this.sectorEnvs = null;
        this.applyEnvironment();
        for (const e of Object.values(old)) e.texture.dispose();
      }
    }
    this.atmosphere.setSky(QUALITY[this.settings.quality].hdrSky ? this.skies : null);
  }

  resetRun(): void {
    this.viewmodel?.reset();
    this.fx.reset();
    this.enemies.reset();
    this.emerge.reset();
  }

  applySettings(s: Settings): void {
    this.settings = { ...s };
    const q = QUALITY[s.quality];
    this.atmosphere.setShadowQuality(s.shadows);
    this.atmosphere.setQuality(q);
    // the level takes the half-extent of a square box and adds its corners: divide those out for the cascades' radius
    this.level.setShadowReach(q.cascades ? SHADOWS[s.shadows].cascadeFar / 1.42 : this.atmosphere.shadowHalf);
    const sweep = q.cascades ? this.atmosphere.shadowSweep : null;
    sunSweep.x = sweep?.x ?? 0;
    sunSweep.z = sweep?.y ?? 0;
    this.applyEnvironment();
    void this.applySky();
    setLightVolumeStrength(q.lightVolume ? 1 : 0);
    if (q.lightVolume) void loadLightVolume();
    this.level.setSurfaceDetail(q.surfaceDetail);
    this.level.setLighting(q);
    this.fx.setLightCount(q.lights);
    this.fx.setDetail(q.fxDetail, q.decals);
    this.enemies.setFlashIntensity(s.flashIntensity);
    this.applyPixelRatio();
  }

  private applyPixelRatio(): void {
    const q = QUALITY[this.settings.quality];
    const base = Math.min(window.devicePixelRatio || 1, q.maxPixelRatio);
    const scale = Math.max(0.35, Math.min(1, this.settings.renderScale * this.dynamicScale));
    if (!q.post) {
      this.post?.dispose();
      this.post = null;
      this.renderer.setPixelRatio(base * scale);
      this.renderer.setSize(this.width, this.height, true);
      return;
    }
    // the canvas keeps full resolution; only the HDR frame is scaled, and the last pass stretches it
    this.renderer.setPixelRatio(base);
    this.renderer.setSize(this.width, this.height, true);
    this.post ??= new PostPipeline(this.renderer);
    this.post.configure({ msaa: q.msaa, ao: this.settings.ao, aoScale: q.aoScale, aoSamples: q.aoSamples, bloom: this.settings.bloom }, this.width * base * scale, this.height * base * scale);
  }

  /** Resolution factor 0.6..1 on top of `renderScale`, driven by measured frame times. */
  setDynamicScale(f: number): void {
    const v = Math.max(0.6, Math.min(1, f));
    if (Math.abs(v - this.dynamicScale) < 0.001) return;
    this.dynamicScale = v;
    this.applyPixelRatio();
  }

  /** Size of the 3D frame in pixels, before it is stretched to the canvas. */
  frameSize(): { width: number; height: number } {
    if (this.post) return { width: this.post.width, height: this.post.height };
    const s = this.renderer.getDrawingBufferSize(this.tmpV2);
    return { width: s.x, height: s.y };
  }

  resize(w: number, h: number): void {
    this.width = Math.max(1, Math.floor(w));
    this.height = Math.max(1, Math.floor(h));
    this.applyPixelRatio();
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
    this.viewmodel?.setAspect(this.width / this.height);
  }

  handleEvents(events: readonly GameEvent[]): void {
    for (const e of events) {
      this.fx.handleEvent(e);
      this.enemies.handleEvent(e);
      this.emerge.handleEvent(e);
    }
  }

  /** Converts a horizontal FOV in degrees (at the current aspect) to the vertical FOV three.js wants. */
  private vfov(hdeg: number): number {
    const h = THREE.MathUtils.degToRad(THREE.MathUtils.clamp(hdeg, 40, 130));
    const a = Math.max(this.camera.aspect, 1);
    return THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(h / 2) / a));
  }

  render(frame: RenderFrame, dt: number): void {
    const r = this.renderer;
    r.info.reset();
    const cam = this.camera;
    const c = frame.camera;

    // --- camera (+ shake)
    const shake = Math.max(0, c.shake) * this.settings.screenShake;
    const t = frame.time;
    let sx = 0, sy = 0, sr = 0;
    if (shake > 0.001) {
      sx = (Math.sin(t * 61.3) + Math.sin(t * 37.1 + 1.3)) * 0.5 * shake * 0.035;
      sy = (Math.sin(t * 53.7 + 0.7) + Math.sin(t * 29.9)) * 0.5 * shake * 0.035;
      sr = Math.sin(t * 47.1) * shake * 0.018;
    }
    cam.position.set(c.pos.x, c.pos.y, c.pos.z);
    this.euler.set(c.pitch + sy, c.yaw + sx, c.roll + sr, 'YXZ');
    cam.quaternion.setFromEuler(this.euler);
    const hf = c.fov > 1 ? c.fov : this.settings.fov;
    const vf = this.vfov(hf);
    if (Math.abs(vf - this.lastFov) > 0.01) {
      cam.fov = vf;
      cam.updateProjectionMatrix();
      this.lastFov = vf;
    }
    cam.updateMatrixWorld(true);

    const pixelScale = this.frameSize().height / (2 * Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2));

    // --- world systems
    this.atmosphere.update(dt, t, cam.position, pixelScale, frame.storm ?? 0);
    this.enemies.update(frame.enemies, dt, t, cam);
    this.fx.update(frame, dt, cam, pixelScale, this.settings);
    this.level.update(frame, dt, cam);
    this.emerge.update(dt, t, cam.position, pixelScale);
    this.fx.assignLights();

    // --- viewmodel
    const vm = this.viewmodel;
    if (vm) {
      vm.update(frame.viewmodel, dt, this.settings);
      const sector = QUALITY[this.settings.quality].sectorEnv;
      const envI = sector ? this.scene.environmentIntensity * (1.4 + 0.4 * this.atmosphere.interiorMix) : 0.32;
      vm.eye.copy(this.camera.position);
      vm.setSectorLight(this.scene.environment, envI, sector ? this.atmosphere.outdoorMix : 0, sector ? this.atmosphere.interiorMix : 0);
      // an array running hot shimmers above its muzzle
      const hot = frame.viewmodel.weapon === 'induction_array' ? (frame.viewmodel.heat ?? 0) : 0;
      if (hot > 0.55) {
        vm.muzzleCameraSpace(frame.viewmodel.weapon, this.tmpV);
        // in the air, so what is below the muzzle shimmers too
        this.fx.addHeat(cam.localToWorld(this.tmpV), 0.07, (hot - 0.55) * 1.6, -1e4);
      }
    }
    this.lightSmoke(cam);

    // --- world, then weapon on top
    if (this.post) {
      this.post.setLook(this.atmosphere.outdoorMix, this.atmosphere.interiorMix);
      this.fx.softScene.fog = this.scene.fog;
      this.post.render(this.scene, cam, this.fx.softScene, vm, t, this.atmosphere.fogDensity);
    } else {
      r.clear(true, true, true);
      r.render(this.scene, cam);
      if (vm) {
        r.clearDepth();
        r.render(vm.scene, vm.camera);
      }
    }
    // hot spots are collected anew every frame
    heat.n = 0;
    const amt = frame.flash.amount * this.settings.flashIntensity;
    if (amt > 0.004) {
      this.overlayMat.uniforms.uAmount.value = amt;
      this.overlayMat.uniforms.uColor.value.setHex(frame.flash.color);
      r.clearDepth();
      r.render(this.overlayScene, this.overlayCam);
    }
  }

  /** Sun and sky for the soft smoke, in view space. */
  private lightSmoke(cam: THREE.PerspectiveCamera): void {
    const a = this.atmosphere;
    const sweep = a.shadowSweep;
    const sun = a.sunCascade.parent ? a.sunCascade : a.sun;
    smokeLight.uSunDir.value.set(-sweep.x, 1, -sweep.y).normalize().transformDirection(cam.matrixWorldInverse);
    smokeLight.uUp.value.set(0, 1, 0).transformDirection(cam.matrixWorldInverse);
    // indoors there is no sun to be lit or shaded by
    smokeLight.uSun.value.copy(sun.color).multiplyScalar(Math.min(1, sun.intensity / 4) * (1 - a.interiorMix));
    this.fx.lightSmoke(cam.matrixWorldInverse);
  }

  stats(): { drawCalls: number; triangles: number } {
    return { drawCalls: this.renderer.info.render.calls, triangles: this.renderer.info.render.triangles };
  }

  /** Dev helpers. */
  get debug() {
    return { renderer: this.renderer, scene: this.scene, camera: this.camera, assets: this.assets, loaded: this.loaded, viewmodel: this.viewmodel, post: this.post };
  }

  dispose(): void {
    this.fx.dispose();
    this.post?.dispose();
    this.renderer.dispose();
  }

  get domElement(): HTMLCanvasElement {
    return this.canvas;
  }
}

export type { RenderFrame } from './types';
