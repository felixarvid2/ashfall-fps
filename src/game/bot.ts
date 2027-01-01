import type { InputSample } from '../input/input';
import type { DraftOffer, Vec3 } from '../sim/types';
import { getCard } from '../content/cards';
import { AMMO_OF, AMMO_OF_PICKUP, AMMO_PICKUP, WEAPONS } from '../content/weapons';
import { hashString } from '../core/rng';
import { SAPPER, WARDEN } from '../content/enemies';
import type { MainWeaponId, WeaponId } from '../sim/types';
import { forwardOf } from './math';
import type { EnemyManager } from '../sim/enemies/manager';
import type { Run } from './run';

/**
 * Dev/test autoplayer. Aims at the nearest visible enemy, strafes, follows a
 * hand-authored route through REFINERY, uses caches/rack/relay and extracts.
 * Used by tests/runAutoplay.test.ts and `window.__ashfall.bot` in the browser.
 */
export type PactPolicy = 'none' | 'coil' | 'arc';

interface Waypoint {
  x: number;
  z: number;
  /** Interaction at this waypoint. */
  act?: 'rack' | 'cache' | 'relay';
  /** Arena whose clearing must complete before moving on (e.g. fight at a cache). */
  after?: string;
  /** Keep travelling to this waypoint while its arena is fighting (cross open ground instead of holding). */
  roam?: boolean;
}

export type Branch = 'slag' | 'cinder' | 'vaults';

/** Deployment pad and yard, up to the yard supply cache. */
const ROUTE_YARD: Waypoint[] = [
  { x: 0, z: 108 },
  { x: -4, z: 101 },
  { x: -12, z: 98, act: 'rack' },
  { x: -6, z: 90 },
  { x: -10, z: 66 }, // enters the yard arena
  { x: -10, z: 50, after: 'yard' },
  { x: -8, z: 35 },
  { x: 11, z: 36, act: 'cache' },
];

/** Branch A: north gate, connector A, Slag Fields, connector B (ends at the approach door). */
const ROUTE_SLAG: Waypoint[] = [
  { x: 0, z: 33 },
  { x: 0, z: 20 },
  { x: 0, z: 6 },
  { x: 0, z: -10 }, // slag trigger
  { x: 0, z: -26, after: 'slag' }, // in front of the crane: between its legs the bot waits without seeing who comes
  { x: 0, z: -83, act: 'cache' },
  { x: 0, z: -100 },
  { x: 0, z: -118 },
];

/** Branch B: yard west gate, Route 7, the Cinder Flats along the road, exit corridor, relay-approach alcove. */
const ROUTE_CINDER: Waypoint[] = [
  { x: -6, z: 34 },
  { x: -15, z: 40 },
  { x: -20, z: 48 },
  { x: -27, z: 54 },
  { x: -36, z: 53 }, // west gate
  { x: -60, z: 52 },
  { x: -88, z: 52 },
  { x: -97, z: 52, roam: true }, // cinder trigger
  { x: -112, z: 50, roam: true },
  { x: -128, z: 38, roam: true },
  { x: -124, z: 12, roam: true },
  { x: -110, z: -14, roam: true },
  { x: -124, z: -44, roam: true, after: 'cinder' },
  { x: -118, z: -76 },
  { x: -108, z: -104 },
  { x: -100, z: -132 },
  { x: -104, z: -145, act: 'cache' },
  { x: -90, z: -145 },
  { x: -60, z: -145 },
  { x: -36, z: -145 },
  { x: -24, z: -145 },
];

/** Branch C: yard east stair, the Hydroponic Vaults (nursery, Great Farm centre aisle, Pump Hall), exit tunnel. */
const ROUTE_VAULTS: Waypoint[] = [
  { x: 12.5, z: 46 },
  { x: 13, z: 60 },
  { x: 18, z: 76 },
  { x: 30, z: 79 },
  { x: 40, z: 79 }, // east stair
  { x: 46, z: 82.2 }, // round the two baffles
  { x: 55, z: 82.2 },
  { x: 60, z: 75.6 },
  { x: 68, z: 75.6 },
  { x: 82, z: 79 },
  { x: 100, z: 72 },
  { x: 110, z: 56 },
  { x: 110, z: 43, roam: true }, // vaults trigger
  { x: 111, z: 28, roam: true },
  { x: 126, z: 20, roam: true },
  { x: 126, z: -14, after: 'vaults' },
  { x: 119, z: -25 }, // round the great root
  { x: 123, z: -50 },
  { x: 114, z: -66 },
  { x: 114, z: -86 },
  { x: 108, z: -130 },
  { x: 96, z: -145, act: 'cache' },
  { x: 82, z: -145 },
  { x: 60, z: -145 },
  { x: 36, z: -145 },
  { x: 24, z: -145 },
];

/** Relay approach, relay platform, extraction (shared by all branches). */
const ROUTE_TAIL: Waypoint[] = [
  { x: -8, z: -130 }, // approach trigger
  { x: -8, z: -150, after: 'approach' },
  { x: 0, z: -156, act: 'cache' },
  { x: 0, z: -168 },
  { x: 0, z: -180 }, // relay trigger
  { x: 0, z: -215, after: 'relay' },
  { x: 0, z: -226, act: 'relay' },
  { x: 3, z: -229 },
  { x: 3, z: -234 },
  { x: 0, z: -241 },
  { x: 0, z: -258 },
];

export function routeFor(branch: Branch): Waypoint[] {
  const mid = branch === 'cinder' ? ROUTE_CINDER : branch === 'vaults' ? ROUTE_VAULTS : ROUTE_SLAG;
  return [...ROUTE_YARD, ...mid, ...ROUTE_TAIL];
}

const dist2 = (ax: number, az: number, bx: number, bz: number): number => Math.hypot(ax - bx, az - bz);

export class Bot {
  private wp = 0;
  private readonly route: Waypoint[];
  private stuckT = 0;
  private lastPos: Vec3 = { x: 0, y: 0, z: 0 };
  private unstick = 0;
  private unstickDir = 1;
  private strafeT = 0;
  private strafeDir = 1;
  private fireToggle = 0;
  private tick = 0;
  private swapCd = 0;
  private noLos = 0;
  private chase = { key: '', t: 0 };
  private ignored = new Set<string>();
  private rackChase = { i: -1, t: 0 };
  private racksDone = new Set<number>();
  /** Swap in the mid-run rack weapons: null = decided by the run seed (the same seed always does the same). */
  takeRacks: boolean | null = null;
  /** Which weapon to take where an arena has two racks (null = whichever comes first). */
  rackWish: MainWeaponId | null = null;
  /** Free medkits / ammo crates standing in for a human's better play (dev + autoplay tests). */
  assistOn = false;
  private medkits = 12;
  private crates = 14;
  yaw = 0;
  pitch = 0;

  constructor(public policy: PactPolicy = 'none', startYaw = 0, readonly branch: Branch = 'slag') {
    this.yaw = startYaw;
    this.route = routeFor(branch);
  }

  /** Align the route index with where the run starts (for skipTo). */
  syncTo(run: Run): void {
    let best = 0;
    let bd = Infinity;
    const p = run.player.pos;
    this.route.forEach((w, i) => {
      const d = dist2(p.x, p.z, w.x, w.z);
      if (d <= bd) {
        bd = d;
        best = i; // ties go to the later waypoint
      }
    });
    this.wp = best;
  }

  /** Choose a draft option index per policy. */
  pickDraft(offer: DraftOffer): { action: 'pick'; index: number } | { action: 'skip' } {
    const opts = offer.options;
    const cardOf = (i: number) => (opts[i]!.kind === 'card' ? getCard(opts[i]!.id) : undefined);
    const isPact = (i: number) => !!cardOf(i)?.pactWeapon;
    if (this.policy !== 'none') {
      const want = this.policy === 'coil' ? 'coil_carbine' : 'arc_scattergun';
      for (let i = 0; i < opts.length; i++) if (cardOf(i)?.pactWeapon === want) return { action: 'pick', index: i };
      // Pact upgrades next.
      for (let i = 0; i < opts.length; i++) if (cardOf(i)?.requiresPact) return { action: 'pick', index: i };
    } else {
      // No pact: take the first non-pact card; never pledge.
      for (let i = 0; i < opts.length; i++) if (opts[i]!.kind === 'card' && !isPact(i)) return { action: 'pick', index: i };
      return { action: 'skip' };
    }
    for (let i = 0; i < opts.length; i++) if (opts[i]!.kind === 'card') return { action: 'pick', index: i };
    return { action: 'pick', index: 0 };
  }

  private applyAssist(run: Run): void {
    const w = run.weapons;
    if (run.player.alive && run.player.health < 35 && this.medkits > 0) {
      this.medkits--;
      run.player.heal(70);
    }
    for (const id of w.mains) {
      const low = id === 'coil_carbine' || id === 'arc_scattergun' ? 12 : Math.ceil(AMMO_PICKUP[AMMO_OF[id]] / 2);
      const crate = id === 'coil_carbine' ? 90 : id === 'arc_scattergun' ? 16 : Math.ceil(AMMO_PICKUP[AMMO_OF[id]] * 1.5);
      if (w.owns(id) && !w.isLocked(id) && w.reserve(id) + w.magazine(id) < low && this.crates > 0) {
        this.crates--;
        w.refundReserve(id, crate);
      }
    }
  }

  step(run: Run): Partial<InputSample> & { yaw: number; pitch: number } {
    const out = this.plan(run);
    this.leaveZones(run, out);
    this.hopWarden(run, out);
    return out;
  }

  /** Jump the Signal Warden's beam and ring as they arrive (the telegraphs say when). */
  private hopWarden(run: Run, out: Partial<InputSample>): void {
    const states = run.enemies.renderStates(1);
    const w = states.find((e) => e.kind === 'warden' && e.state !== 'dead');
    if (!w) return;
    const p = run.player.pos;
    const d = Math.hypot(p.x - w.pos.x, p.z - w.pos.z);
    for (const r of (run.enemies as Partial<EnemyManager>).zones?.rings ?? []) {
      const gap = Math.hypot(p.x - r.x, p.z - r.z) - r.r;
      if (gap > 0 && gap < r.speed * 0.2) out.jump = true;
    }
    if (w.state === 'attack' && w.boss?.attack === 'scythe' && d < WARDEN.scythe.range) {
      const rate = (WARDEN.scythe.arcDeg * Math.PI) / 180 / WARDEN.scythe.duration;
      const ahead = wrap(Math.atan2(-(p.x - w.pos.x), -(p.z - w.pos.z)) - w.yaw) * (w.boss.dir ?? 1);
      if (ahead > 0 && ahead < rate * 0.2) out.jump = true;
    }
  }

  /** Walk straight out of burning slag and spore clouds, whatever else was planned (any player does). */
  private leaveZones(run: Run, out: Partial<InputSample> & { yaw: number }): void {
    const p = run.player.pos;
    let ax = 0;
    let az = 0;
    for (const z of (run.enemies as Partial<EnemyManager>).zones?.zones ?? []) {
      const dx = p.x - z.x;
      const dz = p.z - z.z;
      const d = Math.hypot(dx, dz);
      if (d > z.def.radius + 0.4 || Math.abs(p.y - z.y) > 2.4) continue;
      const k = z.def.radius + 0.4 - d;
      ax += d > 0.05 ? (dx / d) * k : k;
      az += d > 0.05 ? (dz / d) * k : 0;
    }
    // Sapper mines: give a live one a wide berth.
    for (const m of (run.enemies as Partial<EnemyManager>).mines ?? []) {
      const dx = p.x - m.x;
      const dz = p.z - m.z;
      const d = Math.hypot(dx, dz);
      const keep = m.fuse >= 0 ? SAPPER.mine.radius + 0.3 : SAPPER.mine.trigger + 0.5;
      if (d > keep || Math.abs(p.y - m.y) > 2.2) continue;
      const k = keep - d;
      ax += d > 0.05 ? (dx / d) * k : k;
      az += d > 0.05 ? (dz / d) * k : 0;
    }
    const sin = Math.sin(out.yaw);
    const cos = Math.cos(out.yaw);
    // Stay on the relay ramp: past the approach slab (z -166) there is no ground beside it.
    if (p.z < -165 && p.z > -173 && Math.abs(p.x) > 4.6 && Math.abs(p.x) < 9) {
      ax -= Math.sign(p.x);
      az += -(out.moveX ?? 0) * sin - (out.moveZ ?? 0) * cos;
    }
    const l = Math.hypot(ax, az);
    if (l < 1e-3) return;
    out.moveX = (ax * cos - az * sin) / l;
    out.moveZ = -(ax * sin + az * cos) / l;
  }

  private plan(run: Run): Partial<InputSample> & { yaw: number; pitch: number } {
    this.tick++;
    if (this.assistOn) this.applyAssist(run);
    const p = run.player.pos;
    const eye = run.player.eyePos(1);
    const out: Partial<InputSample> & { yaw: number; pitch: number } = { yaw: this.yaw, pitch: this.pitch };

    // Find a target.
    let target: { x: number; y: number; z: number; d: number; los: boolean } | null = null;
    const states = run.enemies.renderStates(1);
    let bloaterNear = false;
    for (const e of states) {
      if (e.state === 'dead' || e.state === 'spawning') continue;
      const info = run.enemies.info(e.id);
      if (!info || !info.alive) continue;
      const c = info.center;
      const d = Math.hypot(c.x - eye.x, c.y - eye.y, c.z - eye.z);
      const los = run.phys.lineOfSight(eye, c);
      let bonus = 0;
      if (e.kind === 'bloater') {
        if (d < 8) bloaterNear = true;
        // Pop bloaters that sit in a pack (and are not on top of us).
        let pack = 0;
        for (const o of states) if (o !== e && o.state !== 'dead' && Math.hypot(o.pos.x - e.pos.x, o.pos.z - e.pos.z) < 5) pack++;
        if (pack >= 2 && d > 8) bonus = 14 + pack;
      }
      // The Slag Foreman wards everything around him: drop him first, unless something is already on us.
      if (e.kind === 'slag_foreman' && !states.some((o) => o !== e && o.state !== 'dead' && Math.hypot(o.pos.x - p.x, o.pos.z - p.z) < 7)) bonus = 12;
      const score = d - bonus + (los ? 0 : 1000);
      if (!target || score < target.d + (target.los ? 0 : 1000)) target = { x: c.x, y: c.y, z: c.z, d: score - (los ? 0 : 1000) + bonus, los };
    }

    // Weapon selection with hysteresis (no swap flapping).
    const w = run.weapons;
    const pack = target ? states.filter((o) => o.state !== 'dead' && Math.hypot(o.pos.x - target!.x, o.pos.z - target!.z) < 4).length : 0;
    const desired = this.chooseWeapon(run, target ? target.d : null, pack);
    this.swapCd = Math.max(0, this.swapCd - 1 / 60);
    if (desired !== w.current && this.swapCd <= 0 && (target !== null || w.current === 'service_emitter')) {
      this.swapCd = 1.2;
      if (desired === 'service_emitter') out.backup = true;
      else if (w.mains[0] === desired) out.slot1 = true;
      else out.slot2 = true;
    }

    const st = run.director.status;
    const fighting = st.arena !== null && !st.cleared.includes(st.arena) && (st.live > 0 || st.queued > 0);

    // Mid-fight scavenging: grab nearby wanted drops when nothing is on top of us.
    const urgent = run.player.health < 45;
    const loot = fighting && (urgent || !target || target.d > 6) ? this.wantedPickup(run, urgent ? 24 : 14, true) : null;
    if (loot) {
      this.steerTo(run, out, loot.x, loot.z, 1);
      if (target && target.los && target.d < 30) out.fireHeld = false;
      this.yaw = out.yaw;
      this.pitch = out.pitch;
      return out;
    }
    if (target && target.los) {
      this.noLos = 0;
      // Aim (turn-rate limited so the bot is not an aimbot).
      const dx = target.x - eye.x;
      const dz = target.z - eye.z;
      const dy = target.y - eye.y;
      const wantYaw = Math.atan2(-dx, -dz);
      const wantPitch = w.current === 'furnace_lobber' ? lobPitch(Math.hypot(dx, dz), dy - 0.6) : Math.atan2(dy, Math.hypot(dx, dz));
      this.yaw += clampAbs(wrap(wantYaw - this.yaw), 0.4);
      this.pitch += clampAbs(wantPitch - this.pitch, 0.3);
      out.yaw = this.yaw;
      out.pitch = this.pitch;
      const aimed = Math.abs(wrap(wantYaw - this.yaw)) < 0.04 && Math.abs(wantPitch - this.pitch) < 0.04;
      const range = RANGE[w.current];
      const shooting = target.los && aimed && target.d < range;
      // Pulse the trigger so semi-auto weapons see fresh presses.
      this.fireToggle++;
      out.fireHeld = shooting;
      out.firePressed = shooting && this.fireToggle % 6 === 0;
      // The lance is held to full charge and let go on target.
      if (w.current === 'rivet_lance') out.fireHeld = w.lanceCharge >= 1 ? !shooting && target.d < range : shooting || w.lanceCharge > 0;
      // Vent before the array locks up.
      if (w.current === 'induction_array' && (w.overheated || w.heat > 0.8) && w.canVent()) out.reload = true;
      if (shooting && w.current !== 'service_emitter' && w.magazine() === 0) out.reload = true;
      // Movement: circle-strafe, keep distance.
      this.strafeT -= 1 / 60;
      if (this.strafeT <= 0) {
        this.strafeT = 0.8 + ((this.tick * 7) % 11) / 10;
        this.strafeDir = -this.strafeDir;
      }
      out.moveX = this.strafeDir;
      const pref = PREF[w.current];
      out.moveZ = target.d < pref - 3 ? -1 : target.d > pref + 6 ? 1 : 0;
      if (bloaterNear) out.moveZ = -1; // back out of the blast radius
      if (run.player.dashReady >= 1 && target.d < 5) out.dash = true;
    } else {
      // Reload while idle.
      if (w.current !== 'service_emitter' && w.magazine() < w.capacityOf(w.current) * 0.6 && w.reserve() > 0) out.reload = true;
      if (!fighting || this.route[Math.min(this.wp, this.route.length - 1)]!.roam) this.travel(run, out);
      else {
        // Hold at the arena's route waypoint while enemies are still arriving;
        // hunt the nearest enemy when nothing has been visible for a while.
        this.noLos += 1 / 60;
        const hold = this.route[Math.min(this.wp, this.route.length - 1)]!;
        if (this.noLos > 6 && target) this.steerTo(run, out, target.x, target.z, 0.9);
        else if (dist2(p.x, p.z, hold.x, hold.z) > 4) this.steerTo(run, out, hold.x, hold.z, 0.7);
        else {
          out.moveX = 0;
          out.moveZ = 0;
          this.pitch *= 0.9;
          out.pitch = this.pitch;
        }
      }
    }
    this.yaw = out.yaw;
    this.pitch = out.pitch;
    return out;
  }

  /** Nearest useful pickup within range (ammo when low, health when hurt), else null. */
  private wantedPickup(run: Run, maxD = 30, fight = false): { x: number; z: number; id: string } | null {
    const p = run.player.pos;
    const w = run.weapons;
    const hurt = run.player.health < run.player.maxHealth * (fight ? 0.7 : 0.7);
    // Ammo is wanted when it is the native kind of a held weapon that is running low.
    const lowAmmo = (kind: string): boolean => {
      const type = AMMO_OF_PICKUP[kind];
      const to = type ? w.ammoTarget(type) : null;
      if (!to || AMMO_OF[to.weapon] !== type || w.isLocked(to.weapon)) return false;
      return w.reserve(to.weapon) < WEAPONS[to.weapon].reserveMax * (fight ? 0.4 : 0.7);
    };
    let best: { x: number; z: number; id: string } | null = null;
    let bd = maxD;
    for (const k of run.renderPickups()) {
      if (k.id <= 0) continue; // racks
      const want = lowAmmo(k.kind) || (k.kind === 'health' && hurt) || (k.kind === 'salvage' && !fight) || (k.kind === 'armor' && hurt);
      if (!want || this.ignored.has(`${k.id}`)) continue;
      const d = dist2(p.x, p.z, k.pos.x, k.pos.z);
      if (d < bd && Math.abs(k.pos.y - p.y) < 2 && run.phys.lineOfSight({ x: p.x, y: p.y + 1, z: p.z }, { x: k.pos.x, y: k.pos.y + 1, z: k.pos.z })) {
        bd = d;
        best = { x: k.pos.x, z: k.pos.z, id: `${k.id}` };
      }
    }
    return best;
  }

  private chooseWeapon(run: Run, d: number | null, pack: number): WeaponId {
    const w = run.weapons;
    const has = (id: MainWeaponId) => w.owns(id) && !w.isLocked(id) && w.magazine(id) + w.reserve(id) > 0;
    if (has('lumen_splicer') && d !== null && d < 10.5) return 'lumen_splicer';
    // A taken rack weapon is the one to use; the carbine covers what it cannot reach.
    if (has('furnace_lobber') && d !== null && d > 6 && d < 24 && (w.current === 'furnace_lobber' || pack >= 2)) return 'furnace_lobber';
    // The caster clears packs (blades hop between bodies); the harpoon is for what is left standing.
    if (has('shear_caster') && (d === null || d < 26)) return 'shear_caster';
    // Wells are for packs; flak is the all-round (and anti-air) gun.
    if (has('undertow_driver') && d !== null && d > 6 && d < 26 && (w.current === 'undertow_driver' || pack >= 2)) return 'undertow_driver';
    if (has('flak_culverin') && (d === null || (d > 5 && d < 38))) return 'flak_culverin';
    // One bolt at a time: with the carbine in hand the harpoon only hooks what is still far off.
    if (has('tow_harpoon') && (!has('coil_carbine') || (d !== null && d > (w.current === 'tow_harpoon' ? 9 : 13) && d < 28))) return 'tow_harpoon';
    if (has('induction_array') && (d === null || d < 24) && !(w.overheated && !w.canVent())) return 'induction_array';
    // Slow to cycle: the lance takes the long shots when the carbine is also in hand.
    if (has('rivet_lance') && (!has('coil_carbine') || (d !== null && d > (w.current === 'rivet_lance' ? 14 : 18)))) return 'rivet_lance';
    const others = (['coil_carbine', 'induction_array', 'furnace_lobber', 'lumen_splicer', 'shear_caster', 'tow_harpoon', 'undertow_driver', 'flak_culverin'] as const).filter(has);
    if (has('arc_scattergun') && (others.length === 0 || (d !== null && d < (w.current === 'arc_scattergun' ? 10 : 7)))) return 'arc_scattergun';
    return others[0] ?? 'service_emitter';
  }

  /** Detour to a mid-run rack in sight: select the slot to give up (never the carbine), then take it. */
  private visitRack(run: Run, out: Partial<InputSample> & { yaw: number; pitch: number }): boolean {
    const w = run.weapons;
    if (w.pact) return false;
    const p = run.player.pos;
    // One decision per run, whatever the branch: about a third of seeds go rack shopping.
    if (!(this.takeRacks ?? hashString(`${run.seed}|bot-racks`) % 3 === 0)) return false;
    const i = run.racks.findIndex(
      (r, k) =>
        r.weapon !== null && !this.racksDone.has(k) && !w.owns(r.weapon) && this.wishes(run, k) && dist2(p.x, p.z, r.pos.x, r.pos.z) < 22 &&
        // Waist height, so it only sets off when the walk there is clear (the yard conveyor blocks it from the east).
        Math.abs(r.pos.y - p.y) < 2 && run.phys.lineOfSight({ x: p.x, y: p.y + 0.6, z: p.z }, { x: r.pos.x, y: r.pos.y + 0.6, z: r.pos.z }),
    );
    if (i < 0) return false;
    const rack = run.racks[i]!;
    if (this.rackChase.i !== i) this.rackChase = { i, t: 0 };
    this.rackChase.t += 1 / 60;
    if (this.rackChase.t > 12) this.racksDone.add(i);
    if (dist2(p.x, p.z, rack.pos.x, rack.pos.z) > 1.9) {
      this.steerTo(run, out, rack.pos.x, rack.pos.z, 1);
      return true;
    }
    out.moveX = out.moveZ = 0;
    const give = w.mains.length < 2 ? null : (w.mains.find((m) => m !== 'coil_carbine') ?? w.mains[1]!);
    if (give && w.current !== give) {
      if (w.mains[0] === give) out.slot1 = true;
      else out.slot2 = true;
    } else if (this.tick % 10 === 0) {
      out.interactPressed = true;
      this.rackVisited(run, i);
    }
    return true;
  }

  /** Where the wished weapon's arena has other racks, those are walked past. */
  private wishes(run: Run, k: number): boolean {
    const racks = run.level.racks ?? [];
    const wish = racks.find((r) => r.weapon === this.rackWish);
    return !wish || racks[k]?.arena !== wish.arena || run.racks[k]?.weapon === this.rackWish;
  }

  /** One rack per arena: its other racks are not worth swapping the new gun for. */
  private rackVisited(run: Run, i: number): void {
    const arena = run.level.racks?.[i]?.arena;
    run.level.racks?.forEach((r, k) => {
      if (r.arena === arena) this.racksDone.add(k);
    });
    this.racksDone.add(i);
  }

  private travel(run: Run, out: Partial<InputSample> & { yaw: number; pitch: number }): void {
    const p = run.player.pos;
    const pk = this.wantedPickup(run);
    if (pk) {
      if (this.chase.key === pk.id) this.chase.t += 1 / 60;
      else this.chase = { key: pk.id, t: 0 };
      if (this.chase.t > 7) this.ignored.add(pk.id);
      this.steerTo(run, out, pk.x, pk.z, 1);
      return;
    }
    if (this.visitRack(run, out)) return;
    const wpt = this.route[Math.min(this.wp, this.route.length - 1)]!;
    const d = dist2(p.x, p.z, wpt.x, wpt.z);
    this.pitch *= 0.9;
    out.pitch = this.pitch;
    const arrive = wpt.act ? 1.6 : 2.5;
    if (d < arrive) {
      let done = true;
      if (wpt.act === 'rack') {
        out.interactPressed = run.rackHasWeapon;
        done = !run.rackHasWeapon || this.tick % 3 === 0;
        if (run.rackHasWeapon) done = false;
      } else if (wpt.act === 'cache') {
        const c = run.caches.find((x) => x.available && !x.open && dist2(x.arena.cache.x, x.arena.cache.z, p.x, p.z) < 3.2);
        if (c) {
          out.interactPressed = true;
          done = false;
        } else {
          // Cache already used, or not yet available (arena not cleared).
          const near = run.caches.find((x) => dist2(x.arena.cache.x, x.arena.cache.z, p.x, p.z) < 5);
          done = !near || near.open;
        }
      } else if (wpt.act === 'relay') {
        if (run.relay.active && !run.relay.done) {
          out.interactHeld = true;
          out.moveX = out.moveZ = 0;
          done = false;
        } else done = run.relay.done;
      }
      if (wpt.after && !run.director.isCleared(wpt.after)) done = false;
      if (done) this.wp = Math.min(this.wp + 1, this.route.length - 1);
      if (!done) {
        out.moveX = out.moveX ?? 0;
        out.moveZ = out.moveZ ?? 0;
        return;
      }
    }
    // Do not leave a sector before its fight starts/finishes: wait if `after` arena unfinished at its waypoint.
    // Between fights: the yard conveyor (x 0, z 42..88) cannot be crossed, so go round its south end.
    let { x: tx, z: tz } = wpt;
    if (run.director.status.arena === null && p.x * tx < 0 && Math.abs(p.x) < 40) {
      const zc = p.z + ((tz - p.z) * p.x) / (p.x - tx);
      if (zc > 40 && zc < 89) {
        tx = Math.sign(p.z < 89.5 ? p.x : tx) * 4;
        tz = 92;
      }
    }
    this.steerTo(run, out, tx, tz, 1);
  }

  private steerTo(run: Run, out: Partial<InputSample> & { yaw: number; pitch: number }, tx: number, tz: number, speed: number): void {
    const p = run.player.pos;
    const dx = tx - p.x;
    const dz = tz - p.z;
    const wantYaw = Math.atan2(-dx, -dz);
    this.yaw += clampAbs(wrap(wantYaw - this.yaw), 0.25);
    out.yaw = this.yaw;
    // Stuck detection.
    const moved = dist2(p.x, p.z, this.lastPos.x, this.lastPos.z);
    this.lastPos = { ...p };
    if (moved < 0.02) this.stuckT += 1 / 60;
    else this.stuckT = Math.max(0, this.stuckT - 1 / 30);
    if (this.stuckT > 0.5 && this.unstick <= 0) {
      this.unstick = 0.9;
      this.unstickDir = this.unstickDir > 0 ? -1 : 1;
      this.stuckT = 0;
    }
    if (Math.abs(wrap(wantYaw - this.yaw)) > 0.6) {
      out.moveZ = 0.2;
      out.moveX = 0;
      return;
    }
    out.moveZ = speed;
    out.moveX = 0;
    if (this.unstick > 0) {
      this.unstick -= 1 / 60;
      out.moveX = this.unstickDir;
      out.moveZ = 0.3;
      if (this.tick % 20 === 0) out.jump = true;
    }
    void forwardOf;
  }
}

const RANGE: Record<WeaponId, number> = { coil_carbine: 55, arc_scattergun: 15, service_emitter: 25, rivet_lance: 60, induction_array: 24, furnace_lobber: 24, lumen_splicer: 10.5, shear_caster: 28, tow_harpoon: 28, undertow_driver: 28, flak_culverin: 40 };
const PREF: Record<WeaponId, number> = { coil_carbine: 14, arc_scattergun: 5, service_emitter: 14, rivet_lance: 16, induction_array: 11, furnace_lobber: 13, lumen_splicer: 6, shear_caster: 10, tow_harpoon: 11, undertow_driver: 13, flak_culverin: 14 };

/** Launch pitch that drops a canister `dy` above the eye at horizontal distance `x` (low arc). */
function lobPitch(x: number, dy: number): number {
  const { speed: v, gravity: g, upDeg } = WEAPONS.furnace_lobber.lob!;
  const disc = v ** 4 - g * (g * x * x + 2 * dy * v * v);
  const angle = disc > 0 && x > 0.1 ? Math.atan((v * v - Math.sqrt(disc)) / (g * x)) : Math.PI / 4;
  return angle - (upDeg * Math.PI) / 180;
}

function wrap(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}
const clampAbs = (v: number, m: number): number => Math.max(-m, Math.min(m, v));
