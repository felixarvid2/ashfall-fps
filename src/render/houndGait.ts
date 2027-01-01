/**
 * Each hound breed's own walk and run, made at load from the wolf clips both ship. The trunk, neck and tail are the
 * source clip re-shaped per breed; every leg plays the source leg's joint curves on its own footfall, and is then
 * bent the last bit (in the side plane) so the paw stands on the floor and travels back at the ground speed.
 * Rendering only.
 */
import * as THREE from 'three';
import type { Curve } from './posture';

export interface GaitStyle {
  /** Which shipped clip the joint curves come from. */
  from: 'walk' | 'run';
  /** Seconds per stride and the ground speed (m/s) at which the paws stay planted. */
  period: number;
  speed: number;
  /** Touchdown of [left hind, right hind, left fore, right fore] as a fraction of the stride. */
  steps: readonly [number, number, number, number];
  /** Share of the stride a paw is down: [hind, fore]. */
  duty: readonly [number, number];
  /** Paw lift in swing (m): [hind, fore]. */
  lift: readonly [number, number];
  /** Where the middle of a paw's stance is, forward (m) of where it stands at rest: [hind, fore]. */
  place: readonly [number, number];
  /** How much of the source's joint and trunk motion is kept. */
  legGain: number;
  trunkGain: number;
  /** Where the source trunk is in its own cycle when this stride starts, after the source's left hind touchdown. */
  trunkShift: number;
  /** Height of the body (m) against the rest pose; negative crouches. */
  height: (phase: number) => number;
  /** Turns about the model's axes (+ bows forward, yaw, roll) laid on the trunk. Missing bones are skipped. */
  trunk: Readonly<Record<string, Curve>>;
  /** A leg that barely bends: index into `steps`. */
  stiff?: number;
}

const TAU = Math.PI * 2;
const wave = (t: number, lag = 0, beats = 1): number => Math.sin((t * beats - lag) * TAU);
/** A soft bump of width `w` around phase `at`. */
const bump = (t: number, at: number, w: number): number => {
  const d = Math.abs(((((t - at) % 1) + 1.5) % 1) - 0.5);
  return d < w ? Math.cos((d / w) * (Math.PI / 2)) ** 2 : 0;
};
const turn = (pitch: (t: number) => number, yaw: (t: number) => number = () => 0, roll: (t: number) => number = () => 0): Curve => (t) => [pitch(t), yaw(t), roll(t)];
const c = (v: number) => () => v;

/** Heavy, burnt and uneven: a lurching gallop that lands on its chest, a stalking trudge; the right hind is stiff. */
const SLAG: { walk: GaitStyle; run: GaitStyle } = {
  run: {
    from: 'run',
    period: 0.5,
    speed: 7.3,
    steps: [0, 0.09, 0.44, 0.68],
    duty: [0.21, 0.26],
    lift: [0.3, 0.26],
    place: [-0.08, -0.05],
    legGain: 0.75,
    trunkGain: 0.7,
    trunkShift: 0,
    // thrown up off the hind legs, then dropping hard onto the forehand
    height: (t) => -0.04 + 0.08 * bump(t, 0.3, 0.3) - 0.09 * bump(t, 0.64, 0.24),
    trunk: {
      spine2: turn((t) => -0.07 * bump(t, 0.22, 0.3) + 0.13 * bump(t, 0.66, 0.28), c(0), (t) => 0.06 * wave(t, 0.1)),
      spine_04: turn((t) => 0.08 * bump(t, 0.68, 0.24), c(0), (t) => -0.04 * wave(t, 0.1)),
      neck1: turn((t) => 0.2 + 0.14 * bump(t, 0.75, 0.25) - 0.08 * bump(t, 0.3, 0.3)),
      head: turn((t) => -0.08 - 0.12 * bump(t, 0.82, 0.22), c(0), (t) => 0.09 * bump(t, 0.7, 0.3)),
    },
    stiff: 1,
  },
  walk: {
    from: 'walk',
    period: 0.9,
    speed: 1.2,
    steps: [0, 0.56, 0.22, 0.74],
    duty: [0.62, 0.66],
    lift: [0.1, 0.11],
    place: [-0.08, -0.05],
    legGain: 0.7,
    trunkGain: 0.6,
    trunkShift: 0,
    height: (t) => -0.07 - 0.025 * bump(t, 0.34, 0.2) - 0.012 * bump(t, 0.86, 0.2),
    trunk: {
      spine2: turn(c(0.04), c(0), (t) => 0.05 * wave(t, 0.05) + 0.04 * bump(t, 0.6, 0.25)),
      neck1: turn((t) => 0.34 + 0.07 * bump(t, 0.34, 0.25), (t) => 0.1 * wave(t, 0.2)),
      head: turn(c(-0.2), (t) => 0.06 * wave(t, 0.35)),
    },
    stiff: 1,
  },
};

/** Low and slinking: a long flat lope in diagonal pairs with a snaking back and a trailing tail; a creeping walk. */
const snake = (yaw: number, pitch: number, beats: number): Record<string, Curve> => ({
  hips: turn(c(0), (t) => -yaw * wave(t, 0, beats)),
  spine2: turn(c(0), (t) => yaw * 1.3 * wave(t, 0.12, beats)),
  chest: turn(c(0), (t) => yaw * 0.8 * wave(t, 0.3, beats), (t) => yaw * 0.5 * wave(t, 0.05, beats)),
  neck1: turn(c(pitch), (t) => -yaw * 1.2 * wave(t, 0.3, beats)),
  head: turn(c(-pitch * 0.75), (t) => -yaw * 0.6 * wave(t, 0.34, beats)),
  tail2: turn(c(-0.1), (t) => yaw * 1.6 * wave(t, 0.45, beats)),
  tail3: turn(c(-0.04), (t) => yaw * 1.8 * wave(t, 0.62, beats)),
  tail4: turn(c(0.03), (t) => yaw * 2 * wave(t, 0.78, beats)),
  tail_04: turn(c(0.04), (t) => yaw * 2 * wave(t, 0.94, beats)),
});
const ROOT: { walk: GaitStyle; run: GaitStyle } = {
  run: {
    from: 'run',
    period: 0.44,
    speed: 6.8,
    steps: [0, 0.5, 0.53, 0.03],
    duty: [0.28, 0.28],
    lift: [0.2, 0.17],
    place: [-0.08, -0.05],
    legGain: 0.45,
    trunkGain: 0.2,
    trunkShift: 0,
    height: (t) => -0.1 + 0.022 * wave(t, 0.18, 2),
    trunk: snake(0.11, 0.2, 1),
  },
  walk: {
    from: 'walk',
    period: 0.85,
    speed: 1.15,
    steps: [0, 0.5, 0.4, 0.9],
    duty: [0.66, 0.66],
    lift: [0.1, 0.09],
    place: [-0.08, -0.05],
    legGain: 0.6,
    trunkGain: 0.3,
    trunkShift: 0,
    height: (t) => -0.13 + 0.01 * wave(t, 0.1, 2),
    trunk: snake(0.07, 0.3, 1),
  },
};

export const HOUND_GAITS: Readonly<Record<string, { walk: GaitStyle; run: GaitStyle }>> = {
  'meshy.enemies.slag_hound': SLAG,
  'meshy.enemies.root_hound': ROOT,
};

export interface HoundGait {
  clip: THREE.AnimationClip;
  /** Ground speed (m/s) the clip matches at time scale 1. */
  speed: number;
}

export interface Leg {
  /** From the shoulder or hip down to the paw. */
  bones: THREE.Object3D[];
  /** 0..3: left hind, right hind, left fore, right fore. */
  index: number;
}

/** The four legs, found from the toe bones up to where the chain joins the trunk. */
export function houndLegs(root: THREE.Object3D): Leg[] {
  const legs: Leg[] = [];
  root.traverse((o) => {
    const m = /^(front|rear)toe([LR])$/i.exec(o.name);
    if (!m) return;
    const bones = [o];
    while (bones[0]!.parent && bones[0]!.parent.children.length === 1) bones.unshift(bones[0]!.parent);
    legs.push({ bones, index: (m[1]!.toLowerCase() === 'front' ? 2 : 0) + (m[2] === 'R' ? 1 : 0) });
  });
  return legs.sort((a, b) => a.index - b.index);
}

const SAMPLES = 48;
const mod1 = (x: number): number => ((x % 1) + 1) % 1;

/** The fold at joint `j` of a chain in the side plane: the next segment's angle against the one before. */
const bend = (p: readonly THREE.Vector3[], j: number): number => {
  const a = Math.atan2(p[j]!.y - p[j - 1]!.y, p[j]!.z - p[j - 1]!.z);
  const b = Math.atan2(p[j + 1]!.y - p[j]!.y, p[j + 1]!.z - p[j]!.z);
  return Math.atan2(Math.sin(b - a), Math.cos(b - a));
};

const wrapAngle = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
/** Angle of the line from `a` to `b` in the side plane (0 = forward, + = up). */
const lean = (a: THREE.Vector3, b: THREE.Vector3): number => Math.atan2(b.y - a.y, b.z - a.z);

/**
 * The clip for one gait of one rig. `root` must be in its rest pose, unturned, with the floor at y = 0 and the head
 * toward +Z (as makeSkinned returns it); it is left as it was.
 */
export function houndGait(name: string, root: THREE.Object3D, source: THREE.AnimationClip, style: GaitStyle): HoundGait {
  root.updateMatrixWorld(true);
  const nodes: THREE.Object3D[] = [];
  root.traverse((o) => nodes.push(o));
  const rest = nodes.map((o) => ({ o, p: o.position.clone(), q: o.quaternion.clone(), s: o.scale.clone() }));
  const byName = new Map(rest.map((r) => [r.o.name, r]));
  const legs = houndLegs(root);
  const restWorld = new Map(nodes.map((o) => [o, o.getWorldQuaternion(new THREE.Quaternion())]));
  const restAt = new Map(nodes.map((o) => [o, o.getWorldPosition(new THREE.Vector3())]));

  // the source, readable at any phase
  const tracks = source.tracks.flatMap((track) => {
    const dot = track.name.lastIndexOf('.');
    const bone = byName.get(track.name.slice(0, dot));
    // (createInterpolant is set by the track's constructor but missing from the typings)
    const make = track as unknown as { createInterpolant(): { evaluate(t: number): ArrayLike<number> } };
    return bone ? [{ track, bone: bone.o, kind: track.name.slice(dot + 1), read: make.createInterpolant() }] : [];
  });
  const at = (i: number, phase: number): ArrayLike<number> => tracks[i]!.read.evaluate(mod1(phase) * source.duration);
  const poseSource = (phase: number): void => {
    tracks.forEach((t, i) => {
      const v = at(i, phase);
      if (t.kind === 'quaternion') t.bone.quaternion.fromArray(v as number[]);
      else if (t.kind === 'position') t.bone.position.fromArray(v as number[]);
    });
    root.updateMatrixWorld(true);
  };

  // each source leg's touchdown (paw furthest ahead of its shoulder or hip) and lift-off, and every bone's mean turn
  const reach = legs.map(() => [] as number[]);
  const means = tracks.map(() => new THREE.Vector4());
  const rootMean = new Map<number, THREE.Vector3>();
  const tmp = new THREE.Vector3();
  const tmp2 = new THREE.Vector3();
  const q = new THREE.Quaternion();
  for (let i = 0; i < SAMPLES; i++) {
    poseSource(i / SAMPLES);
    legs.forEach((leg, k) => reach[k]!.push(leg.bones.at(-1)!.getWorldPosition(tmp).z - leg.bones[0]!.getWorldPosition(tmp2).z));
    tracks.forEach((t, k) => {
      if (t.kind === 'quaternion') {
        const m = means[k]!;
        q.copy(t.bone.quaternion);
        const sign = m.x * q.x + m.y * q.y + m.z * q.z + m.w * q.w < 0 ? -1 : 1;
        m.set(m.x + q.x * sign, m.y + q.y * sign, m.z + q.z * sign, m.w + q.w * sign);
      } else if (t.kind === 'position') {
        let p = rootMean.get(k);
        if (!p) rootMean.set(k, (p = new THREE.Vector3()));
        p.addScaledVector(t.bone.position, 1 / SAMPLES);
      }
    });
  }
  const meanQ = means.map((m) => new THREE.Quaternion(m.x, m.y, m.z, m.w).normalize());
  const down = reach.map((r) => r.indexOf(Math.max(...r)) / SAMPLES);
  const up = reach.map((r) => r.indexOf(Math.min(...r)) / SAMPLES);

  for (const r of rest) {
    r.o.position.copy(r.p);
    r.o.quaternion.copy(r.q);
  }
  root.updateMatrixWorld(true);
  const restJoints = legs.map((leg) => leg.bones.map((b) => b.getWorldPosition(new THREE.Vector3())));
  // `root` is the one bone the clips move; they carry it forward of the rest pose, and the paws' places go with it
  const carrier = byName.get('root')!.o;
  const travel = tracks.findIndex((t) => t.bone === carrier && t.kind === 'position');
  const ahead = carrier.parent!.localToWorld(rootMean.get(travel)!.clone()).z - carrier.getWorldPosition(new THREE.Vector3()).z;

  const joints = legs.map((leg) => leg.bones.map(() => new THREE.Vector3()));
  const times = Float32Array.from({ length: SAMPLES + 1 }, (_, i) => (i / SAMPLES) * style.period);
  const out = tracks.map((t) => new Float32Array((SAMPLES + 1) * (t.kind === 'quaternion' ? 4 : 3)));
  const euler = new THREE.Euler();
  const offset = new THREE.Quaternion();
  const parentQ = new THREE.Quaternion();
  const axis = new THREE.Vector3(1, 0, 0);
  /** Turns a bone by `angle` about the model's side axis (matrices must be current above it). */
  const pitchBone = (bone: THREE.Object3D, angle: number): void => {
    bone.parent!.getWorldQuaternion(parentQ);
    offset.setFromAxisAngle(axis, angle).multiply(parentQ);
    bone.quaternion.premultiply(parentQ.invert().multiply(offset));
  };
  /** Sets a bone to the source's turn at `phase`, with `gain` of its swing about the mean. */
  const take = (k: number, phase: number, gain: number): void => {
    const t = tracks[k]!;
    t.bone.quaternion.copy(meanQ[k]!).slerp(q.fromArray(at(k, phase) as number[]), gain);
  };
  const legBones = new Map<THREE.Object3D, number>();
  legs.forEach((leg, k) => leg.bones.forEach((b) => legBones.set(b, k)));

  for (let i = 0; i <= SAMPLES; i++) {
    const phase = (i % SAMPLES) / SAMPLES;
    for (const r of rest) {
      r.o.position.copy(r.p);
      r.o.quaternion.copy(r.q);
    }
    // where each leg is in its own step, and the matching moment of the source leg's step
    const step = legs.map((leg, k) => {
      const duty = style.duty[leg.index < 2 ? 0 : 1];
      const u = mod1(phase - style.steps[leg.index]!);
      const stance = u < duty;
      const s = stance ? u / duty : (u - duty) / (1 - duty);
      const stood = mod1(up[k]! - down[k]!) || 0.5;
      const src = stance ? down[k]! + stood * s : up[k]! + (1 - stood) * s;
      return { duty, stance, s, src };
    });
    tracks.forEach((t, k) => {
      const leg = legBones.get(t.bone);
      if (t.kind === 'quaternion') {
        if (leg === undefined) take(k, down[0]! + phase + style.trunkShift, style.trunkGain);
        else take(k, step[leg]!.src, style.legGain * (legs[leg]!.index === style.stiff ? 0.25 : 1));
      } else if (t.kind === 'position') t.bone.position.copy(rootMean.get(k)!);
    });
    // body height, given in metres
    root.updateMatrixWorld(true);
    carrier.getWorldPosition(tmp);
    tmp.y += style.height(phase);
    carrier.position.copy(carrier.parent!.worldToLocal(tmp));
    for (const [bone, curve] of Object.entries(style.trunk)) {
      const r = byName.get(bone);
      if (!r) continue;
      const [pitch, yaw, roll] = curve(phase);
      const world = restWorld.get(r.o)!;
      offset.setFromEuler(euler.set(pitch, yaw, roll, 'YXZ'));
      r.o.quaternion.multiply(q.copy(world).invert().multiply(offset).multiply(world));
    }
    root.updateMatrixWorld(true);

    legs.forEach((leg, k) => {
      const { duty, stance, s } = step[k]!;
      const n = leg.bones.length - 1;
      const paw = leg.bones[n]!;
      const home = restAt.get(paw)!;
      const fore = leg.index < 2 ? 0 : 1;
      // the paw's path over the floor: straight back while down, then lifted forward, matching speed at both ends
      const span = style.speed * style.period * duty;
      let z = span * (0.5 - s);
      let y = 0;
      /** 1 while the paw carries weight, 0 in the middle of its swing. */
      let flat = 1;
      if (!stance) {
        const slope = -style.speed * style.period * (1 - duty);
        const s2 = s * s, s3 = s2 * s;
        z = (2 * s3 - 3 * s2 + 1) * (-span / 2) + (s3 - 2 * s2 + s) * slope + (-2 * s3 + 3 * s2) * (span / 2) + (s3 - s2) * slope;
        y = style.lift[fore] * (leg.index === style.stiff ? 0.6 : 1) * Math.sin(Math.PI * s ** 0.8) ** 2;
        flat = 1 - Math.sin(Math.PI * s) ** 0.5;
      }
      const goal = tmp2.set(0, home.y + y, home.z + ahead + style.place[fore] + z);
      // Below the knee or elbow: the standing shape, taking on the source's fold as the paw swings.
      const upper = /clavicle/i.test(leg.bones[0]!.name) && n >= 5 ? 1 : 0;
      const knee = upper + 1;
      const fold = style.legGain * (leg.index === style.stiff ? 0.2 : 1) * (1 - 0.75 * flat);
      // (matrices are current: every turn below is followed by an update of what hangs from it)
      const at3 = (): THREE.Vector3[] => leg.bones.map((b, j) => joints[k]![j]!.setFromMatrixPosition(b.matrixWorld));
      const stood = at3().map((v) => v.clone());
      const folds: number[] = [];
      for (let j = knee + 1; j < n; j++) {
        const was = bend(restJoints[k]!, j);
        let want = was + wrapAngle(bend(stood, j) - was) * fold;
        // a joint with a clear fold at rest never folds the other way
        if (Math.abs(was) > 0.35) want = was > 0 ? Math.max(0.2, Math.min(2.4, want)) : Math.min(-0.2, Math.max(-2.4, want));
        folds.push(want);
      }
      // the paw may be further off than the folded leg reaches: then open those joints just far enough
      const span2 = (open: number): number => {
        let a = 0, y2 = 0, z2 = 0;
        for (let j = knee; j < n; j++) {
          if (j > knee) a += folds[j - knee - 1]! * (1 - open);
          const len = Math.hypot(stood[j + 1]!.y - stood[j]!.y, stood[j + 1]!.z - stood[j]!.z);
          y2 += len * Math.sin(a);
          z2 += len * Math.cos(a);
        }
        return Math.hypot(y2, z2);
      };
      const thigh = Math.hypot(stood[knee]!.y - stood[upper]!.y, stood[knee]!.z - stood[upper]!.z);
      const need = Math.hypot(goal.y - stood[upper]!.y, goal.z - stood[upper]!.z) * 1.04 - thigh;
      let lo = 0, hi = 0.85;
      if (span2(0) >= need) hi = 0;
      for (let it = 0; it < 16 && hi > 0; it++) {
        const mid = (lo + hi) / 2;
        if (span2(mid) < need) lo = mid;
        else hi = mid;
      }
      for (let j = knee + 1; j < n; j++) {
        const now = bend(at3(), j);
        pitchBone(leg.bones[j]!, -wrapAngle(folds[j - knee - 1]! * (1 - hi) - now));
        leg.bones[j]!.updateMatrixWorld(true);
      }
      // hip or shoulder and knee or elbow: solved so the paw meets its place, folding the way it does at rest
      const p = at3();
      const restFold = wrapAngle(lean(restJoints[k]![knee]!, restJoints[k]![n]!) - lean(restJoints[k]![upper]!, restJoints[k]![knee]!));
      const side = restFold < 0 ? -1 : 1;
      const root0 = p[upper]!;
      const l1 = Math.hypot(p[knee]!.y - root0.y, p[knee]!.z - root0.z);
      const l2 = Math.hypot(p[n]!.y - p[knee]!.y, p[n]!.z - p[knee]!.z);
      const dist = Math.hypot(goal.y - root0.y, goal.z - root0.z);
      const d = Math.max(Math.abs(l1 - l2) + 0.02 * l1, Math.min((l1 + l2) * 0.999, dist));
      const toward = lean(root0, goal);
      const open = Math.acos(Math.max(-1, Math.min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d))));
      const first = toward - side * open;
      const kz = root0.z + l1 * Math.cos(first), ky = root0.y + l1 * Math.sin(first);
      const second = Math.atan2(root0.y + d * Math.sin(toward) - ky, root0.z + d * Math.cos(toward) - kz);
      const a = wrapAngle(first - lean(root0, p[knee]!));
      // turning about +X lowers the angle, hence the signs
      pitchBone(leg.bones[upper]!, -a);
      leg.bones[upper]!.updateMatrixWorld(true);
      const q2 = at3();
      pitchBone(leg.bones[knee]!, -wrapAngle(second - lean(q2[knee]!, q2[n]!)));
      leg.bones[knee]!.updateMatrixWorld(true);
      // the paw lies flat while it carries weight and tips its toes down a little on the way forward
      paw.parent!.getWorldQuaternion(parentQ);
      offset.setFromAxisAngle(axis, stance ? 0 : 0.25 * Math.sin(Math.PI * s) ** 2);
      paw.quaternion.copy(parentQ).invert().multiply(offset).multiply(restWorld.get(paw)!);
      paw.updateMatrixWorld(true);
    });

    tracks.forEach((t, k) => {
      const values = out[k]!;
      if (t.kind === 'quaternion') {
        // keep neighbouring keys on one side, so the mixer takes the short way
        const q0 = t.bone.quaternion;
        const prev = (i - 1) * 4;
        const sign = i > 0 && values[prev]! * q0.x + values[prev + 1]! * q0.y + values[prev + 2]! * q0.z + values[prev + 3]! * q0.w < 0 ? -1 : 1;
        values.set([q0.x * sign, q0.y * sign, q0.z * sign, q0.w * sign], i * 4);
      } else if (t.kind === 'position') t.bone.position.toArray(values, i * 3);
      else t.bone.scale.toArray(values, i * 3);
    });
  }

  for (const r of rest) {
    r.o.position.copy(r.p);
    r.o.quaternion.copy(r.q);
    r.o.scale.copy(r.s);
  }
  root.updateMatrixWorld(true);
  const made = tracks.map((t, k) => new (t.track.constructor as new (name: string, times: Float32Array, values: Float32Array) => THREE.KeyframeTrack)(t.track.name, times, out[k]!));
  return { clip: new THREE.AnimationClip(name, style.period, made), speed: style.speed };
}
