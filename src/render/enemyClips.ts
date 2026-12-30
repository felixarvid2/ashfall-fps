/**
 * Alternate attack, hit and death clips per enemy asset, picked per instance from the sim's enemy id (render
 * only: the sim's timing is unchanged). Attack clips are stretched so their blow lands at the end of the
 * windup; death clips are sped up where needed so the body is down before the corpse fades (1.4 s).
 */
import * as THREE from 'three';

/** `at`: fraction of the clip where the blow lands. */
export interface AttackVariant { clip: string; at: number }
/** `speed`: time scale. */
export interface DeathVariant { clip: string; speed: number }
/** `rate`: multiplies the base gait's time scale, so the feet keep pace with the ground (no sliding). */
export interface GaitVariant { clip: string; rate: number }

export interface Variants {
  attack?: readonly AttackVariant[];
  hit?: readonly string[];
  death?: readonly DeathVariant[];
  walk?: readonly GaitVariant[];
  run?: readonly GaitVariant[];
  /** A signature set: attacks and gaits come from these lists only, never the rig's base clip. */
  signature?: boolean;
}

const HOOK: AttackVariant = { clip: 'Left_Hook_from_Guard', at: 0.35 };
const SLASH_L: AttackVariant = { clip: 'Left_Slash', at: 0.45 };
const SLASH_R: AttackVariant = { clip: 'Right_Hand_Sword_Slash', at: 0.4 };
const COMBO: AttackVariant = { clip: 'Double_Combo_Attack', at: 0.4 };

const FALL_FWD: DeathVariant = { clip: 'Shot_and_Fall_Forward', speed: 1.3 };
const FALL_BACK: DeathVariant = { clip: 'Shot_and_Fall_Backward', speed: 1.7 };
const BACKWARDS: DeathVariant = { clip: 'dying_backwards', speed: 1 };
const KNOCKED: DeathVariant = { clip: 'Knock_Down', speed: 1 };
const SLOW_FALL: DeathVariant = { clip: 'Shot_and_Slow_Fall_Backward', speed: 2.1 };
const CLUTCHED: DeathVariant = { clip: 'Fall_Dead_from_Abdominal_Injury', speed: 1.5 };
const UPPER: AttackVariant = { clip: 'Right_Upper_Hook_from_Guard', at: 0.35 };
const FLURRY: AttackVariant = { clip: 'Punch_Combo', at: 0.5 };
const SHOVE: AttackVariant = { clip: 'Punch_Forward_with_Both_Fists', at: 0.42 };
const FLINCH = ['Gunshot_Reaction'] as const;

const WALKER: Variants = {
  attack: [HOOK, SLASH_L, SLASH_R, COMBO, UPPER, FLURRY],
  hit: FLINCH,
  death: [FALL_FWD, FALL_BACK, BACKWARDS, SLOW_FALL, CLUTCHED],
  walk: [{ clip: 'Limping_Walk_inplace', rate: 1.5 }, { clip: 'Unsteady_Walk_inplace', rate: 1.55 }, { clip: 'Limping_Walk_2_inplace', rate: 1.6 }],
  run: [
    { clip: 'run_fast_2_inplace', rate: 0.75 }, { clip: 'Lean_Forward_Sprint_inplace', rate: 1.1 },
    { clip: 'run_fast_7_inplace', rate: 1.5 }, { clip: 'Standard_Forward_Charge_inplace', rate: 1 },
  ],
};
const ELITE: Variants = {
  attack: [{ clip: 'Heavy_Hammer_Swing', at: 0.65 }, { clip: 'Weapon_Combo', at: 0.4 }, COMBO, SHOVE],
  death: [FALL_BACK, KNOCKED, BACKWARDS, FALL_FWD],
  walk: [{ clip: 'Limping_Walk_1_inplace', rate: 0.47 }, { clip: 'Walk_Fight_Forward_inplace', rate: 0.37 }, { clip: 'Limping_Walk_3_inplace', rate: 0.36 }],
};
// Three skins on one borrowed set, each with its own share of it (their carriage is in posture.ts). Gait rates are
// the walker's foot-locked ones; the priest stands 2 m to the others' 1.75, so his longer stride steps less often.
const TALL = 1.75 / 2;
const PRIEST: Variants = {
  ...WALKER, signature: true,
  attack: [COMBO, SLASH_L, UPPER],
  walk: [{ clip: 'Limping_Walk_2_inplace', rate: 1.6 * TALL }],
  run: [{ clip: 'run_fast_2_inplace', rate: 0.75 * TALL }],
};
const ZEALOT: Variants = {
  ...WALKER, signature: true,
  attack: [FLURRY, HOOK, SLASH_R],
  walk: [{ clip: 'Stumble_Walk_inplace', rate: 1 }],
  run: [{ clip: 'Lean_Forward_Sprint_inplace', rate: 1.1 }, { clip: 'run_fast_7_inplace', rate: 1.5 }],
};
const MINER: Variants = {
  ...WALKER, signature: true,
  attack: [SLASH_R, UPPER, HOOK],
  walk: [{ clip: 'Unsteady_Walk_inplace', rate: 1.55 }],
  run: [{ clip: 'Run_02', rate: 1 }, { clip: 'Standard_Forward_Charge_inplace', rate: 1 }],
};
const BOSS: Variants = { death: [BACKWARDS] };

export type VariantKey = Exclude<keyof Variants, 'signature'>;

/**
 * Skins whose rigs are older than Meshy keeps them: they borrow the walker's clips, retargeted at load.
 * The heavies only borrow the falls (their arm swings would not suit the walker's).
 */
export const BORROWS: Readonly<Record<string, { from: string; kinds: readonly VariantKey[] }>> = {
  'meshy.enemies.smelter_priest': { from: 'enemy.walker', kinds: ['attack', 'hit', 'death', 'walk', 'run'] },
  'meshy.enemies.smelter_zealot': { from: 'enemy.walker', kinds: ['attack', 'hit', 'death', 'walk', 'run'] },
  'meshy.enemies.scorched_miner': { from: 'enemy.walker', kinds: ['attack', 'hit', 'death', 'walk', 'run'] },
  'meshy.enemies.fire_bloater': { from: 'enemy.walker', kinds: ['death'] },
  'meshy.enemies.slagborn': { from: 'enemy.walker', kinds: ['death'] },
};

export const CLIP_VARIANTS: Readonly<Record<string, Variants>> = {
  'enemy.walker': WALKER,
  'meshy.enemies.cinder_walker': WALKER,
  'meshy.enemies.slag_walker': WALKER,
  'meshy.enemies.smelter_priest': PRIEST,
  'meshy.enemies.smelter_zealot': ZEALOT,
  'meshy.enemies.scorched_miner': MINER,
  'meshy.enemies.fire_bloater': { death: WALKER.death },
  'meshy.enemies.slagborn': { death: WALKER.death },
  'meshy.enemies.vine_stalker': { attack: [SLASH_R, { clip: 'Charged_Upward_Slash', at: 0.4 }, UPPER, FLURRY], hit: FLINCH, death: [FALL_FWD, BACKWARDS, FALL_BACK], run: [{ clip: 'Lean_Forward_Sprint_inplace', rate: 0.72 }, { clip: 'run_fast_7_inplace', rate: 1 }] },
  'meshy.enemies.spore_carrier': { attack: [{ clip: 'Angry_Stomp', at: 0.53 }, SHOVE], hit: FLINCH, death: [KNOCKED, BACKWARDS, FALL_FWD], walk: [{ clip: 'Limping_Walk_2_inplace', rate: 0.43 }, { clip: 'Unsteady_Walk_inplace', rate: 0.42 }] },
  'meshy.enemies.ash_sapper': { hit: FLINCH, death: [KNOCKED, FALL_FWD, BACKWARDS, FALL_BACK, CLUTCHED], run: [{ clip: 'run_fast_2_inplace', rate: 0.75 }] },
  'meshy.enemies.ash_lancer': { hit: FLINCH, death: [FALL_BACK, BACKWARDS, KNOCKED, FALL_FWD], walk: [{ clip: 'Walk_Fight_Forward_inplace', rate: 0.88 }, { clip: 'Sneaky_Walk_inplace', rate: 1.8 }, { clip: 'Casual_Walk_inplace', rate: 0.97 }] },
  'meshy.enemies.slag_brute': { death: [FALL_BACK, KNOCKED, BACKWARDS], walk: [{ clip: 'Walk_Fight_Forward_inplace', rate: 0.37 }, { clip: 'Limping_Walk_1_inplace', rate: 0.46 }, { clip: 'Unsteady_Walk_inplace', rate: 0.41 }, { clip: 'Limping_Walk_2_inplace', rate: 0.5 }] },
  'meshy.enemies.slag_foreman': ELITE,
  'meshy.enemies.ash_broodback': ELITE,
  'meshy.enemies.graft_tender': { ...ELITE, walk: [{ clip: 'Limping_Walk_1_inplace', rate: 1.8 }, { clip: 'Walk_Fight_Forward_inplace', rate: 1.5 }, { clip: 'Limping_Walk_3_inplace', rate: 1.4 }] },
  'enemy.loader': BOSS,
  'meshy.enemies.vault_matriarch': BOSS,
  'meshy.enemies.pyre_colossus': BOSS,
  'meshy.enemies.crucible_sow': BOSS,
  'meshy.enemies.ash_bombard': BOSS,
};

const SALT: Record<VariantKey, number> = { attack: 0x2545f491, hit: 0x6c8e9cf5, death: 0x1b873593, walk: 0x7f4a7c15, run: 0x0f1bbcdc };

/**
 * Which alternate an instance uses in each category: 0 is the base clip, 1.. index the variant list. Hashed
 * apart from the walker skin pick, so every skin shows every clip.
 */
export function pickVariant(id: number, options: number, category: VariantKey): number {
  const salt = SALT[category];
  let h = Math.imul((id + 1) ^ salt, 0x9e3779b1) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
  return (h >>> 16) % (options + 1);
}

/** The list entry an instance uses, or -1 for the rig's base clip (never for a signature set). */
export function variantIndex(id: number, length: number, category: VariantKey, signature = false): number {
  return signature && length ? pickVariant(id, length - 1, category) : pickVariant(id, length, category) - 1;
}

/**
 * Moves a clip from one Meshy biped rig onto another (same joint names, rest poses a few degrees apart):
 * each joint keeps its motion relative to its own rest rotation, the hips' travel is scaled to the new
 * height, and every other translation or scale track is dropped. Both roots must be in their rest pose.
 */
export function retargetClip(clip: THREE.AnimationClip, from: THREE.Object3D, to: THREE.Object3D): THREE.AnimationClip {
  const tracks: THREE.KeyframeTrack[] = [];
  const q = new THREE.Quaternion();
  for (const track of clip.tracks) {
    const dot = track.name.lastIndexOf('.');
    const node = track.name.slice(0, dot);
    const prop = track.name.slice(dot + 1);
    const a = from.getObjectByName(node);
    const b = to.getObjectByName(node);
    if (!a || !b) continue;
    if (prop === 'quaternion') {
      const fix = a.quaternion.clone().invert().multiply(b.quaternion);
      const values = new Float32Array(track.values.length);
      for (let i = 0; i < values.length; i += 4) q.fromArray(track.values, i).multiply(fix).toArray(values, i);
      tracks.push(new THREE.QuaternionKeyframeTrack(track.name, track.times.slice(), values));
    } else if (prop === 'position' && node === 'Hips') {
      const k = b.position.length() / Math.max(1e-6, a.position.length());
      const values = new Float32Array(track.values.length);
      for (let i = 0; i < values.length; i += 3) {
        values[i] = b.position.x + (track.values[i]! - a.position.x) * k;
        values[i + 1] = b.position.y + (track.values[i + 1]! - a.position.y) * k;
        values[i + 2] = b.position.z + (track.values[i + 2]! - a.position.z) * k;
      }
      tracks.push(new THREE.VectorKeyframeTrack(track.name, track.times.slice(), values));
    }
  }
  return new THREE.AnimationClip(clip.name, clip.duration, tracks);
}
