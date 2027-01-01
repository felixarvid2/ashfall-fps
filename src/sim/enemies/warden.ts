/**
 * AI of the Signal Warden (relay boss pool): drift toward the player, telegraph an attack (aim locks at 65%
 * of the windup), then hang open. Three blows: the arc lattice (step between the lanes), the scythe beam
 * (jump it, dash through it or use cover) and a point-blank nova ring.
 */
import { WARDEN } from '../../content/enemies';
import type { AiKit, Enemy, PlayerTarget } from './manager';

const LOCK_AT = 0.65;
/** The lattice's second fan fires this long into the attack, turned half a lane so the first gaps close. */
export const ECHO_AT = 0.75;
const RAD = Math.PI / 180;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Beam yaw `t` seconds into the scythe: it starts on one side of the locked aim and crosses to the other. */
export function scytheYaw(aim: number, dir: number, t: number): number {
  const P = WARDEN.scythe;
  return aim + dir * P.arcDeg * RAD * (Math.min(1, Math.max(0, t / P.duration)) - 0.5);
}

export function updateWarden(k: AiKit, e: Enemy, dt: number, pl: PlayerTarget): void {
  const P = WARDEN;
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
        const atk = d < P.nova.range && e.lastBossAtk !== 'nova' ? 'nova' : e.lastBossAtk === 'lattice' && d <= P.scythe.range ? 'scythe' : 'lattice';
        if (d <= P.lattice.range && Math.abs(pl.pos.y - e.y) < 3) {
          const dur = P[atk].windup;
          e.lastBossAtk = atk;
          e.ayaw = Math.atan2(-dx, -dz);
          if (atk === 'scythe') e.side = e.side === 1 ? -1 : 1;
          k.setState(e, 'windup', dur);
          k.tell(e, atk, dur);
          break;
        }
      }
      k.pursue(e, dt, pl, P.walkSpeed, 6);
      break;
    }
    case 'windup':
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
      } else if (e.attack === 'scythe') {
        // Swing round to where the beam will start, so the start line and the sweep direction can be read.
        const want = scytheYaw(e.ayaw, e.side, 0);
        e.yaw += wrap(want - e.yaw) * Math.min(1, dt * 12);
      }
      if (e.stateT >= e.stateDur) release(k, e, pl);
      break;
    case 'attack':
      k.move(e, 0, 0, 0, dt, 10);
      if (e.attack === 'scythe') sweep(k, e, pl);
      // `hitDone` marks the echo as fired (the lattice has two volleys).
      else if (e.attack === 'lattice' && !e.hitDone && e.stateT >= ECHO_AT) {
        e.hitDone = true;
        fan(k, e, pl, e.ayaw + (WARDEN.lattice.spreadDeg / 2) * RAD);
      }
      if (e.stateT >= e.stateDur) {
        k.setState(e, 'recover', e.attack === 'scythe' ? P.scythe.recover : e.attack === 'nova' ? P.nova.recover : P.lattice.recover);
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
        e.cd = k.time + P.attackDelay;
      }
      break;
    default:
      break;
  }
}

function release(k: AiKit, e: Enemy, pl: PlayerTarget): void {
  const level = Math.abs(pl.pos.y - e.y) < 2.6;
  const dx = pl.pos.x - e.x;
  const dz = pl.pos.z - e.z;
  if (e.attack === 'lattice') {
    const P = WARDEN.lattice;
    e.yaw = e.ayaw;
    e.hitDone = false;
    k.setState(e, 'attack', P.duration);
    fan(k, e, pl, e.ayaw);
  } else if (e.attack === 'scythe') {
    e.yaw = scytheYaw(e.ayaw, e.side, 0);
    e.hitDone = false;
    k.setState(e, 'attack', WARDEN.scythe.duration);
    k.release(e, 'scythe');
  } else {
    const P = WARDEN.nova;
    k.setState(e, 'attack', P.duration);
    k.release(e, 'nova');
    if (pl.alive && level && Math.hypot(dx, dz) <= P.impactRadius) pl.hurt(P.damage, { x: e.x, y: e.y + 0.5, z: e.z });
    k.zones.addRing({ x: e.x, y: e.y, z: e.z, r: P.impactRadius, speed: P.speed, maxRadius: P.maxRadius, damage: P.damage, clearHeight: P.clearHeight });
  }
}

/** One volley of lanes around `yaw`; a player is hit by at most one lane of it. */
function fan(k: AiKit, e: Enemy, pl: PlayerTarget, yaw: number): void {
  const P = WARDEN.lattice;
  k.release(e, 'lattice');
  if (!pl.alive || Math.abs(pl.pos.y - e.y) >= 2.6) return;
  const dx = pl.pos.x - e.x;
  const dz = pl.pos.z - e.z;
  for (let i = 0; i < P.spokes; i++) {
    const a = yaw + (i - (P.spokes - 1) / 2) * P.spreadDeg * RAD;
    const fx = -Math.sin(a);
    const fz = -Math.cos(a);
    const along = dx * fx + dz * fz;
    if (along > 0 && along <= P.range && Math.abs(dx * fz - dz * fx) <= P.halfWidth + 0.35) {
      pl.hurt(P.damage, { x: e.x, y: e.y + 1.5, z: e.z });
      return;
    }
  }
}

/** The beam hits once per sweep, when it crosses the player's bearing. */
function sweep(k: AiKit, e: Enemy, pl: PlayerTarget): void {
  const P = WARDEN.scythe;
  const prev = e.yaw;
  e.yaw = scytheYaw(e.ayaw, e.side, e.stateT);
  if (e.hitDone || !pl.alive || pl.dashing) return;
  const dx = pl.pos.x - e.x;
  const dz = pl.pos.z - e.z;
  const d = Math.hypot(dx, dz);
  const h = pl.pos.y - e.y;
  if (d > P.range || d < 0.5 || h >= P.clearHeight || h < -2) return;
  const bearing = Math.atan2(-dx, -dz);
  const slack = Math.atan(0.35 / d);
  const step = wrap(e.yaw - prev);
  const rel = wrap(bearing - prev) * Math.sign(step || e.side);
  if (rel < -slack || rel > Math.abs(step) + slack) return;
  if (!k.canSee({ x: e.x, y: e.y + 0.5, z: e.z }, { x: pl.pos.x, y: pl.pos.y + 0.3, z: pl.pos.z })) return;
  e.hitDone = true;
  pl.hurt(P.damage, { x: e.x, y: e.y + 0.5, z: e.z });
}
