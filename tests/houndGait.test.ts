import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { HOUND_GAITS, houndGait, houndLegs, type HoundGait } from '../src/render/houndGait';
import { houndRig } from './houndRig';

const BREEDS = ['meshy.enemies.slag_hound', 'meshy.enemies.root_hound'] as const;
const GAITS = ['walk', 'run'] as const;
const SOURCE = { walk: 'wolf_walk_forward', run: 'wolf_run_fight_forward' } as const;
const FRAMES = 96;

interface Built {
  rig: Awaited<ReturnType<typeof houndRig>>;
  made: Record<'walk' | 'run', HoundGait>;
  before: Map<string, string>;
  rest: number[];
}
const built = new Map<string, Built>();
const dump = (c: THREE.AnimationClip) => JSON.stringify(c.tracks.map((t) => [t.name, Array.from(t.times), Array.from(t.values)]));
const pose = (root: THREE.Object3D) => {
  const out: number[] = [];
  root.traverse((o) => out.push(...o.position.toArray(), ...o.quaternion.toArray(), ...o.scale.toArray()));
  return out;
};

beforeAll(async () => {
  for (const asset of BREEDS) {
    const rig = await houndRig(asset);
    rig.root.updateMatrixWorld(true);
    const before = new Map([...rig.clips].map(([n, c]) => [n, dump(c)]));
    const rest = pose(rig.root);
    const made = {
      walk: houndGait('walk', rig.root, rig.clips.get(SOURCE.walk)!, HOUND_GAITS[asset]!.walk),
      run: houndGait('run', rig.root, rig.clips.get(SOURCE.run)!, HOUND_GAITS[asset]!.run),
    };
    built.set(asset, { rig, made, before, rest });
  }
});

/** Every leg's joint positions over one cycle of a clip: [frame][leg][joint]. */
function walkThrough(root: THREE.Object3D, clip: THREE.AnimationClip): THREE.Vector3[][][] {
  const mixer = new THREE.AnimationMixer(root);
  mixer.clipAction(clip).play();
  const legs = houndLegs(root);
  const frames = Array.from({ length: FRAMES }, (_, i) => {
    mixer.setTime((i / FRAMES) * clip.duration);
    root.updateMatrixWorld(true);
    return legs.map((l) => l.bones.map((b) => b.getWorldPosition(new THREE.Vector3())));
  });
  mixer.stopAllAction();
  mixer.uncacheRoot(root);
  root.updateMatrixWorld(true);
  return frames;
}
/** Paw bone heights with the rig standing at rest: the floor, as the paws see it. */
function standing(root: THREE.Object3D): number[] {
  root.updateMatrixWorld(true);
  return houndLegs(root).map((l) => l.bones.at(-1)!.getWorldPosition(new THREE.Vector3()).y);
}
const fold = (p: THREE.Vector3[], j: number): number => {
  const a = Math.atan2(p[j]!.y - p[j - 1]!.y, p[j]!.z - p[j - 1]!.z);
  const b = Math.atan2(p[j + 1]!.y - p[j]!.y, p[j + 1]!.z - p[j]!.z);
  return Math.atan2(Math.sin(b - a), Math.cos(b - a));
};

describe.each(BREEDS)('hound gaits: %s', (asset) => {
  it('finds four legs', () => {
    expect(houndLegs(built.get(asset)!.rig.root).map((l) => l.index)).toEqual([0, 1, 2, 3]);
  });

  it('leaves the shipped clips and the rig as they were', () => {
    const b = built.get(asset)!;
    for (const [name, clip] of b.rig.clips) expect(dump(clip), name).toBe(b.before.get(name));
    pose(b.rig.root).forEach((v, i) => expect(v).toBeCloseTo(b.rest[i]!, 6));
  });

  it.each(GAITS)('%s loops without a seam or a jump', (gait) => {
    const b = built.get(asset)!;
    const { clip } = b.made[gait];
    for (const t of clip.tracks) {
      const n = t.getValueSize();
      expect(Array.from(t.values.slice(-n)), t.name).toEqual(Array.from(t.values.slice(0, n)));
    }
    const frames = walkThrough(b.rig.root, clip);
    frames.forEach((f, i) => {
      const next = frames[(i + 1) % FRAMES]!;
      f.forEach((leg, k) => leg.forEach((p, j) => expect(p.distanceTo(next[k]![j]!), `frame ${i} leg ${k} joint ${j}`).toBeLessThan(0.2)));
    });
  });

  it.each(GAITS)('%s keeps the paws on the floor, not through it', (gait) => {
    const b = built.get(asset)!;
    const floor = standing(b.rig.root);
    const style = HOUND_GAITS[asset]![gait];
    walkThrough(b.rig.root, b.made[gait].clip).forEach((f, i) => {
      f.forEach((leg, k) => {
        const above = leg.at(-1)!.y - floor[k]!;
        expect(above, `frame ${i} leg ${k}`).toBeGreaterThan(-0.015);
        // carrying weight: down on the floor
        const u = (((i / FRAMES - style.steps[k]!) % 1) + 1) % 1;
        if (u < style.duty[k < 2 ? 0 : 1] * 0.7) expect(above, `stance, frame ${i} leg ${k}`).toBeLessThan(0.04);
      });
    });
  });

  it('keeps a walking hound on at least two paws', () => {
    const b = built.get(asset)!;
    const floor = standing(b.rig.root);
    walkThrough(b.rig.root, b.made.walk.clip).forEach((f, i) => expect(f.filter((leg, k) => leg.at(-1)!.y - floor[k]! < 0.04).length, `frame ${i}`).toBeGreaterThanOrEqual(2));
  });

  it.each(GAITS)('%s moves a planted paw back at its ground speed', (gait) => {
    const b = built.get(asset)!;
    const style = HOUND_GAITS[asset]![gait];
    const { clip, speed } = b.made[gait];
    const frames = walkThrough(b.rig.root, clip);
    for (let k = 0; k < 4; k++) {
      // from early to late stance, clear of touchdown and lift-off
      const duty = style.duty[k < 2 ? 0 : 1];
      const from = Math.ceil((style.steps[k]! + duty * 0.15) * FRAMES);
      const to = Math.floor((style.steps[k]! + duty * 0.7) * FRAMES);
      const moved = frames[from % FRAMES]![k]!.at(-1)!.z - frames[to % FRAMES]![k]!.at(-1)!.z;
      const meant = (speed * (to - from) * clip.duration) / FRAMES;
      expect(moved / meant, `leg ${k}`).toBeGreaterThan(0.85);
      expect(moved / meant, `leg ${k}`).toBeLessThan(1.15);
    }
  });

  it.each(GAITS)('%s never folds a knee, hock or elbow backwards', (gait) => {
    const b = built.get(asset)!;
    b.rig.root.updateMatrixWorld(true);
    const rest = houndLegs(b.rig.root).map((l) => l.bones.map((x) => x.getWorldPosition(new THREE.Vector3())));
    walkThrough(b.rig.root, b.made[gait].clip).forEach((f, i) => {
      f.forEach((leg, k) => {
        // below the shoulder or hip (which swings freely): a front chain of six starts with a collar bone
        for (let j = k >= 2 && leg.length >= 6 ? 2 : 1; j < leg.length - 1; j++) {
          const was = fold(rest[k]!, j);
          // joints that stand clearly bent keep to their side
          if (Math.abs(was) > 0.6) expect(fold(leg, j) * Math.sign(was), `frame ${i} leg ${k} joint ${j}`).toBeGreaterThan(-0.05);
        }
      });
    });
  });
});

describe('hound gaits', () => {
  it.each(GAITS)('%s differs between the breeds, and from the shipped clip', (gait) => {
    const paws = (asset: string, clip: THREE.AnimationClip) => {
      const { rig } = built.get(asset)!;
      const floor = standing(rig.root);
      // which paws are down, frame by frame: the footfall pattern
      return walkThrough(rig.root, clip).map((f) => f.map((leg, k) => (leg.at(-1)!.y - floor[k]! < 0.05 ? 1 : 0)));
    };
    const apart = (a: number[][], b: number[][]) => a.reduce((n, f, i) => n + f.filter((v, k) => v !== b[i]![k]).length, 0) / (FRAMES * 4);
    const [slag, root] = BREEDS.map((a) => paws(a, built.get(a)!.made[gait].clip));
    expect(apart(slag!, root!)).toBeGreaterThan(0.1);
    for (const asset of BREEDS) expect(apart(paws(asset, built.get(asset)!.made[gait].clip), paws(asset, built.get(asset)!.rig.clips.get(SOURCE[gait])!)), asset).toBeGreaterThan(0.1);
  });
});
