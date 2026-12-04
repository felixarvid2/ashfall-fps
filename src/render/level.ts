import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BoxDef, LevelDef, PropDef, SurfaceMat } from '../content/levelTypes';
import type { RenderFrame } from './types';
import type { AssetLibrary } from './assets';
import type { Fx } from './fx';
import { columnGeometry, makeBeamMaterial, makeFlameMaterial } from './shaders';
import { makeGlowTexture, makeHazardTexture, makeSignTexture } from './textures';

interface SurfDef {
  tex?: string;
  tile: number;
  color: number;
  rough: number;
  metal: number;
  emissive?: boolean;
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
  // STUB textures until the Cinder Flats ash/asphalt textures are registered.
  ash: { tex: 'tex.scorched', tile: 8, color: 0xb8b0a8, rough: 1, metal: 0 },
  asphalt: { tex: 'tex.concrete', tile: 4, color: 0x8a8580, rough: 0.95, metal: 0 },
};

/** Held-on-rack placement of the displayed weapon (rack-local metres). */
const RACK_GUN_LEN = 0.9;
const RACK_GUN_Y = 0.78;
const RACK_GUN_Z = 0.12;

function boxMatrix(b: BoxDef): THREE.Matrix4 {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(b.pitch ?? 0, b.yaw ?? 0, 0, 'YXZ'));
  return new THREE.Matrix4().compose(new THREE.Vector3(b.pos.x, b.pos.y, b.pos.z), q, new THREE.Vector3(1, 1, 1));
}

/** Box geometry with meter-scaled UVs (world-ish tiling) already transformed to world space. */
function boxGeometry(b: BoxDef, tile: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(b.size.x, b.size.y, b.size.z);
  const pos = g.getAttribute('position');
  const nor = g.getAttribute('normal');
  const uv = g.getAttribute('uv');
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
  }
  g.applyMatrix4(boxMatrix(b));
  return g;
}

interface VentObj {
  id: string;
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
  pos: { x: number; y: number; z: number };
  /** Meshy blast gate model sitting on this gate (replaces the plain slab visually). */
  prop?: THREE.Object3D;
  keys: string[];
  opensAfter: boolean;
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
  private blastGates: { obj: THREE.Object3D; pos: { x: number; y: number; z: number } }[] = [];
  private lamps: { pos: THREE.Vector3; color: number; intensity: number; strobe: boolean; sprite: THREE.Sprite }[] = [];

  constructor(private assets: AssetLibrary, private fx: Fx) {}

  clear(): void {
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.geometry && !m.userData.sharedGeo) m.geometry.dispose();
    });
    this.group.clear();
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
      std.map = this.assets.tex(d.tex);
    }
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
    this.mats.set(key, std);
    return std;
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
    this.buildProps(level);
    this.matchBlastGates();
    this.buildSigns(level);
    this.buildVents(level);
    this.buildCaches(level);
    this.buildRack(level);
    this.buildRelay(level);
    this.buildExtraction(level);
  }

  // ------------------------------------------------------------- boxes
  private buildBoxes(level: LevelDef): void {
    const byMat = new Map<string, THREE.BufferGeometry[]>();
    for (const b of level.boxes) {
      if (b.mat === 'invisible') continue;
      const def = SURF[b.mat];
      const geo = boxGeometry(b, def.tile);
      if (b.gateOpensAfter || b.gateClosesOn) {
        const mesh = new THREE.Mesh(geo, this.material(b.mat));
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.userData.sharedGeo = false;
        this.group.add(mesh);
        const keys = [b.id, b.gateOpensAfter, b.gateClosesOn].filter((k): k is string => !!k);
        this.gates.push({ mesh, pos: b.pos, keys, opensAfter: !!b.gateOpensAfter });
        // hazard trim on gates so they read as barriers
        continue;
      }
      let arr = byMat.get(b.mat);
      if (!arr) byMat.set(b.mat, (arr = []));
      arr.push(geo);
    }
    for (const [m, geos] of byMat) {
      const merged = mergeGeometries(geos, false);
      for (const g of geos) g.dispose();
      if (!merged) continue;
      merged.computeBoundingSphere();
      const mesh = new THREE.Mesh(merged, this.material(m as Exclude<SurfaceMat, 'invisible'>));
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.name = `level:${m}`;
      this.group.add(mesh);
    }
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
          this.landmarkMats.set(x, c);
        }
        return c;
      };
      m.material = Array.isArray(m.material) ? m.material.map(sub) : sub(m.material);
    });
  }

  private buildProps(level: LevelDef): void {
    for (const p of level.props) {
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
      if (/blast_gate/.test(p.asset)) this.blastGates.push({ obj, pos: p.pos });
      this.addPropHints(p.asset, p.pos, p.height ?? 2);
    }
    for (const p of level.landmarks) {
      const obj = this.assets.makeStatic(p.asset, p.height);
      obj.position.set(p.pos.x, p.pos.y, p.pos.z);
      obj.rotation.y = p.yaw ?? 0;
      this.darkenLandmark(obj);
      this.group.add(obj);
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
      if (best) best.prop = b.obj;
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
      this.vents.push({ id: h.id, group, disc, discMat, flame, flameMat, pos: new THREE.Vector3(h.pos.x, h.pos.y + 0.4, h.pos.z), radius: h.radius, inten: 0 });
    }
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
  update(frame: RenderFrame, dt: number, camPos: THREE.Vector3): void {
    void dt;
    const time = frame.time;
    for (const m of this.shaderMats) m.uniforms.uTime.value = time;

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
      g.prop?.parent && (g.prop.visible = !isOpen);
      g.mesh.visible = !isOpen && !g.prop;
    }

    for (const v of this.vents) {
      const h = frame.hazards.find((x) => x.id === v.id);
      const phase = h?.phase ?? 'idle';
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
        if (Math.random() < dt * 45)
          this.fx.sparks.emit(v.pos.x + (Math.random() - 0.5) * v.radius, v.pos.y, v.pos.z + (Math.random() - 0.5) * v.radius, (Math.random() - 0.5) * 1.2, 4 + Math.random() * 5, (Math.random() - 0.5) * 1.2, 1 + Math.random(), 1, 0.45, 0.1, 0.9, 0.07, 0.015, 1);
        this.fx.requestLight(this.tmp.set(v.pos.x, v.pos.y + 1.4, v.pos.z).clone(), 0xff7a28, 1.2, camPos);
      } else if (phase === 'warn') {
        this.fx.requestLight(this.tmp.set(v.pos.x, v.pos.y + 0.4, v.pos.z).clone(), 0xff5a18, 0.35 + 0.3 * Math.sin(time * 16), camPos);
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

    // lamps / strobes: sprite pulse + pooled-light candidates for nearby ones
    for (const l of this.lamps) {
      const on = l.strobe ? (Math.floor(time * 1.4 + l.pos.x) % 2 === 0 ? 1 : 0.15) : 0.85 + 0.15 * Math.sin(time * 3 + l.pos.z);
      l.sprite.material.opacity = on;
      if (camPos.distanceToSquared(l.pos) < 38 * 38) this.fx.requestLight(l.pos, l.color, l.intensity * on, camPos);
    }
    if (this.dropBeacon) this.dropBeacon.material.opacity = Math.floor(time * 1.2) % 2 === 0 ? 0.95 : 0.2;
  }
}
