import { describe, expect, it } from 'vitest';
import { ASSETS } from '../src/content/assets';
import { ENCOUNTERS } from '../src/content/encounters';
import { ENEMIES } from '../src/content/enemies';
import { REFINERY } from '../src/content/level';
import type { Vec3 } from '../src/content/../sim/types';
import { buildObstacles, buildRamps, ObstacleGrid } from '../src/sim/enemies/geometry';
import { routeFor } from '../src/game/bot';
import { FakePhysics } from '../src/sim/enemies/fakePhysics';

const L = REFINERY;
const inside = (p: Vec3, b: { min: Vec3; max: Vec3 }) =>
  p.x >= b.min.x && p.x <= b.max.x && p.y >= b.min.y && p.y <= b.max.y && p.z >= b.min.z && p.z <= b.max.z;

/** Obstacle grid with gates opened by cleared arenas; `committed` applies a branch commit (gateLocksOn). */
function grid(openGates: string[] = [], committed: string | null = null) {
  const obs = buildObstacles(L);
  for (const o of obs) if (o.gateArena && openGates.includes(o.gateArena)) o.active = false;
  if (committed) {
    for (const o of obs) {
      if (o.gateLocks?.includes(committed)) {
        o.locked = true;
        o.active = true;
      }
    }
  }
  return new ObstacleGrid(obs, L.bounds.min.x, L.bounds.min.z, L.bounds.max.x, L.bounds.max.z);
}

/** 4-connected flood fill on a 1 m grid for a 0.45 m walker standing at height y. */
function flood(g: ObstacleGrid, from: Vec3, y: number): Set<string> {
  const seen = new Set<string>();
  const key = (x: number, z: number) => `${x},${z}`;
  const q: [number, number][] = [[Math.round(from.x), Math.round(from.z)]];
  seen.add(key(q[0]![0], q[0]![1]));
  while (q.length) {
    const [x, z] = q.pop()!;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = x + dx;
      const nz = z + dz;
      if (nx < L.bounds.min.x || nx > L.bounds.max.x || nz < L.bounds.min.z || nz > L.bounds.max.z) continue;
      const k = key(nx, nz);
      if (seen.has(k)) continue;
      if (g.blocked(nx, nz, 0.45, y, 1.8)) continue;
      seen.add(k);
      q.push([nx, nz]);
    }
  }
  return seen;
}
const reach = (s: Set<string>, p: Vec3) => s.has(`${Math.round(p.x)},${Math.round(p.z)}`);

describe('level data', () => {
  it('has the expected beats and ids', () => {
    expect(L.arenas.map((a) => a.id)).toEqual(['yard', 'slag', 'cinder', 'vaults', 'approach', 'relay']);
    expect(L.relay.arena).toBe('relay');
    for (const a of L.arenas) expect(ENCOUNTERS[a.id]).toBeTruthy();
  });

  it('gates and afterArena references point at real arenas', () => {
    const ids = new Set(L.arenas.map((a) => a.id));
    const gates = L.boxes.filter((b) => b.gateOpensAfter);
    expect(gates.length).toBeGreaterThanOrEqual(3);
    for (const b of gates) expect(ids.has(b.gateOpensAfter!)).toBe(true);
    for (const p of L.pickups) if (p.afterArena) expect(ids.has(p.afterArena)).toBe(true);
    for (const b of L.boxes) if (b.gateClosesOn) expect(ids.has(b.gateClosesOn)).toBe(true);
  });

  it('ramps are pitched <= 30 degrees and meet their decks', () => {
    const ramps = L.boxes.filter((b) => b.id?.startsWith('ramp'));
    expect(ramps.length).toBeGreaterThanOrEqual(4);
    for (const r of ramps) {
      expect(Math.abs(r.pitch!)).toBeLessThanOrEqual((30 * Math.PI) / 180 + 1e-9);
      expect(Math.abs(r.pitch!)).toBeGreaterThan(0.1);
    }
    const phys = new FakePhysics(L);
    // yard catwalk: ground rises monotonically from the floor to the deck and stays walkable
    let prev = 0;
    for (let z = 90; z >= 76; z -= 0.25) {
      const h = phys.groundHeight(8, z, prev)!;
      expect(h).not.toBeNull();
      expect(h - prev).toBeLessThan(0.3);
      expect(h).toBeGreaterThanOrEqual(prev - 1e-6);
      prev = h;
    }
    expect(prev).toBeCloseTo(3.2, 1);
    expect(phys.groundHeight(8, 64, 3.2)).toBeCloseTo(3.2, 2);
    // relay ramp
    prev = 0;
    for (let z = -164; z >= -176; z -= 0.25) {
      const h = phys.groundHeight(0, z, prev)!;
      expect(h - prev).toBeLessThan(0.3);
      prev = Math.max(prev, h);
    }
    expect(prev).toBeCloseTo(3, 1);
    // extraction ramp down
    prev = 3;
    for (let z = -234; z >= -246; z -= 0.25) {
      const h = phys.groundHeight(0, z, prev)!;
      expect(prev - h).toBeLessThan(0.3);
      prev = h;
    }
    expect(prev).toBeCloseTo(0, 1);
  });

  it('all lane spawns and paths are inside the level and their own arena, off obstacles', () => {
    const g = grid();
    for (const a of L.arenas) {
      expect(inside(a.trigger.min, L.bounds) && inside(a.trigger.max, L.bounds)).toBe(true);
      expect(inside(a.cache, L.bounds)).toBe(true);
      expect(a.lanes.length).toBeGreaterThanOrEqual(4);
      expect(a.lanes.some((l) => l.air)).toBe(true);
      for (const l of a.lanes) {
        expect(l.spawns.length).toBeGreaterThan(0);
        for (const p of [...l.spawns, ...l.path]) {
          expect(inside(p, L.bounds), `${a.id}/${l.id} ${JSON.stringify(p)}`).toBe(true);
          expect(inside(p, a.bounds), `${a.id}/${l.id} arena ${JSON.stringify(p)}`).toBe(true);
          if (!l.air) expect(g.blocked(p.x, p.z, 0.5, p.y, 1.8), `${a.id}/${l.id} blocked ${JSON.stringify(p)}`).toBe(false);
        }
      }
    }
  });

  it('spawn points have floor underneath and the player start is safe', () => {
    const phys = new FakePhysics(L);
    for (const a of L.arenas) {
      for (const l of a.lanes) {
        if (l.air) continue;
        for (const s of l.spawns) expect(phys.groundHeight(s.x, s.z, s.y)).toBeCloseTo(s.y, 1);
      }
    }
    expect(phys.groundHeight(L.playerStart.pos.x, L.playerStart.pos.z, 1)).toBeCloseTo(0, 2);
    expect(inside(L.playerStart.pos, L.bounds)).toBe(true);
  });

  it('arenas connect: start -> yard -> slag -> approach -> relay -> extraction', () => {
    // Everything open: ground plane reaches each arena and the ramp feet.
    const g = grid(['yard', 'slag', 'approach', 'relay']);
    const f0 = flood(g, L.playerStart.pos, 0);
    const center = (a: (typeof L.arenas)[number]) => ({ x: (a.trigger.min.x + a.trigger.max.x) / 2 - (a.id === 'yard' ? 12 : 0), y: 0, z: (a.trigger.min.z + a.trigger.max.z) / 2 });
    for (const id of ['yard', 'slag', 'approach']) expect(reach(f0, center(L.arenas.find((a) => a.id === id)!)), id).toBe(true);
    expect(reach(f0, { x: 0, y: 0, z: -165 })).toBe(true); // foot of the relay ramp
    // Deck plane: from the top of the relay ramp to the relay and the extraction ramp.
    const f3 = flood(g, { x: 0, y: 3, z: -176 }, 3);
    expect(reach(f3, { x: L.relay.pos.x, y: 3, z: L.relay.pos.z })).toBe(true);
    expect(reach(f3, { x: 0, y: 3, z: -236 })).toBe(true);
    for (const a of L.arenas.filter((x) => x.id === 'relay')) expect(reach(f3, { x: a.cache.x, y: 3, z: a.cache.z })).toBe(true);
    // Back on the ground below the extraction ramp.
    const fx = flood(g, { x: 0, y: 0, z: -246 }, 0);
    expect(reach(fx, L.extraction.pos)).toBe(true);
  });

  it('closed gates actually block the route', () => {
    const closed = flood(grid(), L.playerStart.pos, 0);
    expect(reach(closed, { x: 10, y: 0, z: 36 })).toBe(true);
    expect(reach(closed, { x: 0, y: 0, z: 10 })).toBe(false); // behind the yard gate
    const afterYard = flood(grid(['yard']), L.playerStart.pos, 0);
    expect(reach(afterYard, { x: 0, y: 0, z: -10 })).toBe(true);
    expect(reach(afterYard, { x: 0, y: 0, z: -110 })).toBe(false); // behind the slag gate
    const afterSlag = flood(grid(['yard', 'slag']), L.playerStart.pos, 0);
    expect(reach(afterSlag, { x: 0, y: 0, z: -130 })).toBe(true);
    expect(reach(afterSlag, { x: 0, y: 0, z: -170 })).toBe(false);
  });

  it('weapon rack is visible before the first fight starts', () => {
    const yard = L.arenas[0]!;
    expect(L.weaponRack.weapon).toBe('arc_scattergun');
    expect(L.weaponRack.pos.z).toBeGreaterThan(yard.trigger.max.z);
    expect(inside(L.weaponRack.pos, { min: { x: -35, y: -1, z: 30 }, max: { x: 35, y: 5, z: 100 } })).toBe(true);
    expect(L.playerStart.pos.z - L.weaponRack.pos.z).toBeLessThan(40);
  });

  it('landmarks, props and pickups are sane', () => {
    const pillar = L.landmarks.find((p) => p.asset === 'prop.the_pillar')!;
    expect(pillar.height).toBe(70);
    expect(pillar.pos.z).toBeLessThan(-250);
    expect(L.landmarks.some((p) => p.asset === 'prop.giant_crane')).toBe(true);
    expect(L.landmarks.filter((p) => p.asset === 'env.smokestack').length).toBeGreaterThanOrEqual(6);
    expect(L.landmarks.some((p) => p.asset === 'prop.refinery_silhouette')).toBe(true);
    for (const p of [...L.props, ...L.landmarks]) expect(ASSETS[p.asset], p.asset).toBeTruthy();
    for (const p of L.landmarks) expect(p.collider ?? null).toBeNull();
    for (const p of L.pickups) expect(inside(p.pos, L.bounds)).toBe(true);
    expect(L.props.filter((p) => p.collider).length).toBeGreaterThan(15);
    expect(L.hazards.length).toBeGreaterThanOrEqual(2);
    expect(L.signs.length).toBeGreaterThanOrEqual(8);
    expect(L.radio.length).toBeGreaterThanOrEqual(4);
    expect(L.killY).toBeLessThan(L.bounds.min.y + 15);
  });

  it('the crane legs stop shots and walkers, and leave the ways past them open', () => {
    const phys = new FakePhysics(L);
    const g = grid(['yard'], 'slag');
    const walk = flood(g, { x: 0, y: 0, z: -10 }, 0);
    for (const x of [-13.15, 12.45]) {
      for (const z of [-57.6, -38.4]) {
        for (const y of [2, 4, 6.5]) expect(phys.raycast({ x: 0, y, z }, { x: Math.sign(x), y: 0, z: 0 }, 12)?.dist, `leg ${x},${z} at ${y} m`).toBeCloseTo(Math.abs(x) - 1.25, 1);
      }
      // The feet reach further out than the legs.
      for (const z of [-60.8, -35.2]) expect(phys.raycast({ x: 0, y: 1, z }, { x: Math.sign(x), y: 0, z: 0 }, 12)?.dist, `foot ${x},${z}`).toBeCloseTo(Math.abs(x) - 1.25, 1);
      // Between the legs of a pair shots pass under the cross beam.
      expect(phys.raycast({ x: 0, y: 4, z: -50.5 }, { x: Math.sign(x), y: 0, z: 0 }, 16)).toBeNull();
      // Under the crane, outside it, and beyond both feet.
      for (const p of [{ x: 0, z: -48 }, { x: x * 1.5, z: -38 }, { x: x * 1.5, z: -60 }, { x, z: -30 }, { x, z: -66 }]) expect(reach(walk, { ...p, y: 0 }), `${p.x},${p.z}`).toBe(true);
    }
    for (const p of L.pickups) expect(L.boxes.some((b) => b.id?.startsWith('col_crane') && Math.abs(p.pos.x - b.pos.x) < b.size.x / 2 + 0.5 && Math.abs(p.pos.z - b.pos.z) < b.size.z / 2 + 0.5)).toBe(false);
  });

  it('yard and slag sizes match the brief', () => {
    const floor = (id: string) => L.boxes.find((b) => b.id === `floor_${id}`)!;
    expect(floor('yard').size.x).toBe(70);
    expect(floor('yard').size.z).toBe(70);
    expect(floor('slag').size.x).toBeGreaterThanOrEqual(110);
    expect(floor('slag').size.z).toBeGreaterThanOrEqual(90);
    expect(floor('slag').size.x * floor('slag').size.z).toBeGreaterThan(floor('yard').size.x * floor('yard').size.z);
  });

  // -- Cinder Flats branch ---------------------------------------------------------------------

  it('declares the branch group and gate locks consistently', () => {
    expect(L.branches).toEqual([{ id: 'mid', arenas: ['slag', 'cinder', 'vaults'] }]);
    const ids = new Set(L.arenas.map((a) => a.id));
    for (const b of L.boxes) for (const id of b.gateLocksOn ?? []) expect(ids.has(id), `${b.id} locks on ${id}`).toBe(true);
    const gate = (id: string) => L.boxes.find((b) => b.id === id)!;
    // All three yard exits open when the yard clears; each locks when another branch is entered.
    expect(gate('gate_yard').gateOpensAfter).toBe('yard');
    expect(gate('gate_yard').gateLocksOn).toEqual(['cinder', 'vaults']);
    expect(gate('gate_yard_w').gateOpensAfter).toBe('yard');
    expect(gate('gate_yard_w').gateLocksOn).toEqual(['slag', 'vaults']);
    expect(gate('gate_yard_e').gateOpensAfter).toBe('yard');
    expect(gate('gate_yard_e').gateLocksOn).toEqual(['slag', 'cinder']);
    // Far-end gates of each branch lock too, so the other branch cannot be entered from the approach side.
    expect(gate('gate_slag').gateLocksOn).toEqual(['cinder', 'vaults']);
    expect(gate('gate_vault_x').gateOpensAfter).toBe('vaults');
    expect(gate('gate_vault_x').gateLocksOn).toEqual(['slag', 'cinder']);
    expect(gate('gate_cinder_x').gateOpensAfter).toBe('cinder');
    expect(gate('gate_cinder_x').gateLocksOn).toEqual(['slag', 'vaults']);
    // Every gate has an explicit id (frame.gatesOpen is keyed by it).
    for (const b of L.boxes) if (b.gateOpensAfter || b.gateClosesOn || b.gateLocksOn) expect(b.id).toBeTruthy();
    // Cinder has its own tuning: reward cache, hazards, zone, and ember pits.
    expect(L.zones?.some((z) => z.id === 'cinder_flats')).toBe(true);
    expect(L.hazards.filter((h) => h.kind === 'ember_pit').length).toBeGreaterThanOrEqual(3);
    for (const p of L.pickups) if (p.afterArena) expect(ids.has(p.afterArena)).toBe(true);
    expect(L.pickups.some((p) => p.afterArena === 'cinder')).toBe(true);
  });

  it('both routes are connected; the committed branch locks the other one out', () => {
    const slag = L.arenas.find((a) => a.id === 'slag')!;
    const cinder = L.arenas.find((a) => a.id === 'cinder')!;
    const mid = (a: typeof slag) => ({ x: (a.trigger.min.x + a.trigger.max.x) / 2, y: 0, z: (a.trigger.min.z + a.trigger.max.z) / 2 });
    const approachDoor = { x: -8, y: 0, z: -130 };
    const flatsCentre = { x: -125, y: 0, z: -44 };
    const exitMouth = { x: -100, y: 0, z: -145 };
    const alcove = { x: -35, y: 0, z: -145 };
    // Slag branch: yard clear -> slag clear -> approach.
    const slagWalk = flood(grid(['yard', 'slag'], 'slag'), L.playerStart.pos, 0);
    expect(reach(slagWalk, mid(slag))).toBe(true);
    expect(reach(slagWalk, approachDoor)).toBe(true);
    expect(reach(slagWalk, { x: -97, y: 0, z: 52 }), 'Flats unreachable after committing to Slag').toBe(false);
    expect(reach(slagWalk, flatsCentre)).toBe(false);
    expect(reach(slagWalk, { x: -60, y: 0, z: -145 }), 'Route 7 exit gate stays shut').toBe(false);
    expect(reach(slagWalk, alcove), 'the alcove itself belongs to the approach').toBe(true);
    // Cinder branch: yard clear -> Flats clear -> approach (through the alcove).
    const cinderWalk = flood(grid(['yard', 'cinder'], 'cinder'), L.playerStart.pos, 0);
    for (const [name, p] of Object.entries({ entry: { x: -97, y: 0, z: 52 }, trigger: mid(cinder), flatsCentre, exitMouth, alcove, approachDoor })) {
      expect(reach(cinderWalk, p), `cinder branch reaches ${name}`).toBe(true);
    }
    expect(reach(cinderWalk, mid(slag)), 'Slag unreachable after committing to Cinder').toBe(false);
    expect(reach(cinderWalk, { x: 0, y: 0, z: -85 }), 'Slag far end behind the locked slag gate').toBe(false);
    // Before the yard clears neither exit is open.
    const closed = flood(grid(), L.playerStart.pos, 0);
    expect(reach(closed, { x: -97, y: 0, z: 52 })).toBe(false);
    // Locks override opensAfter: even with the Flats "cleared" the slag side stays out of reach once committed.
    const overridden = flood(grid(['yard', 'slag', 'cinder'], 'cinder'), L.playerStart.pos, 0);
    expect(reach(overridden, mid(slag))).toBe(false);
  });

  it('the dune ramps are walkable, <= 30 degrees, and meet their plateaus', () => {
    const phys = new FakePhysics(L);
    const flatsRamps = L.boxes.filter((b) => b.id?.startsWith('ramp_') && b.mat === 'ash');
    expect(flatsRamps.length).toBeGreaterThanOrEqual(15);
    const tops = new Map(L.boxes.filter((b) => b.id?.startsWith('dune_')).map((b) => [b.id!.slice(5), b.pos.y + b.size.y / 2]));
    expect(tops.size).toBeGreaterThanOrEqual(10);
    expect(Math.max(...tops.values())).toBeGreaterThanOrEqual(3); // real height: 3 m plateaus
    for (const r of flatsRamps) {
      expect(Math.abs(r.pitch!)).toBeLessThanOrEqual((30 * Math.PI) / 180 + 1e-9);
      const top = tops.get(r.id!.split('_')[1]!)!;
      expect(top, r.id).toBeGreaterThan(0);
    }
    for (const r of buildRamps(L).filter((q) => q.highY >= 1.5 && q.lowX < -100)) {
      // Walk up the surface from the low foot: height rises smoothly and ends on the plateau top.
      const n = 40;
      let prev = phys.groundHeight(r.lowX, r.lowZ, 0.3) ?? 0;
      for (let i = 1; i <= n; i++) {
        const x = r.lowX + ((r.highX - r.lowX) * i) / n;
        const z = r.lowZ + ((r.highZ - r.lowZ) * i) / n;
        const h = phys.groundHeight(x, z, prev + 0.3);
        expect(h, `ramp ${i}`).not.toBeNull();
        expect(h! - prev).toBeLessThan(0.35);
        expect(h!).toBeGreaterThanOrEqual(prev - 0.05);
        prev = h!;
      }
      expect(prev).toBeCloseTo(r.highY, 0);
    }
  });

  it('the bot route through Route 7 and the Flats is clear of solid obstacles', () => {
    const g = grid(['yard', 'cinder']);
    const route = routeFor('cinder');
    const solid = (x: number, z: number) => {
      const hits: string[] = [];
      for (const o of g.list) if (!o.gateId && g.overlap(o, x, z, 0.7)) hits.push(`${o.cx.toFixed(0)},${o.cz.toFixed(0)}`);
      return hits;
    };
    let legs = 0;
    for (let i = 0; i + 1 < route.length; i++) {
      const a = route[i]!;
      const b = route[i + 1]!;
      if (Math.max(a.x, b.x) > -36 || a.z < -146 || b.z < -146) continue; // Route 7 / Flats legs only
      legs++;
      const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.5);
      for (let k = 0; k <= n; k++) {
        const hits = solid(a.x + ((b.x - a.x) * k) / n, a.z + ((b.z - a.z) * k) / n);
        expect(hits, `leg ${i} (${a.x},${a.z})->(${b.x},${b.z})`).toEqual([]);
      }
    }
    expect(legs).toBeGreaterThanOrEqual(10);
  });

  it('crawler emerge lane, Flats lanes and storm zone are inside the Flats arena', () => {
    const a = L.arenas.find((q) => q.id === 'cinder')!;
    expect(a.lanes.some((l) => l.id === 'cinder_emerge')).toBe(true);
    const z = L.zones!.find((q) => q.id === 'cinder_flats')!;
    expect(z.min.x).toBeLessThanOrEqual(a.bounds.min.x + 1);
    expect(z.max.x).toBeGreaterThanOrEqual(a.bounds.max.x - 1);
    // Arena bounds are disjoint in XZ from every other arena (enemies find their arena by first match).
    for (const o of L.arenas) {
      if (o === a) continue;
      const apart = o.bounds.min.x > a.bounds.max.x || o.bounds.max.x < a.bounds.min.x || o.bounds.min.z > a.bounds.max.z || o.bounds.max.z < a.bounds.min.z;
      expect(apart, `cinder vs ${o.id}`).toBe(true);
    }
  });

  // -- Hydroponic Vaults branch ----------------------------------------------------------------

  it('all three routes connect; after a commit the other two are unreachable', () => {
    const spots = {
      slag: [{ x: 0, y: 0, z: -10 }, { x: 0, y: 0, z: -85 }],
      cinder: [{ x: -97, y: 0, z: 52 }, { x: -125, y: 0, z: -44 }],
      vaults: [{ x: 60, y: 0, z: 79 }, { x: 110, y: 0, z: 43 }, { x: 126, y: 0, z: -40 }, { x: 96, y: 0, z: -145 }, { x: 60, y: 0, z: -145 }],
    } as const;
    for (const taken of ['slag', 'cinder', 'vaults'] as const) {
      const walk = flood(grid(['yard', 'slag', 'cinder', 'vaults'], taken), L.playerStart.pos, 0);
      for (const p of spots[taken]) expect(reach(walk, p), `${taken} reaches ${p.x},${p.z}`).toBe(true);
      expect(reach(walk, { x: -8, y: 0, z: -130 }), `${taken} rejoins the approach`).toBe(true);
      for (const other of ['slag', 'cinder', 'vaults'] as const) {
        if (other === taken) continue;
        // The far-end corridor of the Vaults and the Flats' Route 7 exit stay sealed behind their gates.
        const inner = other === 'slag' ? spots.slag[1]! : spots[other][1]!;
        expect(reach(walk, inner), `${other} sealed after ${taken}`).toBe(false);
      }
    }
    // Before the yard clears the east stair is shut; the Vaults exit is shut until the Vaults clear.
    expect(reach(flood(grid(), L.playerStart.pos, 0), spots.vaults[0]!)).toBe(false);
    const uncleared = flood(grid(['yard'], 'vaults'), L.playerStart.pos, 0);
    expect(reach(uncleared, spots.vaults[3]!)).toBe(true);
    expect(reach(uncleared, { x: -8, y: 0, z: -130 })).toBe(false);
  });

  it('the Vaults are roofed everywhere the floor is, above the tallest thing that flies in them', () => {
    const roofs = L.boxes.filter((b) => b.id?.startsWith('ceil_vault_'));
    const floors = L.boxes.filter((b) => b.id?.startsWith('floor_vault_'));
    expect(floors.length).toBeGreaterThanOrEqual(8);
    for (const f of floors) {
      for (let x = f.pos.x - f.size.x / 2 + 0.25; x < f.pos.x + f.size.x / 2; x += 1) {
        for (let z = f.pos.z - f.size.z / 2 + 0.25; z < f.pos.z + f.size.z / 2; z += 1) {
          const roof = roofs.find((r) => Math.abs(x - r.pos.x) <= r.size.x / 2 && Math.abs(z - r.pos.z) <= r.size.z / 2);
          expect(roof, `${f.id} at ${x},${z}`).toBeTruthy();
        }
      }
    }
    for (const r of roofs) expect(r.pos.y - r.size.y / 2).toBeGreaterThan(4);
    // Farm hall: 10-14 m, clear of a drone hovering over the gallery deck.
    const farm = roofs.find((r) => r.id === 'ceil_vault_b')!;
    const under = farm.pos.y - farm.size.y / 2;
    expect(under).toBeGreaterThanOrEqual(4.8 + 5.35 + 1);
    expect(under).toBeLessThanOrEqual(14);
    const a = L.arenas.find((q) => q.id === 'vaults')!;
    for (const l of a.lanes) if (l.air) for (const p of [...l.spawns, ...l.path]) expect(p.y).toBeLessThan(under - 1);
  });

  it('Vaults galleries are walkable and the arena is disjoint from every other', () => {
    const phys = new FakePhysics(L);
    for (const x of [87, 165]) {
      for (const [from, to] of [[-35, -26], [17, 8]] as const) {
        let prev = 0;
        for (let i = 1; i <= 36; i++) {
          const h = phys.groundHeight(x, from + ((to - from) * i) / 36, prev)!;
          expect(h - prev).toBeLessThan(0.3);
          expect(h).toBeGreaterThanOrEqual(prev - 0.05);
          prev = h;
        }
        expect(prev).toBeCloseTo(4.8, 1);
      }
    }
    expect(phys.groundHeight(126, -9, 4.8)).toBeCloseTo(4.8, 1); // cross catwalk
    // Everything that walks, the Matriarch included, passes under the galleries and the catwalk.
    const tallest = Math.max(...Object.values(ENEMIES).map((e) => e.height));
    for (const b of L.boxes) if (/^deck_vault/.test(b.id ?? '')) expect(b.pos.y - b.size.y / 2).toBeGreaterThan(tallest + 0.2);
    const a = L.arenas.find((q) => q.id === 'vaults')!;
    for (const o of L.arenas) {
      if (o === a) continue;
      const apart = o.bounds.min.x > a.bounds.max.x || o.bounds.max.x < a.bounds.min.x || o.bounds.min.z > a.bounds.max.z || o.bounds.max.z < a.bounds.min.z;
      expect(apart, `vaults vs ${o.id}`).toBe(true);
    }
    expect(L.zones?.find((z) => z.id === 'vaults')?.interior).toBe(true);
    expect(L.hazards.filter((h) => h.kind === 'spore_vent').length).toBeGreaterThanOrEqual(3);
  });

  it('the east stair doglegs: no sightline from the yard into the Vaults', () => {
    const phys = new FakePhysics(L);
    phys.setGateOpen('yard', true);
    for (const y of [1.6, 4]) {
      for (let a = 74.6; a <= 83.4; a += 0.4) {
        for (let b = 74.6; b <= 83.4; b += 0.4) {
          expect(phys.lineOfSight({ x: 34, y, z: a }, { x: 86, y, z: b }), `${a} -> ${b}`).toBe(false);
        }
      }
    }
  });

  it('the bot route through the Vaults is clear of solid obstacles', () => {
    const g = grid(['yard', 'vaults']);
    const route = routeFor('vaults');
    let legs = 0;
    for (let i = 0; i + 1 < route.length; i++) {
      const a = route[i]!;
      const b = route[i + 1]!;
      if (Math.min(a.x, b.x) < 36 || a.z < -146 || b.z < -146) continue;
      legs++;
      const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.5);
      for (let k = 0; k <= n; k++) {
        const x = a.x + ((b.x - a.x) * k) / n;
        const z = a.z + ((b.z - a.z) * k) / n;
        const hit = g.list.find((o) => !o.gateId && o.yMin < 1.8 && o.yMax > 1 && g.overlap(o, x, z, 0.5));
        expect(hit, `leg ${i} (${a.x},${a.z})->(${b.x},${b.z}) at ${x.toFixed(1)},${z.toFixed(1)}`).toBeUndefined();
      }
    }
    expect(legs).toBeGreaterThanOrEqual(10);
  });
});
