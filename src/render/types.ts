import type { EnemyKind, EnemyState, Vec3, WeaponId } from '../sim/types';

/**
 * Camera-space muzzle offsets (meters; +X right, +Y up, -Z forward) for the
 * held weapons at rest. The simulation uses these to place tracer origins and
 * to reconcile muzzle obstruction; the renderer places each viewmodel so its
 * `Muzzle` anchor lands here.
 */
export const MUZZLE_OFFSET: Record<WeaponId, Vec3> = {
  coil_carbine: { x: 0.155, y: -0.16, z: -0.78 },
  arc_scattergun: { x: 0.175, y: -0.19, z: -0.72 },
  service_emitter: { x: 0.145, y: -0.14, z: -0.76 },
  rivet_lance: { x: 0.165, y: -0.17, z: -0.92 },
  induction_array: { x: 0.175, y: -0.18, z: -0.78 },
  furnace_lobber: { x: 0.175, y: -0.17, z: -0.76 },
  lumen_splicer: { x: 0.165, y: -0.17, z: -0.76 },
  shear_caster: { x: 0.155, y: -0.2, z: -0.78 },
  tow_harpoon: { x: 0.155, y: -0.18, z: -0.9 },
  undertow_driver: { x: 0.165, y: -0.19, z: -0.8 },
  flak_culverin: { x: 0.16, y: -0.18, z: -0.88 },
};

export interface ViewmodelState {
  weapon: WeaponId;
  /** 0 = lowered/holstered, 1 = fully raised (equip/swap animation). */
  raise: number;
  /** Reload progress 0..1, or null. */
  reload: number | null;
  /** Recoil kick 0..1 (decays in sim). */
  kick: number;
  /** Seconds since last shot (muzzle flash / cycling motion). */
  sinceShot: number;
  /** Horizontal speed 0..1 of max, grounded flag (bob/sway). */
  speed: number;
  grounded: boolean;
  /** Mouse look delta this frame in radians (sway). */
  lookDX: number;
  lookDY: number;
  /** Arc scattergun: Cold Chamber slug primed (emissive hint). */
  slugReady: boolean;
  /** Service emitter charge 0..1 (wrist glow). */
  charge: number;
  dashing: boolean;
  /** Rivet Lance charge 0..1. */
  charge01?: number;
  /** Induction Array heat 0..1. */
  heat?: number;
  /** Vent animation progress 0..1, or null. */
  vent?: number | null;
  /** Lumen Splicer currently linked. */
  tethering?: boolean;
}

export interface EnemyRenderState {
  id: number;
  kind: EnemyKind;
  pos: Vec3;
  yaw: number;
  state: EnemyState;
  /** Seconds in current state. */
  stateTime: number;
  /** Duration of the current state if known (windups/recover), else 0. */
  stateDuration: number;
  hpFrac: number;
  ionized: boolean;
  /** Seconds since last hit (flash/flinch). */
  sinceHit: number;
  /** 0..1 corpse fade (only for state === 'dead'). */
  fade: number;
  /** Cargo Loader extras. */
  loader?: { attack: 'sweep' | 'slam' | 'call' | null; jointExposed: boolean; clawYaw: number };
  /** Vault Matriarch / Pyre Colossus extras. */
  boss?: { attack: string | null; coreExposed: boolean; /** Signal Warden: which way its beam sweeps (+1 or -1). */ dir?: number };
  /** Ash Lancer: the point its aim line runs to while it aims and fires. */
  aim?: Vec3;
  /** Slag Brute: the shield is lowered. */
  shieldDown?: boolean;
  /** Covered by a Slag Foreman's aura (takes reduced damage). */
  warded?: boolean;
  /** Graft Tender: regrowing health. */
  healing?: boolean;
}

export interface PickupRenderState {
  id: number;
  kind: string; // 'ammo_coil' | 'ammo_arc' | 'health' | 'salvage' | 'armor' | 'weapon_arc_scattergun' | ...
  pos: Vec3;
}

export interface RenderFrame {
  time: number;
  camera: { pos: Vec3; yaw: number; pitch: number; roll: number; fov: number; shake: number };
  viewmodel: ViewmodelState;
  enemies: EnemyRenderState[];
  pickups: PickupRenderState[];
  hazards: { id: string; phase: 'idle' | 'warn' | 'active'; t: number }[];
  caches: { arena: string; pos: Vec3; open: boolean; available: boolean }[];
  rackHasWeapon: boolean;
  relay: { progress: number; active: boolean; done: boolean };
  extractionActive: boolean;
  gatesOpen: Record<string, boolean>;
  /** Optional: box ids of gates that are permanently locked (gateLocksOn fired). Absent = renderer infers (open -> closed again). */
  gatesLocked?: string[];
  /** Optional ash-storm gust intensity 0..1 (thickens fog, drives horizontal ash). Absent = 0. */
  storm?: number;
  projectiles: ProjectileRenderState[];
  /** Player heat canisters in the air or waiting on their fuse. */
  canisters?: CanisterRenderState[];
  /** Lumen Splicer chain: the centres of the linked enemies, in link order (drawn from the muzzle). */
  tethers?: Vec3[];
  /** Burning pools left by canisters (Afterburn). */
  pools?: { id: number; pos: Vec3; radius: number }[];
  /** Shear Caster blades in flight. */
  discs?: { id: number; pos: Vec3; vel: Vec3 }[];
  /** Tow Harpoon: the enemy being reeled in (the cable is drawn from the muzzle). */
  cable?: Vec3 | null;
  /** Undertow charges in flight, open wells (with their remaining fraction) and flak shells. */
  orbs?: { id: number; pos: Vec3 }[];
  wells?: { id: number; pos: Vec3; radius: number; left01: number }[];
  shells?: { id: number; pos: Vec3; vel: Vec3 }[];
  /** Screen flash 0..1 (damage) and color. */
  flash: { amount: number; color: number };
}

export interface CanisterRenderState {
  id: number;
  pos: Vec3;
  /** 0..1 toward detonation once the fuse is lit, else null. */
  fuse: number | null;
  radius: number;
}

export interface ProjectileRenderState {
  id: number;
  kind: 'fireball';
  pos: Vec3;
  vel: Vec3;
}

export interface RenderFrameExtras {
  projectiles: ProjectileRenderState[];
}
