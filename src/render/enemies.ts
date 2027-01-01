import * as THREE from 'three';
import type { EnemyKind, GameEvent, Vec3 } from '../sim/types';
import { REFINERY } from '../content/level';
import type { EnemyRenderState } from './types';
import { ASSETS } from '../content/assets';
import type { AssetLibrary } from './assets';
import { columnGeometry, makeFlameMaterial } from './shaders';
import { EnemyFx } from './enemyFx';
import { dissolveProgress, makeDissolve, patchDissolve, type Dissolve } from './dissolve';
import { BORROWS, CLIP_VARIANTS, pickVariant, retargetClip, variantIndex, type Variants } from './enemyClips';
import { HOUND_GAITS, houndGait, type HoundGait } from './houndGait';
import { HOUND_POSTURES, SKIN_POSTURE, postureClip, stridePhase, type PostureStyle } from './posture';
import { ASH_BOMBARD, ASH_LANCER, COLOSSUS, CRUCIBLE_SOW, MATRIARCH, SLAG_FOREMAN, WARDEN } from '../content/enemies';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeGlowTexture, makeRingTexture } from './textures';
import { ECHO_AT } from '../sim/enemies/warden';

/**
 * Sky light catching the silhouette, HDR frame only (the direct path is brighter overall). Keeps enemies readable
 * against dark, dirty ground: strongest on edges and on surfaces that face up.
 */
const RIM_GLSL = /* glsl */ `
#ifndef TONE_MAPPING
  {
    vec3 rv = normalize(vViewPosition);
    float edge = pow(1.0 - clamp(dot(normal, rv), 0.0, 1.0), 2.2);
    float up = 0.45 + 0.55 * clamp((vec4(normal, 0.0) * viewMatrix).y * 0.5 + 0.5, 0.0, 1.0);
    totalEmissiveRadiance += (vec3(0.115, 0.092, 0.07) + diffuseColor.rgb * 0.8) * edge * up + diffuseColor.rgb * 0.16;
  }
#endif`;

type Logical = 'idle' | 'walk' | 'run' | 'attack' | 'hit' | 'death' | 'tell';

/** Clips the AssetEntry clip map can't express (contract has no 'tell' key). */
const TELL_CLIPS: Record<string, string> = { 'meshy.enemies.fire_bloater': 'Zombie_Scream', 'meshy.enemies.ash_lancer': 'Cowboy_Quick_Draw_Shooting' };
/**
 * Per-attack clips beyond the registry's clip map. `hit` is the fraction of the clip at which the blow
 * lands, so the clip is stretched to put it on the end of the sim's windup.
 */
const ATTACK_CLIPS: Record<string, Record<string, { clip: string; hit: number }>> = {
  'enemy.loader': {
    sweep: { clip: 'Heavy_Hammer_Swing', hit: 0.5 },
    slam: { clip: 'Charged_Ground_Slam', hit: 0.6 },
    call: { clip: 'Chest_Pound_Taunt', hit: 0.7 },
  },
  'meshy.enemies.ash_sapper': { plant: { clip: 'Male_Bend_Over_Pick_Up', hit: 0.4 } },
  'meshy.enemies.vine_stalker': { dormant: { clip: 'CrouchLookAroundBow', hit: 0 } },
  'meshy.enemies.vault_matriarch': {
    sweep: { clip: 'Heavy_Hammer_Swing', hit: 0.5 },
    eruption: { clip: 'Charged_Ground_Slam', hit: 0.6 },
    call: { clip: 'Chest_Pound_Taunt', hit: 0.7 },
  },
  'meshy.enemies.pyre_colossus': {
    wave: { clip: 'Charged_Spell_Cast', hit: 0.55 },
    shock: { clip: 'Charged_Ground_Slam', hit: 0.6 },
    call: { clip: 'Chest_Pound_Taunt', hit: 0.7 },
  },
  'meshy.enemies.crucible_sow': {
    pour: { clip: 'Charged_Spell_Cast', hit: 0.6 },
    slam: { clip: 'Charged_Ground_Slam', hit: 0.6 },
    call: { clip: 'Chest_Pound_Taunt', hit: 0.7 },
  },
  'meshy.enemies.ash_bombard': {
    barrage: { clip: 'Charged_Spell_Cast', hit: 0.45 },
    vent: { clip: 'Charged_Ground_Slam', hit: 0.6 },
    call: { clip: 'Chest_Pound_Taunt', hit: 0.7 },
  },
};
/** The four-metre bosses: slow gait, rise-from-the-floor spawn, core tells. */
const isBigBoss = (k: EnemyKind) => k === 'matriarch' || k === 'colossus' || k === 'crucible_sow' || k === 'ash_bombard' || k === 'warden';
/** Fraction of the attack clip crept through during windup (the attack then continues from there). */
const WINDUP_FRAC = 0.3;

interface KindCfg {
  asset: string;
  height: number;
  /** Added to sim yaw so the model's visual front faces the sim's forward (-Z at yaw 0). */
  yawOffset: number;
  /** Tell colour. */
  tell: number;
  /** Head height (m) for marks/eyes. */
  head: number;
  radius: number;
}
const PI = Math.PI;
export const ENEMY_CFG: Record<EnemyKind, KindCfg> = {
  walker: { asset: 'enemy.walker', height: 1.75, yawOffset: PI, tell: 0xff7a20, head: 1.9, radius: 0.5 },
  hound: { asset: 'meshy.enemies.slag_hound', height: 1.5, yawOffset: PI, tell: 0xff2010, head: 1.0, radius: 0.7 },
  // flame drone model: nozzle points -X
  drone: { asset: 'meshy.enemies.flame_drone', height: 1.0, yawOffset: -PI / 2, tell: 0xff8a20, head: 0.8, radius: 0.5 },
  loader: { asset: 'enemy.loader', height: 3.2, yawOffset: PI, tell: 0xffc040, head: 3.5, radius: 1.4 },
  bloater: { asset: 'meshy.enemies.fire_bloater', height: 1.85, yawOffset: PI, tell: 0xff8a20, head: 2.0, radius: 0.7 },
  slagborn: { asset: 'meshy.enemies.slagborn', height: 2.4, yawOffset: PI, tell: 0xff9030, head: 2.6, radius: 0.8 },
  // Lumen Crawler: quadruped, rig ~1.0 m tall x 1.9 m long, forward +Z (like the hound). Green Lumen tell.
  crawler: { asset: 'meshy.enemies.lumen_crawler', height: 0.8, yawOffset: PI, tell: 0x7dff6a, head: 0.8, radius: 0.7 },
  // Hydroponic Vaults natives and new bosses
  vine_stalker: { asset: 'meshy.enemies.vine_stalker', height: 1.95, yawOffset: PI, tell: 0xd8ff40, head: 2.0, radius: 0.5 },
  spore_carrier: { asset: 'meshy.enemies.spore_carrier', height: 1.9, yawOffset: PI, tell: 0xc8e040, head: 2.1, radius: 0.7 },
  root_hound: { asset: 'meshy.enemies.root_hound', height: 1.15, yawOffset: PI, tell: 0x60ff90, head: 1.2, radius: 0.7 },
  matriarch: { asset: 'meshy.enemies.vault_matriarch', height: 4.2, yawOffset: PI, tell: 0xa0ff50, head: 4.4, radius: 1.8 },
  colossus: { asset: 'meshy.enemies.pyre_colossus', height: 4.2, yawOffset: PI, tell: 0xff6a18, head: 4.4, radius: 1.6 },
  // Slag Fields and Cinder Flats natives and mini-bosses
  slag_brute: { asset: 'meshy.enemies.slag_brute', height: 2.3, yawOffset: PI, tell: 0xffa020, head: 2.5, radius: 0.9 },
  ash_lancer: { asset: 'meshy.enemies.ash_lancer', height: 2.4, yawOffset: PI, tell: 0x40ffe0, head: 2.6, radius: 0.5 },
  crucible_sow: { asset: 'meshy.enemies.crucible_sow', height: 4.0, yawOffset: PI, tell: 0xff7a10, head: 4.2, radius: 1.8 },
  ash_bombard: { asset: 'meshy.enemies.ash_bombard', height: 4.2, yawOffset: PI, tell: 0xffd040, head: 4.4, radius: 1.7 },
  // Relay boss pool and approach native
  warden: { asset: 'meshy.enemies.signal_warden', height: 4.8, yawOffset: PI, tell: 0x70ff80, head: 5.3, radius: 2 },
  sapper: { asset: 'meshy.enemies.ash_sapper', height: 1.85, yawOffset: PI, tell: 0xff5030, head: 2.0, radius: 0.55 },
  // Branch elites
  slag_foreman: { asset: 'meshy.enemies.slag_foreman', height: 2.5, yawOffset: PI, tell: 0xff8a20, head: 2.7, radius: 0.7 },
  ash_broodback: { asset: 'meshy.enemies.ash_broodback', height: 2.3, yawOffset: PI, tell: 0x8aff60, head: 2.5, radius: 0.9 },
  graft_tender: { asset: 'meshy.enemies.graft_tender', height: 2.2, yawOffset: PI, tell: 0xc0ff60, head: 2.4, radius: 0.7 },
};
/** Walker skins, picked deterministically by enemy id (priest is the ~10% elite look). */
const WALKER_SKINS: { asset: string; height: number }[] = [
  { asset: 'enemy.walker', height: 1.75 },
  { asset: 'meshy.enemies.smelter_zealot', height: 1.75 },
  { asset: 'meshy.enemies.scorched_miner', height: 1.75 },
];
const PRIEST = { asset: 'meshy.enemies.smelter_priest', height: 2.0 };

/** Sector looks mixed into the walkers that first appear inside that arena: `share` percent of them. */
export const SECTOR_SKINS: { arena: string; asset: string; share: number }[] = [
  { arena: 'cinder', asset: 'meshy.enemies.cinder_walker', share: 65 },
  { arena: 'slag', asset: 'meshy.enemies.slag_walker', share: 45 },
];
const sectorSkin = (pos: Vec3, roll: number) => {
  for (const s of SECTOR_SKINS) {
    const b = REFINERY.arenas.find((a) => a.id === s.arena)?.bounds;
    if (b && roll < s.share && pos.x >= b.min.x && pos.x <= b.max.x && pos.z >= b.min.z && pos.z <= b.max.z) return { asset: s.asset, height: 1.75 };
  }
  return null;
};

/** Resolve the concrete config (asset skin) for an enemy; `pos` (where it first appears) picks sector skins. */
export function enemyCfg(kind: EnemyKind, id: number, pos?: Vec3): KindCfg {
  const base = ENEMY_CFG[kind];
  if (kind !== 'walker') return base;
  const h = Math.imul(id + 1, 2654435761) >>> 0;
  const skin = (pos && sectorSkin(pos, (h >>> 8) % 100)) || (h % 100 < 10 ? PRIEST : WALKER_SKINS[Math.floor(h / 100) % WALKER_SKINS.length]!);
  return { ...base, ...skin, head: skin.height + 0.15 };
}

const dormant = (st: EnemyRenderState) => st.kind === 'vine_stalker' && st.state === 'flank';
/** Hound gait switch (m/s), with room between the two so a hound does not flip back and forth. */
const WALK_BELOW = 2.8;
const RUN_ABOVE = 3.8;
const WALK_AFTER = 0.4;
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

/** One pooled enemy instance. */
class EnemyInst {
  readonly group = new THREE.Group();
  readonly model = new THREE.Group();
  mixer: THREE.AnimationMixer | null = null;
  actions = new Map<Logical, THREE.AnimationAction>();
  /** Ground speed (m/s) the hound breeds' own walk and run match at time scale 1. */
  pace: { walk: number; run: number } | null = null;
  slowFor = 0;
  current: Logical | null = null;
  mats: THREE.Material[] = [];
  flash = { value: new THREE.Vector3() };
  dissolve: Dissolve;
  lastPos = new THREE.Vector3();
  speed = 0;
  accDt = 0;
  frameN = 0;
  id = -1;
  placeholder = false;
  // lazily created tell/mark objects
  mark: THREE.Sprite | null = null;
  tellSprite: THREE.Sprite | null = null;
  streak: THREE.Sprite | null = null;
  cone: THREE.Mesh | null = null;
  coneMat: THREE.ShaderMaterial | null = null;
  arc: THREE.Mesh | null = null;
  arcMat: THREE.MeshBasicMaterial | null = null;
  slamRing: THREE.Mesh | null = null;
  /** Cargo Loader: the forearm bone the joint glow rides on. */
  claw: THREE.Object3D | null = null;
  clawJoint: THREE.Sprite | null = null;
  shadowOn = true;
  dist = 0;
  meshes: THREE.Mesh[] = [];
  lastState = '';
  deathStarted = false;
  curAction: THREE.AnimationAction | null = null;
  breakFlash = 0;
  fromWindup = false;
  extra = new Map<string, THREE.AnimationAction>();
  /** Alternate clips built for this rig, and the ones this enemy id uses (null = the base clip). */
  variants: { attack: (THREE.AnimationAction | null)[]; hit: (THREE.AnimationAction | null)[]; death: (THREE.AnimationAction | null)[]; walk: (THREE.AnimationAction | null)[]; run: (THREE.AnimationAction | null)[] } = { attack: [], hit: [], death: [], walk: [], run: [] };
  gait: { walk: { action: THREE.AnimationAction; rate: number } | null; run: { action: THREE.AnimationAction; rate: number } | null } = { walk: null, run: null };
  picked: { attack: { action: THREE.AnimationAction; at: number } | null; hit: THREE.AnimationAction | null; death: { action: THREE.AnimationAction; speed: number } | null } = { attack: null, hit: null, death: null };
  /** Additive carriage (posture.ts): built per style, the one in use, and how strongly it shows. */
  carriage: { style: PostureStyle; carry: THREE.AnimationAction; step: THREE.AnimationAction | null }[] = [];
  posture: EnemyInst['carriage'][number] | null = null;
  poseWeight = 0;
  /** Where in its cycle this one's gait starts, and how much smaller and quicker (or the reverse) it is. */
  phase = 0;
  stride = 1;
  /** Boss core glow and ground telegraphs (lane / cone). */
  core: THREE.Sprite | null = null;
  coreBack: THREE.Sprite | null = null;
  coreRing: THREE.Sprite | null = null;
  lane: THREE.Mesh | null = null;
  laneMat: THREE.MeshBasicMaterial | null = null;
  /** Slag Brute: the door-slab shield and back vent. Ash Lancer: the aim line. */
  shield: THREE.Group | null = null;
  shieldMat: THREE.MeshStandardMaterial | null = null;
  vent: THREE.Sprite | null = null;
  beam: THREE.Mesh | null = null;
  beamMat: THREE.MeshBasicMaterial | null = null;
  shieldDrop = 0;
  /** Signal Warden: the sweeping beam and the arc that shows which way it will travel. */
  scythe: THREE.Mesh | null = null;
  sweepArc: THREE.Mesh | null = null;
  open = 0;
  constructor(public kind: EnemyKind, public cfg: KindCfg) {
    this.dissolve = makeDissolve(kind, cfg.height);
  }
}

const arcGeoCache = new Map<number, THREE.BufferGeometry>();

/** Pool + animation + telegraphs for every enemy on screen. */
export class EnemiesView {
  readonly group = new THREE.Group();
  private live = new Map<number, EnemyInst>();
  private free = new Map<string, EnemyInst[]>();
  private glow = makeGlowTexture();
  private ring = makeRingTexture();
  private frustum = new THREE.Frustum();
  private pv = new THREE.Matrix4();
  private sphere = new THREE.Sphere();
  private tmp = new THREE.Vector3();
  private frameCount = 0;
  private coneGeo = columnGeometry(0.12, 0.95, 18, 6).rotateX(-Math.PI / 2);
  private fx = new EnemyFx();
  /** The frame goes to an HDR target (Medium and up), where corpses dissolve. Read off the draw itself. */
  private hdr = false;
  private readonly noteTarget = (r: THREE.WebGLRenderer): void => {
    this.hdr = r.getRenderTarget() !== null;
  };

  setFlashIntensity(k: number): void {
    this.fx.flashScale = 0.4 + 0.6 * k;
  }


  constructor(private assets: AssetLibrary) {
    this.group.add(this.fx.group);
  }

  reset(): void {
    for (const e of this.live.values()) this.release(e);
    this.live.clear();
    this.fx.reset();
  }

  private release(e: EnemyInst): void {
    e.group.visible = false;
    e.id = -1;
    if (e.placeholder) {
      // The model may still be streaming in (per-branch loading): rebuild next time instead of pooling the box.
      this.group.remove(e.group);
      return;
    }
    let l = this.free.get(e.cfg.asset);
    if (!l) this.free.set(e.cfg.asset, (l = []));
    l.push(e);
  }

  // ---------------------------------------------------------------- build
  private makeInst(kind: EnemyKind, cfg: KindCfg): EnemyInst {
    const e = new EnemyInst(kind, cfg);
    const entry = ASSETS[cfg.asset];
    let root: THREE.Object3D;
    if (entry?.kind === 'skinned') {
      const s = this.assets.makeSkinned(cfg.asset, cfg.height);
      root = s.root;
      e.placeholder = s.placeholder;
      if (!s.placeholder && s.clips.length) {
        e.mixer = new THREE.AnimationMixer(root);
        const byName = new Map(s.clips.map((c) => [c.name.toLowerCase(), c]));
        const clipMap: Record<string, string | undefined> = { ...(entry.clips ?? {}) };
        if (TELL_CLIPS[cfg.asset]) clipMap.tell = TELL_CLIPS[cfg.asset];
        for (const [logical, name] of Object.entries(clipMap)) {
          const clip = byName.get((name ?? '').toLowerCase());
          if (clip) {
            const a = e.mixer.clipAction(clip);
            if (logical === 'attack' || logical === 'hit' || logical === 'death' || logical === 'tell') {
              a.setLoop(THREE.LoopOnce, 1);
              a.clampWhenFinished = true;
            }
            e.actions.set(logical as Logical, a);
          }
        }
        for (const [key, def] of Object.entries(ATTACK_CLIPS[cfg.asset] ?? {})) {
          const clip = byName.get(def.clip.toLowerCase());
          if (!clip) continue;
          const a = e.mixer.clipAction(clip);
          if (key !== 'dormant') {
            a.setLoop(THREE.LoopOnce, 1);
            a.clampWhenFinished = true;
          }
          e.extra.set(key, a);
        }
        this.buildGaits(e, cfg.asset, root);
        this.buildVariants(e, cfg.asset, root, byName);
        this.buildCarriage(e, cfg.asset, root);
      }
    } else {
      root = this.assets.makeStatic(cfg.asset, cfg.height, { lod: true, cloneMaterials: true });
      e.placeholder = !this.assets.has(cfg.asset);
    }
    const orient = new THREE.Group();
    orient.rotation.y = cfg.yawOffset;
    orient.add(root);
    e.model.add(orient);
    e.group.add(e.model);
    // materials: per-instance clones with a flash uniform hook
    const seen = new Set<THREE.Material>();
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      e.meshes.push(m);
      m.castShadow = true;
      m.receiveShadow = false;
      m.onBeforeRender = this.noteTarget;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      for (const mat of mats) {
        if (seen.has(mat)) continue;
        seen.add(mat);
        if ((mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
          const u = e.flash;
          mat.onBeforeCompile = (sh) => {
            sh.uniforms.uFlash = u;
            patchDissolve(sh, e.dissolve, m.geometry, `  totalEmissiveRadiance += uFlash;\n${RIM_GLSL}`);
            sh.fragmentShader = 'uniform vec3 uFlash;\n' + sh.fragmentShader;
          };
          mat.customProgramCacheKey = () => 'enemyflash';
          e.mats.push(mat);
        }
      }
    });
    if (kind === 'loader') this.buildJointGlow(e);
    if (kind === 'slag_brute') this.buildShield(e);
    e.group.visible = false;
    this.group.add(e.group);
    return e;
  }

  private borrowed = new Map<string, Map<string, THREE.AnimationClip>>();

  /** Clips this asset borrows from another rig (retargeted once per asset). */
  private borrow(asset: string, root: THREE.Object3D): Map<string, THREE.AnimationClip> {
    let out = this.borrowed.get(asset);
    if (out) return out;
    out = new Map();
    const deal = BORROWS[asset];
    if (deal) {
      const src = this.assets.makeSkinned(deal.from);
      if (src.placeholder) return out;
      const names = new Set(deal.kinds.flatMap((k) => (CLIP_VARIANTS[asset]![k] ?? []).map((v) => (typeof v === 'string' ? v : v.clip))));
      for (const clip of src.clips) if (names.has(clip.name)) out.set(clip.name.toLowerCase(), retargetClip(clip, src.root, root));
    }
    this.borrowed.set(asset, out);
    return out;
  }

  /** One-shot actions for the asset's alternate clips. Call before the mixer moves the rig off its rest pose. */
  private buildVariants(e: EnemyInst, asset: string, root: THREE.Object3D, own: Map<string, THREE.AnimationClip>): void {
    const table: Variants | undefined = CLIP_VARIANTS[asset];
    if (!table) return;
    const extra = this.borrow(asset, root);
    const make = (name: string) => {
      const clip = own.get(name.toLowerCase()) ?? extra.get(name.toLowerCase());
      if (!clip) return null;
      const a = e.mixer!.clipAction(clip);
      a.setLoop(THREE.LoopOnce, 1);
      a.clampWhenFinished = true;
      return a;
    };
    e.variants.attack = (table.attack ?? []).map((v) => make(v.clip));
    e.variants.hit = (table.hit ?? []).map(make);
    e.variants.death = (table.death ?? []).map((v) => make(v.clip));
    const loop = (name: string) => {
      const clip = own.get(name.toLowerCase()) ?? extra.get(name.toLowerCase());
      return clip ? e.mixer!.clipAction(clip) : null;
    };
    e.variants.walk = (table.walk ?? []).map((v) => loop(v.clip));
    e.variants.run = (table.run ?? []).map((v) => loop(v.clip));
  }

  private gaitClips = new Map<string, { walk: HoundGait; run: HoundGait }>();

  /** The hound breeds' own walk and run, over the shipped pair. Needs the rig in its rest pose. */
  private buildGaits(e: EnemyInst, asset: string, root: THREE.Object3D): void {
    const styles = HOUND_GAITS[asset];
    const walk = e.actions.get('walk'), run = e.actions.get('run');
    if (!styles || !walk || !run) return;
    let made = this.gaitClips.get(asset);
    if (!made) {
      made = {
        walk: houndGait('hound_walk', root, walk.getClip(), styles.walk),
        run: houndGait('hound_run', root, run.getClip(), styles.run),
      };
      this.gaitClips.set(asset, made);
    }
    e.pace = { walk: made.walk.speed, run: made.run.speed };
    e.actions.set('walk', e.mixer!.clipAction(made.walk.clip));
    e.actions.set('run', e.mixer!.clipAction(made.run.clip));
  }

  private postureClips = new Map<string, { style: PostureStyle; carry: THREE.AnimationClip; step: THREE.AnimationClip | null }[]>();

  /** Additive carriage clips for the skins and hounds that have them. Needs the rig in its rest pose. */
  private buildCarriage(e: EnemyInst, asset: string, root: THREE.Object3D): void {
    let clips = this.postureClips.get(asset);
    if (!clips) {
      const skin = SKIN_POSTURE[asset];
      const styles = skin ? [skin] : e.kind === 'hound' || e.kind === 'root_hound' ? HOUND_POSTURES : [];
      clips = styles.map((style, i) => ({
        style,
        carry: postureClip(`carry${i}`, root, style.carry.seconds, style.carry.bones),
        step: style.step ? postureClip(`step${i}`, root, 1, style.step) : null,
      }));
      this.postureClips.set(asset, clips);
    }
    e.carriage = clips.map((c) => ({ style: c.style, carry: e.mixer!.clipAction(c.carry), step: c.step ? e.mixer!.clipAction(c.step) : null }));
  }

  /** Picks this id's carriage and, for skins and hounds with one, its place in the stride. */
  private startCarriage(e: EnemyInst): void {
    const hash = Math.imul(e.id + 1, 0x2c1b3c6d) >>> 0;
    const hound = e.kind === 'hound' || e.kind === 'root_hound';
    e.posture = e.carriage[pickVariant(e.id, Math.max(0, e.carriage.length - 1), 'walk')] ?? null;
    e.phase = e.posture ? (hash >>> 24) / 256 : 0;
    // A few percent smaller with a quicker step, or the reverse, so the paws still keep pace with the ground.
    e.stride = hound ? 1 + (((hash >>> 8) & 255) / 255 - 0.5) * 0.1 : 1;
    e.model.children[0]!.scale.setScalar(e.stride);
    e.poseWeight = 1;
    const p = e.posture;
    if (!p) return;
    p.carry.reset().play();
    p.carry.time = e.phase * p.carry.getClip().duration;
    if (p.step) {
      p.step.reset().play();
      p.step.timeScale = 0;
    }
  }

  /** Shows the carriage while the enemy moves or waits; attacks, flinches and falls play as authored. */
  private updateCarriage(e: EnemyInst, st: EnemyRenderState, dt: number): void {
    const p = e.posture;
    if (!p) return;
    const free = st.state === 'advance' || st.state === 'flank' || st.state === 'recover' || st.state === 'spawning';
    e.poseWeight += ((free ? 1 : 0) - e.poseWeight) * Math.min(1, dt * 8);
    p.carry.setEffectiveWeight(e.poseWeight);
    if (!p.step) return;
    const gait = e.current === 'walk' || e.current === 'run' ? e.curAction : null;
    p.step.setEffectiveWeight(gait ? e.poseWeight : 0);
    if (gait) p.step.time = stridePhase(gait.getClip().name, gait.time / gait.getClip().duration);
  }

  private pickVariants(e: EnemyInst): void {
    const table: Variants = CLIP_VARIANTS[e.cfg.asset] ?? {};
    const a = variantIndex(e.id, e.variants.attack.length, 'attack', table.signature);
    const h = pickVariant(e.id, e.variants.hit.length, 'hit') - 1;
    const d = pickVariant(e.id, e.variants.death.length, 'death') - 1;
    const attack = e.variants.attack[a];
    const death = e.variants.death[d];
    e.picked = {
      attack: attack ? { action: attack, at: table.attack![a]!.at } : null,
      hit: e.variants.hit[h] ?? null,
      death: death ? { action: death, speed: table.death![d]!.speed } : null,
    };
    const gait = (kind: 'walk' | 'run') => {
      const i = variantIndex(e.id, e.variants[kind].length, kind, table.signature);
      const action = e.variants[kind][i];
      return action ? { action, rate: table[kind]![i]!.rate } : null;
    };
    e.gait = { walk: gait('walk'), run: gait('run') };
  }

  /** The Cargo Loader's weak point: a glow that follows the wrist of its claw arm while it is exposed. */
  private buildJointGlow(e: EnemyInst): void {
    const joint = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color: 0x7fe8ff, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, depthTest: false, opacity: 0, fog: false }));
    joint.renderOrder = 8;
    joint.visible = false;
    e.clawJoint = joint;
    e.claw = e.model.getObjectByName('RightForeArm') ?? null;
    e.group.add(joint);
  }

  /** The Slag Brute's furnace-door shield (held in front, dropped while open) and the glow of its back vent. */
  private buildShield(e: EnemyInst): void {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 160;
    const g = c.getContext('2d')!;
    g.fillStyle = '#2c2521';
    g.fillRect(0, 0, 128, 160);
    for (let i = 0; i < 260; i++) {
      g.fillStyle = i % 3 ? 'rgba(120,62,26,0.35)' : 'rgba(0,0,0,0.35)';
      g.fillRect((i * 53) % 128, (i * 97) % 160, 2 + (i % 7), 2 + (i % 5));
    }
    g.save();
    g.beginPath();
    g.rect(10, 92, 108, 34);
    g.clip();
    g.fillStyle = '#b8891c';
    g.fillRect(10, 92, 108, 34);
    g.fillStyle = '#17130f';
    for (let x = -30; x < 140; x += 30) {
      g.beginPath();
      g.moveTo(x, 126);
      g.lineTo(x + 34, 92);
      g.lineTo(x + 49, 92);
      g.lineTo(x + 15, 126);
      g.fill();
    }
    g.restore();
    g.fillStyle = '#ff9a30';
    g.fillRect(38, 30, 52, 7);
    g.strokeStyle = '#6d5a48';
    g.lineWidth = 7;
    g.strokeRect(4, 4, 120, 152);
    g.fillStyle = '#9a8670';
    for (const x of [13, 115]) for (const y of [13, 49, 80, 147]) g.fillRect(x - 3, y - 3, 6, 6);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const face = new THREE.MeshStandardMaterial({ map: tex, metalness: 0.55, roughness: 0.6 });
    e.shieldMat = face;
    const shield = new THREE.Group();
    const slab = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.4, 0.14), face);
    slab.castShadow = true;
    shield.add(slab);
    e.shield = shield;
    e.group.add(shield);
    const vent = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color: 0xffa030, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.9, fog: false }));
    vent.position.set(0, 1.55, 0.62);
    vent.scale.setScalar(0.75);
    vent.renderOrder = 8;
    e.vent = vent;
    e.group.add(vent);
  }

  private spr(color: number, size: number, tex = this.glow): THREE.Sprite {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, depthTest: false, opacity: 0, fog: false }));
    s.scale.setScalar(size);
    s.renderOrder = 8;
    return s;
  }

  // --------------------------------------------------------------- update
  update(list: EnemyRenderState[], dt: number, time: number, camera: THREE.PerspectiveCamera): void {
    this.frameCount++;
    this.pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.pv);
    const seen = new Set<number>();
    for (const st of list) {
      seen.add(st.id);
      let e = this.live.get(st.id);
      if (e && e.kind !== st.kind) {
        this.release(e);
        this.live.delete(st.id);
        e = undefined;
      }
      if (!e) {
        const cfg = enemyCfg(st.kind, st.id, st.pos);
        e = this.free.get(cfg.asset)?.pop() ?? this.makeInst(st.kind, cfg);
        e.id = st.id;
        e.kind = st.kind;
        e.curAction = null;
        e.breakFlash = 0;
        e.extra.forEach((a) => a.reset());
        for (const list of Object.values(e.variants)) for (const a of list) a?.reset();
        this.pickVariants(e);
        e.fromWindup = false;
        e.shieldDrop = 0;
        e.open = 0;
        e.group.scale.setScalar(1);
        e.dissolve.uDissolve.value = 0;
        e.lastPos.set(st.pos.x, st.pos.y, st.pos.z);
        e.speed = 0;
        e.slowFor = 0;
        e.current = null;
        e.deathStarted = false;
        e.lastState = '';
        e.mixer?.stopAllAction();
        e.actions.forEach((a) => a.reset());
        if (e.mixer) this.startCarriage(e);
        this.live.set(st.id, e);
      }
      this.updateOne(e, st, dt, time, camera);
    }
    this.fx.update(time);
    for (const [id, e] of this.live) {
      if (!seen.has(id)) {
        this.live.delete(id);
        this.release(e);
      }
    }
  }

  /** Sim events that need per-enemy visual state (armor break flash) or world effects. */
  handleEvent(ev: GameEvent): void {
    this.fx.handleEvent(ev);
    if (ev.type === 'enemy_hit' && ev.armorBreak) {
      const e = this.live.get(ev.id);
      if (e) e.breakFlash = 1;
    }
  }

  private play(e: EnemyInst, logical: Logical, fade = 0.15, timeScale = 1, restart = false): THREE.AnimationAction | null {
    const gait = logical === 'walk' || logical === 'run' ? e.gait[logical] : null;
    if (gait) timeScale *= gait.rate;
    if (logical === 'walk' || logical === 'run') timeScale /= e.stride;
    else if (logical === 'idle') timeScale *= e.posture?.style.idleRate ?? 1;
    const a = gait?.action ?? e.actions.get(logical) ?? (logical === 'run' ? e.actions.get('walk') : undefined) ?? (logical === 'walk' ? e.actions.get('idle') : undefined);
    if (!a) return null;
    if (e.curAction === a && !restart) {
      a.timeScale = timeScale;
      e.current = logical;
      return a;
    }
    const prev = e.curAction;
    a.enabled = true;
    a.timeScale = timeScale;
    if (restart || !a.isRunning()) {
      a.reset();
      a.play();
      if (logical === 'walk' || logical === 'run') a.time = e.phase * a.getClip().duration;
    }
    if (prev && prev !== a) a.crossFadeFrom(prev, fade, false);
    else a.fadeIn(fade);
    e.current = logical;
    e.curAction = a;
    return a;
  }

  /** Cross-fades to a specific action (the extra clips outside the logical set). */
  private playAction(e: EnemyInst, a: THREE.AnimationAction, logical: Logical, fade: number, timeScale: number): void {
    const prev = e.curAction;
    a.enabled = true;
    a.reset();
    a.timeScale = timeScale;
    a.play();
    if (prev && prev !== a) a.crossFadeFrom(prev, fade, false);
    else a.fadeIn(fade);
    e.current = logical;
    e.curAction = a;
  }

  private updateOne(e: EnemyInst, st: EnemyRenderState, dt: number, time: number, camera: THREE.PerspectiveCamera): void {
    const cfg = e.cfg;
    const g = e.group;
    const dx = st.pos.x - camera.position.x, dy = st.pos.y - camera.position.y, dz = st.pos.z - camera.position.z;
    const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);

    // visibility: frustum + distance
    this.sphere.center.set(st.pos.x, st.pos.y + cfg.height * 0.5, st.pos.z);
    this.sphere.radius = cfg.height * 1.2 + 1.5;
    const visible = dist < 90 && this.frustum.intersectsSphere(this.sphere);
    g.visible = visible;
    e.dist = dist;

    g.position.set(st.pos.x, st.pos.y, st.pos.z);
    g.rotation.y = st.yaw;
    // estimated ground speed for walk blend
    const mdx = st.pos.x - e.lastPos.x, mdz = st.pos.z - e.lastPos.z;
    const inst = dt > 1e-4 ? Math.hypot(mdx, mdz) / dt : 0;
    e.speed += (Math.min(inst, 14) - e.speed) * Math.min(1, dt * 8);
    e.lastPos.set(st.pos.x, st.pos.y, st.pos.z);

    e.breakFlash = Math.max(0, e.breakFlash - dt * 2.2);
    const dead = st.state === 'dead';
    const prog = st.stateDuration > 0 ? clamp01(st.stateTime / st.stateDuration) : clamp01(st.stateTime / 0.6);

    // ----- logical animation
    if (e.mixer && e.actions.size) {
      const hasTell = e.actions.has('tell');
      if (st.state !== e.lastState) {
        e.lastState = st.state;
        const wasWindup = e.fromWindup;
        e.fromWindup = false;
        switch (st.state) {
          case 'spawning':
            this.play(e, 'idle', 0.05);
            break;
          case 'windup': {
            const attack = st.boss?.attack ?? st.loader?.attack ?? (st.kind === 'sapper' ? 'plant' : undefined);
            const named = attack ? e.extra.get(attack) : undefined;
            if (named) {
              const hit = ATTACK_CLIPS[cfg.asset]![attack!]!.hit;
              this.playAction(e, named, 'attack', 0.25, (named.getClip().duration * hit) / Math.max(st.stateDuration, 0.3));
            } else if (e.picked.attack && !hasTell) {
              const v = e.picked.attack;
              this.playAction(e, v.action, 'attack', 0.15, (v.action.getClip().duration * v.at) / Math.max(st.stateDuration, 0.3));
            } else if (hasTell) {
              const a = e.actions.get('tell')!;
              this.play(e, 'tell', 0.2, THREE.MathUtils.clamp(a.getClip().duration / Math.max(st.stateDuration, 0.3), 0.3, 3), true);
            } else {
              const a = this.play(e, 'attack', 0.1, 0, true);
              if (a) a.time = 0;
              e.fromWindup = true;
            }
            break;
          }
          case 'attack': {
            if (e.extra.has(st.boss?.attack ?? st.loader?.attack ?? '') || (e.picked.attack && e.curAction === e.picked.attack.action)) break; // the windup clip carries through the blow
            const a = this.play(e, 'attack', 0.05, 1, true);
            if (a && wasWindup) a.time = a.getClip().duration * WINDUP_FRAC;
            break;
          }
          case 'stagger':
            if (e.picked.hit) this.playAction(e, e.picked.hit, 'hit', 0.05, 1);
            else if (!this.play(e, 'hit', 0.05, 1, true)) this.play(e, 'idle', 0.1);
            break;
          case 'dead':
            if (e.picked.death) this.playAction(e, e.picked.death.action, 'death', 0.1, e.picked.death.speed);
            else this.play(e, 'death', 0.1, 1, true);
            e.deathStarted = true;
            break;
          default:
            e.current = null; // movement states are re-picked below
        }
      }
      const lurking = dormant(st);
      if (lurking && e.extra.has('dormant') && e.curAction !== e.extra.get('dormant')) this.playAction(e, e.extra.get('dormant')!, 'idle', 0.25, 0.5);
      if (!lurking && (st.state === 'advance' || st.state === 'flank' || st.state === 'recover' || st.state === 'spawning')) {
        const stalker = st.kind === 'vine_stalker';
        const moving = e.speed > 0.35 && st.state !== 'spawning' && (st.state !== 'recover' || stalker);
        if (moving) {
          const heavy = st.kind === 'bloater' || st.kind === 'slagborn' || st.kind === 'slag_brute' || st.kind === 'spore_carrier' || st.kind === 'slag_foreman' || st.kind === 'ash_broodback' || st.kind === 'loader' || isBigBoss(st.kind);
          const quad = st.kind === 'hound' || st.kind === 'crawler' || st.kind === 'root_hound';
          let run = quad || stalker || (st.kind === 'walker' && e.speed > 3.2);
          if (e.pace) {
            // Hounds drop to the walk only once they have been slow for a moment, so starts do not flash it.
            e.slowFor = e.speed < WALK_BELOW ? e.slowFor + dt : 0;
            if (e.current === 'walk') run = e.speed > RUN_ABOVE;
            else run = e.slowFor < WALK_AFTER;
          }
          const ts = e.pace
            ? THREE.MathUtils.clamp(e.speed / e.pace[run ? 'run' : 'walk'], run ? 0.6 : 0.5, run ? 1.4 : 2.2)
            : heavy
            ? THREE.MathUtils.clamp(e.speed / 0.8, 0.8, 2.4)
            : quad
              ? THREE.MathUtils.clamp(e.speed / (st.kind === 'crawler' ? 5 : 6), 0.7, 1.7)
              : run
                ? THREE.MathUtils.clamp(e.speed / 5.5, 0.8, 1.6)
                : THREE.MathUtils.clamp(e.speed / 1.4, 0.7, 2);
          const from = e.pace && (e.current === 'walk' || e.current === 'run') && e.current !== (run ? 'run' : 'walk') ? e.curAction : null;
          const to = this.play(e, run ? 'run' : 'walk', 0.2, ts);
          // both hound gaits start on the left hind's touchdown: carry the stride across the fade
          if (from && to) to.time = (from.time / from.getClip().duration) * to.getClip().duration;
        } else {
          e.slowFor = 0;
          this.play(e, 'idle', 0.2, 1);
        }
      } else if (st.state === 'windup' && !hasTell && !e.picked.attack && !e.extra.has(st.boss?.attack ?? st.loader?.attack ?? (st.kind === 'sapper' ? 'plant' : ''))) {
        // slow creep through the first part of the attack clip so the tell is readable
        const a = e.actions.get('attack');
        if (a) {
          const maxT = a.getClip().duration * WINDUP_FRAC;
          a.paused = false;
          a.time = Math.min(maxT, prog * maxT);
          a.timeScale = 0;
        }
      }
      this.updateCarriage(e, st, dt);
      // mixer update throttle by distance
      e.accDt += dt;
      e.frameN++;
      const step = dist < 22 ? 1 : dist < 45 ? 2 : dist < 90 ? 4 : 0;
      if (visible && step > 0 && ((e.frameN + e.id) % step === 0 || dead)) {
        e.mixer.update(e.accDt);
        e.accDt = 0;
      } else if (!visible || step === 0) {
        e.accDt = Math.min(e.accDt, 0.25);
      }
    }

    // ----- procedural motion (drone / loader / placeholders)
    const m = e.model;
    m.position.set(0, 0, 0);
    m.rotation.set(0, 0, 0);
    m.scale.setScalar(1);
    let sink = 0;
    if (st.kind === 'drone') {
      m.position.y = Math.sin(time * 3.1 + st.id) * 0.07;
      m.rotation.z = Math.sin(time * 1.7 + st.id) * 0.05;
      m.rotation.x = st.state === 'advance' || st.state === 'flank' ? -0.12 : 0;
      if (st.state === 'windup') m.rotation.x = 0.25 * prog;
      if (dead) {
        const t = st.stateTime;
        m.rotation.z += t * 4;
        m.rotation.x += Math.min(1.2, t * 2.5);
        m.position.y -= Math.min(0.6, t * t * 3);
      }
    } else if (st.kind === 'warden') {
      // Hangs a metre up; sinks and tips its eye down while open, shakes while winding up, topples when killed.
      e.open += ((st.boss?.coreExposed ? 1 : 0) - e.open) * Math.min(1, dt * 5);
      m.position.y = 0.4 - 0.3 * e.open + Math.sin(time * 1.6 + st.id) * 0.12;
      m.rotation.x = 0.18 * e.open;
      m.rotation.z = Math.sin(time * 0.7 + st.id) * 0.05;
      if (st.state === 'windup') {
        m.position.x = Math.sin(time * 47) * 0.05 * prog;
        m.rotation.x = -0.16 * prog;
      }
      if (st.state === 'attack' && st.boss?.attack === 'scythe') m.rotation.z = (st.boss.dir ?? 1) * 0.22;
      if (dead) {
        const t = st.stateTime;
        m.position.y = Math.max(-0.4, 0.4 - t * t * 2.4);
        m.rotation.x = Math.min(1.3, t * 1.1);
        m.rotation.z = Math.min(0.5, t * 0.7);
      }
    } else if (dormant(st)) {
      // lurking: pressed low into the growth
      m.scale.set(1, 0.82, 1);
    } else if (e.placeholder) {
      m.position.y = Math.abs(Math.sin(time * 6 + st.id)) * 0.05 * clamp01(e.speed);
    }
    e.model.visible = true;
    if (st.state === 'spawning' && st.kind === 'crawler') {
      // burrow emergence: hidden during a long (telegraphed) spawn, then rises out of the ash over ~0.3 s
      const dur = st.stateDuration;
      const p = dur > 0.7 ? clamp01((st.stateTime - (dur - 0.3)) / 0.3) : prog;
      e.model.visible = p > 0.02;
      sink = (1 - p) * (1 - p) * 1.25;
      m.rotation.z = (1 - p) * Math.sin(time * 40 + st.id) * 0.12;
      m.scale.setScalar(0.85 + 0.15 * p);
    } else if (st.state === 'spawning') {
      const p = prog;
      sink = (1 - p) * (isBigBoss(st.kind) || st.kind === 'loader' ? cfg.height * 0.6 : 0.9);
      m.scale.setScalar(0.7 + 0.3 * p);
    }
    if (dead) {
      const f = st.fade;
      // Where it dissolves the body barely sinks, so the burning edge is seen; otherwise it shrinks into the floor.
      sink = Math.max(sink, f * f * (this.hdr ? 0.2 : 1.1));
      if (!this.hdr) m.scale.setScalar(1 - f * 0.25);
    }
    e.dissolve.uDissolve.value = dead ? dissolveProgress(st.fade) : 0;
    m.position.y -= sink;

    // shadows only for nearby enemies
    const wantShadow = dist < 22 && !dead;
    if (wantShadow !== e.shadowOn) {
      e.shadowOn = wantShadow;
      for (const mesh of e.meshes) mesh.castShadow = wantShadow;
    }

    if (!visible) return;
    this.applyEmissive(e, st, cfg, prog, time);
    this.updateTells(e, st, cfg, prog, time);
    if (st.kind === 'loader') this.updateLoaderTells(e, st, prog, time);
    if (st.kind === 'slag_foreman') this.updateAura(e, st, time);
    if (st.kind === 'ash_broodback' || st.kind === 'graft_tender') this.updateSacs(e, st, time);
    if (st.kind === 'warden') this.updateWardenTells(e, st, cfg, prog, time);
    else if (isBigBoss(st.kind)) this.updateBossTells(e, st, cfg, prog, time);
    if (st.kind === 'slag_brute') this.updateShield(e, st, dt, time);
    if (st.kind === 'ash_lancer') this.updateAimLine(e, st, prog, time);
  }

  private updateShield(e: EnemyInst, st: EnemyRenderState, dt: number, time: number): void {
    const dead = st.state === 'dead';
    const down = dead || !!st.shieldDown;
    e.shieldDrop += ((down ? 1 : 0) - e.shieldDrop) * Math.min(1, dt * 9);
    const k = e.shieldDrop;
    const push = st.state === 'attack' ? 0.35 : st.state === 'windup' ? -0.2 : 0;
    const s = e.shield!;
    s.position.set(-0.38 - 0.4 * k, 1.0 - 0.72 * k, -0.95 - push);
    s.rotation.set(-1.25 * k, 0.12, 0.35 * k);
    s.visible = !dead || st.stateTime < 1.2;
    // A hit on the slab flashes it hot, so blocked fire reads as blocked.
    const hit = k < 0.5 ? Math.exp(-st.sinceHit * 10) : 0;
    e.shieldMat!.emissive.setRGB(hit * 0.55, hit * 0.45, hit * 0.3);
    const v = e.vent!;
    v.visible = !dead;
    v.scale.setScalar(0.85 + 0.18 * Math.sin(time * 6 + st.id));
  }

  /** The lance's aim line: faint and tracking, then solid red once locked, then the shot itself. */
  private updateAimLine(e: EnemyInst, st: EnemyRenderState, prog: number, time: number): void {
    if (!e.beam) {
      e.beamMat = new THREE.MeshBasicMaterial({ color: 0x40ffe0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
      e.beam = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0, -0.5), e.beamMat);
      e.beam.position.set(0, ASH_LANCER.muzzle, 0);
      e.beam.rotation.order = 'YXZ';
      e.beam.frustumCulled = false;
      e.beam.renderOrder = 7;
      e.group.add(e.beam);
      e.tellSprite = this.spr(e.cfg.tell, 1);
      e.tellSprite.position.set(0, 2.15, -0.3);
      e.group.add(e.tellSprite);
    }
    const aim = st.aim;
    const on = !!aim && (st.state === 'windup' || st.state === 'attack');
    e.beam.visible = e.tellSprite!.visible = on;
    if (!on) return;
    const dx = aim.x - st.pos.x, dz = aim.z - st.pos.z, dy = aim.y - (st.pos.y + ASH_LANCER.muzzle);
    const h = Math.hypot(dx, dz);
    const len = Math.min(ASH_LANCER.range, Math.hypot(h, dy) + 6);
    const locked = st.state === 'attack' || prog >= ASH_LANCER.lockAt;
    const shot = st.state === 'attack';
    const w = shot ? 0.18 : locked ? 0.09 : 0.035;
    e.beam.rotation.set(Math.atan2(dy, h), Math.atan2(-dx, -dz) - st.yaw, 0);
    e.beam.scale.set(w, w, len);
    e.beamMat!.color.setHex(shot ? 0xd8fff8 : locked ? 0xff3020 : 0x40ffe0);
    e.beamMat!.opacity = shot ? 1 - 0.6 * prog : locked ? 0.65 + 0.35 * Math.sin(time * 40) : 0.3 + 0.4 * prog;
    const far = Math.min(3, Math.max(1, e.dist / 14));
    e.tellSprite!.scale.setScalar((0.35 + prog * 0.9) * far);
    (e.tellSprite!.material as THREE.SpriteMaterial).color.setHex(locked ? 0xff5030 : 0x40ffe0);
    (e.tellSprite!.material as THREE.SpriteMaterial).opacity = 0.9;
  }

  private applyEmissive(e: EnemyInst, st: EnemyRenderState, cfg: KindCfg, prog: number, time: number): void {
    const f = e.flash.value;
    f.set(0, 0, 0);
    const hit = Math.exp(-st.sinceHit * 16);
    if (hit > 0.02) f.add(this.tmp.set(1.0, 0.75, 0.55).multiplyScalar(hit * 0.5));
    if (st.state === 'windup') {
      const c = new THREE.Color(cfg.tell);
      const pulse = 0.55 + 0.45 * Math.sin(time * (14 + prog * 20));
      const k = (0.04 + prog * 0.22) * pulse * (isBigBoss(st.kind) ? 0.55 : 1);
      f.x += c.r * k;
      f.y += c.g * k;
      f.z += c.b * k;
    }
    if (st.kind === 'bloater' && st.state !== 'dead') {
      // heat sacs pulse constantly, harder as the detonation tell runs
      const k = 0.05 + 0.04 * Math.sin(time * 5 + st.id) + (st.state === 'windup' ? 0.1 * prog * (0.6 + 0.4 * Math.sin(time * 18)) : 0);
      f.x += 1.0 * k;
      f.y += 0.45 * k;
      f.z += 0.1 * k;
    }
    if (e.breakFlash > 0.02) f.add(this.tmp.set(1.0, 0.8, 0.5).multiplyScalar(e.breakFlash * 0.5));
    // The Foreman smoulders, so his dark coat does not vanish among the units he wards.
    if (st.kind === 'slag_foreman') {
      f.x += 0.09;
      f.y += 0.025;
    }
    // Covered by the Foreman: a steady furnace-orange sheen. Regrowing Tender: a green surge.
    if (st.warded) {
      f.x += 0.12;
      f.y += 0.05;
    }
    if (st.healing) f.y += 0.08 + 0.05 * Math.sin(time * 9);
    if (st.ionized) {
      const p = 0.03 + 0.012 * Math.sin(time * 8 + st.id);
      f.x += 0.1 * p;
      f.y += 0.7 * p;
      f.z += 1.0 * p;
    }
    if (st.state === 'dead') f.multiplyScalar(0.3);
  }

  private updateTells(e: EnemyInst, st: EnemyRenderState, cfg: KindCfg, prog: number, time: number): void {
    const winding = st.state === 'windup';
    const attacking = st.state === 'attack';
    const far = Math.min(4, Math.max(1, e.dist / 12)); // keep tells readable at range
    // ionized mark
    if (st.ionized && st.state !== 'dead') {
      if (!e.mark) {
        e.mark = this.spr(0x7ff0ff, 0.5, this.ring);
        e.group.add(e.mark);
      }
      e.mark.visible = true;
      e.mark.position.set(0, cfg.head + 0.35 + Math.sin(time * 4 + st.id) * 0.04, 0);
      (e.mark.material as THREE.SpriteMaterial).opacity = 0.85;
      e.mark.scale.setScalar((0.42 + 0.06 * Math.sin(time * 9)) * Math.min(3.5, far));
    } else if (e.mark) e.mark.visible = false;

    // walker / bloater / slagborn / carrier / stalker: flare at the chest
    if (st.kind === 'walker' || st.kind === 'bloater' || st.kind === 'slagborn' || st.kind === 'spore_carrier' || st.kind === 'vine_stalker' || st.kind === 'slag_brute' || st.kind === 'slag_foreman' || st.kind === 'ash_broodback' || st.kind === 'graft_tender') {
      const big = st.kind === 'walker' || st.kind === 'vine_stalker' ? 1 : st.kind === 'bloater' || st.kind === 'spore_carrier' ? 2 : 1.6;
      if (!e.tellSprite) {
        e.tellSprite = this.spr(cfg.tell, 1);
        e.tellSprite.position.set(0, cfg.height * 0.7, -0.35 * big);
        e.group.add(e.tellSprite);
      }
      const on = winding || (attacking && st.stateTime < 0.2);
      e.tellSprite.visible = on;
      if (on) {
        const k = winding ? prog : 1 - st.stateTime / 0.2;
        e.tellSprite.scale.setScalar((0.5 + k * 1.4 + Math.sin(time * 40) * 0.05) * far * big);
        (e.tellSprite.material as THREE.SpriteMaterial).opacity = 0.35 + 0.65 * k;
      }
    }
    // root hound: a green snare ring under it while it crouches, the cue that this bite roots
    if (st.kind === 'root_hound') {
      if (!e.slamRing) {
        e.arcMat = new THREE.MeshBasicMaterial({ color: 0x40ff70, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
        e.slamRing = new THREE.Mesh(new THREE.RingGeometry(0.75, 1, 36).rotateX(-Math.PI / 2), e.arcMat);
        e.slamRing.position.y = 0.09;
        e.group.add(e.slamRing);
      }
      e.slamRing.visible = winding;
      if (winding) {
        e.arcMat!.opacity = 0.45 + 0.55 * prog;
        e.slamRing.scale.setScalar(1.7 - prog * 0.7);
      }
    }
    // hound: red eye streak (crawler: green Lumen glare, lower and further forward)
    if (st.kind === 'hound' || st.kind === 'crawler') {
      const cr = st.kind === 'crawler';
      if (!e.streak) {
        e.streak = this.spr(cr ? 0x7dff6a : 0xff1a10, 1);
        e.streak.position.set(0, cr ? 0.7 : 0.85, cr ? -1.05 : -0.55);
        e.group.add(e.streak);
        e.tellSprite = this.spr(cr ? 0xb8ffa0 : 0xff3020, 0.6);
        e.tellSprite.position.set(0, cr ? 0.7 : 0.85, cr ? -1.05 : -0.55);
        e.group.add(e.tellSprite);
      }
      const on = winding || (attacking && st.stateTime < 0.25);
      e.streak.visible = e.tellSprite!.visible = on;
      if (on) {
        const k = winding ? prog : 1;
        e.streak.scale.set((0.6 + k * 3.2) * far, (0.16 + k * 0.1) * far, 1);
        (e.streak.material as THREE.SpriteMaterial).opacity = 0.4 + 0.6 * k;
        e.tellSprite!.scale.setScalar((0.3 + k * 0.7) * far);
        (e.tellSprite!.material as THREE.SpriteMaterial).opacity = 0.5 + 0.5 * k;
      }
    }
    // drone: growing flame cone
    if (st.kind === 'drone') {
      if (!e.cone) {
        e.coneMat = makeFlameMaterial(0xfff0b0, 0xff4a08);
        e.cone = new THREE.Mesh(this.coneGeo, e.coneMat);
        e.cone.position.set(0, 0.42, -0.6);
        e.cone.frustumCulled = false;
        e.cone.renderOrder = 4;
        e.group.add(e.cone);
      }
      const on = winding || attacking;
      e.cone.visible = on;
      if (on) {
        const k = winding ? prog : 1;
        const len = 0.5 + k * 3.0;
        e.cone.scale.set(0.35 + k * 0.65, 0.35 + k * 0.65, len);
        e.coneMat!.uniforms.uTime.value = time;
        e.coneMat!.uniforms.uIntensity.value = winding ? 0.35 + prog * 0.9 : 1.4;
      }
    }
  }

  /** Exposed core glow, vine-lane / flame-cone ground telegraphs and the slam ring of the Vaults-era bosses. */
  /** The Signal Warden's eye (lit while winding up, cyan and ringed while open) and its three ground tells. */
  private updateWardenTells(e: EnemyInst, st: EnemyRenderState, cfg: KindCfg, prog: number, time: number): void {
    const L = WARDEN.lattice;
    const S = WARDEN.scythe;
    if (!e.core) {
      e.core = this.spr(0x70ff80, 1.2);
      e.core.position.set(0, cfg.height * 0.58, -1.25);
      e.coreRing = this.spr(0xc8ffff, 1, this.ring);
      e.coreRing.renderOrder = 9;
      e.coreRing.position.copy(e.core.position);
      e.laneMat = new THREE.MeshBasicMaterial({ color: 0x50ffa0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
      const strips: THREE.BufferGeometry[] = [];
      for (let i = 0; i < L.spokes; i++) {
        const a = ((i - (L.spokes - 1) / 2) * L.spreadDeg * Math.PI) / 180;
        strips.push(new THREE.PlaneGeometry(L.halfWidth * 2, L.range - 2).rotateX(-Math.PI / 2).translate(0, 0, -(L.range + 2) / 2).rotateY(a));
      }
      e.lane = new THREE.Mesh(mergeGeometries(strips)!, e.laneMat);
      e.lane.position.y = 0.1;
      e.slamRing = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 56).rotateX(-Math.PI / 2), e.laneMat);
      e.slamRing.position.y = 0.11;
      e.scythe = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0, -0.5), e.laneMat);
      e.scythe.position.y = 0.35;
      e.scythe.frustumCulled = false;
      e.sweepArc = new THREE.Mesh(new THREE.BufferGeometry(), e.laneMat);
      e.sweepArc.position.y = 0.09;
      e.group.add(e.core, e.coreRing, e.lane, e.slamRing, e.scythe, e.sweepArc);
    }
    const atk = st.state === 'dead' ? null : (st.boss?.attack ?? null);
    const winding = st.state === 'windup';
    const attacking = st.state === 'attack';
    const exposed = !!st.boss?.coreExposed && st.state !== 'dead';
    // The eye rides the procedural body.
    e.core.position.y = cfg.height * 0.58 + e.model.position.y;
    e.coreRing!.position.y = e.core.position.y;
    const far = Math.min(1.8, Math.max(1, e.dist / 14));
    e.core.visible = exposed || winding;
    e.coreRing!.visible = exposed;
    if (e.core.visible) {
      const p = 0.65 + 0.35 * Math.sin(time * (exposed ? 14 : 24));
      const mat = e.core.material as THREE.SpriteMaterial;
      mat.color.setHex(exposed ? 0x60f0ff : 0x70ff80);
      mat.opacity = exposed ? 0.55 + 0.4 * p : 0.3 + 0.5 * prog;
      e.core.scale.setScalar((exposed ? 1.5 + 0.6 * p : 0.6 + 1.4 * prog) * far);
      const k = (time * 1.8) % 1;
      (e.coreRing!.material as THREE.SpriteMaterial).opacity = 0.35 + 0.65 * k;
      e.coreRing!.scale.setScalar((3 - 2 * k) * far);
    }
    // The lattice's echo: the same fan turned half a lane, shown as a warning until it fires.
    const echo = atk === 'lattice' && attacking && st.stateTime > 0.25;
    e.lane!.rotation.y = echo ? ((L.spreadDeg / 2) * Math.PI) / 180 : 0;
    const blow = attacking && (st.stateTime < 0.25 || echo);
    e.lane!.visible = atk === 'lattice' && (winding || blow);
    e.slamRing!.visible = atk === 'nova' && winding;
    e.scythe!.visible = atk === 'scythe' && (winding || attacking);
    e.sweepArc!.visible = atk === 'scythe' && winding;
    if (!atk || atk === 'call') return;
    const pulse = 0.65 + 0.35 * Math.sin(time * (10 + 22 * prog));
    // One material serves every tell of the attack in progress.
    const sinceEcho = st.stateTime - ECHO_AT;
    if (echo) {
      e.laneMat!.opacity = sinceEcho < 0 ? 0.22 + 0.16 * pulse : Math.max(0, 0.85 - sinceEcho * 2.8);
      return;
    }
    e.laneMat!.opacity = winding ? (0.1 + 0.35 * prog) * pulse + 0.08 : atk === 'scythe' ? 0.9 : Math.max(0, 0.85 - st.stateTime * 2.5);
    if (atk === 'nova') e.slamRing!.scale.setScalar(WARDEN.nova.impactRadius * (0.55 + 0.45 * prog));
    if (atk === 'scythe') {
      e.scythe!.scale.set(winding ? 0.12 : 0.32, winding ? 0.06 : 0.22, S.range);
      if (winding) {
        const dir = st.boss?.dir ?? 1;
        const key = dir > 0 ? 1 : 2;
        let geo = arcGeoCache.get(key);
        if (!geo) {
          const arc = (S.arcDeg * Math.PI) / 180;
          geo = new THREE.RingGeometry(5, 5.5, 48, 1, Math.PI / 2 - (dir > 0 ? 0 : arc), arc).rotateX(-Math.PI / 2);
          arcGeoCache.set(key, geo);
        }
        e.sweepArc!.geometry = geo;
      }
    }
  }

  private updateBossTells(e: EnemyInst, st: EnemyRenderState, cfg: KindCfg, prog: number, time: number): void {
    const plant = st.kind === 'matriarch';
    const atk = st.boss?.attack ?? null;
    const winding = st.state === 'windup';
    const attacking = st.state === 'attack';
    if (!e.core) {
      e.core = this.spr(plant ? 0xb8ff50 : 0xffb040, 1.2);
      e.core.position.set(0, cfg.height * 0.62, -cfg.height * 0.22);
      e.group.add(e.core);
      e.laneMat = new THREE.MeshBasicMaterial({ color: plant ? 0x90ff40 : 0xff6a10, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
      const geo = plant
        ? new THREE.PlaneGeometry(MATRIARCH.sweep.halfWidth * 2, MATRIARCH.sweep.range).rotateX(-Math.PI / 2).translate(0, 0, -MATRIARCH.sweep.range / 2)
        : new THREE.CircleGeometry(COLOSSUS.wave.range, 24, Math.PI / 2 - (COLOSSUS.wave.halfArcDeg * Math.PI) / 180, (COLOSSUS.wave.halfArcDeg * Math.PI) / 90).rotateX(-Math.PI / 2);
      e.lane = new THREE.Mesh(geo, e.laneMat);
      e.lane.position.y = 0.1;
      e.lane.renderOrder = 3;
      e.group.add(e.lane);
      e.slamRing = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 56).rotateX(-Math.PI / 2), e.laneMat);
      e.slamRing.position.y = 0.11;
      e.group.add(e.slamRing);
    }
    const exposed = !!st.boss?.coreExposed && st.state !== 'dead';
    e.core.visible = exposed || winding;
    // The Colossus burns orange all over, so its open core turns cold cyan-white over a dark halo, with a
    // ring closing in on it: orange stays the wind-up colour.
    if (!plant) {
      (e.core.material as THREE.SpriteMaterial).color.setHex(exposed ? 0x60f0ff : 0xffb040);
      if (!e.coreBack) {
        e.coreBack = this.spr(0x04080c, 1);
        (e.coreBack.material as THREE.SpriteMaterial).blending = THREE.NormalBlending;
        e.coreBack.renderOrder = 7;
        e.coreRing = this.spr(0xc8ffff, 1, this.ring);
        e.coreRing.renderOrder = 9;
        e.coreBack.position.copy(e.core.position);
        e.coreRing.position.copy(e.core.position);
        e.group.add(e.coreBack, e.coreRing);
      }
      e.coreBack.visible = e.coreRing!.visible = exposed;
      if (exposed) {
        const far = Math.min(1.8, Math.max(1, e.dist / 14));
        const k = (time * 1.8) % 1;
        (e.coreBack.material as THREE.SpriteMaterial).opacity = 0.85;
        e.coreBack.scale.setScalar(3.6 * far);
        (e.coreRing!.material as THREE.SpriteMaterial).opacity = 0.35 + 0.65 * k;
        e.coreRing!.scale.setScalar((2.8 - 1.9 * k) * far);
      }
    }
    if (e.core.visible) {
      const p = 0.65 + 0.35 * Math.sin(time * (exposed ? 14 : 24));
      (e.core.material as THREE.SpriteMaterial).opacity = exposed ? 0.55 + 0.45 * p : 0.25 + 0.5 * prog;
      e.core.scale.setScalar((exposed ? 2.1 + 0.8 * p : 0.6 + 1.4 * prog) * Math.min(1.8, Math.max(1, e.dist / 14)));
    }
    const lane = (atk === 'sweep' || atk === 'wave') && (winding || (attacking && st.stateTime < 0.3));
    const slam = (atk === 'shock' || atk === 'slam' || atk === 'vent') && winding;
    e.lane!.visible = lane;
    e.slamRing!.visible = slam;
    if (lane || slam) {
      const k = winding ? prog : 1;
      const pulse = 0.65 + 0.35 * Math.sin(time * (10 + 22 * k));
      e.laneMat!.opacity = (0.1 + 0.34 * k) * pulse + 0.07;
      const radius = atk === 'slam' ? CRUCIBLE_SOW.slam.radius : atk === 'vent' ? ASH_BOMBARD.vent.impactRadius : COLOSSUS.shock.impactRadius;
      if (slam) e.slamRing!.scale.setScalar(radius * (0.5 + 0.5 * k));
    }
  }

  /** The Slag Foreman's aura, drawn on the floor at its real radius. */
  private updateAura(e: EnemyInst, st: EnemyRenderState, time: number): void {
    if (!e.slamRing) {
      e.arcMat = new THREE.MeshBasicMaterial({ color: 0xff8a20, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
      const r = SLAG_FOREMAN.aura!.radius;
      e.slamRing = new THREE.Mesh(new THREE.RingGeometry(r - 0.4, r, 64).rotateX(-Math.PI / 2), e.arcMat);
      e.slamRing.position.y = 0.09;
      e.slamRing.renderOrder = 3;
      e.group.add(e.slamRing);
    }
    // The caged furnace on his back burns bright, so he reads as the one to shoot first.
    if (!e.vent) {
      e.vent = this.spr(0xff8a20, 1);
      (e.vent.material as THREE.SpriteMaterial).depthTest = true;
      e.vent.position.set(0, e.cfg.height * 1.08, 0.3);
      e.group.add(e.vent);
    }
    const on = st.state !== 'dead' && st.state !== 'spawning';
    e.slamRing.visible = e.vent.visible = on;
    e.arcMat!.opacity = 0.62 + 0.22 * Math.sin(time * 3 + st.id);
    e.vent.scale.setScalar(1.5 + 0.2 * Math.sin(time * 7 + st.id));
  }

  /** The glow on a Broodback's egg sacs, or the sap surge while a Graft Tender regrows. */
  private updateSacs(e: EnemyInst, st: EnemyRenderState, time: number): void {
    const brood = st.kind === 'ash_broodback';
    if (!e.vent) {
      e.vent = this.spr(brood ? 0x6aff50 : 0x90ff50, 1);
      (e.vent.material as THREE.SpriteMaterial).depthTest = true;
      // The sacs stand above and behind the head; the sap surge is at the chest.
      e.vent.position.set(0, e.cfg.height * (brood ? 0.95 : 0.65), brood ? 0.55 : -0.3);
      e.group.add(e.vent);
    }
    const on = st.state !== 'dead' && (brood || !!st.healing);
    e.vent.visible = on;
    if (!on) return;
    const p = 0.5 + 0.5 * Math.sin(time * (brood ? 4 : 9) + st.id);
    e.vent.scale.setScalar(brood ? 1.2 + 0.25 * p : 1.6 + 0.8 * p);
    (e.vent.material as THREE.SpriteMaterial).opacity = brood ? 0.25 + 0.25 * p : 0.4 + 0.4 * p;
  }

  private updateLoaderTells(e: EnemyInst, st: EnemyRenderState, prog: number, time: number): void {
    const L = st.loader;
    const atk = L?.attack ?? null;
    const winding = st.state === 'windup';
    const attacking = st.state === 'attack';
    const dead = st.state === 'dead';

    // exposed joint glow
    const j = e.clawJoint!;
    const exposed = !!L?.jointExposed && !dead;
    j.visible = exposed;
    if (exposed) {
      if (e.claw) {
        e.claw.getWorldPosition(j.position);
        e.group.worldToLocal(j.position);
      } else j.position.set(e.cfg.height * 0.4, e.cfg.height * 0.45, 0);
      const p = 0.65 + 0.35 * Math.sin(time * 14);
      (j.material as THREE.SpriteMaterial).opacity = 0.7 * p + 0.3;
      j.scale.setScalar(0.9 + 0.35 * p);
    }

    // ground telegraph: sweep arc or slam ring
    const show = (winding || (attacking && st.stateTime < 0.25)) && (atk === 'sweep' || atk === 'slam');
    if (!e.arc) {
      const geo = arcGeoCache.get(0) ?? new THREE.RingGeometry(1.2, 4.4, 40, 1, Math.PI / 2 - Math.PI * 0.45, Math.PI * 0.9).rotateX(-Math.PI / 2);
      arcGeoCache.set(0, geo);
      e.arcMat = new THREE.MeshBasicMaterial({ color: 0xff7a20, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
      e.arc = new THREE.Mesh(geo, e.arcMat);
      e.arc.position.y = 0.08;
      e.arc.renderOrder = 3;
      e.group.add(e.arc);
      const rg = new THREE.RingGeometry(0.85, 1, 40).rotateX(-Math.PI / 2);
      e.slamRing = new THREE.Mesh(rg, e.arcMat);
      e.slamRing.position.set(0, 0.08, -3.4);
      e.slamRing.renderOrder = 3;
      e.group.add(e.slamRing);
    }
    // the group's own yaw offset is baked into the group; arc geometry points to local -Z (forward)
    e.arc.visible = show && atk === 'sweep';
    e.slamRing!.visible = show && atk === 'slam';
    if (show) {
      const k = winding ? prog : 1;
      const pulse = 0.6 + 0.4 * Math.sin(time * (12 + 20 * k));
      e.arcMat!.opacity = (0.1 + 0.4 * k) * pulse + 0.08;
      if (atk === 'slam') e.slamRing!.scale.setScalar(1.8 + k * 1.2);
    }
  }
}
