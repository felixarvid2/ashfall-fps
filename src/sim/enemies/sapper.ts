/** AI of the Ash Sapper (relay approach): circle at range and leave proximity mines behind. */
import { SAPPER } from '../../content/enemies';
import type { AiKit, Enemy, PlayerTarget } from './manager';

export function updateSapper(k: AiKit, e: Enemy, dt: number, pl: PlayerTarget): void {
  const P = SAPPER;
  const dx = pl.pos.x - e.x;
  const dz = pl.pos.z - e.z;
  const d = Math.sqrt(dx * dx + dz * dz) || 0.001;
  switch (e.state) {
    case 'spawning':
      k.move(e, 0, 0, 0, dt, 10);
      if (e.stateT >= e.stateDur) {
        k.setState(e, 'advance', 0);
        e.side = k.rng.chance(0.5) ? 1 : -1;
        e.attackAt = k.time + 1.2;
      }
      break;
    case 'advance':
      if (pl.alive && k.time >= e.attackAt && d < P.keepMax + 4) {
        k.setState(e, 'windup', P.windup);
        k.tell(e, 'plant', P.windup);
        break;
      }
      if (e.path || d > P.keepMax) k.pursue(e, dt, pl, P.speed, 5);
      else {
        if (k.time >= e.decideT) {
          e.decideT = k.time + 0.25;
          // Across the lanes: sideways, drifting back out if the player closes in.
          const out = d < P.keepMin ? 1.2 : 0;
          if (k.rng.chance(0.08)) e.side = -e.side;
          k.steer(e, (-dz / d) * e.side - (dx / d) * out, (dx / d) * e.side - (dz / d) * out);
        }
        k.move(e, e.dirx, e.dirz, P.speed, dt, 9);
        k.faceToward(e, e.dirx, e.dirz, 9, dt);
      }
      break;
    case 'windup':
      k.move(e, 0, 0, 0, dt, 14);
      if (e.stateT >= e.stateDur) {
        k.layMine(e);
        e.attackAt = k.time + P.plantEvery;
        k.setState(e, 'recover', P.recover);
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
