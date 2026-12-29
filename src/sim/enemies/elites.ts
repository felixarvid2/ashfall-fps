/**
 * AI of the branch elites (Slag Foreman, Ash Broodback, Graft Tender): a plain walk-up-and-hit body. What
 * sets each apart (aura, split, regrowth) lives in EnemyManager, where damage and death happen.
 */
import { ASH_BROODBACK, GRAFT_TENDER, SLAG_FOREMAN } from '../../content/enemies';
import type { AiKit, Enemy, PlayerTarget } from './manager';

export function updateElite(k: AiKit, e: Enemy, dt: number, pl: PlayerTarget): void {
  const P = e.kind === 'slag_foreman' ? SLAG_FOREMAN : e.kind === 'ash_broodback' ? ASH_BROODBACK : GRAFT_TENDER;
  const dx = pl.pos.x - e.x;
  const dz = pl.pos.z - e.z;
  const d = Math.sqrt(dx * dx + dz * dz);
  const dy = Math.abs(pl.pos.y - e.y);
  switch (e.state) {
    case 'spawning':
      k.move(e, 0, 0, 0, dt, 10);
      if (e.stateT >= e.stateDur) k.setState(e, 'advance', 0);
      break;
    case 'advance':
      if (pl.alive && d < P.attackRange && dy < 2.2 && k.time >= e.cd) {
        k.setState(e, 'windup', P.windup);
        k.tell(e, 'swing', P.windup);
        break;
      }
      k.pursue(e, dt, pl, P.speed, 4);
      break;
    case 'windup':
      k.move(e, 0, 0, 0, dt, 14);
      k.faceToward(e, dx, dz, 3, dt);
      if (e.stateT >= e.stateDur) {
        k.setState(e, 'attack', P.swing);
        k.release(e, 'swing');
        const dot = d > 1e-4 ? (-Math.sin(e.yaw) * dx - Math.cos(e.yaw) * dz) / d : 1;
        if (pl.alive && d <= P.reach && dy < 2.4 && dot > 0.2) pl.hurt(P.damage, { x: e.x, y: e.y + 1.2, z: e.z });
      }
      break;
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
        e.cd = k.time + 0.3;
      }
      break;
    default:
      break;
  }
}
