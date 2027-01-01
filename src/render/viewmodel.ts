import * as THREE from 'three';
import { lightVolumeAt } from './lightVolume';
import type { WeaponId } from '../sim/types';
import { MUZZLE_OFFSET, type ViewmodelState } from './types';
import type { Settings } from '../ui/types';
import { WEAPONS } from '../content/weapons';
import type { AssetLibrary } from './assets';
import { cloneMaterials } from './assets';
import { makeFlashTexture, makeGlowTexture } from './textures';
import { GUN_PROFILES, glowLevels, makeGunUniforms, patchGun, stepHeat, stepSoot, type GunUniforms } from './gunHeat';

/** Per-weapon look: held length (m), asset, toe-in (rad, +left), accent colour, muzzle flash size and seconds. */
interface Look {
  length: number;
  asset: string;
  yaw: number;
  pitch: number;
  color: number;
  flash: number;
  flashTime: number;
}
const look = (name: string, length: number, color: number, flash: number, flashTime = 0.06, yaw = 0.07, pitch = 0.02): Look =>
  ({ asset: `meshy.weapons.${name}`, length, color, flash, flashTime, yaw, pitch });
const LOOK: Record<WeaponId, Look> = {
  coil_carbine: look('coil_carbine', 0.62, 0xffa030, 0.34),
  arc_scattergun: look('arc_scattergun', 0.6, 0x70c8ff, 0.4, 0.09),
  service_emitter: look('service_emitter', 0.34, 0x8affc8, 0.2, 0.05, 0.12, 0),
  rivet_lance: look('rivet_lance', 0.82, 0xffe0b0, 0.55, 0.11, 0.06),
  induction_array: look('induction_array', 0.62, 0xb48cff, 0.2, 0.05),
  furnace_lobber: look('furnace_lobber', 0.6, 0xff6a20, 0.36, 0.08),
  lumen_splicer: look('lumen_splicer', 0.6, 0x6dff7a, 0.16, 0.12),
  shear_caster: look('shear_caster', 0.52, 0xffc060, 0.3, 0.07),
  tow_harpoon: look('tow_harpoon', 0.7, 0xffd8a0, 0.34, 0.08, 0.06),
  undertow_driver: look('undertow_driver', 0.62, 0x9a7cff, 0.32, 0.1),
  flak_culverin: look('flak_culverin', 0.72, 0xffc060, 0.46, 0.09, 0.06),
};
const WEAPON_IDS = Object.keys(LOOK) as WeaponId[];
const STEAM = 10;
/**
 * HUD safe zone: the ammo block owns the lower right corner. Every viewmodel is shrunk about its muzzle
 * until, at 16:9 and full kick, nothing in the lower part of the screen reaches past SAFE_X (0..1 across).
 */
const SAFE_X = 0.83;
const SAFE_Y = 0.6;
const MIN_FIT = 0.45;
/** Viewmodel kick: metres per metre of the weapon's kickBack, and muzzle climb in radians. */
const KICK_BACK = 0.65;
const KICK_PITCH = 0.06;

interface Rig {
  id: WeaponId;
  /** Animated root, positioned at the pivot (camera space). */
  root: THREE.Group;
  /** Rest-pose holder. */
  pose: THREE.Group;
  muzzle: THREE.Object3D;
  pivot: THREE.Vector3;
  mats: THREE.MeshStandardMaterial[];
  cell?: THREE.Mesh;
  cell2?: THREE.Mesh;
  cellBase: THREE.Vector3;
  glow?: THREE.Sprite;
  ring?: THREE.Mesh;
  gun: GunUniforms;
  /** Built from the stand-in box because the model had not arrived. */
  placeholder: boolean;
}

export class Viewmodel {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.01, 10);
  private rigs = new Map<WeaponId, Rig>();
  private flashSprite: THREE.Sprite;
  private flashCore: THREE.Sprite;
  private flashLight: THREE.PointLight;
  private bobPhase = 0;
  private swayX = 0;
  private swayY = 0;
  private bobAmt = 0;
  private lastSinceShot = 99;
  private flashRot = 0;
  private flashSize = 1;
  private slap = 0;
  private dashBlend = 0;
  private kickSm = 0;
  private tmp = new THREE.Vector3();
  private time = 0;
  private prevReload: number | null = null;
  /** Vent steam and overheat wisps off the Induction Array. */
  private steam: { sprite: THREE.Sprite; life: number; max: number; vel: THREE.Vector3 }[] = [];
  private steamAcc = 0;
  private steamNext = 0;
  /** Barrel heat and fouling per weapon, 0..1; fouling lasts the run. */
  private heat = new Map<WeaponId, number>();
  private soot = new Map<WeaponId, number>();
  private levels: [number, number] = [0, 0];

  /** Drawn in its own scene: light it by the baked volume at the player's position. */
  readonly eye = new THREE.Vector3();
  private tints: { light: THREE.Light; to: THREE.Color[] }[];

  /** The sector's environment map, and key/fill light tinted toward it (weights 0, 0 = the refinery's colours). */
  setSectorLight(env: THREE.Texture | null, envIntensity: number, cinder: number, vaults: number): void {
    this.scene.environment = env;
    this.scene.environmentIntensity = envIntensity;
    for (const t of this.tints) t.light.color.copy(t.to[0]).lerp(t.to[1], cinder).lerp(t.to[2], vaults);
  }

  constructor(private assets: AssetLibrary, env: THREE.Texture) {
    this.camera.position.set(0, 0, 0);
    this.scene.environment = env;
    this.scene.environmentIntensity = 0.32;
    this.scene.onBeforeRender = () => lightVolumeAt(this.eye);
    this.scene.onAfterRender = () => lightVolumeAt(null);

    const amb = new THREE.AmbientLight(0x8a7060, 0.4);
    this.scene.add(amb);
    const key = new THREE.DirectionalLight(0xffc896, 1.05);
    key.position.set(-1.5, 2, 1);
    this.scene.add(key);
    const rim = new THREE.PointLight(0xff6a20, 2.2, 3, 1.5);
    rim.position.set(0.85, -0.35, -0.15);
    this.scene.add(rim);
    // refinery (as built), Cinder Flats, Vaults
    this.tints = [
      { light: amb, to: [0x8a7060, 0x7a7a80, 0x7c7a6c] },
      { light: key, to: [0xffc896, 0xdcdcea, 0xf4f0dc] },
      { light: rim, to: [0xff6a20, 0xb08a80, 0xc0b070] },
    ].map(({ light, to }) => ({ light, to: to.map((c) => new THREE.Color(c)) }));

    const fl = makeFlashTexture();
    this.flashSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: fl, color: 0xffc070, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, depthTest: false }));
    this.flashCore = new THREE.Sprite(new THREE.SpriteMaterial({ map: makeGlowTexture(), color: 0xffffff, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, depthTest: false }));
    this.flashSprite.visible = this.flashCore.visible = false;
    this.flashSprite.renderOrder = 20;
    this.flashCore.renderOrder = 21;
    this.flashLight = new THREE.PointLight(0xffc070, 0, 4, 1.4);
    this.scene.add(this.flashSprite, this.flashCore, this.flashLight);

    const puff = makeGlowTexture('rgba(255,255,255,0.8)', 'rgba(255,255,255,0.35)');
    for (let i = 0; i < STEAM; i++) {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: puff, color: 0xc8c0d0, transparent: true, depthWrite: false, depthTest: false, opacity: 0 }));
      sprite.visible = false;
      sprite.renderOrder = 18;
      this.scene.add(sprite);
      this.steam.push({ sprite, life: 0, max: 1, vel: new THREE.Vector3() });
    }

    for (const id of WEAPON_IDS) {
      const rig = this.buildGun(id);
      rig.root.visible = false;
      this.scene.add(rig.root);
      this.rigs.set(id, rig);
    }
  }

  /** A new run starts with cold, clean weapons. */
  reset(): void {
    this.heat.clear();
    this.soot.clear();
  }

  private updateHeat(vm: ViewmodelState, dt: number): void {
    // Holstered weapons keep cooling.
    for (const [id, h] of this.heat) if (id !== vm.weapon) this.heat.set(id, stepHeat(h, GUN_PROFILES[id], Infinity, dt));
    const p = GUN_PROFILES[vm.weapon];
    // Right after a swap the sim's sinceShot still belongs to the previous gun.
    const since = vm.raise > 0.99 ? vm.sinceShot : Infinity;
    const firing = vm.weapon === 'lumen_splicer' && vm.tethering ? 0 : since;
    this.heat.set(vm.weapon, stepHeat(this.heat.get(vm.weapon) ?? 0, p, firing, dt));
    this.soot.set(vm.weapon, stepSoot(this.soot.get(vm.weapon) ?? 0, p, firing, dt));
  }

  setAspect(a: number): void {
    this.camera.aspect = a;
    this.camera.updateProjectionMatrix();
  }

  // ---------------------------------------------------------------- build
  private pivotFor(id: WeaponId): THREE.Vector3 {
    const m = MUZZLE_OFFSET[id];
    return new THREE.Vector3(m.x - 0.02, m.y + 0.03, m.z + (id === 'service_emitter' ? 0.12 : 0.4));
  }

  /** Largest scale (about the muzzle) that keeps the gun out of the HUD corner. */
  private safeFit(id: WeaponId, root: THREE.Group, pivot: THREE.Vector3): number {
    const pts: THREE.Vector3[] = [];
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const pos = m.geometry.getAttribute('position');
      for (let i = 0; i < pos.count; i++) pts.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld));
    });
    const muzzle = new THREE.Vector3().copy(MUZZLE_OFFSET[id]);
    const tanY = Math.tan((this.camera.fov * Math.PI) / 360);
    const tanX = (tanY * 16) / 9;
    const kickBack = WEAPONS[id].recoil.kickBack * KICK_BACK;
    const axis = new THREE.Vector3(1, 0, 0);
    const q = new THREE.Vector3();
    const clear = (s: number): boolean => pts.every((p) => {
      for (const kick of [0, 1]) {
        q.copy(p).sub(muzzle).multiplyScalar(s).add(muzzle).sub(pivot).applyAxisAngle(axis, kick * KICK_PITCH).add(pivot);
        q.z += kick * kickBack;
        if (q.z > -0.05) continue;
        const x = (q.x / (-q.z * tanX) + 1) / 2;
        const y = (1 - q.y / (-q.z * tanY)) / 2;
        if (x > SAFE_X && y > SAFE_Y && y < 1) return false;
      }
      return true;
    });
    if (clear(1)) return 1;
    let lo = MIN_FIT;
    let hi = 1;
    for (let i = 0; i < 7; i++) {
      const mid = (lo + hi) / 2;
      if (clear(mid)) lo = mid;
      else hi = mid;
    }
    return lo;
  }

  private addCell(rig: Rig, id: WeaponId): void {
    const mat = new THREE.MeshStandardMaterial({ color: 0x2a2622, emissive: LOOK[id].color, emissiveIntensity: 1.6, metalness: 0.6, roughness: 0.35 });
    const geo = new THREE.BoxGeometry(0.045, 0.05, 0.13);
    const mk = () => {
      const c = new THREE.Mesh(geo, mat);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.055, 0.03), new THREE.MeshStandardMaterial({ color: 0x1a1816, metalness: 0.8, roughness: 0.4 }));
      cap.position.z = 0.07;
      c.add(cap);
      c.visible = false;
      return c;
    };
    rig.cell = mk();
    rig.cell2 = mk();
    this.scene.add(rig.cell, rig.cell2);
    const mo = MUZZLE_OFFSET[id];
    rig.cellBase.set(mo.x - 0.04, mo.y + 0.03, mo.z + 0.1);
  }

  private buildGun(id: WeaponId): Rig {
    const root = new THREE.Group();
    const pose = new THREE.Group();
    const pivot = this.pivotFor(id);
    root.position.copy(pivot);
    root.add(pose);
    const orient = new THREE.Group();
    pose.add(orient);
    const muzzle = new THREE.Object3D();
    muzzle.name = 'Muzzle';
    const mats: THREE.MeshStandardMaterial[] = [];
    const gun = makeGunUniforms();
    const src = this.assets.rawClone(LOOK[id].asset);
    const L = LOOK[id].length;
    if (src) {
      cloneMaterials(src);
      src.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) {
          m.frustumCulled = false;
          const ms = Array.isArray(m.material) ? m.material : [m.material];
          for (const x of ms) {
            const sm = x as THREE.MeshStandardMaterial;
            if (!sm.isMeshStandardMaterial) continue;
            // The Meshy albedo reads near-white under ACES; pull it down a touch.
            sm.color.multiplyScalar(0.5);
            sm.envMapIntensity = 0.7;
            mats.push(sm);
          }
        }
      });
      // locate muzzle (min-X end): average Y/Z of vertices near the tip
      const box = new THREE.Box3().setFromObject(src, true);
      let sy = 0, sz = 0, n = 0;
      src.updateMatrixWorld(true);
      const v = new THREE.Vector3();
      src.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        const pos = m.geometry.getAttribute('position');
        for (let i = 0; i < pos.count; i++) {
          v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
          if (v.x < box.min.x + 0.06) {
            sy += v.y;
            sz += v.z;
            n++;
          }
        }
      });
      muzzle.position.set(box.min.x, n ? sy / n : 0, n ? sz / n : 0);
      src.add(muzzle);
      this.patchSurface(id, src, box, gun);
      orient.add(src);
      orient.scale.setScalar(L / Math.max(0.1, box.max.x - box.min.x));
    } else {
      // placeholder gun: a box with a barrel
      const body = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.3, 0.2), new THREE.MeshStandardMaterial({ color: 0x555050, metalness: 0.7, roughness: 0.5 }));
      body.position.x = 0.35;
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.8, 10), new THREE.MeshStandardMaterial({ color: 0x333030 }));
      barrel.rotation.z = Math.PI / 2;
      barrel.position.x = -0.55;
      muzzle.position.set(-0.95, 0, 0);
      const g = new THREE.Group();
      g.add(body, barrel, muzzle);
      orient.add(g);
      orient.scale.setScalar(L / 1.9);
    }
    const toe = LOOK[id];
    // model muzzle points -X; rotate so -X -> -Z
    orient.rotation.set(toe.pitch, -Math.PI / 2 + toe.yaw, 0, 'YXZ');
    // align the Muzzle anchor to MUZZLE_OFFSET
    const align = (): void => {
      orient.position.set(0, 0, 0);
      root.updateMatrixWorld(true);
      muzzle.getWorldPosition(this.tmp);
      const t = MUZZLE_OFFSET[id];
      orient.position.set(t.x - this.tmp.x, t.y - this.tmp.y, t.z - this.tmp.z);
      root.updateMatrixWorld(true);
    };
    align();
    const fit = this.safeFit(id, root, pivot);
    if (fit < 1) {
      orient.scale.multiplyScalar(fit);
      align();
    }

    const rig: Rig = { id, root, pose, muzzle, pivot, mats, cellBase: new THREE.Vector3(), placeholder: !src, gun };
    this.addCell(rig, id);
    // cold-chamber / charge glow at the muzzle tip
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: makeGlowTexture(), color: id === 'arc_scattergun' ? 0x90d0ff : id === 'coil_carbine' || id === 'service_emitter' ? 0xffb050 : LOOK[id].color, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, depthTest: false, opacity: 0 }));
    glow.scale.setScalar(0.34 / orient.scale.x);
    glow.renderOrder = 19;
    muzzle.add(glow);
    rig.glow = glow;
    return rig;
  }

  /** Heat glow and fouling in the model's own space; `src` must not have a parent yet. */
  private patchSurface(id: WeaponId, src: THREE.Object3D, box: THREE.Box3, gun: GunUniforms): void {
    const size = box.getSize(new THREE.Vector3());
    const norm = new THREE.Matrix4().makeScale(1 / size.x, 1 / size.y, 1 / size.z).multiply(new THREE.Matrix4().makeTranslation(-box.min.x, -box.min.y, -box.min.z));
    const done = new Set<THREE.Material>();
    src.updateMatrixWorld(true);
    src.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const toBox = new THREE.Matrix4().multiplyMatrices(norm, m.matrixWorld);
      for (const x of Array.isArray(m.material) ? m.material : [m.material]) {
        const sm = x as THREE.MeshStandardMaterial;
        if (!sm.isMeshStandardMaterial || done.has(sm)) continue;
        done.add(sm);
        patchGun(sm, GUN_PROFILES[id], gun, toBox, size);
      }
    });
  }

  /** Branch weapons load with their branch: swap the stand-in for the model once it is there. */
  private rebuild(old: Rig): Rig {
    const asset = LOOK[old.id].asset;
    if (!this.assets.has(asset)) {
      this.assets.request(asset);
      return old;
    }
    this.scene.remove(old.root);
    if (old.cell) this.scene.remove(old.cell, old.cell2!);
    const rig = this.buildGun(old.id);
    rig.root.visible = old.root.visible;
    this.scene.add(rig.root);
    this.rigs.set(old.id, rig);
    return rig;
  }

  // --------------------------------------------------------------- update
  /** Camera-space (viewmodel scene) position of the active Muzzle anchor. */
  muzzleCameraSpace(w: WeaponId, out: THREE.Vector3): THREE.Vector3 {
    const r = this.rigs.get(w);
    if (!r) return out.set(MUZZLE_OFFSET[w].x, MUZZLE_OFFSET[w].y, MUZZLE_OFFSET[w].z);
    r.root.updateMatrixWorld(true);
    return r.muzzle.getWorldPosition(out);
  }

  update(vm: ViewmodelState, dt: number, settings: Settings | null): void {
    this.time += dt;
    const bobScale = settings ? settings.cameraBob : 1;
    const flashScale = settings ? settings.flashIntensity : 1;
    for (const [id, r] of this.rigs) {
      const on = id === vm.weapon && vm.raise > 0.001;
      r.root.visible = on;
      if (!on && r.cell) r.cell.visible = r.cell2!.visible = false;
    }
    let rig = this.rigs.get(vm.weapon);
    if (!rig) return;
    if (rig.placeholder) rig = this.rebuild(rig);
    const root = rig.root;

    // bob (grounded movement) + idle breathing
    const moving = vm.grounded ? vm.speed : 0;
    this.bobAmt += (moving - this.bobAmt) * Math.min(1, dt * 8);
    this.bobPhase += dt * (4 + this.bobAmt * 8) * (0.4 + this.bobAmt);
    const bx = Math.sin(this.bobPhase) * 0.012 * this.bobAmt * bobScale;
    const by = -Math.abs(Math.cos(this.bobPhase)) * 0.014 * this.bobAmt * bobScale;
    const breathe = Math.sin(this.time * 1.7) * 0.0012 * (1 - this.bobAmt);

    // sway from look delta (spring toward -look)
    const k = Math.min(1, dt * 10);
    const lookX = Math.max(-0.12, Math.min(0.12, vm.lookDX));
    const lookY = Math.max(-0.12, Math.min(0.12, vm.lookDY));
    this.swayX += (-lookX * 0.35 - this.swayX) * k;
    this.swayY += (lookY * 0.35 - this.swayY) * k;
    const sway = bobScale; // scale with camera bob setting too (motion comfort)

    // recoil
    this.kickSm += (vm.kick - this.kickSm) * Math.min(1, dt * 30);
    const def = WEAPONS[vm.weapon];
    const kickBack = def.recoil.kickBack * KICK_BACK;
    const kick = this.kickSm;

    // raise / lower
    const rs = 1 - Math.max(0, Math.min(1, vm.raise));
    const rsE = rs * rs;

    // dash lean
    this.dashBlend += ((vm.dashing ? 1 : 0) - this.dashBlend) * Math.min(1, dt * 10);

    // reload tilt envelope
    let tilt = 0;
    if (vm.reload !== null && vm.weapon !== 'service_emitter') {
      const r = vm.reload;
      tilt = r < 0.18 ? smooth(r / 0.18) : r < 0.78 ? 1 : 1 - smooth((r - 0.78) / 0.22);
    }
    // Vent: the gun rolls over to dump heat, shuddering.
    const vent = vm.weapon === 'induction_array' ? (vm.vent ?? null) : null;
    const dump = vent === null ? 0 : vent < 0.2 ? smooth(vent / 0.2) : vent < 0.75 ? 1 : 1 - smooth((vent - 0.75) / 0.25);
    // Lance charge: the rail is drawn back and starts to buzz near full.
    const charge = vm.weapon === 'rivet_lance' ? (vm.charge01 ?? 0) : 0;
    const buzz = charge > 0.6 ? (charge - 0.6) * 0.006 * Math.sin(this.time * 90) : 0;
    const shake = dump * 0.004 * Math.sin(this.time * 70);
    if (this.prevReload !== null && vm.reload === null) this.slap = 0.8;
    this.prevReload = vm.reload;
    this.slap = Math.max(0, this.slap - dt * 5);

    root.position.copy(rig.pivot);
    root.position.x += bx + this.swayX * sway + this.dashBlend * -0.04 - tilt * 0.05;
    root.position.y += by + this.swayY * sway + breathe - rsE * 0.4 - tilt * 0.06 + this.slap * -0.01;
    root.position.z += kick * kickBack + rsE * 0.12 + this.slap * 0.02 + this.dashBlend * 0.03 + charge * 0.07;
    root.position.x += buzz + shake - dump * 0.03;
    root.position.y += buzz * 0.5 - dump * 0.04;
    root.rotation.set(
      kick * KICK_PITCH - rsE * 0.9 + tilt * 0.18 + this.swayY * 1.2 * sway + by * 1.5 + this.slap * 0.05 + dump * 0.22 + charge * 0.03,
      -this.swayX * 1.6 * sway + this.dashBlend * 0.18 + tilt * 0.25 + bx * 1.2 + dump * 0.12,
      tilt * 0.55 + this.swayX * 0.9 * sway + this.dashBlend * 0.12 - bx * 1.5 + dump * 0.9,
      'YXZ',
    );

    // reload cells
    if (rig.cell && rig.cell2) {
      const r = vm.reload;
      const old = rig.cell;
      const neu = rig.cell2;
      const base = rig.cellBase;
      // cells live in viewmodel scene space; follow the gun roughly via the same offset
      const off = this.tmp.copy(root.position).sub(rig.pivot);
      if (r !== null && vm.weapon !== 'service_emitter') {
        if (r > 0.1 && r < 0.5) {
          const t = (r - 0.1) / 0.4;
          old.visible = true;
          old.position.set(base.x + off.x + t * 0.04, base.y + off.y - t * t * 0.34 + t * 0.02, base.z + off.z + t * 0.05);
          old.rotation.set(t * 2.2, t * 1.4, t * 3);
        } else old.visible = false;
        if (r > 0.42 && r < 0.74) {
          const t = smooth((r - 0.42) / 0.3);
          neu.visible = true;
          neu.position.set(base.x + off.x + (1 - t) * 0.05, base.y + off.y - (1 - t) * 0.1, base.z + off.z + (1 - t) * 0.02);
          neu.rotation.set((1 - t) * 0.9, (1 - t) * -0.5, 0);
          (neu.material as THREE.MeshStandardMaterial).emissiveIntensity = 1.6 + (r > 0.7 ? 3 : 0);
        } else neu.visible = false;
      } else old.visible = neu.visible = false;
      void old;
    }

    // glows: cold chamber / emitter charge
    if (rig.glow) {
      const m = rig.glow.material as THREE.SpriteMaterial;
      if (vm.weapon === 'arc_scattergun') {
        const pulse = 0.65 + 0.35 * Math.sin(this.time * 9);
        m.opacity = vm.slugReady ? pulse * (0.5 + 0.5 * flashScale) : 0;
        for (const mt of rig.mats) {
          mt.emissive.setHex(0x4aa0ff);
          mt.emissiveIntensity = vm.slugReady ? 0.02 * pulse : 0;
        }
      } else if (vm.weapon === 'service_emitter') {
        const c = vm.charge;
        m.opacity = c * (0.45 + 0.25 * Math.sin(this.time * 12)) * (0.5 + 0.5 * flashScale);
        for (const mt of rig.mats) mt.emissiveIntensity = 0.3 + c * 2.6;
      } else if (vm.weapon === 'rivet_lance') {
        const full = charge >= 1;
        const pulse = full ? 0.8 + 0.2 * Math.sin(this.time * 22) : 1;
        m.opacity = charge * pulse * (0.4 + 0.6 * flashScale);
        this.setGlow(rig, 0xffb060, charge * charge * 0.09 * pulse, 0.12 + charge * charge * 0.26);
      } else if (vm.weapon === 'induction_array') {
        const h = vm.heat ?? 0;
        m.opacity = h * h * 0.55 * (0.4 + 0.6 * flashScale);
        m.color.setHex(h > 0.75 ? 0xff5020 : 0xb48cff);
        this.setGlow(rig, h > 0.45 ? 0xff4a10 : 0x8a5cff, 0.008 + h * h * 0.12, 0.34);
      } else if (vm.weapon === 'lumen_splicer') {
        const on = vm.tethering ? 1 : 0;
        const pulse = 0.75 + 0.25 * Math.sin(this.time * 17);
        m.opacity = on * pulse * (0.4 + 0.6 * flashScale);
        this.setGlow(rig, 0x40ff60, on ? 0.035 * pulse : 0.006, 0.2);
      } else {
        m.opacity = 0;
      }
    }
    this.updateSteam(vm, dt, root, vent);

    this.updateHeat(vm, dt);
    const [a, b] = glowLevels(vm, this.heat.get(vm.weapon)!, this.levels);
    rig.gun.uGlow.value.set(a, b);
    rig.gun.uSoot.value = this.soot.get(vm.weapon)!;

    // muzzle flash
    if (vm.sinceShot < this.lastSinceShot - 0.0001) {
      this.flashRot = Math.random() * 6.28;
      this.flashSize = 0.8 + Math.random() * 0.5;
    }
    this.lastSinceShot = vm.sinceShot;
    const fl = LOOK[vm.weapon].flashTime;
    if (vm.sinceShot < fl && vm.raise > 0.5) {
      const t = vm.sinceShot / fl;
      this.muzzleCameraSpace(vm.weapon, this.tmp);
      const sz = LOOK[vm.weapon].flash * this.flashSize * (1 - t * 0.5);
      const fs = this.flashSprite;
      const col = def.fx.flashColor;
      fs.visible = this.flashCore.visible = true;
      fs.position.copy(this.tmp);
      fs.scale.setScalar(sz);
      (fs.material as THREE.SpriteMaterial).color.setHex(col);
      (fs.material as THREE.SpriteMaterial).rotation = this.flashRot;
      (fs.material as THREE.SpriteMaterial).opacity = (1 - t) * (0.25 + 0.75 * flashScale);
      this.flashCore.position.copy(this.tmp);
      this.flashCore.scale.setScalar(sz * 0.5);
      (this.flashCore.material as THREE.SpriteMaterial).opacity = (1 - t) * (0.2 + 0.8 * flashScale);
      this.flashLight.color.setHex(col);
      this.flashLight.position.copy(this.tmp).add(this.tmp2.set(0, 0.02, -0.12));
      this.flashLight.intensity = (1 - t) * 14 * flashScale * (vm.weapon === 'arc_scattergun' ? 1.4 : 1);
    } else {
      this.flashSprite.visible = this.flashCore.visible = false;
      this.flashLight.intensity = 0;
    }
  }
  private tmp2 = new THREE.Vector3();

  private setGlow(rig: Rig, color: number, intensity: number, size: number): void {
    const glow = rig.glow!;
    const s = glow.parent!.getWorldScale(this.tmp2).x || 1;
    glow.scale.setScalar(size / s);
    for (const mt of rig.mats) {
      mt.emissive.setHex(color);
      mt.emissiveIntensity = intensity;
    }
  }

  private updateSteam(vm: ViewmodelState, dt: number, root: THREE.Object3D, vent: number | null): void {
    const heat = vm.weapon === 'induction_array' ? (vm.heat ?? 0) : 0;
    const rate = vm.weapon !== 'induction_array' || vm.raise < 0.5 ? 0 : vent !== null ? 26 : heat > 0.6 ? (heat - 0.6) * 22 : 0;
    this.steamAcc += rate * dt;
    while (this.steamAcc >= 1) {
      this.steamAcc -= 1;
      const p = this.steam[this.steamNext]!;
      this.steamNext = (this.steamNext + 1) % STEAM;
      p.life = p.max = 0.45 + Math.random() * 0.35;
      const m = MUZZLE_OFFSET.induction_array;
      // Vent ports along the top of the body, moving with the gun.
      p.sprite.position.set(m.x + (Math.random() - 0.5) * 0.08, m.y + 0.04, m.z + 0.2 + Math.random() * 0.25);
      p.sprite.position.add(this.tmp2.copy(root.position).sub(this.rigs.get('induction_array')!.pivot));
      p.vel.set((Math.random() - 0.5) * 0.15, 0.22 + Math.random() * 0.2, 0.05);
      p.sprite.visible = true;
    }
    for (const p of this.steam) {
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.sprite.visible = false;
        continue;
      }
      const t = 1 - p.life / p.max;
      p.sprite.position.addScaledVector(p.vel, dt);
      p.sprite.scale.setScalar(0.05 + t * 0.16);
      p.sprite.material.opacity = (1 - t) * 0.32;
    }
  }
}

function smooth(x: number): number {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
}
