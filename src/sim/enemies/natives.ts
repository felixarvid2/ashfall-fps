/** AI of the Hydroponic Vaults natives (Vine Stalker, Spore Carrier, Root Hound). Called by EnemyManager. */
import { ROOT_HOUND, SPORE_CARRIER, VINE_STALKER } from '../../content/enemies';
import type { AiKit, Enemy, PlayerTarget } from './manager';

export function updateStalker(k: AiKit, e: Enemy, dt: number, pl: PlayerTarget): void {
  const P = VINE_STALKER;
  const dx = pl.pos.x - e.x;
  const dz = pl.pos.z - e.z;
  const d = Math.sqrt(dx * dx + dz * dz) || 0.001;
  const dy = Math.abs(pl.pos.y - e.y);
  switch (e.state) {
    case 'spawning':
      k.move(e, 0, 0, 0, dt, 10);
      if (e.stateT >= e.stateDur) {
        k.setState(e, 'flank', k.rng.range(P.dormant[0], P.dormant[1]));
        e.holding = true;
      }
      break;
    case 'flank': {
      // Dormant in the overgrowth. Wakes on proximity, damage or timeout, so a wave can never stall on it.
      k.move(e, 0, 0, 0, dt, 10);
      e.sx = e.x;
      e.sz = e.z;
      const hurt = k.time - e.lastHit < e.stateT;
      if (hurt || e.stateT >= e.stateDur || (pl.alive && d < P.wakeRange && dy < 3)) {
        e.holding = false;
        k.setState(e, 'advance', 0);
        k.release(e, 'wake');
      }
      break;
    }
    case 'advance':
      e.holding = false;
      if (pl.alive && d < P.lungeRange && dy < 2 && k.time >= e.cd) {
        k.setState(e, 'windup', P.windup);
        k.tell(e, 'lunge', P.windup);
        break;
      }
      k.pursue(e, dt, pl, P.runSpeed, 5);
      break;
    case 'windup':
      k.move(e, 0, 0, 0, dt, 16);
      k.faceToward(e, dx, dz, 14, dt);
      if (e.stateT >= e.stateDur) {
        e.ax = dx / d;
        e.az = dz / d;
        e.hitDone = false;
        k.setState(e, 'attack', P.lungeTime);
        k.release(e, 'lunge');
      }
      break;
    case 'attack':
      k.lunge(e, dt, P.lungeSpeed);
      if (!e.hitDone && pl.alive && d < P.lungeReach && dy < 1.9) {
        e.hitDone = true;
        pl.hurt(P.damage, { x: e.x, y: e.y + 1, z: e.z });
      }
      if (e.stateT >= e.stateDur) {
        k.setState(e, 'recover', P.recover + P.retreatTime);
        e.attack = null;
        e.side = k.rng.chance(0.5) ? 1 : -1;
      }
      break;
    case 'recover':
      if (e.stateT < P.recover) k.move(e, 0, 0, 0, dt, 10);
      else {
        // Break away: back and to one side, so it has to be tracked down or waited for.
        if (k.time >= e.decideT) {
          e.decideT = k.time + 0.15;
          k.steer(e, -dx / d - (dz / d) * e.side * 0.6, -dz / d + (dx / d) * e.side * 0.6);
        }
        k.move(e, e.dirx, e.dirz, P.runSpeed * 0.9, dt, 10);
        k.faceToward(e, e.dirx, e.dirz, 10, dt);
      }
      if (e.stateT >= e.stateDur) {
        k.setState(e, 'advance', 0);
        e.cd = k.time + k.rng.range(0.4, 1.4);
      }
      break;
    case 'stagger':
      e.holding = false;
      k.move(e, 0, 0, 0, dt, 12);
      if (e.stateT >= e.stateDur) k.setState(e, 'advance', 0);
      break;
    default:
      break;
  }
}

export function updateCarrier(k: AiKit, e: Enemy, dt: number, pl: PlayerTarget): void {
  const P = SPORE_CARRIER;
  const dx = pl.pos.x - e.x;
  const dz = pl.pos.z - e.z;
  const d = Math.sqrt(dx * dx + dz * dz);
  switch (e.state) {
    case 'spawning':
      k.move(e, 0, 0, 0, dt, 10);
      if (e.stateT >= e.stateDur) k.setState(e, 'advance', 0);
      break;
    case 'advance': {
      const close = d < P.cloud.radius - 0.5 && k.time >= e.attackAt - P.ventEvery * 0.5;
      if (pl.alive && d < P.ventRange && (k.time >= e.attackAt || close)) {
        k.setState(e, 'windup', P.windup);
        k.tell(e, 'spore', P.windup);
        break;
      }
      k.pursue(e, dt, pl, P.speed, 4);
      break;
    }
    case 'windup':
      k.move(e, 0, 0, 0, dt, 8);
      k.faceToward(e, dx, dz, 3, dt);
      if (e.stateT >= e.stateDur) {
        k.sporeCloud(e);
        e.attackAt = k.time + P.ventEvery;
        k.setState(e, 'recover', 0.6);
        e.attack = null;
      }
      break;
    case 'recover':
    case 'stagger':
      k.move(e, 0, 0, 0, dt, 12);
      if (e.stateT >= e.stateDur) k.setState(e, 'advance', 0);
      break;
    default:
      break;
  }
}

export function updateRootHound(k: AiKit, e: Enemy, dt: number, pl: PlayerTarget): void {
  const P = ROOT_HOUND;
  const dx = pl.pos.x - e.x;
  const dz = pl.pos.z - e.z;
  const d = Math.sqrt(dx * dx + dz * dz) || 0.001;
  const dy = Math.abs(pl.pos.y - e.y);
  switch (e.state) {
    case 'spawning':
      k.move(e, 0, 0, 0, dt, 10);
      if (e.stateT >= e.stateDur) k.setState(e, 'advance', 0);
      break;
    case 'advance': {
      if (pl.alive && d < P.biteRange && dy < 1.8 && k.time >= e.cd) {
        k.setState(e, 'windup', P.windup);
        k.tell(e, 'root', P.windup);
        break;
      }
      // Pack runner: straight in, fanned out a little so the pack arrives from a front, not a queue.
      if (e.path || d > 9) k.pursue(e, dt, pl, P.runSpeed, 5);
      else {
        if (k.time >= e.decideT) {
          e.decideT = k.time + 0.12;
          const spread = d > 4 ? (((e.id % 3) - 1) * 0.55) : 0;
          k.steer(e, dx / d - (dz / d) * spread, dz / d + (dx / d) * spread);
        }
        k.move(e, e.dirx, e.dirz, P.runSpeed, dt, 11);
        k.faceToward(e, e.dirx, e.dirz, 10, dt);
      }
      break;
    }
    case 'windup':
      k.move(e, 0, 0, 0, dt, 16);
      k.faceToward(e, dx, dz, 12, dt);
      if (e.stateT >= e.stateDur) {
        e.ax = dx / d;
        e.az = dz / d;
        e.hitDone = false;
        k.setState(e, 'attack', P.lungeTime);
        k.release(e, 'root');
      }
      break;
    case 'attack':
      k.lunge(e, dt, P.lungeSpeed);
      if (!e.hitDone && pl.alive && d < P.lungeReach && dy < 1.9) {
        e.hitDone = true;
        pl.hurt(P.damage, { x: e.x, y: e.y + 0.4, z: e.z });
        k.rootPlayer(e, pl);
      }
      if (e.stateT >= e.stateDur) {
        k.setState(e, 'recover', P.recover);
        e.attack = null;
      }
      break;
    case 'recover':
      k.move(e, 0, 0, 0, dt, 9);
      if (e.stateT >= e.stateDur) {
        k.setState(e, 'advance', 0);
        e.cd = k.time + k.rng.range(0.3, 1.1);
      }
      break;
    case 'stagger':
      k.move(e, 0, 0, 0, dt, 12);
      if (e.stateT >= e.stateDur) k.setState(e, 'advance', 0);
      break;
    default:
      break;
  }
}
