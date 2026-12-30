/**
 * World-space effects of the Vaults natives and the new bosses, driven purely by sim events: spore clouds,
 * burning slag patches, root-eruption telegraphs, the Colossus shockwave ring and flame breath, and the
 * snare around a rooted player. Timing uses sim time, so effects freeze with the sim during drafts.
 */
import * as THREE from 'three';
import { ASH_BOMBARD, COLOSSUS, CRUCIBLE_SOW, MATRIARCH, ROOT_HOUND, SAPPER, SPORE_CARRIER, WARDEN } from '../content/enemies';
import type { GameEvent, Vec3 } from '../sim/types';
import { addHeat } from './haze';
import { makeGlowTexture } from './textures';

interface Effect {
  obj: THREE.Object3D;
  born: number;
  life: number;
  update(age: number, k: number): void;
  /** Sapper mines: found again by their spot when they trip, burst or go dark. */
  key?: string;
}

const mineKey = (p: Vec3) => `${p.x.toFixed(2)},${p.z.toFixed(2)}`;

const additive = (color: number) =>
  new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });

export class EnemyFx {
  /** From the flash intensity setting. */
  flashScale = 1;
  readonly group = new THREE.Group();
  private live: Effect[] = [];
  /** Where each mini-boss stood when it began its attack: slag and shells are lobbed from there. */
  private origins = new Map<number, Vec3>();
  private queue: GameEvent[] = [];
  private glow = makeGlowTexture();
  private disc = new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2);
  private edge = new THREE.RingGeometry(0.9, 1, 48).rotateX(-Math.PI / 2);
  private spike = new THREE.ConeGeometry(0.15, 1.2, 5).translate(0, 0.6, 0);
  private puck = new THREE.CylinderGeometry(0.34, 0.44, 0.2, 14).translate(0, 0.1, 0);
  private wall = new THREE.CylinderGeometry(1, 1, 0.55, 64, 1, true).translate(0, 0.28, 0);

  handleEvent(ev: GameEvent): void {
    if (ev.type === 'enemy_tell' || ev.type === 'enemy_attack') this.queue.push(ev);
  }

  reset(): void {
    for (const f of this.live) this.drop(f);
    this.live.length = 0;
    this.queue.length = 0;
    this.origins.clear();
  }

  private drop(f: Effect): void {
    this.group.remove(f.obj);
    f.obj.traverse((o) => {
      const mat = (o as THREE.Mesh).material as THREE.Material | undefined;
      mat?.dispose();
    });
  }

  private add(obj: THREE.Object3D, pos: Vec3, now: number, life: number, update: Effect['update']): void {
    obj.position.set(pos.x, pos.y, pos.z);
    this.group.add(obj);
    this.live.push({ obj, born: now, life, update });
  }

  private flat(geo: THREE.BufferGeometry, color: number, y = 0.07): THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> {
    const m = new THREE.Mesh(geo, additive(color));
    m.position.y = y;
    m.renderOrder = 3;
    return m;
  }

  private puff(color: number, size: number, blending: THREE.Blending): THREE.Sprite {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color, transparent: true, depthWrite: false, opacity: 0, blending }));
    s.scale.setScalar(size);
    s.renderOrder = 6;
    return s;
  }

  /** A lingering volume: ground disc + edge ring + a heap of drifting billboards. */
  private zone(pos: Vec3, now: number, radius: number, life: number, arm: number, core: number, haze: number, rise: number, blending: THREE.Blending): void {
    const g = new THREE.Group();
    const disc = this.flat(this.disc, core);
    const rim = this.flat(this.edge, core, 0.09);
    disc.scale.setScalar(radius);
    rim.scale.setScalar(radius);
    g.add(disc, rim);
    const puffs: { s: THREE.Sprite; a: number; r: number; h: number; p: number }[] = [];
    for (let i = 0; i < 18; i++) {
      const a = i * 2.4;
      const r = radius * 0.85 * Math.sqrt((i + 0.5) / 18);
      const s = this.puff(haze, radius * (0.55 + 0.2 * ((i * 7) % 3)), blending);
      puffs.push({ s, a, r, h: 0.35 + rise * ((i * 5) % 7) / 7, p: (i * 0.37) % 1 });
      g.add(s);
    }
    this.add(g, pos, now, life, (age) => {
      const grow = Math.min(1, age / Math.max(0.05, arm));
      const fade = Math.min(1, (life - age) / 0.8);
      // burning ground shimmers (dropped by post.ts's quality levels without haze)
      if (blending === THREE.AdditiveBlending) addHeat(pos, radius * 0.5, 0.7 * fade * grow);
      disc.material.opacity = 0.14 * fade * grow;
      rim.material.opacity = (0.35 + 0.15 * Math.sin(age * 6)) * fade;
      for (const q of puffs) {
        const drift = age * 0.35 + q.a;
        const lift = blending === THREE.AdditiveBlending ? (age * 0.9 + q.p) % 1 : 0.15 * Math.sin(age * 1.4 + q.a);
        q.s.position.set(Math.cos(drift) * q.r * grow, q.h + lift, Math.sin(drift) * q.r * grow);
        q.s.material.opacity = fade * (0.3 + 0.7 * grow) * (blending === THREE.AdditiveBlending ? 0.5 * (1 - lift * 0.7) : 0.24);
      }
    });
  }

  private spawn(ev: GameEvent, now: number): void {
    if (ev.type === 'enemy_tell') {
      if (ev.attack === 'pour' || ev.attack === 'barrage') this.origins.set(ev.id, ev.pos);
      if (ev.attack === 'pour_spot') this.lob(ev.id, ev.pos, now, ev.duration, CRUCIBLE_SOW.pour.pool.radius, 0xff6a10, 3.6);
      if (ev.attack === 'shell_spot') this.lob(ev.id, ev.pos, now, ev.duration, ASH_BOMBARD.barrage.radius, 0xffc030, 4.2);
      if (ev.attack !== 'eruption_spot') return;
      const R = MATRIARCH.eruption.radius;
      const g = new THREE.Group();
      const rim = this.flat(this.edge, 0x9cff40);
      const fill = this.flat(this.disc, 0x6cc020, 0.06);
      rim.scale.setScalar(R);
      g.add(rim, fill);
      const life = ev.duration;
      this.add(g, ev.pos, now, life, (age, k) => {
        fill.scale.setScalar(Math.max(0.05, R * k));
        fill.material.opacity = 0.18 + 0.25 * k;
        rim.material.opacity = 0.55 + 0.45 * Math.sin(age * (10 + 25 * k));
      });
      return;
    }
    if (ev.type !== 'enemy_attack') return;
    const pos = ev.pos;
    switch (ev.attack) {
      case 'spore_cloud': {
        const c = SPORE_CARRIER.cloud;
        this.zone(pos, now, c.radius, c.duration, c.arm, 0xb8d830, 0x8c9c30, 1.3, THREE.NormalBlending);
        break;
      }
      case 'fire_patch': {
        const c = COLOSSUS.wave.patch;
        this.zone(pos, now, c.radius, c.duration, c.arm, 0xff6010, 0xff7a18, 0.5, THREE.AdditiveBlending);
        break;
      }
      case 'erupt': {
        const R = MATRIARCH.eruption.radius;
        const g = new THREE.Group();
        const mat = new THREE.MeshStandardMaterial({ color: 0x3a2c18, emissive: 0x2c4a0c, emissiveIntensity: 0.7, roughness: 0.8, transparent: true });
        for (let i = 0; i < 9; i++) {
          const s = new THREE.Mesh(this.spike, mat);
          const a = i * 2.4;
          const r = R * 0.8 * Math.sqrt(i / 9);
          s.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
          s.rotation.set(Math.sin(a) * 0.35, 0, -Math.cos(a) * 0.35);
          s.scale.setScalar(i === 0 ? 1.3 : 0.7 + (i % 3) * 0.2);
          g.add(s);
        }
        const flash = this.flat(this.disc, 0xb0ff50);
        flash.scale.setScalar(R);
        g.add(flash);
        this.add(g, pos, now, 0.8, (age) => {
          const up = Math.min(1, age / 0.1) * (age > 0.55 ? Math.max(0, 1 - (age - 0.55) / 0.25) : 1);
          for (let i = 0; i < 9; i++) g.children[i]!.position.y = (up - 1) * 1.8;
          flash.material.opacity = Math.max(0, 0.7 - age * 2) * this.flashScale;
        });
        break;
      }
      case 'split': {
        // The sacs burst: a short green splash where the clutch comes out.
        this.zone(pos, now, 2.2, 0.9, 0, 0x6aff50, 0x8c9c70, 1.6, THREE.NormalBlending);
        break;
      }
      case 'slag_pool': {
        const c = CRUCIBLE_SOW.pour.pool;
        this.zone(pos, now, c.radius, c.duration, c.arm, 0xff5008, 0xff8a20, 0.35, THREE.AdditiveBlending);
        break;
      }
      case 'mine_laid':
        this.mine(pos, now);
        break;
      case 'mine_trip':
        this.trip(pos, now);
        break;
      case 'mine_blow':
      case 'mine_dud':
        for (const f of this.live) if (f.key === mineKey(pos)) f.life = 0;
        break;
      case 'nova':
      case 'vent':
      case 'shock': {
        const P = ev.attack === 'vent' ? ASH_BOMBARD.vent : ev.attack === 'nova' ? WARDEN.nova : COLOSSUS.shock;
        const green = ev.attack === 'nova';
        const g = new THREE.Group();
        const band = new THREE.Mesh(this.wall, additive(green ? 0x30ff90 : 0xff8020));
        const rim = this.flat(this.edge, green ? 0xc0ffe0 : 0xffd070, 0.1);
        g.add(band, rim);
        const life = (P.maxRadius - P.impactRadius) / P.speed;
        this.add(g, pos, now, life, (age, k) => {
          const r = P.impactRadius + P.speed * age;
          band.scale.set(r, 1 - 0.3 * k, r);
          rim.scale.setScalar(r);
          (band.material as THREE.MeshBasicMaterial).opacity = 0.75 * (1 - k * 0.6);
          rim.material.opacity = 1 - k * 0.5;
        });
        break;
      }
      case 'snare': {
        // Roots closing around the rooted player's feet: visible on the ground when looking down or ahead.
        const g = new THREE.Group();
        const mat = new THREE.MeshStandardMaterial({ color: 0x3c4a1c, emissive: 0x2c8030, emissiveIntensity: 1, roughness: 0.9 });
        for (let i = 0; i < 9; i++) {
          const a = (i / 9) * Math.PI * 2;
          const s = new THREE.Mesh(this.spike, mat);
          s.position.set(Math.cos(a) * 0.95, 0, Math.sin(a) * 0.95);
          s.rotation.set(-Math.sin(a) * 0.55, 0, Math.cos(a) * 0.55);
          s.scale.set(0.45, 0.5, 0.45);
          g.add(s);
        }
        const rim = this.flat(this.edge, 0x40ff70);
        rim.scale.setScalar(1.3);
        g.add(rim);
        this.add(g, pos, now, ROOT_HOUND.rootTime, (age, k) => {
          rim.material.opacity = 0.9 * (1 - k);
          g.scale.y = Math.min(1, age / 0.08);
        });
        break;
      }
      default:
        break;
    }
  }

  /** A squat disc with a lamp: dim while arming, a slow red blink once live, with its trip circle faint around it. */
  private mine(pos: Vec3, now: number): void {
    const P = SAPPER.mine;
    const g = new THREE.Group();
    const body = new THREE.Mesh(this.puck, new THREE.MeshStandardMaterial({ color: 0x4a4230, metalness: 0.6, roughness: 0.55 }));
    const lamp = this.puff(0xff3020, 0.55, THREE.AdditiveBlending);
    lamp.position.y = 0.3;
    const rim = this.flat(this.edge, 0xff3020, 0.04);
    rim.scale.setScalar(P.trigger);
    g.add(body, lamp, rim);
    this.add(g, pos, now, P.life + 0.1, (age) => {
      const armed = age >= P.arm;
      lamp.material.opacity = armed ? 0.35 + 0.65 * Math.max(0, Math.sin(age * 5)) : 0.15;
      rim.material.opacity = armed ? 0.3 : 0.1;
    });
    this.live[this.live.length - 1]!.key = mineKey(pos);
  }

  /** The fuse: the blast circle fills and the lamp races. */
  private trip(pos: Vec3, now: number): void {
    const P = SAPPER.mine;
    const g = new THREE.Group();
    const rim = this.flat(this.edge, 0xff4020);
    const fill = this.flat(this.disc, 0xff3010, 0.06);
    const lamp = this.puff(0xffd0a0, 1.3, THREE.AdditiveBlending);
    lamp.position.y = 0.45;
    rim.scale.setScalar(P.radius);
    g.add(rim, fill, lamp);
    this.add(g, pos, now, P.fuse, (age, k) => {
      fill.scale.setScalar(Math.max(0.05, P.radius * k));
      fill.material.opacity = 0.2 + 0.3 * k;
      rim.material.opacity = 0.9;
      lamp.material.opacity = Math.sin(age * 45) > 0 ? 1 : 0.2;
    });
  }

  /** A marked ground circle that fills up while a glowing lump arcs onto it from the thrower. */
  private lob(id: number, pos: Vec3, now: number, dur: number, radius: number, color: number, height: number): void {
    const g = new THREE.Group();
    const rim = this.flat(this.edge, color);
    const fill = this.flat(this.disc, color, 0.06);
    const ball = this.puff(color, 1.5, THREE.AdditiveBlending);
    const core = this.puff(0xfff0c0, 0.7, THREE.AdditiveBlending);
    rim.scale.setScalar(radius);
    g.add(rim, fill, ball, core);
    const from = this.origins.get(id) ?? pos;
    const fx = from.x - pos.x, fy = from.y + height - pos.y, fz = from.z - pos.z;
    this.add(g, pos, now, dur, (age, k) => {
      fill.scale.setScalar(Math.max(0.05, radius * k));
      fill.material.opacity = 0.12 + 0.3 * k;
      rim.material.opacity = 0.6 + 0.4 * Math.sin(age * (10 + 22 * k));
      ball.position.set(fx * (1 - k), fy * (1 - k) + Math.sin(Math.PI * k) * 9, fz * (1 - k));
      core.position.copy(ball.position);
      ball.material.opacity = 0.85;
      core.material.opacity = 1;
    });
  }

  update(time: number): void {
    for (const ev of this.queue) this.spawn(ev, time);
    this.queue.length = 0;
    for (let i = this.live.length - 1; i >= 0; i--) {
      const f = this.live[i]!;
      const age = time - f.born;
      if (age >= f.life || age < 0) {
        this.drop(f);
        this.live.splice(i, 1);
      } else f.update(age, age / f.life);
    }
  }
}
