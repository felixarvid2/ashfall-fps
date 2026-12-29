/**
 * AI of the Slag Fields and Cinder Flats natives (Slag Brute, Ash Lancer) and their mini-bosses
 * (Crucible Sow, Dune Bombard). Called by EnemyManager. The mini-bosses follow the Matriarch pattern:
 * telegraphed attack, long recovery with the core exposed, reinforcements at 66% and 33% health.
 */
import { ASH_BOMBARD, ASH_LANCER, CRUCIBLE_SOW, SLAG_BRUTE } from '../../content/enemies';
import type { Vec3 } from '../types';
import type { AiKit, Enemy, PlayerTarget } from './manager';

const LOCK_AT = 0.65;

/**
 * Shield / vent multiplier of a Slag Brute for direct fire coming from (fromX, fromZ). The shield is down
 * while it recovers from a charge.
 */
export function bruteDamageMul(e: Enemy, fromX: number, fromZ: number): number {
  const P = SLAG_BRUTE;
  const dx = fromX - e.x;
  const dz = fromZ - e.z;
  const d = Math.hypot(dx, dz);
  if (d < 1e-4) return 1;
  const cos = (-Math.sin(e.yaw) * dx - Math.cos(e.yaw) * dz) / d;
  if (cos <= Math.cos((P.ventArcDeg * Math.PI) / 180)) return P.ventMul;
  if (e.state !== 'recover' && cos >= Math.cos((P.shieldArcDeg * Math.PI) / 180)) return P.frontMul;
  return 1;
}

export function updateBrute(k: AiKit, e: Enemy, dt: number, pl: PlayerTarget): void {
  const P = SLAG_BRUTE;
  const dx = pl.pos.x - e.x;
  const dz = pl.pos.z - e.z;
  const d = Math.sqrt(dx * dx + dz * dz) || 0.001;
  const dy = Math.abs(pl.pos.y - e.y);
  // How far the player is off its facing direction: it only charges what it is looking at.
  const facing = (-Math.sin(e.yaw) * dx - Math.cos(e.yaw) * dz) / d;
  switch (e.state) {
    case 'spawning':
      k.move(e, 0, 0, 0, dt, 10);
      if (e.stateT >= e.stateDur) k.setState(e, 'advance', 0);
      break;
    case 'advance': {
      e.exposed = false;
      if (pl.alive && d < P.bashRange && dy < 2 && k.time >= e.cd && facing > 0.85) {
        k.setState(e, 'windup', P.windup);
        k.tell(e, 'bash', P.windup);
        break;
      }
      // Walk like any ground unit, but the body (and shield) only turns at turnRate.
      const yaw = e.yaw;
      k.pursue(e, dt, pl, d < 1.6 ? 0 : P.speed, 4);
      e.yaw = yaw;
      if (d < 9) k.faceToward(e, dx, dz, P.turnRate, dt);
      else k.faceToward(e, e.dirx, e.dirz, P.turnRate, dt);
      break;
    }
    case 'windup':
      k.move(e, 0, 0, 0, dt, 14);
      if (e.stateT < e.stateDur * LOCK_AT) k.faceToward(e, dx, dz, P.turnRate, dt);
      if (e.stateT >= e.stateDur) {
        e.ax = -Math.sin(e.yaw);
        e.az = -Math.cos(e.yaw);
        e.hitDone = false;
        k.setState(e, 'attack', P.chargeTime);
        k.release(e, 'bash');
      }
      break;
    case 'attack':
      k.lunge(e, dt, P.chargeSpeed);
      if (!e.hitDone && pl.alive && d < P.reach && dy < 2) {
        e.hitDone = true;
        pl.hurt(P.damage, { x: e.x, y: e.y + 1.2, z: e.z });
      }
      if (e.stateT >= e.stateDur) {
        k.setState(e, 'recover', P.recover);
        e.attack = null;
        e.exposed = true;
      }
      break;
    case 'recover':
    case 'stagger':
      k.move(e, 0, 0, 0, dt, 10);
      if (e.stateT >= e.stateDur) {
        k.setState(e, 'advance', 0);
        e.exposed = false;
        e.cd = k.time + 0.6;
      }
      break;
    default:
      break;
  }
}

export function updateLancer(k: AiKit, e: Enemy, dt: number, pl: PlayerTarget): void {
  const P = ASH_LANCER;
  const dx = pl.pos.x - e.x;
  const dz = pl.pos.z - e.z;
  const d = Math.sqrt(dx * dx + dz * dz) || 0.001;
  const muzzle = { x: e.x, y: e.y + P.muzzle, z: e.z };
  const sees = () => k.canSee(muzzle, { x: pl.pos.x, y: pl.pos.y + 1.2, z: pl.pos.z });
  switch (e.state) {
    case 'spawning':
      k.move(e, 0, 0, 0, dt, 10);
      if (e.stateT >= e.stateDur) {
        k.setState(e, 'advance', 0);
        e.cd = k.time + k.rng.range(0.8, 2);
      }
      break;
    case 'advance': {
      if (k.time >= e.losT) {
        e.losT = k.time + 0.25;
        e.los = sees();
      }
      if (pl.alive && e.los && d < P.range - 4 && k.time >= e.cd) {
        e.holding = true;
        e.flinch = 0;
        e.ax = pl.pos.x;
        e.ay = pl.pos.y + 1.0;
        e.az = pl.pos.z;
        k.setState(e, 'windup', P.windup);
        k.tell(e, 'aim', P.windup);
        break;
      }
      if (!e.los || d > P.keepMax) {
        e.holding = false;
        k.pursue(e, dt, pl, P.speed, 4);
        break;
      }
      // In the pocket: back off when crowded, otherwise sidle.
      e.holding = true;
      if (k.time >= e.decideT) {
        e.decideT = k.time + 0.3;
        if (d < P.keepMin) k.steer(e, -dx / d - (dz / d) * e.side * 0.5, -dz / d + (dx / d) * e.side * 0.5);
        else k.steer(e, (-dz / d) * e.side, (dx / d) * e.side);
        if (k.rng.chance(0.08)) e.side = -e.side;
      }
      k.move(e, e.dirx, e.dirz, d < P.keepMin ? P.speed : P.speed * 0.4, dt, 8);
      k.faceToward(e, dx, dz, 8, dt);
      break;
    }
    case 'windup': {
      k.move(e, 0, 0, 0, dt, 14);
      if (e.stateT < e.stateDur * P.lockAt) {
        e.ax = pl.pos.x;
        e.ay = pl.pos.y + 1.0;
        e.az = pl.pos.z;
      }
      k.faceToward(e, e.ax - e.x, e.az - e.z, 20, dt);
      if (e.flinch >= P.flinchDamage && e.stateT < e.stateDur * P.lockAt) {
        k.setState(e, 'stagger', 0.7);
        e.attack = null;
        e.cd = k.time + P.cooldown[0];
        break;
      }
      if (e.stateT >= e.stateDur) {
        k.setState(e, 'attack', 0.2);
        k.release(e, 'lance', { x: e.ax, y: e.ay, z: e.az });
        if (pl.alive && lineHit(muzzle, e, pl, P.halfWidth, P.range) && sees()) pl.hurt(P.damage, muzzle);
      }
      break;
    }
    case 'attack':
      k.move(e, 0, 0, 0, dt, 14);
      if (e.stateT >= e.stateDur) {
        k.setState(e, 'recover', P.recover);
        e.attack = null;
      }
      break;
    case 'recover':
    case 'stagger':
      k.move(e, 0, 0, 0, dt, 10);
      if (e.stateT >= e.stateDur) {
        k.setState(e, 'advance', 0);
        e.cd = k.time + k.rng.range(P.cooldown[0], P.cooldown[1]) - P.recover;
        e.side = k.rng.chance(0.5) ? 1 : -1;
      }
      break;
    default:
      break;
  }
}

/** True when the player's chest is within `halfWidth` of the ray from `from` through the locked point. */
function lineHit(from: Vec3, e: Enemy, pl: PlayerTarget, halfWidth: number, range: number): boolean {
  const vx = e.ax - from.x;
  const vy = e.ay - from.y;
  const vz = e.az - from.z;
  const l = Math.hypot(vx, vy, vz);
  if (l < 1e-4) return false;
  const px = pl.pos.x - from.x;
  const py = pl.pos.y + 1.0 - from.y;
  const pz = pl.pos.z - from.z;
  const t = (px * vx + py * vy + pz * vz) / l;
  if (t < 0 || t > range) return false;
  return Math.hypot(px - (vx / l) * t, py - (vy / l) * t, pz - (vz / l) * t) <= halfWidth;
}

export function updateSectorBoss(k: AiKit, e: Enemy, dt: number, pl: PlayerTarget): void {
  const sow = e.kind === 'crucible_sow';
  const P = sow ? CRUCIBLE_SOW : ASH_BOMBARD;
  const dx = pl.pos.x - e.x;
  const dz = pl.pos.z - e.z;
  const d = Math.sqrt(dx * dx + dz * dz) || 0.001;
  switch (e.state) {
    case 'spawning':
      k.move(e, 0, 0, 0, dt, 10);
      if (e.stateT >= e.stateDur) {
        k.setState(e, 'advance', 0);
        e.cd = k.time + 1.0;
        k.emit({ type: 'boss_phase', phase: 1 });
      }
      break;
    case 'advance': {
      e.exposed = false;
      if (pl.alive && k.time >= e.cd) {
        if (e.callsDone < P.call.thresholds.length && e.hp / e.maxHp <= P.call.thresholds[e.callsDone]!) {
          k.setState(e, 'windup', P.call.windup);
          k.tell(e, 'call', P.call.windup);
          k.callAdds(e, e.callsDone, P.call.windup + 0.3);
          k.emit({ type: 'boss_phase', phase: e.callsDone + 2 });
          e.callsDone++;
          break;
        }
        const atk = sow
          ? d < CRUCIBLE_SOW.slam.range && e.lastBossAtk !== 'slam' ? 'slam' : d <= CRUCIBLE_SOW.pour.range ? 'pour' : null
          : d < ASH_BOMBARD.vent.range && e.lastBossAtk !== 'vent' ? 'vent'
          : d <= ASH_BOMBARD.fireRange && k.canSee({ x: e.x, y: e.y + e.height * 0.5, z: e.z }, { x: pl.pos.x, y: pl.pos.y + 1.6, z: pl.pos.z }) ? 'barrage' : null;
        if (atk) {
          const dur = atk === 'slam' ? CRUCIBLE_SOW.slam.windup : atk === 'pour' ? CRUCIBLE_SOW.pour.windup : atk === 'vent' ? ASH_BOMBARD.vent.windup : ASH_BOMBARD.barrage.windup;
          e.lastBossAtk = atk;
          e.spots = null;
          k.setState(e, 'windup', dur);
          k.tell(e, atk, dur);
          break;
        }
      }
      // The Bombard plants itself at range; the Sow keeps coming.
      if (!sow && d < ASH_BOMBARD.holdRange && k.canSee({ x: e.x, y: e.y + e.height * 0.5, z: e.z }, { x: pl.pos.x, y: pl.pos.y + 1.6, z: pl.pos.z })) {
        e.holding = true;
        k.move(e, 0, 0, 0, dt, 8);
        k.faceToward(e, dx, dz, 2.5, dt);
      } else {
        e.holding = false;
        k.pursue(e, dt, pl, P.walkSpeed, 6);
      }
      break;
    }
    case 'windup': {
      k.move(e, 0, 0, 0, dt, 8);
      if (e.attack !== 'call' && e.stateT < e.stateDur * LOCK_AT) k.faceToward(e, dx, dz, 3, dt);
      if (e.attack === 'pour' && !e.spots && e.stateT >= e.stateDur * 0.25) {
        e.spots = pourSpots(k, e, pl);
        const left = e.stateDur - e.stateT;
        for (const s of e.spots) k.emit({ type: 'enemy_tell', id: e.id, kind: e.kind, attack: 'pour_spot', pos: s, duration: left });
      }
      if (e.stateT >= e.stateDur) resolve(k, e, pl);
      break;
    }
    case 'attack':
      k.move(e, 0, 0, 0, dt, 10);
      if (e.attack === 'barrage') {
        k.faceToward(e, dx, dz, 2, dt);
        stepBarrage(k, e, dt, pl);
      }
      if (e.stateT >= e.stateDur) {
        const rec = e.attack === 'slam' ? CRUCIBLE_SOW.slam.recover
          : e.attack === 'pour' ? CRUCIBLE_SOW.pour.recover
          : e.attack === 'vent' ? ASH_BOMBARD.vent.recover
          : ASH_BOMBARD.barrage.recover;
        k.setState(e, 'recover', rec);
        e.exposed = true;
        e.armorBroken = false;
      }
      break;
    case 'recover':
      k.move(e, 0, 0, 0, dt, 6);
      if (e.stateT >= e.stateDur) {
        k.setState(e, 'advance', 0);
        e.exposed = false;
        e.attack = null;
        e.spots = null;
        e.cd = k.time + P.attackDelay;
      }
      break;
    default:
      break;
  }
}

/** One pool under the player, the rest ringed around them so there is always a way out. */
function pourSpots(k: AiKit, e: Enemy, pl: PlayerTarget): Vec3[] {
  const P = CRUCIBLE_SOW.pour;
  const out: Vec3[] = [{ x: pl.pos.x, y: e.y, z: pl.pos.z }];
  const a0 = k.rng.range(0, Math.PI * 2);
  for (let i = 1; i < P.count; i++) {
    const a = a0 + ((i - 1) / (P.count - 1)) * Math.PI * 2 + k.rng.range(-0.3, 0.3);
    const r = k.rng.range(P.spread[0], P.spread[1]);
    out.push({ x: pl.pos.x + Math.cos(a) * r, y: e.y, z: pl.pos.z + Math.sin(a) * r });
  }
  return out;
}

/**
 * Launches the barrage's shells one after another (each aimed where the player is heading) and lands the
 * ones whose fall time is up. `spots[i]` belongs to the shell launched at `i * interval`.
 */
function stepBarrage(k: AiKit, e: Enemy, dt: number, pl: PlayerTarget): void {
  const P = ASH_BOMBARD.barrage;
  const spots = e.spots ?? (e.spots = []);
  while (spots.length < P.count && e.stateT >= spots.length * P.interval) {
    const s = {
      x: pl.pos.x + pl.vel.x * P.lead + k.rng.range(-P.jitter, P.jitter),
      y: pl.pos.y,
      z: pl.pos.z + pl.vel.z * P.lead + k.rng.range(-P.jitter, P.jitter),
    };
    spots.push(s);
    k.emit({ type: 'enemy_tell', id: e.id, kind: e.kind, attack: 'shell_spot', pos: s, duration: P.fall });
  }
  for (let i = 0; i < spots.length; i++) {
    const land = i * P.interval + P.fall;
    if (e.stateT < land || e.stateT - dt >= land) continue;
    const s = spots[i]!;
    k.emit({ type: 'enemy_attack', id: e.id, kind: e.kind, attack: 'shell', pos: s });
    if (pl.alive && Math.abs(pl.pos.y - s.y) < 2.6 && Math.hypot(pl.pos.x - s.x, pl.pos.z - s.z) <= P.radius) pl.hurt(P.damage, s);
  }
}

function resolve(k: AiKit, e: Enemy, pl: PlayerTarget): void {
  const d = Math.hypot(pl.pos.x - e.x, pl.pos.z - e.z);
  const level = Math.abs(pl.pos.y - e.y) < 2.6;
  if (e.attack === 'call') {
    k.release(e, 'call');
    k.setState(e, 'recover', (e.kind === 'crucible_sow' ? CRUCIBLE_SOW : ASH_BOMBARD).call.recover);
  } else if (e.attack === 'slam') {
    const P = CRUCIBLE_SOW.slam;
    k.setState(e, 'attack', P.duration);
    k.release(e, 'slam');
    if (pl.alive && level && d <= P.radius) pl.hurt(P.damage, { x: e.x, y: e.y + 1.5, z: e.z });
  } else if (e.attack === 'pour') {
    const P = CRUCIBLE_SOW.pour;
    k.setState(e, 'attack', P.duration);
    k.release(e, 'pour');
    let hit = false;
    for (const s of e.spots ?? []) {
      k.slagPool(e, s);
      if (!hit && pl.alive && level && Math.hypot(pl.pos.x - s.x, pl.pos.z - s.z) <= P.pool.radius) {
        hit = true;
        pl.hurt(P.damage, s);
      }
    }
  } else if (e.attack === 'vent') {
    const P = ASH_BOMBARD.vent;
    k.setState(e, 'attack', P.duration);
    k.release(e, 'vent');
    if (pl.alive && level && d <= P.impactRadius) pl.hurt(P.damage, { x: e.x, y: e.y + 0.5, z: e.z });
    k.zones.addRing({ x: e.x, y: e.y, z: e.z, r: P.impactRadius, speed: P.speed, maxRadius: P.maxRadius, damage: P.damage, clearHeight: P.clearHeight });
  } else {
    const P = ASH_BOMBARD.barrage;
    k.setState(e, 'attack', (P.count - 1) * P.interval + P.fall + 0.1);
    e.spots = [];
    k.release(e, 'barrage');
  }
}
