/**
 * AI of the Vault Matriarch and the Pyre Colossus. Both share one skeleton: walk in, telegraphed attack
 * (aim locks at 65% of the windup), then a long recovery with the core exposed; reinforcements are called
 * once at 66% and once at 33% health.
 */
import { COLOSSUS, MATRIARCH } from '../../content/enemies';
import type { Vec3 } from '../types';
import type { AiKit, Enemy, PlayerTarget } from './manager';

const LOCK_AT = 0.65;

export function updateBoss(k: AiKit, e: Enemy, dt: number, pl: PlayerTarget): void {
  const P = e.kind === 'matriarch' ? MATRIARCH : COLOSSUS;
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
        const atk = chooseAttack(e, d);
        const range = e.kind === 'matriarch' ? MATRIARCH.eruption.range : COLOSSUS.shock.maxRadius - 2;
        if (atk && d <= range && Math.abs(pl.pos.y - e.y) < 3) {
          const dur = windupOf(atk);
          e.lastBossAtk = atk;
          e.ayaw = Math.atan2(-dx, -dz);
          e.ax = pl.pos.x;
          e.az = pl.pos.z;
          e.spots = null;
          k.setState(e, 'windup', dur);
          k.tell(e, atk, dur);
          break;
        }
      }
      k.pursue(e, dt, pl, P.walkSpeed, 6);
      break;
    }
    case 'windup': {
      k.move(e, 0, 0, 0, dt, 8);
      if (e.attack === 'call') {
        if (e.stateT >= e.stateDur) {
          k.release(e, 'call');
          k.setState(e, 'recover', P.call.recover);
        }
        break;
      }
      if (e.stateT < e.stateDur * LOCK_AT) {
        k.faceToward(e, dx, dz, 2.6, dt);
        e.ayaw = e.yaw;
        e.ax = pl.pos.x;
        e.az = pl.pos.z;
      } else if (e.attack === 'eruption' && !e.spots) {
        e.spots = eruptionSpots(k, e, pl);
        const left = e.stateDur - e.stateT;
        for (const s of e.spots) k.emit({ type: 'enemy_tell', id: e.id, kind: e.kind, attack: 'eruption_spot', pos: s, duration: left });
      }
      if (e.stateT >= e.stateDur) resolveAttack(k, e, pl);
      break;
    }
    case 'attack':
      k.move(e, 0, 0, 0, dt, 10);
      if (e.stateT >= e.stateDur) {
        const rec = e.attack === 'sweep' ? MATRIARCH.sweep.recover
          : e.attack === 'eruption' ? MATRIARCH.eruption.recover
          : e.attack === 'wave' ? COLOSSUS.wave.recover
          : COLOSSUS.shock.recover;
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

/** Alternates the two attacks; the long-range one is forced when the close one cannot reach. */
function chooseAttack(e: Enemy, d: number): string | null {
  if (e.kind === 'matriarch') {
    if (d > MATRIARCH.sweep.range - 2) return 'eruption';
    return e.lastBossAtk === 'sweep' ? 'eruption' : 'sweep';
  }
  if (d > COLOSSUS.wave.range - 1) return 'shock';
  return e.lastBossAtk === 'wave' ? 'shock' : 'wave';
}

function windupOf(atk: string): number {
  return atk === 'sweep' ? MATRIARCH.sweep.windup : atk === 'eruption' ? MATRIARCH.eruption.windup : atk === 'wave' ? COLOSSUS.wave.windup : COLOSSUS.shock.windup;
}

/** One circle under the player, the rest scattered around so there is always a gap to step into. */
function eruptionSpots(k: AiKit, e: Enemy, pl: PlayerTarget): Vec3[] {
  const P = MATRIARCH.eruption;
  const out: Vec3[] = [{ x: pl.pos.x, y: e.y, z: pl.pos.z }];
  const a0 = k.rng.range(0, Math.PI * 2);
  for (let i = 1; i < P.count; i++) {
    const a = a0 + ((i - 1) / (P.count - 1)) * Math.PI * 2 + k.rng.range(-0.25, 0.25);
    const r = k.rng.range(P.spread[0], P.spread[1]);
    out.push({ x: pl.pos.x + Math.cos(a) * r, y: e.y, z: pl.pos.z + Math.sin(a) * r });
  }
  return out;
}

function resolveAttack(k: AiKit, e: Enemy, pl: PlayerTarget): void {
  const fx = -Math.sin(e.ayaw);
  const fz = -Math.cos(e.ayaw);
  const dx = pl.pos.x - e.x;
  const dz = pl.pos.z - e.z;
  const d = Math.hypot(dx, dz);
  const level = Math.abs(pl.pos.y - e.y) < 2.6;
  e.yaw = e.ayaw;
  if (e.attack === 'sweep') {
    const P = MATRIARCH.sweep;
    k.setState(e, 'attack', P.duration);
    k.release(e, 'sweep');
    const along = dx * fx + dz * fz;
    const across = Math.abs(dx * fz - dz * fx);
    if (pl.alive && level && along > 0 && along <= P.range && across <= P.halfWidth + 0.35) pl.hurt(P.damage, { x: e.x, y: e.y + 1.5, z: e.z });
  } else if (e.attack === 'eruption') {
    const P = MATRIARCH.eruption;
    k.setState(e, 'attack', P.duration);
    k.release(e, 'eruption');
    let hit = false;
    for (const s of e.spots ?? []) {
      k.emit({ type: 'enemy_attack', id: e.id, kind: e.kind, attack: 'erupt', pos: s });
      if (!hit && pl.alive && level && Math.hypot(pl.pos.x - s.x, pl.pos.z - s.z) <= P.radius) {
        hit = true;
        pl.hurt(P.damage, s);
      }
    }
  } else if (e.attack === 'wave') {
    const P = COLOSSUS.wave;
    k.setState(e, 'attack', P.duration);
    k.release(e, 'wave');
    const cos = d > 1e-4 ? (dx * fx + dz * fz) / d : 1;
    if (pl.alive && level && d <= P.range && cos >= Math.cos((P.halfArcDeg * Math.PI) / 180)) pl.hurt(P.damage, { x: e.x, y: e.y + 2, z: e.z });
    for (let i = 0; i < P.patches; i++) {
      const t = P.range * (0.38 + (0.52 * i) / Math.max(1, P.patches - 1));
      const side = k.rng.range(-0.2, 0.2) * t;
      k.firePatch(e, { x: e.x + fx * t + fz * side, y: e.y, z: e.z + fz * t - fx * side });
    }
  } else {
    const P = COLOSSUS.shock;
    k.setState(e, 'attack', P.duration);
    k.release(e, 'shock');
    const inner = pl.alive && level && d <= P.impactRadius;
    if (inner) pl.hurt(P.damage, { x: e.x, y: e.y + 0.5, z: e.z });
    k.zones.addRing({ x: e.x, y: e.y, z: e.z, r: P.impactRadius, speed: P.speed, maxRadius: P.maxRadius, damage: P.damage, clearHeight: P.clearHeight });
  }
}
