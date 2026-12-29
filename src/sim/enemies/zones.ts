/**
 * Lingering area effects owned by the enemy manager: spore clouds, burning slag patches and the Pyre
 * Colossus' expanding shockwave. They outlive the enemy that made them and are emptied by `clear()`.
 */
import type { ZoneDef } from '../../content/enemies';
import type { Vec3 } from '../types';
import type { PlayerTarget } from './manager';

export interface Zone {
  kind: 'spore' | 'fire';
  x: number;
  y: number;
  z: number;
  age: number;
  def: ZoneDef;
}

export interface Ring {
  x: number;
  y: number;
  z: number;
  r: number;
  speed: number;
  maxRadius: number;
  damage: number;
  clearHeight: number;
  hit: boolean;
}

/** Seconds between damage ticks while standing in a zone. */
export const ZONE_TICK = 0.5;
/** Half thickness of the shockwave front (m), the player radius included. */
const RING_HALF = 0.6;

export class ZoneField {
  readonly zones: Zone[] = [];
  readonly rings: Ring[] = [];
  private tick = 0;

  add(kind: Zone['kind'], pos: Vec3, def: ZoneDef): void {
    this.zones.push({ kind, x: pos.x, y: pos.y, z: pos.z, age: 0, def });
  }

  addRing(ring: Omit<Ring, 'hit'>): void {
    this.rings.push({ ...ring, hit: false });
  }

  clear(): void {
    this.zones.length = 0;
    this.rings.length = 0;
    this.tick = 0;
  }

  /** True while the player stands in an armed zone. */
  private inside(z: Zone, p: Vec3): boolean {
    if (z.age < z.def.arm) return false;
    const dx = p.x - z.x;
    const dz = p.z - z.z;
    return dx * dx + dz * dz <= z.def.radius * z.def.radius && Math.abs(p.y - z.y) < 2.4;
  }

  step(dt: number, player: PlayerTarget): void {
    for (let i = this.zones.length - 1; i >= 0; i--) {
      const z = this.zones[i]!;
      z.age += dt;
      if (z.age >= z.def.duration) this.zones.splice(i, 1);
    }
    // Overlapping zones do not stack: each tick deals the strongest one only.
    let worst: Zone | null = null;
    if (player.alive) for (const z of this.zones) if (this.inside(z, player.pos) && (!worst || z.def.dps > worst.def.dps)) worst = z;
    if (worst) {
      this.tick -= dt;
      if (this.tick <= 0) {
        this.tick += ZONE_TICK;
        player.hurt(worst.def.dps * ZONE_TICK, { x: worst.x, y: worst.y + 0.5, z: worst.z });
      }
    } else this.tick = Math.max(0, this.tick - dt);

    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i]!;
      const prev = r.r;
      r.r += r.speed * dt;
      if (!r.hit && player.alive && !player.dashing) {
        const d = Math.hypot(player.pos.x - r.x, player.pos.z - r.z);
        const h = player.pos.y - r.y;
        if (d >= prev - RING_HALF && d <= r.r + RING_HALF && h < r.clearHeight && h > -2) {
          r.hit = true;
          player.hurt(r.damage, { x: r.x, y: r.y + 0.5, z: r.z });
        }
      }
      if (r.r >= r.maxRadius) this.rings.splice(i, 1);
    }
  }
}
