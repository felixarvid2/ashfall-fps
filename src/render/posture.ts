/**
 * Carriage laid on top of the shipped clips, so skins and hounds that share files still move differently. Small
 * additive rotations of the spine, neck and head only: the legs and hips keep the clip's footfalls.
 */
import * as THREE from 'three';

/** Radians about the model's own axes: pitch + bows forward, yaw turns, roll tips sideways. */
export type Turn = readonly [pitch: number, yaw: number, roll: number];
export type Curve = (phase: number) => Turn;

export interface PostureStyle {
  /** Free-running layer: how the body is carried. */
  carry: { seconds: number; bones: Readonly<Record<string, Curve>> };
  /** Layer locked to the stride of the walk or run clip (a limp). */
  step?: Readonly<Record<string, Curve>>;
  /** Time scale of the idle clip. */
  idleRate?: number;
}

const TAU = Math.PI * 2;
const still = (pitch: number, yaw = 0, roll = 0): Curve => () => [pitch, yaw, roll];
const sway = (pitch: number, yaw: number, roll = 0, beats = 1): Curve => (t) => [pitch, Math.sin(t * TAU * beats) * yaw, Math.sin(t * TAU * beats) * roll];
/** Holds a value, then snaps to the next: twitching rather than swaying. `keys` are [phase, amount]. */
const jerk = (keys: readonly (readonly [number, number])[]) => (t: number): number => {
  let i = keys.length - 1;
  while (i > 0 && keys[i]![0] > t) i--;
  const [at, v] = keys[i]!;
  const prev = keys[(i + keys.length - 1) % keys.length]![1];
  return prev + (v - prev) * Math.min(1, (t - at) / 0.035);
};

const TWITCH_YAW = jerk([[0, 0], [0.13, 0.42], [0.2, -0.1], [0.47, -0.36], [0.55, 0.06], [0.81, 0.24], [0.87, 0]]);
const TWITCH_ROLL = jerk([[0, 0], [0.31, 0.3], [0.38, 0], [0.64, -0.24], [0.71, 0]]);
/** One dip of the upper body per stride, on the bad leg. */
const dip = (t: number): number => Math.max(0, Math.sin(t * TAU)) ** 2;

/** Bone names of the Meshy biped: Spine02 is the lowest of the three, Spine carries the shoulders. */
export const SKIN_POSTURE: Readonly<Record<string, PostureStyle>> = {
  // upright and slow, head held high and turning like a preacher's over a flock
  'meshy.enemies.smelter_priest': {
    idleRate: 0.65,
    carry: { seconds: 6, bones: { Spine02: still(-0.07), Spine: still(-0.06), neck: still(-0.08), Head: sway(-0.05, 0.3) } },
  },
  // leaning in, head thrust forward, never quite still
  'meshy.enemies.smelter_zealot': {
    idleRate: 1.7,
    carry: {
      seconds: 1.9,
      bones: {
        Spine02: still(0.16),
        Spine01: (t) => [0.12, TWITCH_YAW((t + 0.4) % 1) * 0.3, 0],
        neck: (t) => [-0.14, 0, TWITCH_ROLL(t) * 0.5],
        Head: (t) => [-0.16, TWITCH_YAW(t), TWITCH_ROLL(t)],
      },
    },
  },
  // heavy, bowed, favouring one leg
  'meshy.enemies.scorched_miner': {
    idleRate: 0.8,
    carry: { seconds: 4, bones: { Spine02: still(0.1), Spine: still(0.12), neck: still(0.1), Head: sway(0.12, 0.08) } },
    step: {
      Spine02: (t) => [dip(t) * 0.14, 0, dip(t) * 0.2],
      Spine: (t) => [0, 0, dip(t) * 0.07],
      Head: (t) => [dip(t) * 0.1, 0, -dip(t) * 0.16],
    },
  },
};

/** Hounds of one breed share their clips; each takes one of these ways of carrying its head and back. */
export const HOUND_POSTURES: readonly PostureStyle[] = [
  // nose to the ground
  { carry: { seconds: 2.6, bones: { neck1: sway(0.24, 0.16), head: sway(0.1, 0.1) } } },
  // head up, scanning
  { carry: { seconds: 3.4, bones: { neck1: sway(-0.2, 0.3), head: sway(-0.08, 0.22) } } },
  // head cocked, shoulders tipped one way
  { carry: { seconds: 2.1, bones: { spine2: still(0, 0, 0.05), neck1: sway(0.06, 0.08), head: still(0, 0.12, 0.28) } } },
  // swinging side to side
  { carry: { seconds: 1.3, bones: { spine2: sway(0, 0.04, 0.04), neck1: sway(0.08, -0.26), head: sway(0, -0.14, 0.08) } } },
];

/** Gait clips that hold more than one stride, or start mid-stride: [strides, phase of the first left footfall]. */
const STRIDES: Readonly<Record<string, readonly [number, number]>> = {
  Unsteady_Walk_inplace: [3, 0.08],
  Run_02: [1, 0.68],
};

/** Where in a stride (0..1, from the left footfall) a gait clip is, given its own phase. */
export function stridePhase(clip: string, phase: number): number {
  const [strides, first] = STRIDES[clip] ?? [1, 0];
  return ((((phase - first) * strides) % 1) + 1) % 1;
}

const SAMPLES = 48;

/**
 * An additive clip for this rig. Offsets are given about the model's axes and turned into each bone's own frame,
 * so call it while the rig is still in its rest pose and unturned. Missing bones are skipped.
 */
export function postureClip(name: string, root: THREE.Object3D, seconds: number, bones: Readonly<Record<string, Curve>>): THREE.AnimationClip {
  root.updateMatrixWorld(true);
  const tracks: THREE.KeyframeTrack[] = [];
  const times = Float32Array.from({ length: SAMPLES + 1 }, (_, i) => (i / SAMPLES) * seconds);
  const world = new THREE.Quaternion();
  const turn = new THREE.Quaternion();
  const euler = new THREE.Euler();
  for (const [bone, curve] of Object.entries(bones)) {
    const node = root.getObjectByName(bone);
    if (!node) continue;
    node.getWorldQuaternion(world);
    const back = world.clone().invert();
    const values = new Float32Array((SAMPLES + 1) * 4);
    for (let i = 0; i <= SAMPLES; i++) {
      const [pitch, yaw, roll] = curve((i % SAMPLES) / SAMPLES);
      turn.setFromEuler(euler.set(pitch, yaw, roll, 'YXZ'));
      turn.premultiply(back).multiply(world).toArray(values, i * 4);
    }
    tracks.push(new THREE.QuaternionKeyframeTrack(`${bone}.quaternion`, times, values));
  }
  return new THREE.AnimationClip(name, seconds, tracks, THREE.AdditiveAnimationBlendMode);
}
