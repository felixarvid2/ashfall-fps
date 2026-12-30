import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { REFINERY } from '../src/content/level';
import type { BoxDef } from '../src/content/levelTypes';
import { boxMatrix, isSolid } from '../src/render/boxForm';
import { CLEAT, VAULT_CLEAR, dropEdges, isContainer, isRamp, planEdges, raisedDecks, slopeOf } from '../src/render/edgeKit';
import { PILE_MAX } from '../src/render/groundDecor';
import { pieceGeometry } from '../src/render/levelDressing';
import { HEADROOM, planKit, type Piece } from '../src/render/wallKit';
import { inZones, makeSite } from '../src/render/wallPlan';

const site = makeSite(REFINERY);
const plan = planEdges(site);
const geos = plan.pieces.map((p) => {
  const g = pieceGeometry(p, 3, p.mat === 'concrete' || p.mat === 'ash');
  g.computeBoundingBox();
  return { p, g, box: g.boundingBox! };
});

/** Pieces whose centre lies within `pad` of the box, in the box's own frame. */
function around(b: BoxDef, pad: number): Piece[] {
  const inv = boxMatrix(b).invert(), v = new THREE.Vector3();
  return plan.pieces.filter((p) => {
    v.set(p.x, p.y, p.z).applyMatrix4(inv);
    return Math.abs(v.x) <= b.size.x / 2 + pad && Math.abs(v.y) <= b.size.y / 2 + pad && Math.abs(v.z) <= b.size.z / 2 + pad;
  });
}

const ramps = REFINERY.boxes.filter(isRamp);
const decks = raisedDecks(site);

describe('edge kit', () => {
  it('is the same every time', () => {
    expect(planEdges(makeSite(REFINERY))).toEqual(plan);
  });

  it('dresses every ramp', () => {
    expect(ramps.length).toBeGreaterThan(20);
    for (const r of ramps) expect(around(r, 0.5).length, r.id).toBeGreaterThan(6);
  });

  it('finds the raised decks and dresses each open edge', () => {
    const ids: string[] = decks.map((b) => b.id ?? '');
    for (const id of ['deck_yard', 'platform_relay', 'platform_relay_notch_w', 'deck_vault_w', 'deck_vault_e', 'deck_vault_cross', 'dune_a']) expect(ids).toContain(id);
    expect(ids.some((id) => /rail|col_|cover|ceil|wall/.test(id))).toBe(false);
    for (const b of decks) {
      // a small dune can be ringed by its own ramps
      const edges = dropEdges(site, b);
      if (edges.length) expect(around(b, 0.4).length, b.id).toBeGreaterThan(0);
      else expect(b.mat, b.id).toBe('ash');
    }
  });

  it('fits out every container', () => {
    const blocks = REFINERY.boxes.filter((b) => isContainer(b, REFINERY.boxes));
    expect(blocks.map((b) => b.id)).toContain('cover_b_container');
    for (const b of blocks) {
      expect(around(b, 0.2).length, b.id).toBeGreaterThan(20);
    }
    // nothing to stand on or hide behind that the colliders do not have
    const inv = blocks.map((b) => boxMatrix(b).invert()), v = new THREE.Vector3();
    for (const { p, g } of geos) {
      const own = blocks.filter((b, i) => {
        v.set(p.x, p.y, p.z).applyMatrix4(inv[i]!);
        return Math.abs(v.x) <= b.size.x / 2 + 0.1 && Math.abs(v.y) <= b.size.y / 2 && Math.abs(v.z) <= b.size.z / 2 + 0.1;
      });
      if (!own.length) continue;
      const a = g.getAttribute('position');
      const top = Math.max(...own.map((b) => b.pos.y + b.size.y / 2));
      for (let i = 0; i < a.count; i++) {
        expect(a.getY(i)).toBeLessThanOrEqual(top + 0.035);
        const near = own.some((b) => {
          v.fromBufferAttribute(a, i).applyMatrix4(inv[blocks.indexOf(b)]!);
          return Math.abs(v.x) <= b.size.x / 2 + 0.12 && Math.abs(v.z) <= b.size.z / 2 + 0.12;
        });
        expect(near).toBe(true);
      }
    }
  });

  it('keeps cleats and everything else on a steel tread flat', () => {
    let cleats = 0;
    for (const r of ramps.filter((b) => b.mat !== 'ash')) {
      const inv = boxMatrix(r).invert();
      for (const p of around(r, 0.3)) {
        const local = pieceGeometry(p, 3, false).applyMatrix4(inv);
        local.computeBoundingBox();
        const bb = local.boundingBox!;
        const over = bb.max.y - r.size.y / 2;
        // what spans the tread (not the joint plates, which lie level)
        if (p.tilt !== r.pitch || bb.min.x > r.size.x / 2 - 0.05 || bb.max.x < -r.size.x / 2 + 0.05) continue;
        expect(over, r.id).toBeLessThanOrEqual(CLEAT + 0.006);
        if (p.w > r.size.x - 0.5 && over > 0) {
          cleats++;
          expect(bb.min.y - r.size.y / 2, r.id).toBeLessThanOrEqual(0);
        }
      }
    }
    expect(cleats).toBeGreaterThan(80);
  });

  it('keeps dune rubble ankle high on the walkable slope', () => {
    for (const r of ramps.filter((b) => b.mat === 'ash')) {
      const s = slopeOf(r), inv = boxMatrix(r).invert();
      for (const p of around(r, 0.5)) {
        const local = pieceGeometry(p, 3, false).applyMatrix4(inv);
        const a = local.getAttribute('position');
        for (let i = 0; i < a.count; i++) {
          if (Math.abs(a.getX(i)) < s.w / 2 - 0.05 && Math.abs(a.getZ(i)) < s.len / 2) expect(a.getY(i) - s.half, r.id).toBeLessThanOrEqual(PILE_MAX);
        }
      }
    }
  });

  it('lays nothing flat where play markers are, at any height', () => {
    const hit: string[] = [];
    for (const { p, box } of geos) {
      // what hangs under a deck slab is out of sight from the markers on top of it
      const hidden = decks.some((d) => d.size.y <= 0.5 && box.max.y <= d.pos.y - d.size.y / 2 + 0.006 && Math.abs(p.x - d.pos.x) < d.size.x / 2 && Math.abs(p.z - d.pos.z) < d.size.z / 2);
      if (box.max.y - box.min.y >= 0.5 || hidden) continue;
      // along its whole width: a cleat or a joint plate is as wide as its ramp
      const n = Math.max(1, Math.ceil(p.w / 0.5));
      for (let i = 0; i <= n; i++) {
        const a = (i / n - 0.5) * p.w;
        const x = p.x + Math.cos(p.yaw) * a, z = p.z - Math.sin(p.yaw) * a;
        if (inZones(site.play, x, box.max.y, z)) hit.push(`${p.mat} ${x.toFixed(1)},${p.y.toFixed(1)},${z.toFixed(1)}`);
      }
    }
    expect(hit).toEqual([]);
  });

  it('hangs nothing into the way under the decks', () => {
    for (const b of decks.filter((d) => d.size.y <= 0.5)) {
      const under = b.pos.y - b.size.y / 2;
      for (const { p, box } of geos) {
        if (Math.abs(p.x - b.pos.x) > b.size.x / 2 || Math.abs(p.z - b.pos.z) > b.size.z / 2 || p.y > under || box.max.y < under - 1) continue;
        expect(box.min.y, `${b.id} ${p.x.toFixed(1)},${p.z.toFixed(1)}`).toBeGreaterThanOrEqual((b.mat === 'grate' ? VAULT_CLEAR : HEADROOM) - 0.001);
      }
    }
  });

  it('stays close to any box at body height', () => {
    const solids = REFINERY.boxes.filter(isSolid).map((b) => ({ b, inv: boxMatrix(b).invert() }));
    const v = new THREE.Vector3();
    const slopes = ramps.map((r) => ({ s: slopeOf(r), inv: boxMatrix(r).invert() }));
    // where a ramp's underside is this low, the ramp itself keeps everyone out
    const shut = (p: Piece) => slopes.some(({ s, inv }) => {
      v.set(p.x, p.y, p.z).applyMatrix4(inv);
      const u = s.len / 2 - v.z * Math.sign(s.box.pitch!);
      return Math.abs(v.x) <= s.w / 2 && u >= 0 && u <= s.len && v.y < -s.half + 0.05 && s.treadY(u) - s.box.size.y / Math.cos(s.box.pitch!) - s.treadY(0) <= 1.2;
    });
    for (const { p, box } of geos) {
      if (box.min.y > HEADROOM || box.max.y - box.min.y <= 0.36 || shut(p)) continue;
      let best = Infinity;
      for (const s of solids) {
        v.set(p.x, p.y, p.z).applyMatrix4(s.inv);
        best = Math.min(best, Math.hypot(Math.max(0, Math.abs(v.x) - s.b.size.x / 2), Math.max(0, Math.abs(v.y) - s.b.size.y / 2), Math.max(0, Math.abs(v.z) - s.b.size.z / 2)));
      }
      expect(best, `${p.mat} ${p.shape} ${p.x.toFixed(1)},${p.y.toFixed(1)},${p.z.toFixed(1)}`).toBeLessThanOrEqual(0.35);
    }
  });

  it('stays within budget', () => {
    let tris = 0;
    for (const { g } of geos) tris += g.index!.count / 3;
    expect(tris).toBeLessThan(150_000);
    const key = (p: Piece) => `${p.mat}|${Math.floor(p.x / 88)},${Math.floor(p.z / 88)}`;
    const before = new Set(planKit(site).pieces.map(key));
    expect(new Set(plan.pieces.map(key).filter((k) => !before.has(k))).size).toBeLessThanOrEqual(40);
  });
});
