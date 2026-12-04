import * as THREE from 'three';
import type { GameEvent } from '../sim/types';
import type { Fx } from './fx';
import { ParticleSystem } from './particles';
import { makeGlowTexture } from './textures';
import { columnGeometry, makeBeamMaterial } from './shaders';

/** Green Lumen tell colour (matches ENEMY_CFG.crawler.tell). */
const LUMEN = 0x7dff6a;
/** The crawler model starts rising this long before the tell ends (see EnemiesView), so the ash bursts then. */
const RISE = 0.25;

interface Marker {
  active: boolean;
  t: number;
  dur: number;
  /** Seconds the marker lingers after the burst. */
  after: number;
  burst: boolean;
  group: THREE.Group;
  mound: THREE.Mesh;
  moundMat: THREE.MeshStandardMaterial;
  ring: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
  glow: THREE.Sprite;
  col: THREE.Mesh;
  colMat: THREE.ShaderMaterial;
  acc: number;
}

/**
 * Lumen Crawler emerge telegraph: an `enemy_tell` with attack 'emerge' at a ground position starts a ~1 s
 * ash mound bulge + rising ash plume + pulsing green glow/ring there; the burst fires when the crawler
 * starts to surface (RISE s before the tell ends). Pooled; two Points draw calls total.
 */
export class EmergeView {
  readonly group = new THREE.Group();
  private markers: Marker[] = [];
  private ash: ParticleSystem;
  private motes: ParticleSystem;
  private glowTex = makeGlowTexture();
  private moundGeo = new THREE.SphereGeometry(1, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  private ringGeo = new THREE.RingGeometry(0.82, 1, 40).rotateX(-Math.PI / 2);
  private colGeo = columnGeometry(0.55, 0.15, 14, 2);
  private tmp = new THREE.Vector3();
  private beamMats: THREE.ShaderMaterial[] = [];

  constructor(private fx: Fx) {
    this.ash = new ParticleSystem(420, makeGlowTexture('rgba(255,255,255,0.75)', 'rgba(255,255,255,0.4)'), { additive: false, drag: 0.5 });
    this.motes = new ParticleSystem(160, this.glowTex, { additive: true, drag: 0.1 });
    this.group.add(this.ash.points, this.motes.points);
  }

  reset(): void {
    for (const m of this.markers) {
      m.active = false;
      m.group.visible = false;
    }
    this.ash.clear();
    this.motes.clear();
  }

  private make(): Marker {
    const group = new THREE.Group();
    const moundMat = new THREE.MeshStandardMaterial({ color: 0x6a6760, roughness: 1, metalness: 0, emissive: 0x1c4a18, emissiveIntensity: 0.6 });
    const mound = new THREE.Mesh(this.moundGeo, moundMat);
    mound.castShadow = false;
    const ringMat = new THREE.MeshBasicMaterial({ color: LUMEN, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const ring = new THREE.Mesh(this.ringGeo, ringMat);
    ring.position.y = 0.07;
    ring.renderOrder = 3;
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: LUMEN, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0, fog: false }));
    glow.position.y = 0.45;
    glow.renderOrder = 8;
    const colMat = makeBeamMaterial(LUMEN);
    colMat.uniforms.uIntensity.value = 0;
    this.beamMats.push(colMat);
    const col = new THREE.Mesh(this.colGeo, colMat);
    col.renderOrder = 3;
    col.frustumCulled = false;
    group.add(mound, ring, glow, col);
    group.visible = false;
    this.group.add(group);
    const m: Marker = { active: false, t: 0, dur: 1, after: 0, burst: false, group, mound, moundMat, ring, ringMat, glow, col, colMat, acc: 0 };
    this.markers.push(m);
    return m;
  }

  private start(x: number, y: number, z: number, dur: number): void {
    let m = this.markers.find((k) => !k.active);
    if (!m) m = this.markers.length < 12 ? this.make() : this.markers[0];
    m.active = true;
    m.t = 0;
    m.dur = Math.max(0.3, dur);
    m.after = 0;
    m.burst = false;
    m.acc = 0;
    m.group.position.set(x, y, z);
    m.group.visible = true;
  }

  private doBurst(x: number, y: number, z: number): void {
    for (let i = 0; i < 34; i++) {
      const a = Math.random() * 6.283;
      const s = 1 + Math.random() * 3.4;
      this.ash.emit(x + Math.cos(a) * 0.3, y + 0.15, z + Math.sin(a) * 0.3, Math.cos(a) * s, 1.2 + Math.random() * 3.2, Math.sin(a) * s, 0.9 + Math.random() * 0.8, 0.36, 0.35, 0.32, 0.7, 0.25, 1.3);
    }
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * 6.283;
      const s = 0.8 + Math.random() * 2.5;
      this.motes.emit(x, y + 0.2, z, Math.cos(a) * s, 1.5 + Math.random() * 3, Math.sin(a) * s, 0.5 + Math.random() * 0.6, 0.4, 1, 0.35, 0.95, 0.09, 0.02, 4);
    }
  }

  handleEvent(ev: GameEvent): void {
    if (ev.type === 'enemy_tell' && ev.attack === 'emerge') {
      this.start(ev.pos.x, ev.pos.y, ev.pos.z, ev.duration);
    }
  }

  update(dt: number, time: number, camPos: THREE.Vector3, pixelScale: number): void {
    for (const bm of this.beamMats) bm.uniforms.uTime.value = time;
    this.ash.setScale(pixelScale);
    this.motes.setScale(pixelScale);
    for (const m of this.markers) {
      if (!m.active) continue;
      m.t += dt;
      const gp = m.group.position;
      if (!m.burst && m.t >= m.dur - RISE) {
        m.burst = true;
        m.after = 0;
        this.doBurst(gp.x, gp.y, gp.z);
      }
      if (m.burst) {
        m.after += dt;
        if (m.after > 0.45) {
          m.active = false;
          m.group.visible = false;
          continue;
        }
      }
      const k = m.burst ? 1 : Math.min(1, m.t / Math.max(0.01, m.dur - RISE));
      const fade = m.burst ? 1 - m.after / 0.45 : 1;
      const wob = Math.sin(time * 26 + gp.x) * 0.03 * k;
      // mound: ash bulges up and cracks as the crawler comes up
      const r = 0.55 + 0.55 * k;
      m.mound.scale.set(r, 0.06 + 0.5 * k * k + wob, r);
      m.mound.position.y = -0.02;
      m.moundMat.emissiveIntensity = 0.4 + 1.6 * k;
      m.mound.visible = fade > 0.05 && !m.burst;
      // ring: contracts and pulses
      const rr = 2.6 - 1.4 * k;
      m.ring.scale.set(rr, 1, rr);
      m.ringMat.opacity = (0.25 + 0.55 * k) * (0.6 + 0.4 * Math.sin(time * (10 + 18 * k))) * fade;
      // glow: big, readable at 20 m
      const gs = (3.0 + 5.5 * k) * (0.9 + 0.1 * Math.sin(time * 30));
      m.glow.scale.setScalar(gs);
      m.glow.material.opacity = (0.35 + 0.55 * k) * fade;
      // Lumen light column: the long-range read (visible well past 20 m)
      m.col.scale.set(1, (1.2 + 4.8 * k) * (m.burst ? 1 : 1), 1);
      m.colMat.uniforms.uIntensity.value = (0.3 + 0.7 * k) * (0.8 + 0.2 * Math.sin(time * 22)) * fade;
      m.col.visible = fade > 0.03;
      // ash plume + motes
      if (!m.burst) {
        m.acc += dt * (28 + 70 * k);
        while (m.acc >= 1) {
          m.acc -= 1;
          const a = Math.random() * 6.283;
          const rad = Math.random() * 0.6;
          this.ash.emit(gp.x + Math.cos(a) * rad, gp.y + 0.1, gp.z + Math.sin(a) * rad, Math.cos(a) * 0.3, 1.8 + 2.4 * k + Math.random() * 1.2, Math.sin(a) * 0.3, 1.0 + Math.random() * 0.8, 0.5, 0.5, 0.47, 0.65, 0.35, 2.0 + k * 0.9, -0.4);
          if (Math.random() < 0.35) this.motes.emit(gp.x + Math.cos(a) * rad, gp.y + 0.2, gp.z + Math.sin(a) * rad, 0, 1.2 + Math.random() * 1.5, 0, 0.8, 0.4, 1, 0.35, 0.9, 0.07, 0.02, -0.5);
        }
      }
      if (camPos.distanceToSquared(this.tmp.set(gp.x, gp.y + 0.6, gp.z)) < 40 * 40) this.fx.requestLight(this.tmp.clone(), LUMEN, (0.3 + 0.6 * k) * fade, camPos);
    }
    this.ash.update(dt);
    this.motes.update(dt);
  }
}
