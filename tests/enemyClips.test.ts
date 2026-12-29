import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ASSETS } from '../src/content/assets';
import { BORROWS, CLIP_VARIANTS, pickVariant, retargetClip } from '../src/render/enemyClips';

/** Animation names from the JSON chunk of a shipped GLB. */
function clipNames(asset: string): Set<string> {
  const b = readFileSync(`public/assets/${ASSETS[asset]!.file}`);
  const json = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString('utf8')) as { animations?: { name: string }[] };
  return new Set((json.animations ?? []).map((a) => a.name));
}

describe('enemy clip variants', () => {
  it('only names clips that the rig (or the rig it borrows from) ships', () => {
    for (const [asset, v] of Object.entries(CLIP_VARIANTS)) {
      const own = clipNames(asset);
      const lent = BORROWS[asset] ? clipNames(BORROWS[asset]!.from) : new Set<string>();
      const names = [...(v.attack ?? []).map((a) => a.clip), ...(v.hit ?? []), ...(v.death ?? []).map((d) => d.clip), ...(v.walk ?? []).map((g) => g.clip), ...(v.run ?? []).map((g) => g.clip)];
      expect(names.filter((n) => !own.has(n) && !lent.has(n)), asset).toEqual([]);
    }
  });

  it('has every death variant down before the corpse fades', () => {
    // Clip seconds until the head is on the ground, measured from the shipped clips.
    const down: Record<string, number> = { Shot_and_Fall_Forward: 1.66, Shot_and_Fall_Backward: 2.22, dying_backwards: 1.21, Knock_Down: 0.92, Shot_and_Slow_Fall_Backward: 2.71, Fall_Dead_from_Abdominal_Injury: 2.04 };
    for (const v of Object.values(CLIP_VARIANTS))
      for (const d of v.death ?? []) expect(down[d.clip]! / d.speed, d.clip).toBeLessThanOrEqual(1.4);
  });

  it('picks the same clip for the same id and uses every option', () => {
    const seen = new Set<number>();
    for (let id = 0; id < 200; id++) {
      expect(pickVariant(id, 3, 'death')).toBe(pickVariant(id, 3, 'death'));
      seen.add(pickVariant(id, 3, 'death'));
    }
    expect([...seen].sort()).toEqual([0, 1, 2, 3]);
    expect(pickVariant(7, 0, 'hit')).toBe(0);
  });

  it('retargets a joint relative to its own rest pose and scales the hips travel', () => {
    const rig = (turn: number, height: number) => {
      const root = new THREE.Group();
      const hips = new THREE.Object3D();
      hips.name = 'Hips';
      hips.position.set(0, height, 0);
      hips.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), turn);
      root.add(hips);
      return root;
    };
    const from = rig(0.1, 1);
    const to = rig(0.3, 2);
    const clip = new THREE.AnimationClip('c', 1, [
      new THREE.QuaternionKeyframeTrack('Hips.quaternion', [0], new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.5).toArray()),
      new THREE.VectorKeyframeTrack('Hips.position', [0], [0, 0.5, 0.2]),
    ]);
    const [rot, pos] = retargetClip(clip, from, to).tracks;
    const q = new THREE.Quaternion().fromArray(rot!.values);
    expect(2 * Math.acos(q.w)).toBeCloseTo(0.7, 5); // 0.4 of motion on top of the 0.3 rest
    expect([...pos!.values].map((v) => +v.toFixed(3))).toEqual([0, 1, 0.4]);
  });
});
