import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { REFINERY } from '../src/content/level';
import { bevelRadius, boxMatrix, chamferData, edgeIndex, edgeWidths, isSolid } from '../src/render/boxForm';
import { PILE_MAX, planGround } from '../src/render/groundDecor';
import { planDecals } from '../src/render/levelDecals';
import { HEADROOM, MAX_PROUD, planKit } from '../src/render/wallKit';
import { inZones, isFree, makeSite } from '../src/render/wallPlan';
import { planSignFrames, standsFree } from '../src/render/signFrames';

const widths = edgeWidths(REFINERY.boxes);
const boxAt = (id: string) => {
  const i = REFINERY.boxes.findIndex((b) => b.id === id);
  return { b: REFINERY.boxes[i]!, w: widths[i]! };
};

describe('chamfered level boxes', () => {
  it('stays inside the box and closed, whichever edges are cut', () => {
    for (const pattern of [0xfff, 0x001, 0x5a5, 0x0f0]) {
      const w = Array.from({ length: 12 }, (_, i) => (pattern & (1 << i) ? 0.06 : 0));
      const size = { x: 2, y: 1, z: 0.5 };
      const d = chamferData(size, w);
      for (let i = 0; i < d.position.length; i += 3) {
        expect(Math.abs(d.position[i]!)).toBeLessThanOrEqual(size.x / 2 + 1e-9);
        expect(Math.abs(d.position[i + 1]!)).toBeLessThanOrEqual(size.y / 2 + 1e-9);
        expect(Math.abs(d.position[i + 2]!)).toBeLessThanOrEqual(size.z / 2 + 1e-9);
      }
      // closed and facing out: area vectors cancel, and the volume is the box less a sliver per cut edge
      const area = new THREE.Vector3();
      let volume = 0;
      const v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] as const;
      for (let t = 0; t < d.index.length; t += 3) {
        for (let k = 0; k < 3; k++) v[k]!.fromArray(d.position, d.index[t + k]! * 3);
        volume += v[0].dot(v[1].clone().cross(v[2])) / 6;
        area.add(v[1].clone().sub(v[0]).cross(v[2].clone().sub(v[0])));
      }
      expect(area.length()).toBeLessThan(1e-9);
      expect(volume).toBeLessThanOrEqual(1 + 1e-9);
      expect(volume).toBeGreaterThan(0.95);
    }
  });

  it('leaves seams and wall feet sharp and cuts exposed edges', () => {
    // edge along x, top (+y), north or south side: axis 0, sb = y, sc = z
    const pad = boxAt('floor_pad');
    expect(pad.w[edgeIndex(0, 1, -1)]).toBe(0);
    const wall = boxAt('wall_yard_w_0');
    // axis 2 runs along the wall: sb = x, sc = y
    expect(wall.w[edgeIndex(2, 1, -1)]).toBe(0);
    expect(wall.w[edgeIndex(2, 1, 1)]).toBeCloseTo(bevelRadius(wall.b));
    const cover = boxAt('cover_c_machine');
    expect(cover.w[edgeIndex(0, 1, 1)]).toBeGreaterThan(0.03);
    expect(cover.w[edgeIndex(0, -1, 1)]).toBe(0);
    // flush under the handrail, and where the ramp meets the deck
    const deck = boxAt('deck_yard');
    for (const x of [-1, 1]) expect(deck.w[edgeIndex(2, x, 1)]).toBe(0);
    for (const z of [-1, 1]) expect(deck.w[edgeIndex(0, 1, z)]).toBe(0);
  });
});

describe('level dressing', () => {
  const site = makeSite(REFINERY);
  const kit = planKit(site);
  const ground = planGround(site);

  it('is the same every time', () => {
    expect(planKit(makeSite(REFINERY))).toEqual(kit);
  });

  it('never stands far out from a wall at body height', () => {
    const solids = REFINERY.boxes.filter(isSolid).map((b) => ({ b, inv: boxMatrix(b).invert() }));
    const p = new THREE.Vector3();
    const reach = (x: number, y: number, z: number): number => {
      let best = Infinity;
      for (const s of solids) {
        p.set(x, y, z).applyMatrix4(s.inv);
        if (Math.abs(p.y) > s.b.size.y / 2 + 0.3) continue;
        best = Math.min(best, Math.hypot(Math.max(0, Math.abs(p.x) - s.b.size.x / 2), Math.max(0, Math.abs(p.z) - s.b.size.z / 2)));
      }
      return best;
    };
    for (const q of kit.pieces) {
      const floor = Math.max(0, q.y0);
      if (q.y - q.h / 2 >= floor + HEADROOM - 0.4 || q.h <= 0.36) continue;
      const c = Math.cos(q.yaw), s = Math.sin(q.yaw);
      for (const u of [-0.45, 0, 0.45]) {
        for (const v of [-0.5, 0.5]) {
          const lx = u * q.w, lz = v * q.d;
          const d = reach(q.x + c * lx + s * lz, floor + 1, q.z - s * lx + c * lz);
          expect(d, `${q.mat} ${q.shape} at ${q.x.toFixed(1)},${q.y.toFixed(1)},${q.z.toFixed(1)}`).toBeLessThanOrEqual(MAX_PROUD + 0.05);
        }
      }
    }
  });

  it('hangs nothing through a sign, a prop or another box, at any height', () => {
    const hung = kit.pieces.filter((q) => q.hung);
    expect(hung.length).toBeGreaterThan(1000);
    const hit: string[] = [];
    for (const q of hung) {
      const onEnd = Math.abs(Math.abs(q.roll) - Math.PI / 2) < 0.1;
      const along = onEnd ? q.h : q.w, tall = onEnd ? q.w : q.h;
      const c = Math.cos(q.yaw), s = Math.sin(q.yaw);
      const rows = Math.max(1, Math.ceil(tall / 0.5));
      for (const u of [-0.45, 0, 0.45]) {
        for (let r = 0; r <= rows; r++) {
          const lx = u * along, lz = q.d / 2;
          const y = q.y + (r / rows - 0.5) * tall * 0.94;
          if (!isFree(site, q.x + c * lx + s * lz, y, q.z - s * lx + c * lz)) hit.push(`${q.mat} at ${q.x.toFixed(1)},${y.toFixed(1)},${q.z.toFixed(1)}`);
        }
      }
    }
    expect(hit).toEqual([]);
  });

  it('keeps ground banks low', () => {
    expect(ground.piles.length).toBeGreaterThan(100);
    for (const pile of ground.piles) {
      const foot = Math.min(...pile.rows.flatMap((r) => r.filter((_, i) => i % 3 === 1)));
      for (const r of pile.rows) for (let i = 1; i < r.length; i += 3) expect(r[i]! - foot).toBeLessThanOrEqual(PILE_MAX + 0.03);
    }
  });

  it('paints no floor marks over hazards, caches, pickups or the pads', () => {
    const floor = planDecals(site, []).filter((q) => q.ny === 1);
    expect(floor.length).toBeGreaterThan(200);
    for (const q of floor) for (let i = 0; i < 12; i += 3) expect(inZones(site.play, q.p[i]!, q.p[i + 1]!, q.p[i + 2]!)).toBe(false);
  });
});

describe('sign frames', () => {
  const pieces = planSignFrames(REFINERY);
  const beside = (x: number, z: number, y: number, reach: number) =>
    REFINERY.boxes.some((b) => b.mat !== 'invisible' && Math.abs(x - b.pos.x) < b.size.x / 2 + reach && Math.abs(z - b.pos.z) < b.size.z / 2 + reach && Math.abs(y - b.pos.y) < b.size.y / 2);

  it('holds up every free-standing sign', () => {
    const free = REFINERY.signs.filter((s) => standsFree(REFINERY, s));
    expect(free.length).toBeGreaterThan(5);
    for (const s of free) {
      const mine = pieces.filter((p) => Math.hypot(p.x - s.pos.x, p.z - s.pos.z) < 9 && Math.abs(p.yaw - s.yaw) < 1e-6);
      const uprights = mine.filter((p) => p.w === p.d && p.h > s.height * 0.9);
      const beams = mine.filter((p) => p.h === 0.14 && p.w > s.width);
      expect(uprights.length === 2 || beams.length === 2, s.lines[0]).toBe(true);
    }
  });

  it('puts no post where one could walk through it', () => {
    // the uplink sign stands on the platform's far rim, behind the uplink
    const feet = pieces.filter((p) => p.w === 0.32 && p.z > -230);
    expect(feet.length).toBeGreaterThan(0);
    for (const f of feet) expect(beside(f.x, f.z, f.y + 1.5, 0.3), `${f.x.toFixed(1)}, ${f.z.toFixed(1)}`).toBe(true);
  });

  it('has no sign facing into the wall it hangs on', () => {
    for (const s of REFINERY.signs) expect(beside(s.pos.x + Math.sin(s.yaw) * 0.6, s.pos.z + Math.cos(s.yaw) * 0.6, s.pos.y, 0), s.lines[0]).toBe(false);
  });
});
