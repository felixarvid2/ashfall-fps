import * as THREE from 'three';
import type { GameEvent, Vec3, WeaponId } from '../sim/types';
import type { PickupRenderState, ProjectileRenderState, RenderFrame } from './types';
import { WEAPONS } from '../content/weapons';
import { COLOSSUS, MATRIARCH, SAPPER, WARDEN } from '../content/enemies';
import type { Settings } from '../ui/types';
import type { AssetLibrary } from './assets';
import { decalFor, Decals, DECAL_SCORCH, DECAL_SPATTER, type DecalShape } from './decals';
import { addHeat } from './haze';
import { BeamPool, ParticleSystem, smokeLight, SoftParticles } from './particles';
import { makeSmokeAtlas } from './smokeAtlas';
import { makeDecalTexture, makeGlowTexture } from './textures';

const v3 = (v: Vec3) => new THREE.Vector3(v.x, v.y, v.z);
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

/** A light somebody wants this frame. */
export interface LightCand {
  p: THREE.Vector3;
  c: number;
  i: number;
  /** Squared distance to the camera plus the requester's bias: smaller wins. */
  d: number;
  /** Stable over frames for the same light. */
  key: number;
  /** Explosions, fire, muzzle and impact: goes before steady lamps and switches on at once. */
  combat: boolean;
  /** Set by assignPool. */
  first?: number;
  score?: number;
}

/** What one pooled light is showing. */
export interface LightSlot {
  key: number | null;
  x: number;
  y: number;
  z: number;
  c: number;
  i: number;
  /** 0..1, multiplies the intensity. */
  fade: number;
  combat: boolean;
  taken: boolean;
}

export const emptySlot = (): LightSlot => ({ key: null, x: 0, y: 0, z: 0, c: 0, i: 0, fade: 0, combat: false, taken: false });

/** Seconds for a steady lamp to fade in or out of a pooled light. */
export const LIGHT_FADE = 0.2;
/** Combat lights further off than this (m²) do not push lamps out: nobody sees what they light. */
const COMBAT_REACH = 40 * 40;

const byRank = (a: LightCand, b: LightCand) => b.first! - a.first! || a.score! - b.score!;

function show(s: LightSlot, c: LightCand): void {
  s.key = c.key;
  s.x = c.p.x;
  s.y = c.p.y;
  s.z = c.p.z;
  s.c = c.c;
  s.i = c.i;
  s.combat = c.combat;
  s.taken = true;
}

function holder(slots: readonly LightSlot[], key: number, takenOnly: boolean): LightSlot | null {
  for (const s of slots) if (s.key === key && (!takenOnly || s.taken)) return s;
  return null;
}

/**
 * Hands the pooled lights to the best candidates: combat before steady, then nearest. A light stays with its
 * candidate unless another is clearly closer; steady lamps fade out before the light is reused, combat lights take
 * one at once. A slot's output is `fade * i`. `cands` is reordered.
 */
export function assignPool(slots: LightSlot[], cands: LightCand[], dt: number): void {
  for (const c of cands) {
    c.first = c.combat && c.d < COMBAT_REACH ? 1 : 0;
    // hysteresis: the holder counts as about 15 % closer
    c.score = holder(slots, c.key, false) ? c.d * 0.72 - 4 : c.d;
  }
  cands.sort(byRank);
  const n = Math.min(slots.length, cands.length);
  const step = dt / LIGHT_FADE;
  for (const s of slots) s.taken = false;
  // lights that keep their candidate
  for (let k = 0; k < n; k++) {
    const c = cands[k]!;
    const s = holder(slots, c.key, false);
    if (!s || s.taken) continue;
    show(s, c);
    s.fade = c.combat ? 1 : Math.min(1, s.fade + step);
  }
  // the others fade out; a spent flash is simply gone
  for (const s of slots) {
    if (s.taken || s.key === null) continue;
    let alive = false;
    for (const c of cands) if (c.key === s.key) alive = true;
    s.fade = s.combat && !alive ? 0 : s.fade - step;
    if (s.fade <= 0) {
      s.fade = 0;
      s.key = null;
    }
  }
  // new candidates: a free light, or for combat the dimmest one still fading
  for (let k = 0; k < n; k++) {
    const c = cands[k]!;
    if (holder(slots, c.key, true)) continue;
    let to: LightSlot | null = null;
    for (const s of slots) {
      if (s.taken) continue;
      if (s.key === null) {
        to = s;
        break;
      }
      if (c.combat && (!to || s.fade < to.fade)) to = s;
    }
    if (!to) continue;
    show(to, c);
    to.fade = c.combat ? 1 : Math.min(1, step);
  }
}

/** Identity of a light that stands still: its position to half a metre. */
export function lightKey(p: { x: number; y: number; z: number }): number {
  return ((Math.round(p.x * 2) + 4096) * 8192 + (Math.round(p.z * 2) + 4096)) * 256 + (Math.round(p.y * 2) & 255);
}

interface Flash {
  /** Light key of this use of the pooled flash. */
  key: number;
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  max: number;
  s0: number;
  s1: number;
  alpha: number;
  light: number; // light intensity contribution (0 none)
  color: number;
  kind: 'sphere' | 'cone' | 'ring' | 'beacon';
}

interface PickupObj {
  group: THREE.Group;
  glow: THREE.Sprite;
  spin: number;
  baseY: number;
  seen: boolean;
  kind: string;
  /** Rack weapon still shown as a stand-in box. */
  placeholder?: boolean;
}
interface CanisterObj {
  group: THREE.Group;
  glow: THREE.Sprite;
  ring: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
  blink: number;
  seen: boolean;
}
interface FireballObj {
  group: THREE.Group;
  seen: boolean;
  trail: number;
}

/** Enemies that hover: they leave no spatter, there is no telling where the floor is below them. */
const FLYING = new Set(['drone', 'warden']);

/** Pooled effects: tracers, sparks, decals, flashes, fireballs, pickups, light pool. */
export class Fx {
  readonly group = new THREE.Group();
  readonly lights: THREE.PointLight[] = [];
  readonly sparks: ParticleSystem;
  /** Drawn over the finished world with a depth fade (post.ts); empty without `fxDetail`. */
  readonly softScene = new THREE.Scene();
  private readonly puffs: ParticleSystem;
  private softSmoke: SoftParticles | null = null;
  private softGlow: SoftParticles | null = null;
  private marks: Decals | null = null;
  private detail = false;
  /** Heat left behind by blasts. */
  private embers = Array.from({ length: 6 }, () => ({ pos: new THREE.Vector3(), radius: 1, left: 0 }));
  private emberNext = 0;
  /** Where each enemy was last frame, and for how long it has kept its height. */
  private footing = new Map<number, { y: number; level: number; seen: boolean }>();
  readonly beams = new BeamPool(56);
  /** Rebuilt every frame: the splicer's live tethers. */
  private readonly tethers = new BeamPool(16);
  private readonly cable = new BeamPool(2);
  private discs = new Map<number, THREE.Group>();
  /** Undertow charges and wells, and flak shells, keyed by their sim id. */
  private orbs = new Map<string, THREE.Group>();
  private geoDisc = makeSawBlade();
  private canisters = new Map<number, CanisterObj>();
  private geoCan = new THREE.CylinderGeometry(0.09, 0.09, 0.26, 10).rotateX(Math.PI / 2);
  private geoBand = new THREE.CylinderGeometry(0.098, 0.098, 0.07, 10).rotateX(Math.PI / 2);
  private flashes: Flash[] = [];
  private decals: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; life: number }[] = [];
  private decalNext = 0;
  private pickups = new Map<number, PickupObj>();
  private fireballs = new Map<number, FireballObj>();
  private muzzle: (w: WeaponId) => THREE.Vector3 = () => new THREE.Vector3();
  private glowTex = makeGlowTexture();
  private pickupTemplates = new Map<string, THREE.Object3D>();
  private pulseMats: THREE.MeshStandardMaterial[] = [];
  private geoSphere = new THREE.SphereGeometry(1, 16, 12);
  private geoCone: THREE.BufferGeometry;
  private geoRing = new THREE.RingGeometry(0.8, 1, 40).rotateX(-Math.PI / 2);
  private geoBeacon = new THREE.CylinderGeometry(0.5, 0.8, 1, 12, 1, true).translate(0, 0.5, 0);
  private geoDecal = new THREE.PlaneGeometry(1, 1);
  private decalTex = makeDecalTexture();
  private lightCands: LightCand[] = [];
  private slots: LightSlot[] = [emptySlot(), emptySlot(), emptySlot()];
  private flashSerial = 0;
  private frameDt = 0;
  private tmp = new THREE.Vector3();
  private tmp2 = new THREE.Vector3();
  private nowT = 0;
  private flashScale = 1;
  /** Bosses currently in their attack state (start-of-blow effects fire once). */
  private bossBlows = new Set<number>();
  private bossBlowTime = 0;

  constructor(private assets: AssetLibrary) {
    this.geoCone = new THREE.ConeGeometry(0.45, 1, 20, 1, true).translate(0, -0.5, 0).rotateX(-Math.PI / 2);
    const soft = makeGlowTexture('rgba(255,255,255,1)', 'rgba(255,255,255,0.5)');
    this.sparks = new ParticleSystem(520, soft, { additive: true, drag: 0.15 });
    this.puffs = new ParticleSystem(180, makeGlowTexture('rgba(255,255,255,0.7)', 'rgba(255,255,255,0.4)'), { additive: false, drag: 0.6 });
    this.group.add(this.sparks.points, this.puffs.points, this.beams.mesh, this.tethers.mesh, this.cable.mesh);
    for (let i = 0; i < 3; i++) {
      const l = new THREE.PointLight(0xff8a30, 0, 14, 1.6);
      this.lights.push(l);
      this.group.add(l);
    }
    for (let i = 0; i < 40; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
      const mesh = new THREE.Mesh(this.geoSphere, mat);
      mesh.visible = false;
      mesh.renderOrder = 4;
      this.group.add(mesh);
      this.flashes.push({ key: 0, mesh, mat, life: 0, max: 1, s0: 1, s1: 1, alpha: 1, light: 0, color: 0xffffff, kind: 'sphere' });
    }
    for (let i = 0; i < 28; i++) {
      const mat = new THREE.MeshBasicMaterial({ map: this.decalTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
      const mesh = new THREE.Mesh(this.geoDecal, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.decals.push({ mesh, mat, life: 0 });
    }
  }

  get smoke(): ParticleSystem {
    return this.detail ? this.softSmoke! : this.puffs;
  }

  /** Lit soft smoke and instanced decals on or off, and the size of the decal pool. */
  setDetail(on: boolean, decals: number): void {
    if (on && !this.softSmoke) {
      const atlas = new THREE.DataTexture(makeSmokeAtlas(), 512, 512);
      atlas.magFilter = THREE.LinearFilter;
      atlas.minFilter = THREE.LinearMipmapLinearFilter;
      atlas.generateMipmaps = true;
      atlas.needsUpdate = true;
      this.softSmoke = new SoftParticles(180, atlas, { additive: false, drag: 0.6, cols: 4 });
      this.softGlow = new SoftParticles(24, this.glowTex, { additive: true, drag: 0.4 });
      this.softGlow.mesh.renderOrder = 1;
      this.softScene.add(this.softSmoke.mesh, this.softGlow.mesh);
      this.marks = new Decals();
      this.group.add(this.marks.mesh);
    }
    if (on !== this.detail) {
      this.smoke.clear();
      this.softGlow?.clear();
      this.marks?.clear();
      for (const d of this.decals) {
        d.life = 0;
        d.mesh.visible = false;
      }
      this.detail = on;
    }
    this.puffs.points.visible = !on;
    if (this.marks) {
      this.marks.mesh.visible = on;
      this.marks.setSize(decals);
    }
  }

  /** Marks a spot that keeps the air shimmering for a second or two. */
  private hotSpot(p: Vec3, radius: number, seconds: number): void {
    const e = this.embers[this.emberNext];
    this.emberNext = (this.emberNext + 1) % this.embers.length;
    e.pos.set(p.x, p.y, p.z);
    e.radius = radius;
    e.left = seconds;
  }

  /** Hot air over `pos` for this frame; call every frame the source burns. */
  addHeat(pos: Vec3, radius: number, strength: number, floor?: number): void {
    if (this.detail) addHeat(pos, radius, strength, floor);
  }

  setMuzzleProvider(fn: (w: WeaponId) => THREE.Vector3): void {
    this.muzzle = fn;
  }

  reset(): void {
    this.sparks.clear();
    this.smoke.clear();
    this.softGlow?.clear();
    this.marks?.clear();
    for (const e of this.embers) e.left = 0;
    this.footing.clear();
    this.beams.clear();
    this.tethers.clear();
    this.cable.clear();
    for (const d of this.discs.values()) this.group.remove(d);
    this.discs.clear();
    for (const o of this.orbs.values()) this.group.remove(o);
    this.orbs.clear();
    for (const c of this.canisters.values()) this.group.remove(c.group, c.ring);
    this.canisters.clear();
    for (const f of this.flashes) {
      f.life = 0;
      f.mesh.visible = false;
    }
    for (const d of this.decals) {
      d.life = 0;
      d.mesh.visible = false;
    }
    for (const p of this.pickups.values()) this.group.remove(p.group);
    this.pickups.clear();
    for (const p of this.fireballs.values()) this.group.remove(p.group);
    this.fireballs.clear();
    this.bossBlows.clear();
    this.slots = this.slots.map(emptySlot);
  }

  // -------------------------------------------------------------- events
  handleEvent(ev: GameEvent): void {
    switch (ev.type) {
      case 'shot':
        this.onShot(ev);
        break;
      case 'impact':
        this.onImpact(ev.weapon, ev.point, ev.normal, ev.surface);
        break;
      case 'blast': {
        const p = ev.pos;
        if (ev.weapon === 'induction_array') {
          const low = { x: p.x, y: p.y - 0.8, z: p.z };
          this.addFlash('ring', low, 0xb48cff, 0.45, 0.8, ev.radius, 0.8, 0);
          this.addFlash('ring', low, 0xffffff, 0.3, 0.5, ev.radius * 0.8, 0.5, 0);
          for (let i = 0; i < 28; i++) {
            const a = (i / 28) * Math.PI * 2;
            this.sparks.emit(p.x + Math.cos(a), p.y - 0.4, p.z + Math.sin(a), Math.cos(a) * ev.radius * 2.4, rnd(0, 1.5), Math.sin(a) * ev.radius * 2.4, rnd(0.25, 0.45), 0.75, 0.6, 1, 1, 0.07, 0.01, 2);
          }
          break;
        }
        if (ev.weapon === 'undertow_driver') {
          // The collapse: rings rush inward, then a white pop throws the debris up.
          this.addFlash('ring', p, 0x9a7cff, 0.25, ev.radius * 1.4, 0.2, 0.9, 0);
          this.addFlash('sphere', p, 0x7a50ff, 0.3, ev.radius * 0.7, 0.15, 0.7, 3);
          this.addFlash('sphere', p, 0xffffff, 0.16, 0.2, ev.radius * 0.4, 0.8, 0);
          for (let i = 0; i < 34; i++) {
            const a = Math.random() * Math.PI * 2;
            const v = rnd(2, ev.radius * 2);
            this.sparks.emit(p.x, p.y, p.z, Math.cos(a) * v, rnd(0.5, 5), Math.sin(a) * v, rnd(0.3, 0.7), 0.7, 0.55, 1, 1, 0.08, 0.012, 9);
          }
          break;
        }
        if (ev.weapon === 'flak_culverin') {
          this.addFlash('sphere', p, 0xffc860, 0.18, 0.3, ev.radius * 0.6, 0.8, 3);
          this.addFlash('ring', p, 0xffe0a0, 0.28, 0.4, ev.radius, 0.7, 0);
          for (let i = 0; i < 30; i++) {
            const a = Math.random() * Math.PI * 2;
            const up = rnd(-1, 1);
            const v = rnd(6, ev.radius * 4) * Math.sqrt(1 - up * up);
            this.sparks.emit(p.x, p.y, p.z, Math.cos(a) * v, up * ev.radius * 3, Math.sin(a) * v, rnd(0.15, 0.35), 1, 0.75, 0.35, 1, 0.07, 0.01, 4);
          }
          for (let i = 0; i < 7; i++) this.smoke.emit(p.x + rnd(-0.6, 0.6), p.y + rnd(-0.6, 0.6), p.z + rnd(-0.6, 0.6), rnd(-0.6, 0.6), rnd(-0.2, 0.6), rnd(-0.6, 0.6), rnd(0.7, 1.3), 0.14, 0.12, 0.11, 0.6, 0.35, 1.1);
          break;
        }
        this.addFlash('sphere', p, 0xff8a30, 0.4, 0.4, ev.radius * 0.8, 0.7, 3);
        this.addFlash('sphere', p, 0xfff0c0, 0.14, 0.3, ev.radius * 0.35, 0.8, 0);
        this.addFlash('ring', { x: p.x, y: p.y - 0.2, z: p.z }, 0xffa040, 0.45, 0.6, ev.radius, 0.9, 0);
        for (let i = 0; i < 36; i++) {
          const a = Math.random() * Math.PI * 2;
          const v = rnd(2, ev.radius * 2.6);
          this.sparks.emit(p.x, p.y, p.z, Math.cos(a) * v, rnd(1, 7), Math.sin(a) * v, rnd(0.3, 0.9), 1, rnd(0.3, 0.6), 0.08, 1, 0.1, 0.02, 9);
        }
        for (let i = 0; i < 9; i++) this.smoke.emit(p.x + rnd(-1.2, 1.2), p.y + rnd(0, 0.8), p.z + rnd(-1.2, 1.2), rnd(-0.8, 0.8), rnd(0.5, 1.8), rnd(-0.8, 0.8), rnd(0.9, 1.6), 0.1, 0.08, 0.07, 0.65, 0.4, 1.5);
        const floor = { x: p.x, y: p.y - 0.24, z: p.z };
        this.addDecal(floor, { x: 0, y: 1, z: 0 }, 0.9, { kind: DECAL_SCORCH, size: 1, glow: 0 });
        if (this.detail) {
          if (ev.weapon === 'furnace_lobber') this.marks!.add({ x: floor.x, y: floor.y + 0.004, z: floor.z }, { x: 0, y: 1, z: 0 }, { ...decalFor(ev.weapon), size: 0.6 }, this.nowT);
          this.softGlow!.emit(p.x, p.y, p.z, 0, 0.6, 0, 0.45, 1, 0.42, 0.1, 0.55, ev.radius * 0.7, ev.radius * 1.5);
          this.hotSpot(floor, Math.min(2.2, ev.radius * 0.5), 1.6);
        }
        break;
      }
      case 'enemy_hit': {
        const n = ev.armorBreak ? 14 : 4;
        for (let i = 0; i < n; i++) {
          const a = ev.armorBreak ? [1, 0.9, 0.6] : [1, 0.35, 0.12];
          this.sparks.emit(ev.point.x, ev.point.y, ev.point.z, rnd(-3, 3), rnd(0.5, 3.5), rnd(-3, 3), rnd(0.15, 0.4), a[0], a[1], a[2], 1, 0.06, 0.01, 7);
        }
        this.smoke.emit(ev.point.x, ev.point.y, ev.point.z, rnd(-0.4, 0.4), rnd(0.2, 0.8), rnd(-0.4, 0.4), 0.5, 0.18, 0.05, 0.04, 0.55, 0.18, 0.55);
        break;
      }
      case 'enemy_die': {
        const p = ev.pos;
        if (ev.kind === 'colossus' || ev.kind === 'matriarch' || ev.kind === 'crucible_sow' || ev.kind === 'ash_bombard' || ev.kind === 'warden') {
          this.bossDeath(ev.kind, p);
          break;
        }
        const big = ev.kind === 'loader' ? 3 : 1;
        // Spatter only under an enemy that stood on something: a lunger shot mid-leap has no floor to stain.
        if (this.detail && !FLYING.has(ev.kind) && (this.footing.get(ev.id)?.level ?? 0) > 3) {
          this.marks!.add({ x: p.x, y: p.y + 0.004, z: p.z }, { x: 0, y: 1, z: 0 }, { kind: DECAL_SPATTER, size: big > 1 ? 1.1 : 0.55, glow: 0 }, this.nowT);
        }
        for (let i = 0; i < 12 * big; i++) {
          this.sparks.emit(p.x, p.y + 0.9 * big, p.z, rnd(-4, 4), rnd(1, 6), rnd(-4, 4), rnd(0.3, 0.9), 1, rnd(0.25, 0.5), 0.08, 1, 0.07, 0.015, 9);
        }
        for (let i = 0; i < 3 * big; i++) {
          this.smoke.emit(p.x + rnd(-0.3, 0.3), p.y + 0.5, p.z + rnd(-0.3, 0.3), rnd(-0.5, 0.5), rnd(0.6, 1.6), rnd(-0.5, 0.5), 1.2, 0.12, 0.09, 0.07, 0.7, 0.3, 1.1);
        }
        break;
      }
      case 'enemy_spawn': {
        const p = ev.pos;
        for (let i = 0; i < 10; i++) {
          this.sparks.emit(p.x + rnd(-0.4, 0.4), p.y + 0.1, p.z + rnd(-0.4, 0.4), rnd(-0.6, 0.6), rnd(1.5, 4), rnd(-0.6, 0.6), rnd(0.5, 1), 1, 0.4, 0.1, 0.9, 0.05, 0.01, -0.5);
        }
        break;
      }
      case 'enemy_attack':
        if (ev.kind === 'loader' && ev.attack === 'slam') this.addFlash('ring', ev.pos, 0xffa040, 0.5, 1, 7, 0.9, 0);
        // Ground impact only: the travelling shockwave the player jumps is drawn by EnemyFx at sim speed.
        else if (ev.kind === 'crucible_sow' && ev.attack === 'slam') this.slamBurst(ev.pos, 5.5, 0xff7a10, 1, 0.45, 0.1);
        else if (ev.kind === 'ash_bombard' && ev.attack === 'vent') this.slamBurst(ev.pos, 3.5, 0xffc040, 0.9, 0.7, 0.3);
        else if (ev.kind === 'ash_bombard' && ev.attack === 'shell') this.slamBurst(ev.pos, 2.4, 0xffa030, 0.7, 0.6, 0.5);
        else if (ev.kind === 'colossus' && ev.attack === 'shock') this.slamBurst(ev.pos, COLOSSUS.shock.impactRadius, 0xff8a20, 1, 0.5, 0.12);
        else if (ev.kind === 'sapper' && ev.attack === 'mine_blow') this.slamBurst(ev.pos, SAPPER.mine.radius, 0xff6020, 1, 0.45, 0.12);
        else if (ev.kind === 'warden' && ev.attack === 'nova') this.slamBurst(ev.pos, WARDEN.nova.impactRadius, 0x50ffa0, 0.4, 1, 0.6);
        else if (ev.kind === 'matriarch' && ev.attack === 'eruption') this.slamBurst(ev.pos, 4, 0x8cff40, 0.55, 1, 0.2);
        else if (ev.kind === 'matriarch' && ev.attack === 'erupt') this.slamBurst(ev.pos, MATRIARCH.eruption.radius, 0x8cff40, 0.55, 1, 0.2);
        break;
      case 'arc': {
        const a = v3(ev.from);
        const b = v3(ev.to);
        const hue = ev.origin === 'rupture' ? 0xffa8ff : 0xa8e8ff;
        this.beams.spawn('arc', a, b, { width: 0.09, color: hue, life: 0.2, jitter: 0.22 });
        this.beams.spawn('arc', a, b, { width: 0.035, color: 0xffffff, life: 0.2, jitter: 0.12 });
        for (let i = 0; i < 6; i++) this.sparks.emit(b.x, b.y, b.z, rnd(-3, 3), rnd(0, 3), rnd(-3, 3), rnd(0.15, 0.35), 0.6, 0.85, 1, 1, 0.05, 0.01, 6);
        this.addLightFlash(b, 0x80c8ff, 0.15, 1.6);
        break;
      }
      case 'burst': {
        const col = ev.origin === 'burst' ? 0x9fe8ff : 0xffa850;
        this.addFlash('sphere', ev.pos, col, 0.28, 0.3, Math.max(0.5, ev.radius), 0.85, 2.5);
        this.addFlash('ring', ev.pos, col, 0.35, 0.4, Math.max(0.5, ev.radius) * 1.15, 0.9, 0);
        for (let i = 0; i < 16; i++) {
          const a = Math.random() * Math.PI * 2;
          const s = rnd(2, ev.radius * 3);
          this.sparks.emit(ev.pos.x, ev.pos.y, ev.pos.z, Math.cos(a) * s, rnd(0, 4), Math.sin(a) * s, rnd(0.2, 0.5), 0.7, 0.9, 1, 1, 0.07, 0.01, 7);
        }
        break;
      }
      case 'cone': {
        const d = v3(ev.dir).normalize();
        const f = this.addFlash('cone', ev.pos, 0xaee6ff, 0.22, ev.range * 0.6, ev.range, 0.4, 1.5);
        if (f) f.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), d);
        break;
      }
      case 'wave_warn':
        this.addFlash('beacon', ev.pos, 0xff6a20, 2.4, 1, 1, 0.55, 0);
        break;
      case 'pickup': {
        for (let i = 0; i < 10; i++) {
          this.sparks.emit(ev.pos.x, ev.pos.y + 0.4, ev.pos.z, rnd(-1.5, 1.5), rnd(1, 3), rnd(-1.5, 1.5), rnd(0.3, 0.6), 0.6, 1, 0.9, 1, 0.05, 0.01, 3);
        }
        break;
      }
      default:
        break;
    }
  }

  // -------------------------------------------------------------- bosses
  /** Colossus: a pyre collapsing. Matriarch: a spore burst. */
  private bossDeath(kind: 'colossus' | 'matriarch' | 'crucible_sow' | 'ash_bombard' | 'warden', p: Vec3): void {
    const fire = kind !== 'matriarch' && kind !== 'warden';
    const main = fire ? 0xff7a18 : 0x7ce030;
    const hot = fire ? 0xffe0a0 : 0xe0ffb0;
    const mid = { x: p.x, y: p.y + 2.2, z: p.z };
    this.addFlash('sphere', mid, main, 0.9, 1, 5.5, 0.75, 4);
    this.addFlash('sphere', mid, hot, 0.3, 0.8, 2.8, 0.85, 0);
    this.addFlash('ring', { x: p.x, y: p.y + 0.15, z: p.z }, main, 0.9, 1, 11, 0.95, 0);
    this.addFlash('ring', { x: p.x, y: p.y + 0.3, z: p.z }, hot, 0.55, 0.5, 7, 0.8, 0);
    for (let i = 0; i < 110; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = rnd(1, 9);
      this.sparks.emit(p.x + rnd(-0.8, 0.8), p.y + rnd(0.5, 3.6), p.z + rnd(-0.8, 0.8), Math.cos(a) * v, rnd(1, 10), Math.sin(a) * v, rnd(0.5, 1.6),
        fire ? 1 : 0.55, fire ? rnd(0.25, 0.65) : 1, fire ? 0.06 : 0.2, 1, rnd(0.08, 0.2), 0.02, fire ? 8 : 3);
    }
    if (this.detail && fire) {
      this.softGlow!.emit(p.x, p.y + 1.5, p.z, 0, 0.5, 0, 1.1, 1, 0.4, 0.08, 0.5, 5, 9);
      this.hotSpot(p, 2.6, 3);
    }
    for (let i = 0; i < 18; i++) {
      this.smoke.emit(p.x + rnd(-1.5, 1.5), p.y + rnd(0.3, 3), p.z + rnd(-1.5, 1.5), rnd(-1.2, 1.2), rnd(0.6, 2.2), rnd(-1.2, 1.2), rnd(1.6, 2.8),
        fire ? 0.1 : 0.12, fire ? 0.07 : 0.2, fire ? 0.06 : 0.06, 0.7, 0.8, 2.6);
    }
  }

  private slamBurst(p: Vec3, radius: number, color: number, r: number, g: number, b: number): void {
    this.addFlash('ring', { x: p.x, y: p.y + 0.15, z: p.z }, color, 0.4, 0.6, radius, 0.95, 2);
    this.addFlash('sphere', p, color, 0.2, 0.4, radius * 0.45, 0.6, 0);
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2;
      const v = radius * rnd(1.2, 2.4);
      this.sparks.emit(p.x + Math.cos(a) * 0.6, p.y + 0.15, p.z + Math.sin(a) * 0.6, Math.cos(a) * v, rnd(1.5, 5), Math.sin(a) * v, rnd(0.25, 0.6), r, g, b, 1, 0.11, 0.02, 11);
    }
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      this.smoke.emit(p.x + Math.cos(a) * radius * 0.5, p.y + 0.2, p.z + Math.sin(a) * radius * 0.5, Math.cos(a) * 1.4, rnd(0.3, 1), Math.sin(a) * 1.4, rnd(0.8, 1.3), 0.12, 0.1, 0.08, 0.6, 0.4, 1.4);
    }
  }

  /** The Colossus flame breath and the Matriarch's vine lash have a facing, so they come from frame state. */
  private updateBossBlows(enemies: RenderFrame['enemies'], dt: number): void {
    for (const e of enemies) {
      const atk = e.boss?.attack;
      if (e.state !== 'attack' || (atk !== 'wave' && atk !== 'sweep')) {
        this.bossBlows.delete(e.id);
        continue;
      }
      const first = !this.bossBlows.has(e.id);
      this.bossBlows.add(e.id);
      const fx = -Math.sin(e.yaw);
      const fz = -Math.cos(e.yaw);
      if (atk === 'wave') {
        const P = COLOSSUS.wave;
        const mouth = { x: e.pos.x + fx * 1.4, y: e.pos.y + 2.5, z: e.pos.z + fz * 1.4 };
        if (first) {
          this.tmp.set(fx * P.range * 0.7, -2, fz * P.range * 0.7).normalize();
          const f = this.addFlash('cone', mouth, 0xff5a08, P.duration, P.range * 0.5, P.range * 0.9, 0.55, 3);
          if (f) f.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), this.tmp);
        }
        let n = dt * 420;
        const arc = (P.halfArcDeg * Math.PI) / 180;
        while (n > 0 && Math.random() < n) {
          n -= 1;
          const a = e.yaw + rnd(-arc, arc);
          const life = rnd(0.35, 0.6);
          const v = (P.range * rnd(0.5, 1)) / life;
          this.sparks.emit(mouth.x, mouth.y, mouth.z, -Math.sin(a) * v, rnd(-5, -1.5), -Math.cos(a) * v, life, 1, rnd(0.12, 0.45), 0.02, 1, 0.5, rnd(1.6, 2.8));
          if (Math.random() < 0.06) this.smoke.emit(mouth.x - Math.sin(a) * 4, mouth.y - 0.6, mouth.z - Math.cos(a) * 4, -Math.sin(a) * 3, rnd(0.5, 1.5), -Math.cos(a) * 3, rnd(0.6, 1), 0.09, 0.06, 0.05, 0.55, 0.6, 1.8);
        }
      } else if (first) {
        const P = MATRIARCH.sweep;
        for (let i = 0; i < 70; i++) {
          const along = rnd(1.5, P.range);
          const across = rnd(-P.halfWidth, P.halfWidth);
          const x = e.pos.x + fx * along - fz * across;
          const z = e.pos.z + fz * along + fx * across;
          this.sparks.emit(x, e.pos.y + 0.2, z, rnd(-1, 1), rnd(2, 6.5), rnd(-1, 1), rnd(0.35, 0.8), 0.5, 1, 0.2, 1, 0.14, 0.02, 12);
          if (i % 7 === 0) this.smoke.emit(x, e.pos.y + 0.3, z, rnd(-0.5, 0.5), rnd(0.5, 1.4), rnd(-0.5, 0.5), rnd(0.8, 1.3), 0.11, 0.13, 0.06, 0.6, 0.5, 1.4);
        }
      }
    }
  }

  private onShot(ev: Extract<GameEvent, { type: 'shot' }>): void {
    const w = WEAPONS[ev.weapon];
    const muzzle = this.muzzle(ev.weapon);
    const dir = v3(ev.dir).normalize();
    if (ev.weapon === 'furnace_lobber') {
      // The canister itself is drawn from frame state; here only the muzzle cough.
      for (let i = 0; i < 4; i++) this.smoke.emit(muzzle.x, muzzle.y, muzzle.z, dir.x * rnd(1, 2.5) + rnd(-0.4, 0.4), rnd(0, 0.6), dir.z * rnd(1, 2.5) + rnd(-0.4, 0.4), 0.5, 0.2, 0.16, 0.12, 0.5, 0.08, 0.45);
      this.addLightFlash(muzzle, 0xff8a30, 0.08, 1.2);
      return;
    }
    if (ev.weapon === 'shear_caster') {
      // The blade is drawn from frame state; here only the sparks off the guide jaw.
      for (let i = 0; i < 8; i++) this.sparks.emit(muzzle.x, muzzle.y, muzzle.z, dir.x * rnd(2, 6) + rnd(-2, 2), rnd(-1, 1.5), dir.z * rnd(2, 6) + rnd(-2, 2), rnd(0.1, 0.25), 1, 0.7, 0.3, 1, 0.035, 0.006, 6);
      this.addLightFlash(muzzle, 0xffc070, 0.07, 1);
      return;
    }
    if (ev.weapon === 'tow_harpoon') {
      const e = v3(ev.hits[0]!);
      this.beams.spawn('line', muzzle, e, { width: 0.016, color: 0xb09870, life: 0.3, alpha: 0.75 });
      this.beams.spawn('line', muzzle, e, { width: 0.05, color: 0xffa050, life: 0.1, alpha: 0.35 });
      for (let i = 0; i < 4; i++) this.smoke.emit(muzzle.x, muzzle.y, muzzle.z, dir.x * rnd(1, 2) + rnd(-0.4, 0.4), rnd(0, 0.5), dir.z * rnd(1, 2) + rnd(-0.4, 0.4), 0.45, 0.6, 0.58, 0.55, 0.35, 0.06, 0.35);
      this.addLightFlash(muzzle, 0xffd8a0, 0.08, 1.2);
      return;
    }
    if (ev.weapon === 'undertow_driver') {
      // The charge itself is drawn from frame state.
      for (let i = 0; i < 6; i++) this.sparks.emit(muzzle.x, muzzle.y, muzzle.z, dir.x * rnd(1, 3) + rnd(-1.2, 1.2), rnd(-0.8, 0.8), dir.z * rnd(1, 3) + rnd(-1.2, 1.2), rnd(0.15, 0.3), 0.65, 0.5, 1, 1, 0.05, 0.008, 0);
      this.addLightFlash(muzzle, 0x9a7cff, 0.1, 1.2);
      return;
    }
    if (ev.weapon === 'flak_culverin') {
      for (let i = 0; i < 4; i++) this.smoke.emit(muzzle.x, muzzle.y, muzzle.z, dir.x * rnd(1.5, 3) + rnd(-0.5, 0.5), rnd(0, 0.6), dir.z * rnd(1.5, 3) + rnd(-0.5, 0.5), 0.4, 0.25, 0.22, 0.2, 0.4, 0.07, 0.4);
      this.addLightFlash(muzzle, 0xffc060, 0.08, 1.4);
      return;
    }
    if (ev.weapon === 'lumen_splicer') {
      for (const h of ev.hits) this.sparks.emit(h.x, h.y, h.z, rnd(-1.5, 1.5), rnd(0, 2), rnd(-1.5, 1.5), rnd(0.12, 0.3), 0.45, 1, 0.5, 0.9, 0.05, 0.01, 4);
      return;
    }
    const ends: THREE.Vector3[] = ev.hits.length ? ev.hits.slice(0, 9).map(v3) : [muzzle.clone().addScaledVector(dir, 45)];
    if (ev.weapon === 'rivet_lance') {
      const e = ends[0]!;
      this.beams.spawn('line', muzzle, e, { width: 0.16, color: 0xff8a30, life: 0.28, alpha: 0.7 });
      this.beams.spawn('line', muzzle, e, { width: 0.05, color: 0xfff4e0, life: 0.2 });
      this.beams.spawn('arc', muzzle, e, { width: 0.025, color: 0x9fd8ff, life: 0.22, jitter: 0.1 });
      const len = e.distanceTo(muzzle);
      this.tmp2.subVectors(e, muzzle).normalize();
      for (let i = 0; i < 16; i++) {
        this.tmp.copy(muzzle).addScaledVector(this.tmp2, rnd(1, Math.max(1.5, Math.min(len, 30))));
        this.sparks.emit(this.tmp.x, this.tmp.y, this.tmp.z, rnd(-1, 1), rnd(-0.5, 1.5), rnd(-1, 1), rnd(0.2, 0.5), 1, 0.75, 0.45, 1, 0.045, 0.008, 3);
      }
      this.addLightFlash(muzzle, 0xffd0a0, 0.12, 2);
      return;
    }
    if (ev.weapon === 'induction_array') {
      ends.forEach((e, i) => {
        if (i % 2 !== 0) return;
        const len = e.distanceTo(muzzle);
        this.beams.spawn('tracer', muzzle, e, { width: i === 2 ? 0.11 : 0.07, color: w.fx.tracerColor, life: Math.max(0.09, len / 110 + 0.03), speed: 110, pulse: 1.4 });
      });
      this.beams.spawn('line', muzzle, ends[ends.length >> 1]!, { width: 0.02, color: 0xffffff, life: 0.05, alpha: 0.4 });
      return;
    }
    const scatter = ev.weapon === 'arc_scattergun';
    for (const e of ends) {
      const len = e.distanceTo(muzzle);
      if (scatter) {
        const col = ev.slug ? 0xffffff : w.fx.tracerColor;
        // short bright jagged arcs
        const to = e.clone();
        if (len > 14) to.copy(muzzle).addScaledVector(this.tmp2.subVectors(e, muzzle).normalize(), 14);
        this.beams.spawn('arc', muzzle, to, { width: ev.slug ? 0.14 : 0.07, color: col, life: 0.07 + w.fx.tracerLife, jitter: 0.12 });
        if (ev.slug) this.beams.spawn('line', muzzle, e, { width: 0.05, color: 0x9fd8ff, life: 0.12, alpha: 0.9 });
      } else if (ev.weapon === 'coil_carbine') {
        this.beams.spawn('tracer', muzzle, e, { width: w.fx.tracerWidth * 1.6, color: w.fx.tracerColor, life: Math.max(0.1, len / 240 + 0.04), speed: 240, pulse: 3.2 });
        this.beams.spawn('line', muzzle, e, { width: w.fx.tracerWidth * 0.5, color: w.fx.tracerColor, life: 0.07, alpha: 0.35 });
      } else {
        this.beams.spawn('tracer', muzzle, e, { width: w.fx.tracerWidth * 1.8, color: w.fx.tracerColor, life: Math.max(0.1, len / 160 + 0.04), speed: 160, pulse: 1.6 });
      }
    }
  }

  private onImpact(weapon: WeaponId | null, p: Vec3, n: Vec3, surface: 'world' | 'enemy'): void {
    const scatter = weapon === 'arc_scattergun';
    if (surface === 'enemy') {
      for (let i = 0; i < 2; i++) this.sparks.emit(p.x, p.y, p.z, rnd(-2, 2) + n.x * 2, rnd(0, 2.5), rnd(-2, 2) + n.z * 2, rnd(0.12, 0.3), 1, 0.5, 0.15, 1, 0.05, 0.01, 7);
      return;
    }
    const col = scatter ? [0.6, 0.85, 1] : weapon === 'induction_array' ? [0.7, 0.55, 1] : [1, 0.65, 0.25];
    const count = scatter || weapon === 'induction_array' ? 3 : weapon === 'rivet_lance' ? 18 : 7;
    for (let i = 0; i < count; i++) {
      const s = rnd(1.5, 5);
      this.sparks.emit(p.x, p.y, p.z, n.x * s + rnd(-2, 2), n.y * s + rnd(0, 2.5), n.z * s + rnd(-2, 2), rnd(0.15, 0.45), col[0], col[1], col[2], 1, 0.05, 0.008, 9);
    }
    this.smoke.emit(p.x, p.y, p.z, n.x * 0.5, n.y * 0.5 + 0.3, n.z * 0.5, 0.6, 0.25, 0.2, 0.17, 0.4, 0.1, 0.4);
    const sparse = scatter || weapon === 'induction_array';
    if (!sparse || Math.random() < 0.35) this.addDecal(p, n, weapon === 'rivet_lance' ? 0.24 : sparse ? 0.18 : 0.12, decalFor(weapon));
    if (!scatter) this.addLightFlash(new THREE.Vector3(p.x + n.x * 0.1, p.y + n.y * 0.1, p.z + n.z * 0.1), 0xffa050, 0.05, 0.9);
  }

  /** `size` is for the plain round mark drawn without `fxDetail`, `shape` for the detailed one. */
  private addDecal(p: Vec3, n: Vec3, size: number, shape: DecalShape): void {
    if (this.detail) {
      this.marks!.add(p, n, shape, this.nowT);
      return;
    }
    const d = this.decals[this.decalNext];
    this.decalNext = (this.decalNext + 1) % this.decals.length;
    d.life = 25;
    d.mesh.visible = true;
    d.mesh.position.set(p.x + n.x * 0.012, p.y + n.y * 0.012, p.z + n.z * 0.012);
    this.tmp.set(n.x, n.y, n.z).normalize();
    d.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), this.tmp);
    d.mesh.rotateZ(Math.random() * 6.28);
    d.mesh.scale.setScalar(size * rnd(0.8, 1.4) * 2);
    d.mat.opacity = 0.9;
  }

  private addFlash(kind: Flash['kind'], pos: Vec3, color: number, life: number, s0: number, s1: number, alpha: number, light: number): Flash | null {
    const f = this.flashes.find((x) => x.life <= 0) ?? this.flashes[0];
    f.kind = kind;
    f.key = -1 - this.flashSerial++;
    f.mesh.geometry = kind === 'sphere' ? this.geoSphere : kind === 'cone' ? this.geoCone : kind === 'ring' ? this.geoRing : this.geoBeacon;
    f.mesh.visible = true;
    f.mesh.position.set(pos.x, pos.y, pos.z);
    f.mesh.quaternion.identity();
    f.mat.color.setHex(color);
    f.life = f.max = life;
    f.s0 = s0;
    f.s1 = s1;
    f.alpha = alpha;
    f.light = light;
    f.color = color;
    return f;
  }

  /** Transient point-light-only flash (no mesh). */
  private addLightFlash(p: THREE.Vector3, color: number, life: number, intensity: number): void {
    const f = this.addFlash('sphere', p, color, life, 0.01, 0.01, 0, intensity);
    if (f) f.mesh.visible = false;
  }

  // -------------------------------------------------------------- frame
  update(frame: RenderFrame, dt: number, cam: THREE.Camera, pixelScale: number, settings: Settings | null): void {
    this.nowT = frame.time;
    this.frameDt = dt;
    this.flashScale = settings ? 0.4 + 0.6 * settings.flashIntensity : 1;
    this.sparks.setScale(pixelScale);
    this.smoke.setScale(pixelScale);
    this.sparks.update(dt);
    this.smoke.update(dt);
    if (this.detail) {
      this.softGlow!.setScale(pixelScale);
      this.softGlow!.update(dt);
      this.marks!.update(this.nowT);
      for (const e of this.embers) {
        if (e.left <= 0) continue;
        e.left -= dt;
        addHeat(e.pos, e.radius, Math.min(1, e.left));
      }
      this.trackFooting(frame.enemies);
    }
    this.beams.update(dt, cam.position);
    this.lightCands.length = 0;
    // Sim time, so the breath stops with the sim (pause, draft, results).
    const simDt = Math.max(0, Math.min(0.1, frame.time - this.bossBlowTime));
    this.bossBlowTime = frame.time;
    this.updateBossBlows(frame.enemies, simDt);
    for (const f of this.flashes) {
      if (f.life <= 0) continue;
      f.life -= dt;
      if (f.life <= 0) {
        f.mesh.visible = false;
        continue;
      }
      const t = 1 - f.life / f.max;
      const e = 1 - Math.pow(1 - t, 3);
      if (f.mesh.visible) {
        if (f.kind === 'beacon') {
          const pulse = 0.5 + 0.5 * Math.sin(this.nowT * 10);
          f.mesh.scale.set(0.6 + t * 0.3, 40, 0.6 + t * 0.3);
          f.mat.opacity = f.alpha * (1 - t) * (0.5 + 0.5 * pulse) * Math.min(1, t * 6);
        } else {
          const s = f.s0 + (f.s1 - f.s0) * e;
          f.mesh.scale.setScalar(s);
          f.mat.opacity = f.alpha * (1 - t) * (1 - t) * this.flashScale;
        }
      }
      if (f.light > 0) this.lightCands.push({ p: f.mesh.position, c: f.color, i: f.light * (1 - t), d: cam.position.distanceToSquared(f.mesh.position), key: f.key, combat: true });
    }
    for (const d of this.decals) {
      if (d.life <= 0) continue;
      d.life -= dt;
      if (d.life <= 0) d.mesh.visible = false;
      else if (d.life < 4) d.mat.opacity = 0.9 * (d.life / 4);
    }
    this.updateFireballs(frame.projectiles, dt, cam);
    this.updateCanisters(frame.canisters ?? [], dt, cam);
    this.updateTethers(frame.tethers ?? [], cam);
    this.updateCable(frame.cable ?? null, cam);
    this.updateDiscs(frame.discs ?? [], dt, cam);
    this.updateOrdnance(frame, dt, cam);
    this.updatePools(frame.pools ?? [], dt, cam);
    this.updatePickups(frame.pickups, frame.time);
  }

  private trackFooting(enemies: RenderFrame['enemies']): void {
    for (const f of this.footing.values()) f.seen = false;
    for (const e of enemies) {
      const f = this.footing.get(e.id);
      if (!f) this.footing.set(e.id, { y: e.pos.y, level: 0, seen: true });
      else {
        f.level = Math.abs(e.pos.y - f.y) < 0.02 ? f.level + 1 : 0;
        f.y = e.pos.y;
        f.seen = true;
      }
    }
    for (const [id, f] of this.footing) if (!f.seen) this.footing.delete(id);
  }

  /** Lets the four strongest combat lights warm the smoke. After assignLights, with this frame's camera. */
  lightSmoke(view: THREE.Matrix4): void {
    if (!this.detail) return;
    const fire = smokeLight.uFire.value, color = smokeLight.uFireColor.value;
    let k = 0;
    for (const s of this.slots) {
      if (k >= 4) break;
      if (!s.combat || s.key === null || s.fade * s.i <= 0.05) continue;
      this.tmp.set(s.x, s.y, s.z).applyMatrix4(view);
      fire[k].set(this.tmp.x, this.tmp.y, this.tmp.z, s.fade * s.i * this.flashScale);
      color[k++].setHex(s.c);
    }
    for (; k < 4; k++) {
      fire[k].w = 0;
      color[k].setRGB(0, 0, 0);
    }
  }

  /** Call after every system had a chance to requestLight(): assigns the pooled lights (see assignPool). */
  assignLights(): void {
    assignPool(this.slots, this.lightCands, this.frameDt);
    for (let i = 0; i < this.lights.length; i++) {
      const s = this.slots[i]!;
      const l = this.lights[i]!;
      l.position.set(s.x, s.y, s.z);
      l.color.setHex(s.c);
      l.intensity = s.fade * s.i * 14 * this.flashScale;
      l.distance = 12;
    }
  }

  /** Size of the light pool (changing it recompiles every lit material once). */
  setLightCount(n: number): void {
    while (this.lights.length > n) this.group.remove(this.lights.pop()!);
    while (this.lights.length < n) {
      const l = new THREE.PointLight(0xff8a30, 0, 14, 1.6);
      this.lights.push(l);
      this.group.add(l);
    }
    while (this.slots.length > n) this.slots.pop();
    while (this.slots.length < n) this.slots.push(emptySlot());
  }

  /** Lets level code request a pooled light for this frame. `combat` = fire and eruptions, not lamps. */
  requestLight(p: THREE.Vector3, color: number, intensity: number, camPos: THREE.Vector3, bias = 0, combat = false): void {
    // bias (m²) lets steady fill lamps yield to other lights
    this.lightCands.push({ p, c: color, i: intensity, d: camPos.distanceToSquared(p) + bias, key: lightKey(p), combat });
  }

  // --------------------------------------------------------- fireballs
  private makeFireball(): FireballObj {
    const g = new THREE.Group();
    const core = new THREE.Mesh(this.geoSphere, new THREE.MeshBasicMaterial({ color: 0xffe0a0, fog: false }));
    core.scale.setScalar(0.22);
    const mid = new THREE.Mesh(this.geoSphere, new THREE.MeshBasicMaterial({ color: 0xff6a14, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    mid.scale.setScalar(0.38);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: 0xff7a20, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }));
    sp.scale.setScalar(1.8);
    g.add(core, mid, sp);
    this.group.add(g);
    return { group: g, seen: true, trail: 0 };
  }

  private updateFireballs(list: ProjectileRenderState[], dt: number, cam: THREE.Camera): void {
    for (const f of this.fireballs.values()) f.seen = false;
    for (const p of list) {
      let f = this.fireballs.get(p.id);
      if (!f) {
        f = this.makeFireball();
        this.fireballs.set(p.id, f);
      }
      f.seen = true;
      f.group.position.set(p.pos.x, p.pos.y, p.pos.z);
      const flick = 1 + Math.sin(this.nowT * 40 + p.id) * 0.12;
      f.group.scale.setScalar(flick);
      f.trail -= dt;
      if (f.trail <= 0) {
        f.trail = 0.025;
        this.sparks.emit(p.pos.x, p.pos.y, p.pos.z, rnd(-0.5, 0.5) - p.vel.x * 0.05, rnd(-0.2, 0.8), rnd(-0.5, 0.5) - p.vel.z * 0.05, rnd(0.25, 0.5), 1, rnd(0.3, 0.55), 0.08, 0.9, 0.22, 0.04, -0.5);
      }
      this.lightCands.push({ p: f.group.position, c: 0xff7020, i: 1.1, d: cam.position.distanceToSquared(f.group.position) - 400, key: -1e9 - p.id, combat: true });
    }
    for (const [id, f] of this.fireballs) {
      if (!f.seen) {
        this.group.remove(f.group);
        this.fireballs.delete(id);
        this.sparks.emit(f.group.position.x, f.group.position.y, f.group.position.z, 0, 0.5, 0, 0.3, 1, 0.5, 0.1, 0.8, 0.9, 1.6);
      }
    }
  }

  // ------------------------------------------------------- heat canisters
  private updateCanisters(list: NonNullable<RenderFrame['canisters']>, dt: number, cam: THREE.Camera): void {
    for (const c of this.canisters.values()) c.seen = false;
    for (const s of list) {
      let c = this.canisters.get(s.id);
      if (!c) {
        const group = new THREE.Group();
        const body = new THREE.Mesh(this.geoCan, new THREE.MeshStandardMaterial({ color: 0x2c2620, metalness: 0.8, roughness: 0.45 }));
        const band = new THREE.Mesh(this.geoBand, new THREE.MeshBasicMaterial({ color: 0xff7a18, fog: false }));
        const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: 0xff7a20, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }));
        group.add(body, band, glow);
        const ringMat = new THREE.MeshBasicMaterial({ color: 0xff5a10, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
        const ring = new THREE.Mesh(this.geoRing, ringMat);
        this.group.add(group, ring);
        c = { group, glow, ring, ringMat, blink: 0, seen: true };
        this.canisters.set(s.id, c);
      }
      c.seen = true;
      c.group.position.set(s.pos.x, s.pos.y, s.pos.z);
      // The fuse blinks faster as it runs out; a ground ring shows the reach of the blast.
      const f = s.fuse;
      if (f === null) {
        c.group.rotation.x += dt * 11;
        c.glow.scale.setScalar(0.7);
        c.glow.material.opacity = 0.7;
        c.ring.visible = false;
        this.smoke.emit(s.pos.x, s.pos.y, s.pos.z, 0, 0.2, 0, 0.35, 0.18, 0.12, 0.08, 0.35, 0.06, 0.25);
      } else {
        c.blink += dt * (10 + f * 34);
        const on = Math.sin(c.blink) > 0;
        c.glow.scale.setScalar(on ? 1.5 + f * 0.8 : 0.5);
        c.glow.material.opacity = on ? 1 : 0.4;
        c.ring.visible = true;
        c.ring.position.set(s.pos.x, s.pos.y - 0.04, s.pos.z);
        c.ring.scale.setScalar(s.radius);
        c.ringMat.opacity = (0.18 + 0.4 * f) * (on ? 1 : 0.55);
      }
      this.lightCands.push({ p: c.group.position, c: 0xff7020, i: f === null ? 0.5 : 1, d: cam.position.distanceToSquared(c.group.position) - 100, key: -2e9 - s.id, combat: true });
    }
    for (const [id, c] of this.canisters) {
      if (!c.seen) {
        this.group.remove(c.group, c.ring);
        this.canisters.delete(id);
      }
    }
  }

  /** Tow Harpoon: the taut line to whatever is being reeled in. */
  private updateCable(to: Vec3 | null, cam: THREE.Camera): void {
    this.cable.clear();
    if (!to) return;
    const from = this.muzzle('tow_harpoon').clone();
    this.cable.spawn('line', from, v3(to), { width: 0.014, color: 0x9a8260, life: 1, alpha: 0.7 });
    this.cable.update(0, cam.position);
  }

  private ordnance(key: string, color: number, core: number, size: number): THREE.Group {
    let o = this.orbs.get(key);
    if (o) return o;
    o = new THREE.Group();
    const body = new THREE.Mesh(this.geoSphere, new THREE.MeshBasicMaterial({ color: core, fog: false }));
    body.scale.setScalar(size);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }));
    glow.scale.setScalar(size * 7);
    o.add(body, glow);
    this.group.add(o);
    this.orbs.set(key, o);
    return o;
  }

  /** Undertow charges and wells, and flak shells, all drawn from frame state. */
  private updateOrdnance(frame: RenderFrame, dt: number, cam: THREE.Camera): void {
    const seen = new Set<string>();
    for (const s of frame.orbs ?? []) {
      seen.add(`o${s.id}`);
      const o = this.ordnance(`o${s.id}`, 0x8a5cff, 0x150a30, 0.14);
      o.position.set(s.pos.x, s.pos.y, s.pos.z);
      this.sparks.emit(s.pos.x, s.pos.y, s.pos.z, rnd(-0.5, 0.5), rnd(-0.5, 0.5), rnd(-0.5, 0.5), rnd(0.15, 0.3), 0.6, 0.45, 1, 0.9, 0.06, 0.008, 0);
      this.lightCands.push({ p: o.position, c: 0x8a5cff, i: 0.5, d: cam.position.distanceToSquared(o.position) - 60, key: -3e9 - s.id, combat: true });
    }
    for (const s of frame.wells ?? []) {
      seen.add(`w${s.id}`);
      let o = this.orbs.get(`w${s.id}`);
      if (!o) {
        o = this.ordnance(`w${s.id}`, 0x7a50ff, 0x08020f, 0.3);
        for (const [k, c] of [[0, 0x9a7cff], [1, 0x6a4ad0]] as const) {
          const ring = new THREE.Mesh(this.geoRing, new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false }));
          ring.userData.phase = k / 2;
          o.add(ring);
        }
      }
      o.position.set(s.pos.x, s.pos.y, s.pos.z);
      // Rings close in on the core, faster as the collapse nears.
      for (let k = 2; k < o.children.length; k++) {
        const ring = o.children[k] as THREE.Mesh;
        ring.userData.phase = (ring.userData.phase + dt * (0.8 + (1 - s.left01) * 1.6)) % 1;
        ring.scale.setScalar(s.radius * (1 - ring.userData.phase * 0.85));
      }
      o.children[0]!.scale.setScalar(0.22 + (1 - s.left01) * 0.22);
      for (let i = 0; i < 2; i++) {
        const a = Math.random() * Math.PI * 2;
        const r = rnd(s.radius * 0.4, s.radius * 0.9);
        const y = rnd(-0.6, 1.2);
        this.sparks.emit(s.pos.x + Math.cos(a) * r, s.pos.y + y, s.pos.z + Math.sin(a) * r, -Math.cos(a) * r * 2.6 - Math.sin(a) * 2, -y * 2.2, -Math.sin(a) * r * 2.6 + Math.cos(a) * 2, 0.32, 0.65, 0.5, 1, 0.9, 0.07, 0.01, 0);
      }
      this.lightCands.push({ p: o.position, c: 0x8a5cff, i: 0.8, d: cam.position.distanceToSquared(o.position) - 120, key: -4e9 - s.id, combat: true });
    }
    for (const s of frame.shells ?? []) {
      seen.add(`s${s.id}`);
      const o = this.ordnance(`s${s.id}`, 0xffa040, 0xffe8b0, 0.08);
      o.position.set(s.pos.x, s.pos.y, s.pos.z);
      this.smoke.emit(s.pos.x, s.pos.y, s.pos.z, 0, 0.1, 0, 0.3, 0.22, 0.2, 0.18, 0.35, 0.05, 0.22);
    }
    for (const [key, o] of this.orbs) {
      if (seen.has(key)) continue;
      this.group.remove(o);
      this.orbs.delete(key);
    }
  }

  private updateDiscs(list: NonNullable<RenderFrame['discs']>, dt: number, cam: THREE.Camera): void {
    const seen = new Set<number>();
    for (const s of list) {
      seen.add(s.id);
      let o = this.discs.get(s.id);
      if (!o) {
        o = new THREE.Group();
        const blade = new THREE.Mesh(this.geoDisc, new THREE.MeshStandardMaterial({ color: 0xb8b0a8, metalness: 0.9, roughness: 0.3, emissive: 0x8a4a10, emissiveIntensity: 0.9 }));
        const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: 0xffa040, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.55, fog: false }));
        glow.scale.setScalar(0.8);
        o.add(blade, glow);
        this.group.add(o);
        this.discs.set(s.id, o);
      }
      o.position.set(s.pos.x, s.pos.y, s.pos.z);
      o.children[0]!.rotation.y += dt * 38;
      this.sparks.emit(s.pos.x, s.pos.y, s.pos.z, rnd(-0.6, 0.6), rnd(-0.4, 0.6), rnd(-0.6, 0.6), rnd(0.1, 0.24), 1, 0.65, 0.25, 0.8, 0.05, 0.008, 3);
      this.lightCands.push({ p: o.position, c: 0xffa040, i: 0.45, d: cam.position.distanceToSquared(o.position) - 60, key: -5e9 - s.id, combat: true });
    }
    for (const [id, o] of this.discs) {
      if (seen.has(id)) continue;
      this.group.remove(o);
      this.discs.delete(id);
    }
  }

  private updatePools(list: NonNullable<RenderFrame['pools']>, dt: number, cam: THREE.Camera): void {
    for (const p of list) {
      let n = dt * 30;
      while (n > 0 && Math.random() < n) {
        n -= 1;
        const a = Math.random() * Math.PI * 2;
        const r = Math.sqrt(Math.random()) * p.radius;
        this.sparks.emit(p.pos.x + Math.cos(a) * r, p.pos.y - 0.2, p.pos.z + Math.sin(a) * r, rnd(-0.2, 0.2), rnd(0.8, 2.4), rnd(-0.2, 0.2), rnd(0.3, 0.7), 1, rnd(0.3, 0.55), 0.08, 0.9, 0.16, 0.02, -0.5);
      }
      this.addHeat(p.pos, p.radius * 0.5, 0.6);
      this.lightCands.push({ p: this.tmp.set(p.pos.x, p.pos.y + 0.4, p.pos.z).clone(), c: 0xff6010, i: 0.8, d: cam.position.distanceToSquared(this.tmp), key: -6e9 - p.id, combat: true });
    }
  }

  private updateTethers(points: Vec3[], cam: THREE.Camera): void {
    this.tethers.clear();
    if (points.length === 0) return;
    let from = this.muzzle('lumen_splicer').clone();
    for (let i = 0; i < points.length; i++) {
      const to = v3(points[i]!);
      this.tethers.spawn('arc', from, to, { width: i === 0 ? 0.075 : 0.05, color: 0x38ff5a, life: 1, jitter: 0.09 });
      this.tethers.spawn('line', from, to, { width: 0.018, color: 0xd8ffdc, life: 1, alpha: 0.85 });
      from = to;
    }
    this.tethers.update(0, cam.position);
  }

  // ----------------------------------------------------------- pickups
  /** Meshy pickup model, scaled to height, with a hue-agnostic pulsing emissive (all of one kind pulse together). */
  private meshyPickup(id: string, height: number, tint: number): THREE.Object3D {
    const t = this.assets.makeStatic(id, height, { lod: false, cloneMaterials: true });
    t.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (m && m.isMeshStandardMaterial) {
        m.emissive = new THREE.Color(tint);
        if (m.map) m.emissiveMap = m.map;
        m.emissiveIntensity = 0.3;
        this.pulseMats.push(m);
      }
    });
    return t;
  }

  private pickupTemplate(kind: string): THREE.Object3D {
    let t = this.pickupTemplates.get(kind);
    if (t) return t;
    if (kind === 'ammo_coil') t = this.meshyPickup('meshy.pickups.coil_cell', 0.35, 0xffa030);
    else if (kind === 'ammo_arc') t = this.meshyPickup('meshy.pickups.arc_charge', 0.4, 0x70c0ff);
    else if (kind === 'ammo_rivet') t = this.meshyPickup('meshy.pickups.coil_cell', 0.42, 0xe8f0ff);
    else if (kind === 'ammo_cell') t = this.meshyPickup('meshy.pickups.arc_charge', 0.36, 0xb060ff);
    else if (kind === 'ammo_canister') t = this.meshyPickup('meshy.pickups.coil_cell', 0.4, 0xff4010);
    else if (kind === 'ammo_disc') t = this.meshyPickup('meshy.pickups.coil_cell', 0.4, 0xffd040);
    else if (kind === 'ammo_gaff') t = this.meshyPickup('meshy.pickups.coil_cell', 0.42, 0xc8a878);
    else if (kind === 'ammo_well') t = this.meshyPickup('meshy.pickups.arc_charge', 0.38, 0x8a6cff);
    else if (kind === 'ammo_flak') t = this.meshyPickup('meshy.pickups.coil_cell', 0.42, 0xd8d060);
    else if (kind === 'ammo_lumen') t = this.meshyPickup('meshy.pickups.arc_charge', 0.36, 0x40ff50);
    else if (kind === 'health') t = this.meshyPickup('meshy.pickups.health_kit', 0.3, 0x40ffd0);
    else if (kind === 'salvage') t = this.meshyPickup('meshy.pickups.salvage', 0.35, 0xffb040);
    else if (kind === 'armor') {
      const m = new THREE.MeshStandardMaterial({ color: 0x6a8aa8, emissive: 0x2a60a0, emissiveIntensity: 0.8, metalness: 0.6, roughness: 0.4 });
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.12, 0.07, 6), m);
      mesh.rotation.x = Math.PI / 2;
      mesh.position.y = 0.17;
      const g = new THREE.Group();
      g.add(mesh);
      t = g;
    } else if (kind.startsWith('weapon_')) {
      const id = `meshy.weapons.${kind.slice('weapon_'.length)}`;
      const gun = this.assets.rawClone(id);
      const g = new THREE.Group();
      if (gun) {
        gun.scale.setScalar(0.9 / 1.9);
        gun.rotation.z = 0.3;
        g.add(gun);
        gun.position.y = 0.2;
      } else {
        // Not loaded yet (it comes with its branch): do not cache the stand-in, or ask for it early.
        g.add(new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.2, 0.15), new THREE.MeshStandardMaterial({ color: 0x888888 })));
        g.userData.placeholder = true;
        return g;
      }
      t = g;
    } else {
      t = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2), new THREE.MeshStandardMaterial({ color: 0xff00ff, emissive: 0xff00ff }));
    }
    this.pickupTemplates.set(kind, t);
    return t;
  }

  private pickupColor(kind: string): number {
    if (kind === 'ammo_coil') return 0xffa030;
    if (kind === 'ammo_arc') return 0x70c0ff;
    if (kind === 'ammo_rivet') return 0xd8e4ff;
    if (kind === 'ammo_cell') return 0xb070ff;
    if (kind === 'ammo_canister') return 0xff5018;
    if (kind === 'ammo_lumen') return 0x50ff60;
    if (kind === 'ammo_disc') return 0xffd040;
    if (kind === 'ammo_gaff') return 0xc8a878;
    if (kind === 'ammo_well') return 0x8a6cff;
    if (kind === 'ammo_flak') return 0xd8d060;
    if (kind === 'health') return 0xff5050;
    if (kind === 'salvage') return 0xffc040;
    if (kind === 'armor') return 0x60a0ff;
    return 0xa0ffd0;
  }

  private updatePickups(list: PickupRenderState[], time: number): void {
    for (const p of this.pickups.values()) p.seen = false;
    const pulse = 0.3 + 0.22 * Math.sin(time * 4);
    for (const m of this.pulseMats) m.emissiveIntensity = pulse;
    for (const pk of list) {
      let o = this.pickups.get(pk.id);
      // A loadout change can turn a top-up into another ammo type: rebuild it.
      // A rack weapon whose model arrives with its branch is rebuilt once it is there.
      if (o && (o.kind !== pk.kind || (o.placeholder && this.assets.has(`meshy.weapons.${pk.kind.slice('weapon_'.length)}`)))) {
        this.group.remove(o.group);
        o = undefined;
      }
      if (!o) {
        const group = new THREE.Group();
        const model = this.pickupTemplate(pk.kind).clone(true);
        group.add(model);
        const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: this.pickupColor(pk.kind), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.55, fog: false }));
        glow.scale.setScalar(0.9);
        glow.position.y = 0.2;
        group.add(glow);
        this.group.add(group);
        o = { group, glow, spin: Math.random() * 6, baseY: pk.pos.y, seen: true, kind: pk.kind, placeholder: model.userData.placeholder === true };
        this.pickups.set(pk.id, o);
      }
      o.seen = true;
      o.group.position.set(pk.pos.x, pk.pos.y + 0.32 + Math.sin(time * 2.4 + pk.id) * 0.06, pk.pos.z);
      o.group.rotation.y = time * 1.4 + o.spin;
      o.glow.material.opacity = 0.4 + 0.2 * Math.sin(time * 4 + pk.id);
    }
    for (const [id, o] of this.pickups) {
      if (!o.seen) {
        this.group.remove(o.group);
        this.pickups.delete(id);
      }
    }
  }

  dispose(): void {
    this.reset();
  }
}

/** A toothed saw blade, lying flat. */
function makeSawBlade(): THREE.BufferGeometry {
  const teeth = 14;
  const shape = new THREE.Shape();
  for (let i = 0; i <= teeth * 2; i++) {
    const a = (i / (teeth * 2)) * Math.PI * 2;
    const r = i % 2 === 0 ? 0.24 : 0.18;
    if (i === 0) shape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else shape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  const hole = new THREE.Path();
  hole.absarc(0, 0, 0.045, 0, Math.PI * 2, true);
  shape.holes.push(hole);
  return new THREE.ExtrudeGeometry(shape, { depth: 0.02, bevelEnabled: false }).rotateX(Math.PI / 2);
}
