import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BoxDef, HazardDef, LevelDef, PropDef, SurfaceMat } from '../content/levelTypes';
import type { RenderFrame } from './types';
import type { AssetLibrary } from './assets';
import { ASSETS } from '../content/assets';
import type { Fx } from './fx';
import { PropBatcher } from './propBatch';
import { boxMatrix, chamferedBoxGeometry, edgeWidths } from './boxForm';
import { LevelDressing } from './levelDressing';
import { VaultLights } from './vaultLights';
import { Shafts, selectShaftLamps, type ShaftDef } from './shafts';
import { columnGeometry, makeBeamMaterial, makeEmberPitMaterial, makeFlameMaterial } from './shaders';
import { applySurface, removeSurface, SURFACE_LOOKS } from './surface';
import type { QualityDef } from './quality';
import { ridgeGeometry, ridgeWalls } from './ridges';
import { hazeFeet } from './sky';
import { makeGlowTexture, makeHazardTexture, makeSignTexture } from './textures';

interface SurfDef {
  tex?: string;
  tile: number;
  color: number;
  rough: number;
  metal: number;
  emissive?: boolean;
  /** Texture id used while `tex` is not loaded (files not shipped yet). */
  fallback?: string;
}
const SURF: Record<Exclude<SurfaceMat, 'invisible'>, SurfDef> = {
  slag: { tex: 'tex.slag', tile: 6, color: 0xd8c8c0, rough: 0.95, metal: 0 },
  cooling_slag: { tex: 'tex.cooling_slag', tile: 6, color: 0xffffff, rough: 0.9, metal: 0.05, emissive: true },
  grit: { tex: 'tex.grit', tile: 5, color: 0xd8c0b0, rough: 1, metal: 0 },
  concrete: { tex: 'tex.concrete', tile: 3, color: 0xcfc4bc, rough: 0.95, metal: 0 },
  metal: { tex: 'tex.steel_plating', tile: 2.5, color: 0xf0e8e0, rough: 0.65, metal: 0.18 },
  rust: { tex: 'tex.steel_plating', tile: 2, color: 0xc09878, rough: 0.8, metal: 0.12 },
  hazard: { tile: 3, color: 0xffffff, rough: 0.85, metal: 0.05 },
  conveyor: { tex: 'tex.steel_grating', tile: 2, color: 0xc8c2bc, rough: 0.6, metal: 0.3 },
  // Cinder Flats (Ashfall ground textures; fall back to the refinery's until the files ship)
  ash: { tex: 'ashfall.tex.ash_plain', fallback: 'tex.scorched', tile: 10, color: 0xb4b6bc, rough: 1, metal: 0 },
  asphalt: { tex: 'ashfall.tex.cracked_asphalt', fallback: 'tex.concrete', tile: 5, color: 0xa8a6a8, rough: 0.92, metal: 0 },
  // Hydroponic Vaults: green-grey tints, low roughness = wet sheen from the environment map.
  soil: { tex: 'ashfall.tex.vault_soil', fallback: 'tex.grit', tile: 5, color: 0xc4d4c0, rough: 0.8, metal: 0 },
  tiles: { tex: 'ashfall.tex.lab_tiles', fallback: 'tex.concrete', tile: 4, color: 0x9cb4a6, rough: 0.42, metal: 0.1 },
  moss: { tex: 'ashfall.tex.fungal_moss', fallback: 'tex.lumen', tile: 5, color: 0xd8ffd8, rough: 0.9, metal: 0 },
  roots: { tex: 'ashfall.tex.root_mat', fallback: 'tex.lumen', tile: 5, color: 0xd0f0cc, rough: 0.85, metal: 0 },
  overgrown: { tex: 'ashfall.tex.overgrown_asphalt', fallback: 'tex.concrete', tile: 5, color: 0xaabcac, rough: 0.7, metal: 0 },
  infested: { tex: 'tex.lumen', tile: 5, color: 0xc8ecc8, rough: 0.75, metal: 0 },
  grate: { tex: 'tex.steel_grating', tile: 2, color: 0x8aa096, rough: 0.45, metal: 0.4 },
  water: { tile: 4, color: 0x123432, rough: 0.08, metal: 0.2 },
  vault_wall: { tex: 'tex.concrete', tile: 3.5, color: 0x86a292, rough: 0.7, metal: 0.05 },
  vault_roof: { tex: 'tex.steel_plating', tile: 3, color: 0x6c7e76, rough: 0.75, metal: 0.2 },
};

/** Grow-lamp grid: one strip under every ceiling slab at world x,z = (i + 0.5) * pitch; the interior shader uses the same grid. */
const LAMP_PITCH = 8;
/** Surfaces that get the fake grow-light pools (and, for floors, wet puddles). */
const INTERIOR_FLOORS = new Set<SurfaceMat>(['soil', 'tiles', 'moss', 'roots', 'overgrown', 'infested', 'grate']);
const INTERIOR_MATS = new Set<SurfaceMat>([...INTERIOR_FLOORS, 'vault_wall', 'vault_roof']);
/** How wet each floor is (puddle coverage). */
const WETNESS: Partial<Record<SurfaceMat, number>> = { tiles: 0.55, overgrown: 0.45, grate: 0.3, soil: 0.25, infested: 0.2, moss: 0.1, roots: 0.1 };

const GROW_GLSL = /* glsl */ `
varying vec3 vGW; varying vec3 vGN;
float gh(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float gn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(gh(i),gh(i+vec2(1,0)),f.x), mix(gh(i+vec2(0,1)),gh(i+vec2(1,1)),f.x), f.y); }
// metres from the nearest lamp strip (3.2 m long along x)
float lampDist(vec2 xz){ vec2 c = abs(fract(xz / ${LAMP_PITCH.toFixed(1)}) - 0.5) * ${LAMP_PITCH.toFixed(1)}; return length(max(c - vec2(1.5, 0.0), 0.0)); }
`;
const GROW_VERT = `#include <project_vertex>
  vGW = (modelMatrix * vec4(transformed, 1.0)).xyz;
  vGN = normalize(mat3(modelMatrix) * objectNormal);`;

/** Held-on-rack placement of the displayed weapon (rack-local metres). */
const RACK_GUN_LEN = 0.9;
const RACK_GUN_Y = 0.78;
const RACK_GUN_Z = 0.12;

/**
 * Box geometry with meter-scaled UVs (world-ish tiling) already transformed to world space. `aEdge` is each
 * vertex's height above the box bottom and depth below its top (the surface shader's grime follows them).
 */
function boxGeometry(b: BoxDef, tile: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(b.size.x, b.size.y, b.size.z);
  const pos = g.getAttribute('position');
  const nor = g.getAttribute('normal');
  const uv = g.getAttribute('uv');
  const edge = new Float32Array(pos.count * 2);
  const ox = b.pos.x, oy = b.pos.y, oz = b.pos.z;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const ax = Math.abs(nor.getX(i)), ay = Math.abs(nor.getY(i)), az = Math.abs(nor.getZ(i));
    let u: number, v: number;
    if (ay >= ax && ay >= az) {
      u = x + ox;
      v = z + oz;
    } else if (ax >= az) {
      u = z + oz;
      v = y + oy;
    } else {
      u = x + ox;
      v = y + oy;
    }
    uv.setXY(i, u / tile, v / tile);
    edge[i * 2] = y + b.size.y / 2;
    edge[i * 2 + 1] = b.size.y / 2 - y;
  }
  g.setAttribute('aEdge', new THREE.BufferAttribute(edge, 2));
  g.applyMatrix4(boxMatrix(b));
  return g;
}

interface VentObj {
  id: string;
  kind: 'vent' | 'ember_pit' | 'spore_vent';
  /** spore_vent only: swelling pod + radius ring. */
  pod?: THREE.Mesh;
  ring?: THREE.MeshBasicMaterial;
  /** ember_pit only: seam shader + low flame sheet + heat glow. */
  seamMat?: THREE.ShaderMaterial;
  glow?: THREE.Sprite;
  emberAcc?: number;
  group: THREE.Group;
  disc: THREE.Mesh;
  discMat: THREE.MeshBasicMaterial;
  flame: THREE.Mesh;
  flameMat: THREE.ShaderMaterial;
  pos: THREE.Vector3;
  radius: number;
  inten: number;
}

interface GateObj {
  mesh: THREE.Mesh;
  /** Slab geometry without and with chamfers. */
  geos: [THREE.BufferGeometry, THREE.BufferGeometry];
  pos: { x: number; y: number; z: number };
  /** Meshy door models sitting on this gate (one per face that is dressed); they replace the plain slab visually. */
  props?: THREE.Object3D[];
  /** The prop is narrower than the slab (vault door): keep a thinned slab behind it so no gap shows. */
  backed?: boolean;
  keys: string[];
  opensAfter: boolean;
  /** Box id (or gate<index>) as published in frame.gatesOpen. */
  key: string;
  /** Branch gate (gateLocksOn): renders lamps and a LOCKED state. */
  locks: boolean;
  everOpen: boolean;
  lamps: THREE.Sprite[];
  lockMat: THREE.MeshStandardMaterial | null;
}

/** Everything built from a LevelDef. */
export class LevelView {
  readonly group = new THREE.Group();
  private mats = new Map<string, THREE.Material>();
  private gates: GateObj[] = [];
  private vents: VentObj[] = [];
  private caches = new Map<string, THREE.Group>();
  private cacheGlow = new Map<string, { sprite: THREE.Sprite; beam: THREE.Mesh; mat: THREE.ShaderMaterial }>();
  private rack: { group: THREE.Group; gun: THREE.Object3D; glow: THREE.Sprite } | null = null;
  private relay: { beam: THREE.Mesh; mat: THREE.ShaderMaterial; lamp: THREE.Sprite; top: THREE.Vector3; ring: THREE.Mesh; ringProg: number; radius: number } | null = null;
  private extraction: { group: THREE.Group; col: THREE.Mesh; colMat: THREE.ShaderMaterial; ring: THREE.Mesh; ringMat: THREE.MeshBasicMaterial; pos: THREE.Vector3 } | null = null;
  private pillar: { flame: THREE.Mesh; mat: THREE.ShaderMaterial; glow: THREE.Sprite } | null = null;
  private shaderMats: THREE.ShaderMaterial[] = [];
  private glowTex = makeGlowTexture();
  private disposables: { dispose(): void }[] = [];
  private tmp = new THREE.Vector3();
  private landmarkMats = new Map<THREE.Material, THREE.Material>();
  groundMats: THREE.Material[] = [];
  private dropBeacon: THREE.Sprite | null = null;
  private blastGates: { obj: THREE.Object3D; pos: { x: number; y: number; z: number }; backed?: boolean }[] = [];
  /** Standing hot spots whose air shimmers: open slag and the furnaces. */
  private hotSpots: { pos: THREE.Vector3; radius: number; strength: number; reach: number }[] = [];
  private lamps: { pos: THREE.Vector3; color: number; intensity: number; strobe: boolean; sprite: THREE.Sprite }[] = [];

  private growLamps: THREE.Vector3[] = [];
  private uTime = { value: 0 };
  private spots = new VaultLights();
  private shafts = new Shafts();
  private dressing = new LevelDressing();
  private shaftDefs: ShaftDef[] = [];

  private batcher: PropBatcher;
  private surfaceDetail = true;
  private detail = true;
  /** Meshes with a plain and a chamfered geometry; `low` draws the plain one. */
  private shaped: { mesh: THREE.Mesh; geos: [THREE.BufferGeometry, THREE.BufferGeometry] }[] = [];
  private scenery: THREE.Object3D[] = [];
  /** Far-off pipework the photographed sky's own skyline replaces, and the ridges that come with that sky. */
  private drawnSkyOnly = new Set<THREE.Object3D>();
  private ridges: THREE.Mesh | null = null;
  private hdrSky = false;

  constructor(private assets: AssetLibrary, private fx: Fx) {
    this.batcher = new PropBatcher(assets);
    this.group.add(this.spots.group, this.shafts.group, this.dressing.group);
  }

  /** Normal/ORM maps and the grime shader on box surfaces; off = plain albedo (quality 'low'). */
  setSurfaceDetail(on: boolean): void {
    if (on === this.surfaceDetail) return;
    this.surfaceDetail = on;
    // built materials are reconfigured in place, so merged meshes and gates follow
    for (const [m, mat] of this.mats) this.surface(m, mat as THREE.MeshStandardMaterial);
  }

  /** Put the surface shader on (or take it off) one level material, if it has a look and its maps loaded. */
  private surface(m: string, mat: THREE.MeshStandardMaterial): void {
    const look = SURFACE_LOOKS[m];
    if (!look) return;
    const d = SURF[m as Exclude<SurfaceMat, 'invisible'>];
    const normal = this.assets.tex(`${d.tex}.normal`);
    const orm = this.assets.tex(`${d.tex}.orm`);
    const detail = this.assets.tex('tex.grit.normal');
    if (this.surfaceDetail && mat.map && normal && orm && detail) applySurface(mat, look, { normal, orm, detail }, d.tile);
    else removeSurface(mat);
  }

  /**
   * The Vaults' own surfaces always mirror the Vaults, also while the camera still stands outside: otherwise the
   * puddles in the stair show the refinery's sky until the zone changes. null = whatever the scene uses.
   */
  setInteriorEnvironment(tex: THREE.Texture | null, intensity: number): void {
    for (const [m, mat] of this.mats) {
      if (m !== 'water' && !INTERIOR_MATS.has(m as SurfaceMat)) continue;
      const std = mat as THREE.MeshStandardMaterial;
      if ((std.envMap === null) !== (tex === null)) std.needsUpdate = true;
      std.envMap = tex;
      std.envMapIntensity = tex ? intensity : 1;
    }
  }

  /** Light shafts and shadowed spot lights for the current quality level. */
  setLighting(q: QualityDef): void {
    this.setDetail(q.levelDetail);
    this.shafts.enabled = q.shafts;
    this.hdrSky = q.hdrSky;
    this.spots.setCount(q.spotShadows);
  }

  private setDetail(on: boolean): void {
    this.detail = on;
    for (const s of this.shaped) s.mesh.geometry = s.geos[on ? 1 : 0];
    this.dressing.group.visible = on;
  }

  /** How far from the player props can cast into the sun's shadow map (half-extent of the map, m). */
  setShadowReach(half: number): void {
    this.batcher.shadowReach = half * 1.42 + 8;
  }

  clear(): void {
    this.batcher.clear();
    this.spots.clear();
    this.shafts.clear();
    this.shaftDefs = [];
    this.scenery = [];
    this.drawnSkyOnly.clear();
    this.ridges = null;
    this.dressing.clear();
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.geometry && !m.userData.sharedGeo) m.geometry.dispose();
    });
    this.group.clear();
    // the geometry not currently shown was not reached by the traversal
    for (const s of this.shaped) for (const g of s.geos) g.dispose();
    this.shaped = [];
    // the spot lights never leave the scene: their count is part of every lit shader
    this.group.add(this.spots.group, this.shafts.group, this.dressing.group);
    this.gates = [];
    this.vents = [];
    this.caches.clear();
    this.cacheGlow.clear();
    this.rack = null;
    this.relay = null;
    this.extraction = null;
    this.pillar = null;
    this.shaderMats = [];
    this.landmarkMats.clear();
    this.lamps = [];
    this.hotSpots = [];
    this.growLamps = [];
    this.dropBeacon = null;
    this.blastGates = [];
    for (const d of this.disposables) d.dispose();
    this.disposables = [];
  }

  private material(m: Exclude<SurfaceMat, 'invisible'>): THREE.Material {
    const key = m;
    let mat = this.mats.get(key);
    if (mat) return mat;
    const d = SURF[m];
    const std = new THREE.MeshStandardMaterial({ color: d.color, roughness: d.rough, metalness: d.metal });
    if (m === 'hazard') {
      std.map = makeHazardTexture();
      this.disposables.push(std.map);
    } else if (d.tex) {
      std.map = this.assets.tex(d.tex) ?? (d.fallback ? this.assets.tex(d.fallback) : null);
    }
    if (m === 'ash') this.dunify(std);
    if (INTERIOR_MATS.has(m)) this.growLit(std, INTERIOR_FLOORS.has(m) ? (WETNESS[m] ?? 0) : 0);
    if (m === 'water') this.waterize(std);
    if (d.emissive && this.assets.crackEmissive) {
      std.emissiveMap = this.assets.crackEmissive;
      std.emissive = new THREE.Color(0xffffff);
      std.emissiveIntensity = 1.6;
    }
    if (m === 'slag') {
      std.emissive = new THREE.Color(0x401000);
      std.emissiveMap = std.map;
      std.emissiveIntensity = 0.12;
    }
    this.surface(m, std);
    this.mats.set(key, std);
    return std;
  }

  /**
   * Ash ground: breaks up texture tiling (second sample at another scale, blended by world noise) and adds
   * soft dune-scale light/dark banding + a slight warm/cool tint drift, all from world position (no extra textures).
   */
  private dunify(mat: THREE.MeshStandardMaterial): void {
    mat.onBeforeCompile = (sh) => {
      sh.vertexShader = 'varying vec3 vAshW;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n  vAshW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader =
        `varying vec3 vAshW;
float ah(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float an(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(ah(i),ah(i+vec2(1,0)),f.x), mix(ah(i+vec2(0,1)),ah(i+vec2(1,1)),f.x), f.y); }
` +
        sh.fragmentShader.replace(
          '#include <map_fragment>',
          `#ifdef USE_MAP
  vec4 s1 = texture2D( map, vMapUv );
  vec4 s2 = texture2D( map, vMapUv * -0.41 + vec2(0.37, 0.71) );
  float tb = smoothstep(0.35, 0.65, an(vAshW.xz * 0.05));
  diffuseColor *= mix(s1, s2, tb);
#endif
  float d1 = an(vAshW.xz * 0.018 + 3.1);
  float d2 = an(vAshW.xz * 0.065);
  float band = 0.8 + 0.4 * (d1 * 0.65 + d2 * 0.35);
  diffuseColor.rgb *= band;
  diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114))), diffuseColor.rgb, 0.5);
  diffuseColor.rgb *= mix(vec3(0.94, 0.98, 1.04), vec3(1.07, 1.0, 0.9), smoothstep(0.3, 0.75, d1));`,
        );
    };
    mat.customProgramCacheKey = () => 'ashdune';
  }

  /**
   * Interior fill that does not depend on the 3 pooled lights: soft grow-light pools on the lamp grid, and on
   * floors a world-noise puddle mask (low roughness, darker, with a fake mirrored image of the lamp strips).
   */
  private growLit(mat: THREE.MeshStandardMaterial, wet: number): void {
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uWet = { value: wet };
      sh.uniforms.uSpotFill = this.spots.fill;
      sh.vertexShader = 'varying vec3 vGW; varying vec3 vGN;\n' + sh.vertexShader.replace('#include <project_vertex>', GROW_VERT);
      sh.fragmentShader =
        'uniform float uWet; uniform vec4 uSpotFill[2];\n' +
        GROW_GLSL +
        sh.fragmentShader
          .replace(
            '#include <roughnessmap_fragment>',
            `#include <roughnessmap_fragment>
  float gUp = smoothstep(0.6, 0.95, vGN.y);
  float puddle = gUp * smoothstep(1.0 - uWet * 0.75, 1.08 - uWet * 0.75, gn(vGW.xz * 0.23) * 0.7 + gn(vGW.xz * 0.71 + 7.3) * 0.3);
  roughnessFactor = mix(roughnessFactor, 0.06, puddle);
  diffuseColor.rgb *= 1.0 - 0.45 * puddle;
  float gSide = 1.0 - smoothstep(0.3, 0.7, abs(vGN.y));
  if (gSide > 0.01) {
    // damp walls: broad patches, drip streaks and clumps of algae break up the panel grid
    float al = (vGW.x + vGW.z);
    float patchN = gn(vec2(al * 0.16, vGW.y * 0.22)) * 0.7 + gn(vec2(al * 0.9, vGW.y * 1.1)) * 0.3;
    float streak = smoothstep(0.55, 0.85, gn(vec2(al * 1.7, vGW.y * 0.09 + 11.0)));
    diffuseColor.rgb *= 1.0 - gSide * (0.42 * smoothstep(0.55, 0.25, patchN) + 0.3 * streak);
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.62, 1.1, 0.55), gSide * smoothstep(0.58, 0.82, patchN));
  }`,
          )
          .replace(
            '#include <emissivemap_fragment>',
            `#include <emissivemap_fragment>
  {
    float ld = lampDist(vGW.xz);
    float pool = exp(-ld * ld / 5.0);
    // where a shadowed spot hangs, it replaces most of this unshadowed fill (or its shadows would wash out)
    float taken = 0.0;
    for (int i = 0; i < 2; i++) taken = max(taken, uSpotFill[i].z * (1.0 - smoothstep(uSpotFill[i].w * 0.5, uSpotFill[i].w + 0.01, distance(vGW.xz, uSpotFill[i].xy))));
    float k = gUp * pool * 0.55 + (1.0 - abs(vGN.y)) * pool * 0.16 + smoothstep(0.6, 0.95, -vGN.y) * (pool * 0.35 + 0.07);
    totalEmissiveRadiance += diffuseColor.rgb * vec3(0.78, 1.0, 0.8) * k * (1.0 - 0.85 * taken);
    if (puddle > 0.01) {
      // mirror the strips: follow the reflected view ray up to a nominal ceiling 7 m above the floor
      vec3 v = vGW - cameraPosition;
      vec2 hit = vGW.xz + v.xz * (7.0 / max(-v.y, 0.4));
      float rd = lampDist(hit);
      totalEmissiveRadiance += vec3(0.55, 0.85, 0.66) * puddle * exp(-rd * rd * 2.5) * 0.35;
    }
  }`,
          );
    };
    mat.customProgramCacheKey = () => 'growlit';
  }

  /** Irrigation water: translucent, mirror-smooth, rippled by two scrolling sines plus lamp glints. */
  private waterize(mat: THREE.MeshStandardMaterial): void {
    mat.transparent = true;
    mat.opacity = 0.82;
    mat.depthWrite = false;
    mat.emissive = new THREE.Color(0x041a18);
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = this.uTime;
      sh.vertexShader = 'varying vec3 vGW; varying vec3 vGN;\n' + sh.vertexShader.replace('#include <project_vertex>', GROW_VERT);
      sh.fragmentShader =
        'uniform float uTime;\n' +
        GROW_GLSL +
        sh.fragmentShader.replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
  {
    vec2 q = vGW.xz;
    vec2 rip = vec2(sin(q.y * 2.1 + uTime * 1.3 + gn(q * 0.6) * 5.0), sin(q.x * 1.7 - uTime * 1.1 + gn(q * 0.8 + 3.0) * 5.0));
    vec3 v = vGW - cameraPosition;
    vec2 hit = q + v.xz * (7.0 / max(-v.y, 0.4)) + rip * 0.35;
    float rd = lampDist(hit);
    float caust = pow(gn(q * 1.3 + rip * 0.25 + uTime * 0.12), 3.0);
    totalEmissiveRadiance += vec3(0.5, 0.95, 0.75) * (exp(-rd * rd * 3.0) * 0.38 + caust * 0.1);
    diffuseColor.rgb *= 0.9 + 0.1 * rip.x * rip.y;
  }`,
        );
    };
    mat.customProgramCacheKey = () => 'vaultwater';
  }

  /** Rows of grow-lamp strips under every ceiling slab (mat 'vault_roof'): three merged meshes for the whole level. */
  private buildGrowLamps(level: LevelDef): void {
    const strips: THREE.BufferGeometry[] = [], housings: THREE.BufferGeometry[] = [], halos: THREE.BufferGeometry[] = [];
    for (const b of level.boxes) {
      if (b.mat !== 'vault_roof' || b.pitch || b.size.y > 2 || Math.min(b.size.x, b.size.z) < 4) continue;
      const y = b.pos.y - b.size.y / 2;
      const c = Math.cos(b.yaw ?? 0), sn = Math.sin(b.yaw ?? 0);
      const r = Math.hypot(b.size.x, b.size.z) / 2;
      for (let i = Math.floor((b.pos.x - r) / LAMP_PITCH); i <= (b.pos.x + r) / LAMP_PITCH; i++) {
        for (let k = Math.floor((b.pos.z - r) / LAMP_PITCH); k <= (b.pos.z + r) / LAMP_PITCH; k++) {
          const x = (i + 0.5) * LAMP_PITCH, z = (k + 0.5) * LAMP_PITCH;
          const dx = x - b.pos.x, dz = z - b.pos.z;
          if (Math.abs(dx * c - dz * sn) > b.size.x / 2 - 1.8 || Math.abs(dx * sn + dz * c) > b.size.z / 2 - 0.5) continue;
          strips.push(new THREE.BoxGeometry(3.2, 0.08, 0.32).translate(x, y - 0.2, z));
          housings.push(new THREE.BoxGeometry(3.45, 0.14, 0.55).translate(x, y - 0.09, z));
          halos.push(new THREE.PlaneGeometry(5.4, 2.4).rotateX(Math.PI / 2).translate(x, y - 0.27, z));
          // the pooled-light candidate hangs low enough to reach the floor in the tall halls
          this.growLamps.push(new THREE.Vector3(x, Math.min(y - 1.6, 5), z));
        }
      }
    }
    // suspension cables from each hanging lamp-array prop up to the ceiling above it
    for (const p of level.props) {
      if (p.asset !== 'meshy.props.lamp_array') continue;
      let top = Infinity;
      for (const b of level.boxes) {
        const under = b.pos.y - b.size.y / 2;
        if (b.mat === 'vault_roof' && under > p.pos.y && Math.abs(p.pos.x - b.pos.x) <= b.size.x / 2 && Math.abs(p.pos.z - b.pos.z) <= b.size.z / 2) top = Math.min(top, under);
      }
      const from = p.pos.y + (p.height ?? 1.5) * 0.92;
      if (top === Infinity || top <= from) continue;
      const c = Math.cos(p.yaw ?? 0), sn = Math.sin(p.yaw ?? 0);
      for (const side of [-0.5, 0.5]) housings.push(new THREE.BoxGeometry(0.035, top - from, 0.035).translate(p.pos.x + c * side, (top + from) / 2, p.pos.z - sn * side));
    }
    if (!strips.length) return;
    const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xe4ffe0).multiplyScalar(2.2) });
    const body = new THREE.MeshStandardMaterial({ color: 0x1d2a24, roughness: 0.6, metalness: 0.6 });
    const halo = new THREE.MeshBasicMaterial({ map: this.glowTex, color: 0x9dffc0, transparent: true, opacity: 0.38, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.disposables.push(glow, body, halo);
    for (const [geos, mat] of [[strips, glow], [housings, body], [halos, halo]] as const) {
      const merged = mergeGeometries(geos, false);
      for (const g of geos) g.dispose();
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, mat);
      mesh.name = 'level:growlamps';
      if (mat === halo) mesh.renderOrder = 3;
      this.group.add(mesh);
    }
  }

  /** A level-placed prop whose asset matches `re` within `r` metres of `at`, if any. */
  private placedNear(level: LevelDef, re: RegExp, at: { x: number; y: number; z: number }, r: number): PropDef | null {
    for (const p of [...level.props, ...level.landmarks]) {
      if (re.test(p.asset) && Math.hypot(p.pos.x - at.x, p.pos.z - at.z) <= r) return p;
    }
    return null;
  }

  build(level: LevelDef): void {
    this.clear();
    this.buildBoxes(level);
    this.buildRidges(level);
    this.buildProps(level);
    this.matchBlastGates();
    this.buildGrowLamps(level);
    this.buildSigns(level);
    this.buildVents(level);
    this.buildCaches(level);
    this.buildRack(level);
    this.buildRelay(level);
    this.buildExtraction(level);
    this.spots.setLevel(level, this.assets);
    this.buildShafts(level);
    this.dressing.build(level, { material: (m) => this.material(m), tile: (m) => SURF[m].tile });
    this.setDetail(this.detail);
  }

  /** Dusty air where a light means something. Grow lamps, floodlights, hot slag and the relay beacon. */
  private buildShafts(level: LevelDef): void {
    const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    const defs = this.shaftDefs;
    for (const l of selectShaftLamps(this.growLamps, level)) {
      // long like the strip above it
      defs.push({ set: 'vault', from: v(l.x, l.y, l.z), to: v(l.x, 0, l.z), r0: [1.7, 0.35], r1: [3.6, 2.6], color: 0xc4ffd8, intensity: 0.13 });
    }
    for (const p of level.props) {
      const h = p.height ?? 2;
      if (/floodlight_tower/.test(p.asset)) {
        // thrown inward, toward the route through the sector
        const from = v(p.pos.x, p.pos.y + h * 0.92, p.pos.z);
        const to = v(p.pos.x - (Math.sign(p.pos.x) || 1) * 8, p.pos.y, p.pos.z - 4);
        defs.push({ set: 'outdoor', from, to, r0: [0.5, 0.35], r1: [3.4, 3], color: 0xffe2b0, intensity: 0.55 });
      } else if (/slag_heap/.test(p.asset)) {
        defs.push({ set: 'outdoor', from: v(p.pos.x, p.pos.y + h * 0.5, p.pos.z), to: v(p.pos.x, p.pos.y + h + 3, p.pos.z), r0: [0.8, 0.8], r1: [1.7, 1.7], color: 0xff7020, intensity: 0.24 });
      }
    }
    // heat standing over the open slag
    for (const b of level.boxes) {
      if (b.mat !== 'cooling_slag' || b.size.y > 0.5) continue;
      for (const side of [-0.22, 0.24]) {
        const x = b.pos.x + side * b.size.x, z = b.pos.z - side * 0.7 * b.size.z;
        this.hotSpots.push({ pos: v(x, b.pos.y, z), radius: 2, strength: 0.5, reach: 40 });
        defs.push({ set: 'outdoor', from: v(x, b.pos.y, z), to: v(x, b.pos.y + 4.5, z), r0: [b.size.x * 0.14, b.size.z * 0.14], r1: [b.size.x * 0.2, b.size.z * 0.2], color: 0xff5a14, intensity: 0.045 });
      }
    }
    if (this.relay) {
      const top = this.relay.top;
      defs.push({ set: 'relay', from: top.clone(), to: v(top.x, level.relay.pos.y, top.z), r0: [0.6, 0.6], r1: [4.5, 4.5], color: 0x5fe0ff, intensity: 0.34 });
    }
    this.shafts.build(defs);
  }

  // ------------------------------------------------------------- boxes
  private buildBoxes(level: LevelDef): void {
    const byMat = new Map<string, [THREE.BufferGeometry[], THREE.BufferGeometry[]]>();
    const widths = edgeWidths(level.boxes);
    for (let bi = 0; bi < level.boxes.length; bi++) {
      const b = level.boxes[bi];
      if (b.mat === 'invisible') continue;
      const def = SURF[b.mat];
      const geo = boxGeometry(b, def.tile);
      const bevelled = chamferedBoxGeometry(b, def.tile, widths[bi]);
      const locks = !!b.gateLocksOn?.length;
      if (b.gateOpensAfter || b.gateClosesOn || locks) {
        const mesh = new THREE.Mesh(geo, this.material(b.mat));
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.userData.sharedGeo = false;
        this.group.add(mesh);
        const key = b.id ?? `gate${bi}`;
        const keys = [key, b.gateOpensAfter, b.gateClosesOn].filter((k): k is string => !!k);
        this.shaped.push({ mesh, geos: [geo, bevelled] });
        const gate: GateObj = { mesh, geos: [geo, bevelled], pos: b.pos, keys, key, opensAfter: !!b.gateOpensAfter, locks, everOpen: false, lamps: [], lockMat: null };
        if (locks) this.buildGateLamps(gate, b);
        this.gates.push(gate);
        // hazard trim on gates so they read as barriers
        continue;
      }
      let arr = byMat.get(b.mat);
      if (!arr) byMat.set(b.mat, (arr = [[], []]));
      arr[0].push(geo);
      arr[1].push(bevelled);
    }
    for (const [m, sets] of byMat) {
      const geos = sets.map((set) => {
        const merged = mergeGeometries(set, false)!;
        for (const g of set) g.dispose();
        merged.computeBoundingSphere();
        return merged;
      }) as [THREE.BufferGeometry, THREE.BufferGeometry];
      const merged = geos[0];
      const mesh = new THREE.Mesh(merged, this.material(m as Exclude<SurfaceMat, 'invisible'>));
      mesh.castShadow = m !== 'water';
      mesh.receiveShadow = true;
      if (m === 'water') mesh.renderOrder = 1;
      mesh.name = `level:${m}`;
      this.group.add(mesh);
      this.shaped.push({ mesh, geos });
    }
  }

  private buildRidges(level: LevelDef): void {
    const parts = ridgeWalls(level.boxes).map((w, i) => ridgeGeometry(w.box, w.inward, 911 + i * 37));
    const merged = parts.length ? mergeGeometries(parts, false) : null;
    for (const g of parts) g.dispose();
    if (!merged) return;
    this.ridges = new THREE.Mesh(merged, this.material('ash'));
    this.ridges.receiveShadow = true;
    this.ridges.name = 'level:ridges';
    this.group.add(this.ridges);
  }

  // ------------------------------------------------------------- props
  private darkenLandmark(root: THREE.Object3D): void {
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const sub = (x: THREE.Material) => {
        let c = this.landmarkMats.get(x);
        if (!c) {
          c = x.clone();
          const s = c as THREE.MeshStandardMaterial;
          s.fog = false;
          if (s.color) s.color.multiplyScalar(0.42);
          if (s.envMapIntensity !== undefined) s.envMapIntensity = 0.2;
          hazeFeet(c);
          this.landmarkMats.set(x, c);
        }
        return c;
      };
      m.material = Array.isArray(m.material) ? m.material.map(sub) : sub(m.material);
    });
  }

  private buildProps(level: LevelDef): void {
    this.group.add(this.batcher.group);
    for (const p of level.props) {
      this.addPropHints(p.asset, p.pos, p.height ?? 2);
      // door models standing on a gate slab follow that gate (hidden while it is open), so they stay separate
      if (!/blast_gate|vault_door/.test(p.asset)) {
        this.batcher.add(level, p, p.height ?? ASSETS[p.asset]?.heightMeters ?? 1);
        continue;
      }
      const obj = this.assets.makeStatic(p.asset, p.height);
      obj.position.set(p.pos.x, p.pos.y, p.pos.z);
      obj.rotation.y = p.yaw ?? 0;
      const h = p.height ?? 2;
      obj.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) {
          m.castShadow = h < 8;
          m.receiveShadow = true;
        }
      });
      this.group.add(obj);
      this.blastGates.push({ obj, pos: p.pos, backed: /vault_door/.test(p.asset) });
    }
    for (const p of level.landmarks) {
      const obj = this.assets.makeStatic(p.asset, p.height);
      obj.position.set(p.pos.x, p.pos.y, p.pos.z);
      obj.rotation.y = p.yaw ?? 0;
      this.darkenLandmark(obj);
      if (/smelter_furnace/.test(p.asset)) this.hotSpots.push({ pos: new THREE.Vector3(p.pos.x, p.pos.y + (p.height ?? 20) * 0.3, p.pos.z), radius: 6, strength: 0.7, reach: 150 });
      this.group.add(obj);
      this.scenery.push(obj);
      if (p.asset === 'prop.refinery_silhouette') this.drawnSkyOnly.add(obj);
      if (p.asset === 'prop.the_pillar' && !this.pillar) {
        const h = p.height ?? 70;
        const mat = makeFlameMaterial(0xfff2b8, 0xff3c04);
        mat.fog = false;
        mat.uniforms.uIntensity.value = 1.3;
        const flame = new THREE.Mesh(columnGeometry(8, 3, 20, 10), mat);
        flame.scale.set(1, 46, 1);
        flame.position.set(p.pos.x, p.pos.y + h - 2, p.pos.z);
        flame.frustumCulled = false;
        flame.renderOrder = 3;
        const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: 0xff6a20, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.8, fog: false }));
        glow.scale.setScalar(110);
        glow.position.set(p.pos.x, p.pos.y + h + 12, p.pos.z);
        this.group.add(flame, glow);
        this.shaderMats.push(mat);
        this.pillar = { flame, mat, glow };
      }
    }
  }

  /** Branch-gate lamps: one on each end of the slab top (amber = closed, red strobe = locked) + a red-tinted slab material. */
  private buildGateLamps(g: GateObj, b: BoxDef): void {
    const mat = (g.mesh.material as THREE.MeshStandardMaterial).clone();
    mat.emissive = new THREE.Color(0xff1408);
    mat.emissiveIntensity = 0;
    g.mesh.material = mat;
    g.lockMat = mat;
    this.disposables.push(mat);
    const yaw = b.yaw ?? 0;
    const half = Math.max(b.size.x, b.size.z) * 0.5;
    const ax = b.size.x >= b.size.z ? new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)) : new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    for (const sgn of [-1, 1]) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: 0xffa020, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.6, fog: false }));
      sp.scale.setScalar(1.8);
      sp.position.set(b.pos.x + ax.x * (half - 0.7) * sgn, b.pos.y + b.size.y / 2 + 0.55, b.pos.z + ax.z * (half - 0.7) * sgn);
      sp.visible = false;
      this.group.add(sp);
      g.lamps.push(sp);
      this.disposables.push(sp.material);
    }
  }

  /** Pair each blast-gate prop with the nearest gate slab; the prop then follows that gate's open state. */
  private matchBlastGates(): void {
    for (const b of this.blastGates) {
      let best: GateObj | null = null;
      let bd = 6;
      for (const g of this.gates) {
        const d = Math.hypot(g.pos.x - b.pos.x, g.pos.z - b.pos.z);
        if (d < bd) {
          bd = d;
          best = g;
        }
      }
      if (best) {
        (best.props ??= []).push(b.obj);
        if (b.backed && !best.backed) {
          best.backed = true;
          for (const g of best.geos) {
            g.computeBoundingBox();
            const c = g.boundingBox!.getCenter(new THREE.Vector3());
            const size = g.boundingBox!.getSize(new THREE.Vector3());
            g.translate(-c.x, -c.y, -c.z).scale(size.x < size.z ? 0.2 : 1, 1, size.x < size.z ? 1 : 0.2).translate(c.x, c.y, c.z);
          }
        }
      }
    }
  }

  /** Small budget-conscious glows for lamp / beacon / furnace props (sprite + candidate for the pooled lights). */
  private addPropHints(asset: string, pos: { x: number; y: number; z: number }, h: number): void {
    const kind = asset.replace(/^meshy\.props\./, '');
    if (kind === 'floodlight_tower') {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: 0xfff0d0, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.8, fog: false }));
      sp.scale.setScalar(2.4);
      sp.position.set(pos.x, pos.y + h * 0.95, pos.z);
      this.group.add(sp);
      this.lamps.push({ pos: new THREE.Vector3(pos.x, pos.y + h * 0.9, pos.z), color: 0xffe8c0, intensity: 1.4, strobe: false, sprite: sp });
    } else if (kind === 'landing_beacon') {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: 0xffb020, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.9, fog: false }));
      sp.scale.setScalar(1.6);
      sp.position.set(pos.x, pos.y + h * 0.92, pos.z);
      this.group.add(sp);
      this.lamps.push({ pos: new THREE.Vector3(pos.x, pos.y + h, pos.z), color: 0xffa020, intensity: 1.0, strobe: true, sprite: sp });
    } else if (kind === 'lamp_array') {
      // hanging grow lamps glow; their light is already in the interior shader and the ceiling-strip pool candidates.
      // Racks, tanks and planters get no sprite: there are ~100 of them and each would be a draw call.
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: 0xd8ffe0, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.35 }));
      sp.scale.setScalar(h * 2.2);
      sp.position.set(pos.x, pos.y + h * 0.25, pos.z);
      this.group.add(sp);
      this.disposables.push(sp.material);
    } else if (kind === 'smelter_furnace' || kind === 'slag_heap' || kind === 'vent_grate' || kind === 'lumen_growth' || kind === 'transformer') {
      const col = kind === 'lumen_growth' || kind === 'transformer' ? 0x60ff90 : 0xff7020;
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: col, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: kind === 'smelter_furnace' ? 0.6 : 0.35, fog: false }));
      sp.scale.setScalar(Math.max(1.5, h * (kind === 'smelter_furnace' ? 0.5 : 1.3)));
      sp.position.set(pos.x, pos.y + h * (kind === 'smelter_furnace' ? 0.3 : 0.4), pos.z);
      this.group.add(sp);
      if (kind === 'smelter_furnace') this.lamps.push({ pos: new THREE.Vector3(pos.x, pos.y + h * 0.25, pos.z), color: 0xff6a20, intensity: 1.6, strobe: false, sprite: sp });
    }
  }

  private buildSigns(level: LevelDef): void {
    const edge = new THREE.MeshStandardMaterial({ color: 0x24201c, roughness: 0.8, metalness: 0.5 });
    for (const s of level.signs) {
      const tex = makeSignTexture(s);
      this.disposables.push(tex);
      const front = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7, metalness: 0.2, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: s.style === 'warning' ? 0.18 : 0.1 });
      this.disposables.push(front);
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(s.width, s.height, 0.05), [edge, edge, edge, edge, front, edge]);
      mesh.position.set(s.pos.x, s.pos.y, s.pos.z);
      mesh.rotation.y = s.yaw;
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }
  }

  // ------------------------------------------------------------- vents
  private buildVents(level: LevelDef): void {
    for (const h of level.hazards) {
      const group = new THREE.Group();
      group.position.set(h.pos.x, h.pos.y, h.pos.z);
      if (h.kind === 'ember_pit') {
        this.buildEmberPit(h, group);
        continue;
      }
      if (h.kind === 'spore_vent') {
        this.buildSporeVent(h, group);
        continue;
      }
      if (!this.placedNear(level, /vent/, h.pos, 2.5)) {
        const prop = this.assets.makeStatic('meshy.props.vent_grate', 0.6, { lod: true });
        prop.scale.setScalar(Math.max(1, h.radius * 0.5));
        group.add(prop);
      }
      const discMat = new THREE.MeshBasicMaterial({ color: 0xff5010, transparent: true, opacity: 0.1, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, fog: false });
      const disc = new THREE.Mesh(new THREE.CircleGeometry(h.radius, 36).rotateX(-Math.PI / 2), discMat);
      disc.position.y = 0.04;
      disc.renderOrder = 2;
      group.add(disc);
      const flameMat = makeFlameMaterial();
      flameMat.uniforms.uIntensity.value = 0;
      const flame = new THREE.Mesh(columnGeometry(h.radius * 0.8, h.radius * 0.35, 16, 8), flameMat);
      flame.scale.y = 0.01;
      flame.position.y = 0.1;
      flame.renderOrder = 3;
      flame.frustumCulled = false;
      group.add(flame);
      this.shaderMats.push(flameMat);
      this.group.add(group);
      this.vents.push({ id: h.id, kind: 'vent', group, disc, discMat, flame, flameMat, pos: new THREE.Vector3(h.pos.x, h.pos.y + 0.4, h.pos.z), radius: h.radius, inten: 0 });
    }
  }

  /** Burning fuel seam in the ash: scorched disc with glowing cracks (always visible), low flame sheet when active. */
  private buildEmberPit(h: HazardDef, group: THREE.Group): void {
    const seamMat = makeEmberPitMaterial();
    const seam = new THREE.Mesh(new THREE.CircleGeometry(h.radius * 1.15, 40).rotateX(-Math.PI / 2), seamMat);
    seam.position.y = 0.05;
    seam.rotation.y = (h.pos.x * 12.9898 + h.pos.z * 78.233) % 6.28; // vary the crack pattern per pit
    seam.renderOrder = 2;
    group.add(seam);
    const flameMat = makeFlameMaterial(0xffe9a0, 0xff3a06);
    flameMat.uniforms.uIntensity.value = 0;
    // wide, low sheet (vents are tall narrow jets)
    const flame = new THREE.Mesh(columnGeometry(h.radius * 0.95, h.radius * 0.55, 28, 6), flameMat);
    flame.scale.y = 0.01;
    flame.position.y = 0.08;
    flame.renderOrder = 3;
    flame.frustumCulled = false;
    group.add(flame);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: 0xff6a1a, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.2, fog: false }));
    glow.scale.setScalar(h.radius * 3.2);
    glow.position.y = 0.5;
    group.add(glow);
    this.shaderMats.push(flameMat, seamMat);
    this.disposables.push(glow.material);
    this.group.add(group);
    this.vents.push({ id: h.id, kind: 'ember_pit', group, disc: seam, discMat: seam.material as unknown as THREE.MeshBasicMaterial, flame, flameMat, seamMat, glow, emberAcc: 0, pos: new THREE.Vector3(h.pos.x, h.pos.y + 0.3, h.pos.z), radius: h.radius, inten: 0 });
  }

  private updateEmberPit(v: VentObj, phase: 'idle' | 'warn' | 'active', dt: number, time: number, camPos: THREE.Vector3): void {
    const f = 0.5 + 0.5 * Math.sin(time * 14);
    const seam = phase === 'active' ? 1.5 : phase === 'warn' ? 0.8 + 0.5 * f : 0.28 + 0.06 * Math.sin(time * 1.7 + v.pos.x);
    const targetInt = phase === 'active' ? 0.95 : phase === 'warn' ? 0.12 + 0.1 * f : 0;
    v.inten += (targetInt - v.inten) * Math.min(1, dt * (targetInt > v.inten ? 12 : 5));
    v.seamMat!.uniforms.uIntensity.value = seam;
    v.flameMat.uniforms.uIntensity.value = v.inten;
    const hgt = phase === 'active' ? 2.1 : phase === 'warn' ? 0.35 : 0.02;
    v.flame.scale.y += (hgt - v.flame.scale.y) * Math.min(1, dt * 10);
    v.flame.visible = v.flame.scale.y > 0.06;
    const gm = v.glow!.material;
    gm.opacity = phase === 'active' ? 0.55 : phase === 'warn' ? 0.25 + 0.2 * f : 0.1;
    v.glow!.position.y = phase === 'active' ? 1.0 : 0.4;
    // embers: a trickle when dormant (seam smoulders), a rising swarm on warn, a storm of sparks when active
    const rate = phase === 'active' ? 55 : phase === 'warn' ? 26 : 3;
    v.emberAcc = (v.emberAcc ?? 0) + rate * dt;
    const near = camPos.distanceToSquared(v.pos) < 70 * 70;
    if (near) this.fx.addHeat(v.pos, v.radius * 0.6, phase === 'active' ? 0.9 : phase === 'warn' ? 0.4 : 0.25, v.pos.y - 0.2);
    while (v.emberAcc >= 1) {
      v.emberAcc -= 1;
      if (!near) continue;
      const a = Math.random() * 6.283, r = Math.sqrt(Math.random()) * v.radius * 0.85;
      this.fx.sparks.emit(v.pos.x + Math.cos(a) * r, v.pos.y, v.pos.z + Math.sin(a) * r, (Math.random() - 0.5) * 1.4, (phase === 'active' ? 2.5 : 1.2) + Math.random() * 3, (Math.random() - 0.5) * 1.4, 0.9 + Math.random() * 1.2, 1, 0.4 + Math.random() * 0.2, 0.08, 0.9, 0.06, 0.015, 0.4);
    }
    if (phase === 'warn' && near && Math.random() < dt * 8) {
      // heat haze: faint grey rising wisps
      this.fx.smoke.emit(v.pos.x + (Math.random() - 0.5) * v.radius, v.pos.y + 0.2, v.pos.z + (Math.random() - 0.5) * v.radius, 0, 1.2 + Math.random(), 0, 1.4, 0.3, 0.2, 0.15, 0.22, 0.3, 0.9);
    }
    if (phase === 'active') this.fx.requestLight(this.tmp.set(v.pos.x, v.pos.y + 1.0, v.pos.z).clone(), 0xff6a20, 1.3, camPos, 0, true);
    else if (phase === 'warn') this.fx.requestLight(this.tmp.set(v.pos.x, v.pos.y + 0.4, v.pos.z).clone(), 0xff5a18, 0.4 + 0.3 * f, camPos, 0, true);
  }

  /** Spore vent: a cluster of Lumen pods on a stained patch, with a ring marking the cloud radius. */
  private buildSporeVent(h: HazardDef, group: THREE.Group): void {
    const parts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + h.pos.x;
      const d = i === 0 ? 0 : 0.55 + 0.15 * (i % 3);
      const r = i === 0 ? 0.48 : 0.22 + 0.06 * (i % 2);
      // welded so that computeVertexNormals smooths the skin (the icosahedron comes with one vertex per face corner)
      const ico = new THREE.IcosahedronGeometry(r, i === 0 ? 9 : 6);
      ico.deleteAttribute('normal');
      ico.deleteAttribute('uv');
      const g = mergeVertices(ico);
      ico.dispose();
      const pa = g.getAttribute('position');
      const col = new Float32Array(pa.count * 3);
      for (let k = 0; k < pa.count; k++) {
        const x = pa.getX(k) / r, y = pa.getY(k) / r, z = pa.getZ(k) / r;
        const a5 = Math.atan2(z, x);
        // swollen, softly ribbed sac with a puckered mouth on top; dark veins wander down the sides
        const side = 1 - y * y * y * y;
        const rib = (Math.sqrt(Math.abs(Math.sin(a5 * 2.5 + i + y * 1.2))) - 0.7) * 0.13 * side;
        const lump = Math.sin(x * 3.1 + i) * Math.sin(y * 2.7 + 1) * Math.sin(z * 3.4 + 2 * i) * 0.11;
        const mouth = THREE.MathUtils.clamp((y - 0.86) / 0.14, 0, 1);
        const bump = rib + lump;
        pa.setXYZ(k, x * r * (1 + bump), (y - mouth * 0.32) * r * (1 + bump), z * r * (1 + bump));
        const wander = Math.sin(y * 5 + i) * 1.3 + Math.sin(x * 7 + z * 6) * 0.6;
        const vein = (1 - THREE.MathUtils.smoothstep(Math.abs(Math.sin(a5 * 3.5 + wander)), 0, 0.42)) * side;
        const mottle = Math.sin(x * 8.3 + z * 2 + i) * Math.sin(y * 7.1 + x * 3) * Math.sin(z * 8.9 - y * 2);
        const lip = THREE.MathUtils.smoothstep(y, 0.72, 0.88) * (1 - mouth);
        // (the glow multiplies by v squared: the 1.29 keeps its average strength where it was)
        const v = THREE.MathUtils.clamp(1.29 * (0.42 + y * 0.16 + bump * 1.6 - vein * 0.24 + mottle * 0.2 + lip * 0.55 - mouth * 0.3), 0.12, 1.2);
        col.set([v, v, v], k * 3);
      }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      g.computeVertexNormals();
      parts.push(g.scale(1, 1.3, 1).translate(Math.cos(a) * d, r * 0.8, Math.sin(a) * d));
    }
    const podGeo = mergeGeometries(parts, false)!;
    for (const g of parts) g.dispose();
    const podMat = new THREE.MeshStandardMaterial({ color: 0x4a6234, roughness: 0.4, emissive: 0x3fd822, emissiveIntensity: 0.12, vertexColors: true });
    // glow follows the vertex shading so the seams light up, not the whole silhouette
    podMat.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance *= vColor.rgb * vColor.rgb;');
    };
    podMat.customProgramCacheKey = () => 'sporepod';
    const pod = new THREE.Mesh(podGeo, podMat);
    const discMat = new THREE.MeshBasicMaterial({ map: this.glowTex, color: 0x6dff4a, transparent: true, opacity: 0.25, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const disc = new THREE.Mesh(new THREE.CircleGeometry(h.radius * 1.2, 32).rotateX(-Math.PI / 2), discMat);
    disc.position.y = 0.04;
    disc.renderOrder = 2;
    const ringMat = discMat.clone();
    ringMat.map = null;
    const ring = new THREE.Mesh(new THREE.RingGeometry(h.radius - 0.14, h.radius, 48).rotateX(-Math.PI / 2), ringMat);
    ring.position.y = 0.06;
    ring.renderOrder = 2;
    group.add(pod, disc, ring);
    this.disposables.push(podMat, discMat, ringMat);
    this.group.add(group);
    this.vents.push({ id: h.id, kind: 'spore_vent', group, disc, discMat, flame: pod, flameMat: podMat as unknown as THREE.ShaderMaterial, pod, ring: ringMat, emberAcc: 0, pos: new THREE.Vector3(h.pos.x, h.pos.y + 0.6, h.pos.z), radius: h.radius, inten: 0 });
  }

  private updateSporeVent(v: VentObj, phase: 'idle' | 'warn' | 'active', dt: number, time: number, camPos: THREE.Vector3): void {
    const f = 0.5 + 0.5 * Math.sin(time * 13);
    // cloud lingers after the burst: inten decays slowly
    v.inten += ((phase === 'active' ? 1 : 0) - v.inten) * Math.min(1, dt * (phase === 'active' ? 8 : 1.6));
    const swell = phase === 'warn' ? 1.18 + 0.14 * f : phase === 'active' ? 0.75 : 1 + 0.03 * Math.sin(time * 1.6 + v.pos.x);
    v.pod!.scale.setScalar(v.pod!.scale.x + (swell - v.pod!.scale.x) * Math.min(1, dt * 9));
    (v.pod!.material as THREE.MeshStandardMaterial).emissiveIntensity = phase === 'warn' ? 0.5 + 1.3 * f : phase === 'active' ? 1.1 : 0.14;
    v.discMat.opacity = phase === 'warn' ? 0.3 + 0.3 * f : 0.2 + 0.4 * v.inten;
    v.ring!.opacity = phase === 'warn' ? 0.35 + 0.55 * f : 0.08 + 0.6 * v.inten;
    const near = camPos.distanceToSquared(v.pos) < 45 * 45;
    v.emberAcc = (v.emberAcc ?? 0) + (phase === 'active' ? 30 : phase === 'warn' ? 14 : 2.5) * dt;
    while (v.emberAcc >= 1) {
      v.emberAcc -= 1;
      if (!near) continue;
      const a = Math.random() * 6.283, r = Math.sqrt(Math.random()) * v.radius * 0.9;
      const x = v.pos.x + Math.cos(a) * r, z = v.pos.z + Math.sin(a) * r;
      this.fx.sparks.emit(x, v.pos.y - 0.4 + Math.random() * (phase === 'active' ? 1.8 : 0.5), z, (Math.random() - 0.5) * 0.6, 0.2 + Math.random() * (phase === 'warn' ? 1.6 : 0.6), (Math.random() - 0.5) * 0.6, 1 + Math.random(), 0.35, 1, 0.2, 0.9, 0.07, 0.03);
      if (phase === 'active') this.fx.smoke.emit(x, v.pos.y - 0.2 + Math.random(), z, Math.cos(a) * 0.3, 0.15 + Math.random() * 0.3, Math.sin(a) * 0.3, 1.8 + Math.random() * 0.8, 0.3, 0.62, 0.16, 0.75, 1.5, 3.2);
    }
    if (phase !== 'idle') this.fx.requestLight(v.pos, 0x6dff4a, phase === 'active' ? 1.2 : 0.4 + 0.4 * f, camPos, 0, true);
  }

  private updateGateLamps(g: GateObj, isOpen: boolean, frame: RenderFrame, time: number, camPos: THREE.Vector3): void {
    if (isOpen) g.everOpen = true;
    const locked = !isOpen && (frame.gatesLocked ? frame.gatesLocked.includes(g.key) : g.everOpen);
    const show = !isOpen;
    const strobe = locked ? (Math.sin(time * 9) > -0.2 ? 1 : 0.15) : 0.45 + 0.2 * Math.sin(time * 2);
    for (const sp of g.lamps) {
      sp.visible = show;
      sp.material.color.setHex(locked ? 0xff1810 : 0xffa020);
      sp.material.opacity = strobe;
      sp.scale.setScalar(locked ? 2.4 : 1.6);
    }
    if (g.lockMat) g.lockMat.emissiveIntensity = locked ? 0.08 + 0.1 * Math.max(0, Math.sin(time * 4)) : 0;
    if (locked && g.lamps[0]) this.fx.requestLight(g.lamps[0].position, 0xff2010, 0.7 * strobe, camPos);
  }

  // ------------------------------------------------------------ caches
  private buildCaches(level: LevelDef): void {
    for (const a of level.arenas) {
      const g = new THREE.Group();
      g.position.set(a.cache.x, a.cache.y, a.cache.z);
      const chest = this.assets.makeStatic('meshy.props.supply_cache', 0.6, { lod: true });
      chest.scale.setScalar(1.35);
      chest.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) m.castShadow = m.receiveShadow = true;
      });
      g.add(chest);
      const beamMat = makeBeamMaterial(0x6fd8ff);
      beamMat.uniforms.uIntensity.value = 0.45;
      this.shaderMats.push(beamMat);
      const beam = new THREE.Mesh(columnGeometry(0.28, 0.12, 12, 2), beamMat);
      beam.scale.y = 6;
      beam.renderOrder = 3;
      beam.frustumCulled = false;
      g.add(beam);
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: 0x6fd8ff, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.6, fog: false }));
      sprite.scale.setScalar(2.2);
      sprite.position.y = 0.5;
      g.add(sprite);
      g.visible = false;
      this.group.add(g);
      this.caches.set(a.id, g);
      this.cacheGlow.set(a.id, { sprite, beam, mat: beamMat });
    }
  }

  // -------------------------------------------------------------- rack
  private buildRack(level: LevelDef): void {
    const r = level.weaponRack;
    const g = new THREE.Group();
    g.position.set(r.pos.x, r.pos.y, r.pos.z);
    g.rotation.y = r.yaw;
    const rackModel = this.assets.makeStatic('meshy.props.weapon_rack_t25', 1.5, { lod: false });
    rackModel.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.castShadow = m.receiveShadow = true;
    });
    const inner = new THREE.Group();
    inner.rotation.y = Math.PI / 2; // model front is +Z; at yaw 0 the rack faces +X (toward the pad gap)
    inner.add(rackModel);
    g.add(inner);
    const id = r.weapon === 'coil_carbine' ? 'meshy.weapons.coil_carbine' : 'meshy.weapons.arc_scattergun';
    const gun = this.assets.rawClone(id) ?? new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.25, 0.15), new THREE.MeshStandardMaterial({ color: 0x777777 }));
    gun.scale.setScalar(RACK_GUN_LEN / 1.9);
    gun.position.set(0, RACK_GUN_Y, RACK_GUN_Z);
    gun.rotation.z = -Math.PI / 2; // muzzle up, mounted in the locker
    gun.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.castShadow = true;
    });
    inner.add(gun);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: 0x6fd8ff, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.5, fog: false }));
    glow.scale.setScalar(2.4);
    glow.position.set(0.3, 0.95, 0);
    g.add(glow);
    this.group.add(g);
    this.rack = { group: g, gun, glow };
  }

  // ------------------------------------------------------------- relay
  private buildRelay(level: LevelDef): void {
    const p = level.relay.pos;
    // Use the level-placed mast if there is one near the relay point; otherwise spawn our own.
    const placed = this.placedNear(level, /signal_tower|relay_uplink/, p, 12);
    let top: THREE.Vector3;
    if (placed) {
      top = new THREE.Vector3(placed.pos.x, placed.pos.y + (placed.height ?? 9), placed.pos.z);
    } else {
      const tower = this.assets.makeStatic('meshy.props.relay_uplink', 9, { lod: true });
      tower.position.set(p.x, p.y, p.z);
      tower.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) m.castShadow = m.receiveShadow = true;
      });
      this.group.add(tower);
      top = new THREE.Vector3(p.x, p.y + 9, p.z);
    }
    const mat = makeBeamMaterial(0x4fe0ff);
    mat.fog = false;
    this.shaderMats.push(mat);
    const beam = new THREE.Mesh(columnGeometry(0.55, 0.9, 16, 2), mat);
    beam.position.copy(top);
    beam.scale.y = 260;
    beam.renderOrder = 3;
    beam.frustumCulled = false;
    this.group.add(beam);
    const lamp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: 0x6fe8ff, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.9, fog: false }));
    lamp.scale.setScalar(5);
    lamp.position.copy(top);
    this.group.add(lamp);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0x4fe0ff, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
    const ring = new THREE.Mesh(new THREE.RingGeometry(level.relay.interactRadius - 0.15, level.relay.interactRadius, 64, 1, 0, 0.001).rotateX(-Math.PI / 2), ringMat);
    ring.position.set(p.x, p.y + 0.06, p.z);
    this.group.add(ring);
    this.relay = { beam, mat, lamp, top, ring, ringProg: -1, radius: level.relay.interactRadius };
  }

  // -------------------------------------------------------- extraction
  private buildExtraction(level: LevelDef): void {
    const e = level.extraction;
    const group = new THREE.Group();
    group.position.set(e.pos.x, e.pos.y, e.pos.z);
    const colMat = makeBeamMaterial(0x9dffb8);
    this.shaderMats.push(colMat);
    const col = new THREE.Mesh(columnGeometry(e.radius * 0.5, e.radius * 0.35, 24, 2), colMat);
    col.scale.y = 70;
    col.renderOrder = 3;
    col.frustumCulled = false;
    const ringMat = new THREE.MeshBasicMaterial({ color: 0x9dffb8, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
    const ring = new THREE.Mesh(new THREE.RingGeometry(e.radius - 0.25, e.radius, 64).rotateX(-Math.PI / 2), ringMat);
    ring.position.y = 0.06;
    const disc = new THREE.Mesh(new THREE.CircleGeometry(e.radius - 0.25, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x9dffb8, transparent: true, opacity: 0.1, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    disc.position.y = 0.05;
    group.add(col, ring, disc);
    // Dropship parked beside the pad (unless the level already placed one); nose -X, open ramp +X.
    if (!this.placedNear(level, /dropship/, e.pos, 25)) {
      const ship = this.assets.makeStatic('meshy.props.dropship', 5, { lod: true });
      ship.position.set(0, 0, -e.radius - 6);
      ship.rotation.y = -Math.PI / 2; // ramp toward +Z (the approach)
      ship.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) m.castShadow = m.receiveShadow = true;
      });
      group.add(ship);
      const beacon = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: 0xff3020, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.9, fog: false }));
      beacon.scale.setScalar(1.4);
      beacon.position.set(0, 5.2, -e.radius - 6);
      group.add(beacon);
      this.dropBeacon = beacon;
    }
    this.group.add(group);
    this.extraction = { group, col, colMat, ring, ringMat, pos: new THREE.Vector3(e.pos.x, e.pos.y + 2, e.pos.z) };
  }

  // ------------------------------------------------------------ update
  update(frame: RenderFrame, dt: number, camera: THREE.Camera): void {
    const time = frame.time;
    const camPos = camera.position;
    this.batcher.update(camera);
    this.dressing.update(camPos, this.batcher.sealed);
    // deep inside the Vaults none of the outdoor skyline can be seen
    for (const o of this.scenery) o.visible = !this.batcher.sealed && !(this.hdrSky && this.drawnSkyOnly.has(o));
    if (this.ridges) this.ridges.visible = this.hdrSky && !this.batcher.sealed;
    if (this.pillar) this.pillar.flame.visible = this.pillar.glow.visible = !this.batcher.sealed;
    for (const m of this.shaderMats) m.uniforms.uTime.value = time;
    this.uTime.value = time;
    this.spots.update(frame.enemies, dt, camera);
    this.shafts.update(time, this.spots.inside, this.batcher.sealed, frame.relay.done);
    for (const p of this.growLamps) {
      const d = camPos.distanceTo(p);
      // fade out toward the cutoff so lamps do not pop in as the player moves
      if (d < 22) this.fx.requestLight(p, 0xd4ffdc, 1.7 * Math.min(1, (22 - d) / 10) * (1 - 0.6 * this.spots.coverage(p.x, p.z)), camPos, 160);
    }

    for (const g of this.gates) {
      let open: boolean | undefined;
      for (const k of g.keys) {
        if (k in frame.gatesOpen) {
          open = frame.gatesOpen[k];
          break;
        }
      }
      // gates removed after an arena (gateOpensAfter) default to closed; gates that
      // close behind the player (gateClosesOn) default to open until told otherwise.
      const isOpen = open ?? !g.opensAfter;
      for (const o of g.props ?? []) if (o.parent) o.visible = !isOpen;
      g.mesh.visible = !isOpen && (!g.props || !!g.backed);
      if (g.locks) this.updateGateLamps(g, isOpen, frame, time, camPos);
    }

    for (const v of this.vents) {
      const h = frame.hazards.find((x) => x.id === v.id);
      if (v.kind === 'ember_pit') {
        this.updateEmberPit(v, h?.phase ?? 'idle', dt, time, camPos);
        continue;
      }
      const phase = h?.phase ?? 'idle';
      if (v.kind === 'spore_vent') {
        this.updateSporeVent(v, phase, dt, time, camPos);
        continue;
      }
      let targetInt = 0;
      let disc = 0.08;
      if (phase === 'warn') {
        const f = 0.5 + 0.5 * Math.sin(time * 16);
        disc = 0.22 + 0.4 * f;
        targetInt = 0.18 + 0.12 * f;
      } else if (phase === 'active') {
        disc = 0.4 + 0.1 * Math.sin(time * 22);
        targetInt = 0.85;
      }
      v.inten += (targetInt - v.inten) * Math.min(1, dt * (targetInt > v.inten ? 14 : 6));
      v.discMat.opacity = disc;
      v.flameMat.uniforms.uIntensity.value = v.inten;
      const hgt = phase === 'active' ? 5.2 : phase === 'warn' ? 1.2 : 0.05;
      v.flame.scale.y += (hgt - v.flame.scale.y) * Math.min(1, dt * 12);
      v.flame.visible = v.flame.scale.y > 0.08;
      if (phase === 'active') {
        this.fx.addHeat(v.pos, v.radius * 0.6, 0.9, v.pos.y - 0.3);
        if (Math.random() < dt * 45)
          this.fx.sparks.emit(v.pos.x + (Math.random() - 0.5) * v.radius, v.pos.y, v.pos.z + (Math.random() - 0.5) * v.radius, (Math.random() - 0.5) * 1.2, 4 + Math.random() * 5, (Math.random() - 0.5) * 1.2, 1 + Math.random(), 1, 0.45, 0.1, 0.9, 0.07, 0.015, 1);
        this.fx.requestLight(this.tmp.set(v.pos.x, v.pos.y + 1.4, v.pos.z).clone(), 0xff7a28, 1.2, camPos, 0, true);
      } else if (phase === 'warn') {
        this.fx.requestLight(this.tmp.set(v.pos.x, v.pos.y + 0.4, v.pos.z).clone(), 0xff5a18, 0.35 + 0.3 * Math.sin(time * 16), camPos, 0, true);
      }
    }

    for (const [id, g] of this.caches) {
      const c = frame.caches.find((x) => x.arena === id);
      const vis = !!c && (c.available || c.open);
      g.visible = vis;
      if (c && vis) {
        g.position.set(c.pos.x, c.pos.y, c.pos.z);
        const gl = this.cacheGlow.get(id)!;
        const on = c.available;
        gl.sprite.visible = on;
        gl.beam.visible = on;
        gl.sprite.material.opacity = 0.45 + 0.25 * Math.sin(time * 3 + g.position.x);
        if (on) this.fx.requestLight(this.tmp.set(c.pos.x, c.pos.y + 1, c.pos.z).clone(), 0x6fd8ff, 0.5, camPos);
      }
    }

    if (this.rack) {
      this.rack.gun.visible = frame.rackHasWeapon;
      this.rack.glow.visible = frame.rackHasWeapon;
      this.rack.glow.material.opacity = 0.35 + 0.2 * Math.sin(time * 2.5);
    }

    if (this.relay) {
      const r = this.relay;
      const rf = frame.relay;
      r.beam.visible = !rf.done;
      r.lamp.visible = !rf.done;
      r.ring.visible = !rf.done && rf.progress > 0;
      const pulse = rf.active ? 0.85 + 0.25 * Math.sin(time * 9) : 0.55;
      r.mat.uniforms.uIntensity.value = pulse;
      r.lamp.material.opacity = rf.active ? 0.9 : 0.5 + 0.2 * Math.sin(time * 2);
      r.lamp.scale.setScalar(rf.active ? 6 + Math.sin(time * 9) : 4.5);
      if (rf.progress !== r.ringProg && !rf.done) {
        r.ringProg = rf.progress;
        const old = r.ring.geometry;
        r.ring.geometry = new THREE.RingGeometry(r.radius - 0.15, r.radius, 64, 1, 0, Math.max(0.001, rf.progress * Math.PI * 2)).rotateX(-Math.PI / 2);
        old.dispose();
      }
      if (!rf.done) this.fx.requestLight(r.top, 0x4fe0ff, rf.active ? 1.3 : 0.6, camPos);
    }

    if (this.extraction) {
      const e = this.extraction;
      const on = frame.extractionActive;
      e.col.visible = on;
      e.colMat.uniforms.uIntensity.value = 0.5 + 0.12 * Math.sin(time * 4);
      e.ringMat.opacity = on ? 0.8 : 0.18;
      e.ringMat.color.setHex(on ? 0x9dffb8 : 0x886644);
      if (on) this.fx.requestLight(e.pos, 0x9dffb8, 0.9, camPos);
    }

    for (const s of this.hotSpots) if (camPos.distanceToSquared(s.pos) < s.reach * s.reach) this.fx.addHeat(s.pos, s.radius, s.strength);
    // lamps / strobes: sprite pulse + pooled-light candidates for nearby ones
    for (const l of this.lamps) {
      const on = l.strobe ? (Math.floor(time * 1.4 + l.pos.x) % 2 === 0 ? 1 : 0.15) : 0.85 + 0.15 * Math.sin(time * 3 + l.pos.z);
      l.sprite.material.opacity = on;
      if (camPos.distanceToSquared(l.pos) < 38 * 38) this.fx.requestLight(l.pos, l.color, l.intensity * on, camPos);
    }
    if (this.dropBeacon) this.dropBeacon.material.opacity = Math.floor(time * 1.2) % 2 === 0 ? 0.95 : 0.2;
  }
}
