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

export interface Variants {
  attack?: readonly AttackVariant[];
  hit?: readonly string[];
  death?: readonly DeathVariant[];
}

const HOOK: AttackVariant = { clip: 'Left_Hook_from_Guard', at: 0.35 };
const SLASH_L: AttackVariant = { clip: 'Left_Slash', at: 0.45 };
const SLASH_R: AttackVariant = { clip: 'Right_Hand_Sword_Slash', at: 0.4 };
const COMBO: AttackVariant = { clip: 'Double_Combo_Attack', at: 0.4 };

const FALL_FWD: DeathVariant = { clip: 'Shot_and_Fall_Forward', speed: 1.3 };
const FALL_BACK: DeathVariant = { clip: 'Shot_and_Fall_Backward', speed: 1.7 };
const BACKWARDS: DeathVariant = { clip: 'dying_backwards', speed: 1 };
const KNOCKED: DeathVariant = { clip: 'Knock_Down', speed: 1 };
const FLINCH = ['Gunshot_Reaction'] as const;

const WALKER: Variants = { attack: [HOOK, SLASH_L, SLASH_R, COMBO], hit: FLINCH, death: [FALL_FWD, FALL_BACK, BACKWARDS] };
const ELITE: Variants = {
  attack: [{ clip: 'Heavy_Hammer_Swing', at: 0.65 }, { clip: 'Weapon_Combo', at: 0.4 }, COMBO],
  death: [FALL_BACK, KNOCKED, BACKWARDS],
};

/**
 * Skins whose rigs are older than Meshy keeps them: they borrow the walker's clips, retargeted at load.
 * The heavies only borrow the falls (their arm swings would not suit the walker's).
 */
export const BORROWS: Readonly<Record<string, { from: string; kinds: readonly (keyof Variants)[] }>> = {
  'meshy.enemies.smelter_priest': { from: 'enemy.walker', kinds: ['attack', 'hit', 'death'] },
  'meshy.enemies.smelter_zealot': { from: 'enemy.walker', kinds: ['attack', 'hit', 'death'] },
  'meshy.enemies.scorched_miner': { from: 'enemy.walker', kinds: ['attack', 'hit', 'death'] },
  'meshy.enemies.fire_bloater': { from: 'enemy.walker', kinds: ['death'] },
  'meshy.enemies.slagborn': { from: 'enemy.walker', kinds: ['death'] },
};

export const CLIP_VARIANTS: Readonly<Record<string, Variants>> = {
  'enemy.walker': WALKER,
  'meshy.enemies.cinder_walker': WALKER,
  'meshy.enemies.slag_walker': WALKER,
  'meshy.enemies.smelter_priest': WALKER,
  'meshy.enemies.smelter_zealot': WALKER,
  'meshy.enemies.scorched_miner': WALKER,
  'meshy.enemies.fire_bloater': { death: WALKER.death },
  'meshy.enemies.slagborn': { death: WALKER.death },
  'meshy.enemies.vine_stalker': { attack: [SLASH_R, { clip: 'Charged_Upward_Slash', at: 0.4 }], hit: FLINCH, death: [FALL_FWD, BACKWARDS] },
  'meshy.enemies.spore_carrier': { attack: [{ clip: 'Angry_Stomp', at: 0.53 }], hit: FLINCH, death: [KNOCKED] },
  'meshy.enemies.ash_sapper': { hit: FLINCH, death: [KNOCKED] },
  'meshy.enemies.ash_lancer': { hit: FLINCH, death: [FALL_BACK, BACKWARDS] },
  'meshy.enemies.slag_brute': { death: [FALL_BACK, KNOCKED] },
  'meshy.enemies.slag_foreman': ELITE,
  'meshy.enemies.ash_broodback': ELITE,
  'meshy.enemies.graft_tender': ELITE,
};

/**
 * Which alternate an instance uses in each category: 0 is the base clip, 1.. index the variant list. Hashed
 * apart from the walker skin pick, so every skin shows every clip.
 */
export function pickVariant(id: number, options: number, category: keyof Variants): number {
  const salt = category === 'attack' ? 0x2545f491 : category === 'hit' ? 0x6c8e9cf5 : 0x1b873593;
  let h = Math.imul((id + 1) ^ salt, 0x9e3779b1) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
  return (h >>> 16) % (options + 1);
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
