import type {
  AmmoType,
  CombatWorld,
  DirectTarget,
  EnemyInfo,
  GameEvent,
  MainWeaponId,
  PelletTrace,
  RayEnemyHit,
  ShotShape,
  ShotTrace,
  Vec3,
  WeaponId,
  WeaponStats,
  WeaponTraits,
} from './types';
import type { PhysicsQueries } from '../physics/types';
import type { Rng } from '../core/rng';
import { AMMO_OF, AMMO_PICKUP, MAIN_WEAPONS, PACT_WEAPON_PICKUP, RACK_WEAPONS, WEAPONS, ammoConversion } from '../content/weapons';
import { MUZZLE_OFFSET } from '../render/types';
import { add, basisOf, cameraToWorld, clamp, dist, normalize, sub } from '../game/math';

export interface WeaponDeps {
  phys: PhysicsQueries;
  enemies: { raycast(origin: Vec3, dir: Vec3, maxDist: number, maxHits: number): RayEnemyHit[] };
  cards: {
    shotShape(w: WeaponId): ShotShape;
    resolveShot(trace: ShotTrace, world: CombatWorld): { tracerEnds: Vec3[] };
    onReloadComplete(w: WeaponId): void;
    onSwap(): void;
    /** The rest is only needed by the rack weapons. */
    traits?(): WeaponTraits;
    resolveTargets?(w: WeaponId, shotId: number, origin: Vec3, targets: DirectTarget[], world: CombatWorld): { kills: number };
    resolveArea?(w: WeaponId, shotId: number, center: Vec3, radius: number, amount: number, maxTargets: number, world: CombatWorld): unknown;
    onVent?(w: WeaponId, shotId: number, pos: Vec3, heat: number, world: CombatWorld): void;
  };
  stats(w: WeaponId): WeaponStats;
  /** Resolved lazily: the combat world holds a reference back to this system. */
  world(): CombatWorld;
  /** Dedicated 'spread' stream. */
  rng: Rng;
  emit(e: GameEvent): void;
}

export interface WeaponInput {
  fireHeld: boolean;
  /** Fresh press since the last step. */
  firePressed: boolean;
  reload: boolean;
  slot1: boolean;
  slot2: boolean;
  backup: boolean;
}

export const NO_WEAPON_INPUT: WeaponInput = {
  fireHeld: false,
  firePressed: false,
  reload: false,
  slot1: false,
  slot2: false,
  backup: false,
};

export interface WeaponView {
  eye: Vec3;
  yaw: number;
  pitch: number;
  time: number;
}

interface WState {
  owned: boolean;
  locked: boolean;
  mag: number;
  reserve: number;
  /** Earliest sim time of the next trigger pull. */
  nextFire: number;
  /** Ever granted: a re-taken weapon keeps what it had. */
  held: boolean;
}

const NO_TRAITS: WeaponTraits = { recapture: null, hot: null, stick: false, burn: null, extraLinks: 0, siphon: 0, extraBounces: 0, bounceMul: null, bleed: null, wreck: null, deepWell: null, crush: null, net: null, echo: null };

/** A heat canister in flight, lying on its fuse, or stuck to an enemy. */
export interface Canister {
  id: number;
  shotId: number;
  pos: Vec3;
  vel: Vec3;
  age: number;
  /** Seconds left once lit. */
  fuse: number | null;
  resting: boolean;
  stuck: number | null;
  /** Offset from the stuck enemy's centre. */
  offset: Vec3;
  /** Enemy it struck: takes the centre-of-blast damage. */
  contact: number | null;
}
interface Pool {
  id: number;
  shotId: number;
  pos: Vec3;
  radius: number;
  left: number;
  acc: number;
}

/** A saw disc in flight. */
export interface Disc {
  id: number;
  shotId: number;
  pos: Vec3;
  vel: Vec3;
  age: number;
  /** Ricochets made so far. */
  bounces: number;
  /** Enemies this blade has already cut. */
  hit: Set<number>;
}
/** An enemy on the end of a harpoon line: still being dragged, and/or bleeding. */
interface Hook {
  id: number;
  shotId: number;
  reel: number;
  bleed: number;
  acc: number;
}

/** An Undertow charge: in flight until it opens into a well. */
export interface Orb {
  id: number;
  shotId: number;
  pos: Vec3;
  vel: Vec3;
  travelled: number;
}
/** An open gravity well. */
export interface Well {
  id: number;
  shotId: number;
  pos: Vec3;
  radius: number;
  left: number;
  total: number;
  acc: number;
}
/** A flak shell in flight. */
export interface Shell {
  id: number;
  shotId: number;
  pos: Vec3;
  vel: Vec3;
  travelled: number;
  /** Distance at which it bursts on its own. */
  fuse: number;
}
/** A burst still to be repeated (Aftershock). */
interface Echo {
  shotId: number;
  pos: Vec3;
  left: number;
}

const EPS = 1e-9;
const MAX_ENEMY_HITS = 4;
const SEMI_BUFFER = 0.14;
const DRY_COOLDOWN = 0.3;

export class WeaponSystem {
  current: WeaponId;
  private lastMain: MainWeaponId;
  private st: Record<WeaponId, WState>;
  /** Main slots in pick-up order: [starter, rack weapon]. */
  mains: MainWeaponId[];
  /** Emitter charge in 'shots' (float). */
  charge: number;

  reloadTotal = 0;
  reloadRemaining = 0;
  reloading = false;
  equipTotal = 0;
  equipRemaining = 0;
  /** Camera kick (radians), recovers exponentially. */
  recoilPitch = 0;
  recoilYaw = 0;
  /** Viewmodel kick 0..1. */
  kick = 0;
  sinceShot = 99;
  shotCounter = 0;
  private fireBuffer = 0;
  private dryUntil = 0;
  private time = 0;
  /** Pact pledge: second main is locked, ammo is redirected. */
  pact: MainWeaponId | null = null;

  /** Rivet Lance: seconds of charge held. */
  private chargeT = 0;
  /** Induction Array heat 0..1. */
  heat = 0;
  overheated = false;
  private ventLeft = 0;
  private ventTotal = 0;
  private ventHeat = 0;
  private ventCooldown = 0;
  private sinceHeat = 99;
  private cellAcc = 0;
  /** Lumen Splicer: linked enemy ids of the last tick and their centres. */
  private links: number[] = [];
  private regenIdle = 99;
  private regenAcc = 0;
  private eye: Vec3 = { x: 0, y: 0, z: 0 };
  readonly canisters: Canister[] = [];
  readonly pools: Pool[] = [];
  private nextCanisterId = 1;
  readonly discs: Disc[] = [];
  private hooks: Hook[] = [];
  private nextDiscId = 1;
  readonly orbs: Orb[] = [];
  readonly wells: Well[] = [];
  readonly shells: Shell[] = [];
  private echoes: Echo[] = [];
  private nextShellId = 1;
  private feet: Vec3 = { x: 0, y: 0, z: 0 };

  constructor(private deps: WeaponDeps, starter: MainWeaponId) {
    const mk = (): WState => ({ owned: false, locked: false, mag: 0, reserve: 0, nextFire: 0, held: false });
    this.st = {
      coil_carbine: mk(), arc_scattergun: mk(), service_emitter: mk(),
      rivet_lance: mk(), induction_array: mk(), furnace_lobber: mk(), lumen_splicer: mk(),
      shear_caster: mk(), tow_harpoon: mk(), undertow_driver: mk(), flak_culverin: mk(),
    };
    this.mains = [starter];
    this.current = starter;
    this.lastMain = starter;
    this.grant(starter);
    this.st.service_emitter.owned = true;
    this.charge = this.capacityOf('service_emitter');
  }

  // -- queries -------------------------------------------------------------

  capacityOf(w: WeaponId): number {
    return this.deps.stats(w).capacity;
  }
  magazine(w: WeaponId = this.current): number {
    return w === 'service_emitter' ? Math.floor(this.charge + 1e-6) : this.st[w].mag;
  }
  reserve(w: WeaponId = this.current): number {
    return this.st[w].reserve;
  }
  owns(w: WeaponId): boolean {
    return this.st[w].owned;
  }
  isLocked(w: WeaponId): boolean {
    return this.st[w].locked;
  }
  /** The main the backup key returns to. */
  get lastMainWeapon(): MainWeaponId {
    return this.lastMain;
  }
  get ready(): boolean {
    return this.equipRemaining <= EPS;
  }
  /** 0 lowered .. 1 raised. */
  get raise(): number {
    return this.equipTotal <= 0 ? 1 : clamp(1 - this.equipRemaining / this.equipTotal, 0, 1);
  }
  get reloadProgress(): number | null {
    return this.reloading && this.reloadTotal > 0 ? clamp(1 - this.reloadRemaining / this.reloadTotal, 0, 1) : null;
  }
  chargeFrac(): number {
    return clamp(this.charge / Math.max(1, this.capacityOf('service_emitter')), 0, 1);
  }
  /** Rivet Lance charge 0..1. */
  get lanceCharge(): number {
    if (this.current !== 'rivet_lance' || this.chargeT <= 0) return 0;
    return clamp(this.chargeT / this.chargeTime(), 0, 1);
  }
  private chargeTime(): number {
    return this.deps.stats('rivet_lance').chargeTime ?? WEAPONS.rivet_lance.charge!.time;
  }
  /** Vent animation 0..1, or null. */
  get ventProgress(): number | null {
    return this.ventLeft > 0 && this.ventTotal > 0 ? clamp(1 - this.ventLeft / this.ventTotal, 0, 1) : null;
  }
  /** Seconds until the array can vent again. */
  get ventWait(): number {
    return this.ventCooldown;
  }
  canVent(): boolean {
    return this.current === 'induction_array' && this.ventLeft <= 0 && this.ventCooldown <= 0 && this.ready && this.heat >= WEAPONS.induction_array.heat!.ventMinHeat;
  }
  /** Centres of the enemies the splicer is linked to, in link order. */
  tetherPoints(): Vec3[] {
    if (this.current !== 'lumen_splicer') return [];
    const out: Vec3[] = [];
    for (const id of this.links) {
      const e = this.deps.world().getEnemy(id);
      if (e?.alive) out.push({ ...e.center });
      else break;
    }
    return out;
  }
  get linkCount(): number {
    return this.current === 'lumen_splicer' ? this.links.length : 0;
  }
  get maxLinks(): number {
    return WEAPONS.lumen_splicer.tether!.links + this.traits().extraLinks;
  }
  private traits(): WeaponTraits {
    return this.deps.cards.traits?.() ?? NO_TRAITS;
  }

  /** Slots for the HUD: held mains then the backup. */
  slots(): { id: WeaponId; locked: boolean; active: boolean }[] {
    const ids: WeaponId[] = [...this.mains, 'service_emitter'];
    return ids.map((id) => ({ id, locked: this.st[id].locked, active: this.current === id }));
  }

  // -- loadout -------------------------------------------------------------

  /** Adds a main weapon to the second slot (rack). Returns false if already held. */
  giveMain(w: MainWeaponId): boolean {
    if (this.st[w].owned) return false;
    if (this.mains.length >= 2) return false;
    this.mains.push(w);
    this.grant(w);
    return true;
  }

  private grant(w: MainWeaponId): void {
    const s = this.st[w];
    s.owned = true;
    if (s.held) return;
    s.held = true;
    s.mag = this.deps.stats(w).capacity;
    s.reserve = Math.max(s.reserve, WEAPONS[w].startReserve);
  }

  /**
   * Rack pickup: the new weapon fills the empty main slot, or takes the place of the active main
   * (the last one used while the emitter is out). Returns what was left behind, or false if refused.
   */
  takeMain(w: MainWeaponId): { dropped: MainWeaponId | null } | false {
    if (this.pact || this.st[w].owned) return false;
    let dropped: MainWeaponId | null = null;
    if (this.mains.length < 2) {
      this.mains.push(w);
      this.grant(w);
    } else {
      dropped = this.current === 'service_emitter' ? this.lastMain : (this.current as MainWeaponId);
      const slot = Math.max(0, this.mains.indexOf(dropped));
      this.cancelActions();
      this.st[dropped].owned = false;
      this.mains[slot] = w;
      this.grant(w);
      if (this.current === dropped) this.switchTo(w);
      this.lastMain = w;
    }
    return { dropped };
  }

  /**
   * Pact: surrender every other main weapon, keep the pledged one and switch to it.
   * Ammo pickups for the surrendered type are redirected through AMMO_CONVERSION.
   */
  applyPact(w: MainWeaponId): void {
    if (!this.st[w].owned) this.giveMain(w) || this.forceGrant(w);
    this.pact = w;
    for (const m of MAIN_WEAPONS) if (m !== w) this.st[m].locked = true;
    this.st[w].locked = false;
    if (this.current !== w && this.current !== 'service_emitter') this.switchTo(w);
    this.lastMain = w;
    // A pledge made mid-swap between mains keeps the pledged one in the slot list.
    if (!this.mains.includes(w)) this.mains.push(w);
  }

  private forceGrant(w: MainWeaponId): void {
    if (!this.mains.includes(w)) this.mains.push(w);
    this.grant(w);
  }

  // -- ammo ----------------------------------------------------------------

  /** Adds ammo to a weapon reserve respecting reserveMax; returns amount added. */
  refundReserve(w: MainWeaponId, amount: number): number {
    const s = this.st[w];
    if (!s.owned || s.locked || amount <= 0) return 0;
    const room = Math.max(0, WEAPONS[w].reserveMax - s.reserve);
    const add = Math.min(room, Math.floor(amount + 1e-9));
    s.reserve += add;
    return add;
  }

  /** Moves up to `amount` from reserve into free magazine space. */
  transferReserveToMagazine(w: MainWeaponId, amount: number): number {
    const s = this.st[w];
    if (!s.owned) return 0;
    const free = Math.max(0, this.capacityOf(w) - s.mag);
    const n = Math.max(0, Math.min(free, s.reserve, Math.floor(amount)));
    s.mag += n;
    s.reserve -= n;
    return n;
  }

  /**
   * Reserve of `type` for the weapon that would receive it. A pact redirects everything into the pledged
   * weapon; without one, a type nobody carries feeds the emptiest rack weapon (so top-ups stay useful).
   */
  ammoTarget(type: AmmoType): { weapon: MainWeaponId; mul: number } | null {
    if (this.pact) {
      return { weapon: this.pact, mul: ammoConversion(type, AMMO_OF[this.pact]) };
    }
    const native = MAIN_WEAPONS.find((m) => AMMO_OF[m] === type)!;
    if (this.st[native].owned) return { weapon: native, mul: 1 };
    const room = (m: MainWeaponId) => this.st[m].reserve / WEAPONS[m].reserveMax;
    const weapon = this.mains.filter((m) => RACK_WEAPONS.includes(m)).sort((a, b) => room(a) - room(b))[0];
    return weapon ? { weapon, mul: ammoConversion(type, AMMO_OF[weapon]) } : null;
  }

  /**
   * Ammo pickup. `mul` is PlayerStats.pickupAmmoMul. Returns whole rounds added to
   * the receiving weapon (0 = full or not applicable: leave the pickup).
   */
  addAmmoPickup(type: AmmoType, mul: number, size?: number): { weapon: MainWeaponId; added: number } | null {
    const target = this.ammoTarget(type);
    if (!target) return null;
    const base = size ?? AMMO_PICKUP[type];
    const amount = Math.max(1, Math.round(base * mul * target.mul));
    const added = this.refundReserve(target.weapon, amount);
    return { weapon: target.weapon, added };
  }

  /** A full-size weapon pickup under a pact converts into ammo + salvage. */
  pactWeaponConversion(): { weapon: MainWeaponId; ammo: number; salvage: number } | null {
    if (!this.pact) return null;
    const w = this.pact;
    const ammo = Math.round(WEAPONS[w].reserveMax * PACT_WEAPON_PICKUP.ammoFraction);
    const added = this.refundReserve(w, ammo);
    return { weapon: w, ammo: added, salvage: PACT_WEAPON_PICKUP.salvage };
  }

  // -- switching -----------------------------------------------------------

  private canUse(w: WeaponId): boolean {
    const s = this.st[w];
    return s.owned && !s.locked;
  }

  /** Drops a held charge, an unfinished vent and the tether. */
  cancelActions(): void {
    for (const k of this.hooks) k.reel = 0;
    this.chargeT = 0;
    this.ventLeft = 0;
    this.links = [];
  }

  switchTo(w: WeaponId): boolean {
    if (w === this.current || !this.canUse(w)) return false;
    this.cancelActions();
    if (this.reloading) {
      this.reloading = false;
      this.reloadRemaining = 0;
      this.deps.emit({ type: 'reload_cancel', weapon: this.current });
    }
    const from = this.current;
    this.current = w;
    if (w !== 'service_emitter') this.lastMain = w as MainWeaponId;
    const dur = WEAPONS[w].equipTime;
    this.equipTotal = dur;
    this.equipRemaining = dur;
    this.fireBuffer = 0;
    this.deps.cards.onSwap();
    this.deps.emit({ type: 'swap', from, to: w, duration: dur });
    return true;
  }

  // -- reload --------------------------------------------------------------

  startVent(): boolean {
    if (!this.canVent()) return false;
    const w = this.current;
    if (this.reloading) {
      this.reloading = false;
      this.reloadRemaining = 0;
      this.deps.emit({ type: 'reload_cancel', weapon: w });
    }
    this.ventTotal = this.deps.stats(w).ventTime ?? WEAPONS.induction_array.heat!.ventTime;
    this.ventLeft = this.ventTotal;
    this.ventHeat = this.heat;
    // Paid up front: swapping away mid-vent keeps what was dumped but not the cooldown.
    this.ventCooldown = this.ventTotal + WEAPONS.induction_array.heat!.ventCooldown;
    this.deps.emit({ type: 'vent', weapon: w, duration: this.ventTotal, heat: this.heat });
    return true;
  }

  private finishVent(): void {
    this.ventLeft = 0;
    this.heat = 0;
    this.overheated = false;
    this.deps.cards.onVent?.('induction_array', ++this.shotCounter, { x: this.eye.x, y: this.eye.y - 0.6, z: this.eye.z }, this.ventHeat, this.deps.world());
  }

  startReload(): boolean {
    const w = this.current;
    if (w === 'service_emitter' || WEAPONS[w].tether || this.reloading || this.ventLeft > 0 || !this.ready) return false;
    const s = this.st[w];
    const st = this.deps.stats(w);
    if (s.mag >= st.capacity || s.reserve <= 0) return false;
    this.reloading = true;
    this.chargeT = 0;
    this.reloadTotal = Math.max(0.05, st.reloadTime);
    this.reloadRemaining = this.reloadTotal;
    this.deps.emit({ type: 'reload_start', weapon: w, duration: this.reloadTotal });
    return true;
  }

  private finishReload(): void {
    const w = this.current as MainWeaponId;
    const s = this.st[w];
    const cap = this.capacityOf(w);
    const n = Math.max(0, Math.min(cap - s.mag, s.reserve));
    s.mag += n;
    s.reserve -= n;
    this.reloading = false;
    this.reloadRemaining = 0;
    this.deps.emit({ type: 'reload_done', weapon: w });
    this.deps.cards.onReloadComplete(w);
  }

  // -- step ----------------------------------------------------------------

  step(dt: number, input: WeaponInput, view: WeaponView): void {
    this.time = view.time;
    this.sinceShot += dt;
    this.fireBuffer = Math.max(0, this.fireBuffer - dt);
    this.equipRemaining = Math.max(0, this.equipRemaining - dt);

    // Recoil recovery (exponential).
    const rec = WEAPONS[this.current].recoil;
    const k = Math.exp(-dt / Math.max(0.02, rec.recover));
    this.recoilPitch *= k;
    this.recoilYaw *= k;
    this.kick *= Math.exp(-dt / Math.max(0.02, rec.recover * 1.4));
    if (this.kick < 1e-4) this.kick = 0;

    this.eye = view.eye;
    this.feet = view.eye;
    this.stepHeat(dt);
    this.stepRegen(dt);
    this.stepCanisters(dt);
    this.stepPools(dt);
    this.stepDiscs(dt);
    this.stepHooks(dt);
    this.stepOrbs(dt);
    this.stepWells(dt);
    this.stepShells(dt);

    // Emitter recharges whenever it is not being fired this very tick.
    const em = WEAPONS.service_emitter;
    const emCap = this.capacityOf('service_emitter');
    if (this.charge < emCap) this.charge = Math.min(emCap, this.charge + (em.rechargePerSec ?? 0) * dt);

    // Swapping.
    if (input.slot1 && this.mains[0]) this.switchTo(this.mains[0]);
    if (input.slot2 && this.mains[1]) this.switchTo(this.mains[1]);
    if (input.backup) {
      if (this.current === 'service_emitter') this.switchTo(this.lastMain);
      else this.switchTo('service_emitter');
    }

    // Reload (on the Induction Array, R vents when there is heat to dump).
    if (input.reload && !this.startVent()) this.startReload();
    if (this.reloading) {
      this.reloadRemaining -= dt;
      if (this.reloadRemaining <= EPS) this.finishReload();
    }

    // Trigger.
    const w = this.current;
    const def = WEAPONS[w];
    const s = this.st[w];
    if (def.charge) {
      this.stepCharge(dt, input, view);
      return;
    }
    if (def.tether && !input.fireHeld) this.links = [];
    if (def.heat && (this.overheated || this.ventLeft > 0)) {
      if (input.firePressed && this.time + EPS >= this.dryUntil) {
        this.dryUntil = this.time + DRY_COOLDOWN;
        this.deps.emit({ type: 'dry_fire', weapon: w });
      }
      return;
    }
    if (!def.automatic && input.firePressed) this.fireBuffer = SEMI_BUFFER;
    const trigger = def.automatic ? input.fireHeld : this.fireBuffer > 0;
    if (!trigger || !this.ready || this.reloading) return;
    if (this.time + EPS < s.nextFire) return;

    const hasAmmo = w === 'service_emitter' ? this.charge >= 1 - 1e-6 : s.mag > 0;
    if (!hasAmmo) {
      this.links = [];
      this.fireBuffer = 0;
      this.dryFire(w);
      return;
    }
    this.fireBuffer = 0;
    if (def.tether) this.tetherTick(view);
    else if (def.lob) this.lob(view);
    else if (def.disc) this.throwDisc(view);
    else if (def.harpoon) this.harpoon(view);
    else if (def.vortex) this.launchOrb(view);
    else if (def.flak) this.flak(view);
    else this.fire(w, view);
  }

  private dryFire(w: WeaponId): void {
    if (this.time + EPS >= this.dryUntil) {
      this.dryUntil = this.time + DRY_COOLDOWN;
      this.deps.emit({ type: 'dry_fire', weapon: w });
    }
    if (w !== 'service_emitter' && this.st[w].reserve > 0) this.startReload();
  }

  // -- rivet lance ----------------------------------------------------------

  private stepCharge(dt: number, input: WeaponInput, view: WeaponView): void {
    const w = this.current;
    const def = WEAPONS[w].charge!;
    const s = this.st[w];
    const can = this.ready && !this.reloading && this.time + EPS >= s.nextFire && s.mag > 0;
    if (input.fireHeld && can) {
      if (this.chargeT === 0) this.deps.emit({ type: 'charge_start', weapon: w, duration: this.chargeTime() });
      this.chargeT = Math.min(this.chargeTime(), this.chargeT + dt);
      return;
    }
    if (this.chargeT > 0) {
      const t = this.chargeT;
      this.chargeT = 0;
      if (!input.fireHeld && can && t + EPS >= def.minTime) this.fire(w, view, clamp(t / this.chargeTime(), 0, 1));
      return;
    }
    if (input.firePressed && this.ready && !this.reloading && s.mag <= 0) this.dryFire(w);
  }

  // -- induction array ------------------------------------------------------

  private stepHeat(dt: number): void {
    const h = WEAPONS.induction_array.heat!;
    this.ventCooldown = Math.max(0, this.ventCooldown - dt);
    this.sinceHeat += dt;
    if (this.ventLeft > 0) {
      this.ventLeft -= dt;
      this.heat = this.ventHeat * clamp(this.ventLeft / this.ventTotal, 0, 1);
      if (this.ventLeft <= EPS) this.finishVent();
      return;
    }
    if (this.heat <= 0 || this.sinceHeat < h.coolDelay) return;
    this.heat = Math.max(0, this.heat - (this.overheated ? h.lockCoolPerSec : h.coolPerSec) * dt);
    if (this.overheated && this.heat <= h.unlockAt) this.overheated = false;
  }

  private addHeat(): void {
    const h = WEAPONS.induction_array.heat!;
    this.sinceHeat = 0;
    this.heat = Math.min(1, this.heat + h.perPulse);
    if (this.heat >= 1 - EPS) {
      this.overheated = true;
      this.deps.emit({ type: 'overheat', weapon: 'induction_array' });
    }
    // A cell covers several pulses.
    if (++this.cellAcc >= h.pulsesPerCell) {
      this.cellAcc = 0;
      this.st.induction_array.mag -= 1;
    }
  }

  // -- lumen splicer --------------------------------------------------------

  private stepRegen(dt: number): void {
    const t = WEAPONS.lumen_splicer.tether!;
    const s = this.st.lumen_splicer;
    this.regenIdle += dt;
    if (!s.owned || this.regenIdle < t.regenDelay) return;
    const cap = this.capacityOf('lumen_splicer');
    if (s.mag >= cap || s.reserve <= 0) {
      this.regenAcc = 0;
      return;
    }
    this.regenAcc += (this.deps.stats('lumen_splicer').regenPerSec ?? t.regenPerSec) * dt;
    const n = Math.min(Math.floor(this.regenAcc), cap - s.mag, s.reserve);
    if (n <= 0) return;
    this.regenAcc -= n;
    s.mag += n;
    s.reserve -= n;
  }

  /** Latches the first link (sticky) and chains outward, nearest first. */
  private acquireLinks(view: WeaponView): { info: EnemyInfo; dist: number }[] {
    const t = WEAPONS.lumen_splicer.tether!;
    const world = this.deps.world();
    const fwd = basisOf(view.yaw + this.recoilYaw, clamp(view.pitch + this.recoilPitch, -1.55, 1.55)).forward;
    const cos = Math.cos((t.acquireDeg * Math.PI) / 180);
    const candidates = world
      .enemiesInRadius(view.eye, t.range + 0.6)
      .filter((e) => e.alive)
      .map((e) => {
        const d = dist(view.eye, e.center);
        const v = sub(e.center, view.eye);
        const dot = d > 1e-6 ? (v.x * fwd.x + v.y * fwd.y + v.z * fwd.z) / d : 1;
        return { e, d, dot };
      })
      // Point blank the cone is forgiving.
      .filter((c) => (c.dot >= cos || (c.d < 3 && c.dot >= 0.5)) && world.lineOfSight(view.eye, c.e.center));
    if (candidates.length === 0) return [];
    const kept = candidates.find((c) => c.e.id === this.links[0]);
    const first = kept ?? candidates.sort((a, b) => a.d + (1 - a.dot) * 40 - (b.d + (1 - b.dot) * 40) || a.e.id - b.e.id)[0]!;
    const out = [{ info: first.e, dist: first.d }];
    const max = this.maxLinks;
    while (out.length < max) {
      const last = out[out.length - 1]!;
      const next = world
        .enemiesInRadius(last.info.center, t.linkRange)
        .find((e) => e.alive && !out.some((o) => o.info.id === e.id) && world.lineOfSight(last.info.center, e.center));
      if (!next) break;
      out.push({ info: next, dist: last.dist + dist(last.info.center, next.center) });
    }
    return out;
  }

  private tetherTick(view: WeaponView): void {
    const w = 'lumen_splicer';
    const def = WEAPONS[w];
    const t = def.tether!;
    const s = this.st[w];
    const stats = this.deps.stats(w);
    s.nextFire = Math.max(s.nextFire, this.time - 1 / 60) + stats.fireInterval;
    const links = this.acquireLinks(view);
    this.links = links.map((l) => l.info.id);
    // Nothing in reach: the emitter idles and spends nothing.
    if (links.length === 0) return;
    s.mag = Math.max(0, s.mag - t.costPerTick);
    this.regenIdle = 0;
    this.kick = Math.max(this.kick, 0.35);
    this.sinceShot = 0;
    const shotId = ++this.shotCounter;
    const hits = links.map((l) => ({ ...l.info.center }));
    const basis = basisOf(view.yaw, view.pitch);
    const muzzle = cameraToWorld(view.eye, basis, MUZZLE_OFFSET[w]);
    this.deps.emit({ type: 'shot', shotId, weapon: w, origin: muzzle, dir: basis.forward, hits });
    const out = this.deps.cards.resolveTargets?.(w, shotId, { ...view.eye }, links.map((l, i) => ({ id: l.info.id, mul: i === 0 ? 1 : t.chainMul, dist: l.dist })), this.deps.world());
    if (out?.kills) {
      const siphon = this.traits().siphon;
      if (siphon > 0) s.mag = Math.min(stats.capacity, s.mag + siphon * out.kills);
    }
  }

  // -- furnace lobber -------------------------------------------------------

  private lob(view: WeaponView): void {
    const w = 'furnace_lobber';
    const def = WEAPONS[w];
    const lob = def.lob!;
    const s = this.st[w];
    const stats = this.deps.stats(w);
    s.nextFire = Math.max(s.nextFire, this.time - 1 / 60) + stats.fireInterval;
    s.mag -= 1;
    const shotId = ++this.shotCounter;
    const yaw = view.yaw + this.recoilYaw;
    const pitch = clamp(view.pitch + this.recoilPitch, -1.55, 1.55);
    const basis = basisOf(yaw, pitch);
    const aim = basisOf(yaw, Math.min(1.55, pitch + (lob.upDeg * Math.PI) / 180)).forward;
    const muzzle = cameraToWorld(view.eye, basis, MUZZLE_OFFSET[w]);
    // Barrel tucked into geometry: the canister starts just short of the obstruction.
    const toMuzzle = sub(muzzle, view.eye);
    const len = Math.hypot(toMuzzle.x, toMuzzle.y, toMuzzle.z);
    const mdir = normalize(toMuzzle);
    const barrel = this.deps.phys.raycast(view.eye, mdir, len);
    const start = barrel ? add(view.eye, { x: mdir.x * Math.max(0, barrel.dist - 0.2), y: mdir.y * Math.max(0, barrel.dist - 0.2), z: mdir.z * Math.max(0, barrel.dist - 0.2) }) : muzzle;
    this.canisters.push({
      id: this.nextCanisterId++, shotId, pos: { ...start }, vel: { x: aim.x * lob.speed, y: aim.y * lob.speed, z: aim.z * lob.speed },
      age: 0, fuse: null, resting: false, stuck: null, offset: { x: 0, y: 0, z: 0 }, contact: null,
    });
    const rc = def.recoil;
    this.recoilPitch += (rc.pitch * Math.PI) / 180;
    this.recoilYaw += ((this.deps.rng.next() * 2 - 1) * rc.yawJitter * Math.PI) / 180;
    this.kick = 1;
    this.sinceShot = 0;
    this.deps.emit({ type: 'shot', shotId, weapon: w, origin: muzzle, dir: basis.forward, hits: [] });
  }

  private stepCanisters(dt: number): void {
    const lob = WEAPONS.furnace_lobber.lob!;
    for (let i = this.canisters.length - 1; i >= 0; i--) {
      const c = this.canisters[i]!;
      c.age += dt;
      if (c.stuck !== null) {
        const e = this.deps.world().getEnemy(c.stuck);
        if (e?.alive) c.pos = add(e.center, c.offset);
        else c.stuck = null; // the host died: the canister drops
      } else if (!c.resting) this.flyCanister(c, dt);
      if (c.fuse !== null) c.fuse -= dt;
      if ((c.fuse !== null && c.fuse <= EPS) || c.age >= lob.life) {
        this.canisters.splice(i, 1);
        this.explode(c);
      }
    }
  }

  private flyCanister(c: Canister, dt: number): void {
    const lob = WEAPONS.furnace_lobber.lob!;
    c.vel.y -= lob.gravity * dt;
    const step = { x: c.vel.x * dt, y: c.vel.y * dt, z: c.vel.z * dt };
    const len = Math.hypot(step.x, step.y, step.z);
    if (len < 1e-6) return;
    const dir = { x: step.x / len, y: step.y / len, z: step.z / len };
    const wall = this.deps.phys.raycast(c.pos, dir, len + 0.08);
    const reach = wall ? wall.dist : len + 0.08;
    // A lit canister already bounced off something; it only meets the world from then on.
    const foe = c.fuse === null ? this.deps.enemies.raycast(c.pos, dir, reach, 1)[0] : undefined;
    if (foe) {
      c.pos = { ...foe.point };
      c.contact = foe.enemy;
      c.fuse = lob.fuse;
      const e = this.traits().stick ? this.deps.world().getEnemy(foe.enemy) : undefined;
      if (e?.alive) {
        c.stuck = e.id;
        c.offset = sub(foe.point, e.center);
      }
      c.vel = { x: 0, y: Math.min(0, c.vel.y) * 0.2, z: 0 };
      this.deps.emit({ type: 'impact', weapon: 'furnace_lobber', point: c.pos, normal: { x: -dir.x, y: -dir.y, z: -dir.z }, surface: 'enemy' });
      return;
    }
    if (!wall) {
      c.pos = add(c.pos, step);
      return;
    }
    const n = wall.normal;
    c.pos = { x: wall.point.x + n.x * 0.1, y: wall.point.y + n.y * 0.1, z: wall.point.z + n.z * 0.1 };
    if (c.fuse === null) {
      c.fuse = lob.fuse;
      this.deps.emit({ type: 'impact', weapon: 'furnace_lobber', point: wall.point, normal: n, surface: 'world' });
    }
    if (n.y > 0.6) {
      c.resting = true;
      c.vel = { x: 0, y: 0, z: 0 };
    } else {
      const dot = c.vel.x * n.x + c.vel.y * n.y + c.vel.z * n.z;
      c.vel = { x: (c.vel.x - 2 * dot * n.x) * 0.25, y: (c.vel.y - 2 * dot * n.y) * 0.25, z: (c.vel.z - 2 * dot * n.z) * 0.25 };
    }
  }

  /** Blast: direct damage with distance falloff, nearest first up to the cap. The player is never hurt. */
  private explode(c: Canister): void {
    const lob = WEAPONS.furnace_lobber.lob!;
    const world = this.deps.world();
    const center = { x: c.pos.x, y: c.pos.y + 0.25, z: c.pos.z };
    this.deps.emit({ type: 'blast', weapon: 'furnace_lobber', pos: center, radius: lob.radius });
    const picks: DirectTarget[] = [];
    for (const e of world.enemiesInRadius(center, lob.radius + 1.6)) {
      if (!e.alive) continue;
      // Measured to the body, not the centre of mass, so big targets are not shortchanged.
      const d = e.id === c.contact ? 0 : Math.max(0, dist(center, e.center) - (e.heavy ? 1.3 : 0.5));
      if (d > lob.radius || (e.id !== c.contact && !world.lineOfSight(center, e.center))) continue;
      picks.push({ id: e.id, dist: d, mul: 1 + (lob.edgeMul - 1) * (d / lob.radius) });
    }
    picks.sort((a, b) => a.dist - b.dist || a.id - b.id);
    this.deps.cards.resolveTargets?.('furnace_lobber', c.shotId, center, picks.slice(0, lob.maxTargets), world);
    const burn = this.traits().burn;
    if (burn) this.pools.push({ id: c.id, shotId: c.shotId, pos: { ...center }, radius: burn.radius, left: burn.seconds, acc: 0 });
  }

  private stepPools(dt: number): void {
    const burn = this.traits().burn;
    for (let i = this.pools.length - 1; i >= 0; i--) {
      const p = this.pools[i]!;
      p.left -= dt;
      p.acc += dt;
      if (burn && p.acc >= burn.tick - EPS) {
        p.acc -= burn.tick;
        const dmg = burn.dps * burn.tick * (1 + this.deps.stats('furnace_lobber').damageBonus);
        this.deps.cards.resolveArea?.('furnace_lobber', p.shotId, p.pos, p.radius, dmg, burn.maxTargets, this.deps.world());
      }
      if (p.left <= EPS || !burn) this.pools.splice(i, 1);
    }
  }

  // -- shared by the projectile and harpoon weapons ---------------------------

  /** Aim basis, muzzle, and the point under the crosshair (first enemy, else world, else `range`). */
  private aimFrom(w: WeaponId, view: WeaponView, range: number) {
    const yaw = view.yaw + this.recoilYaw;
    const pitch = clamp(view.pitch + this.recoilPitch, -1.55, 1.55);
    const basis = basisOf(yaw, pitch);
    const fwd = basis.forward;
    const muzzle = cameraToWorld(view.eye, basis, MUZZLE_OFFSET[w]);
    const toMuzzle = sub(muzzle, view.eye);
    const barrel = this.deps.phys.raycast(view.eye, normalize(toMuzzle), Math.hypot(toMuzzle.x, toMuzzle.y, toMuzzle.z));
    const wall = this.deps.phys.raycast(view.eye, fwd, range);
    const foe = barrel ? undefined : this.deps.enemies.raycast(view.eye, fwd, wall ? wall.dist : range, 1)[0];
    const far = { x: view.eye.x + fwd.x * range, y: view.eye.y + fwd.y * range, z: view.eye.z + fwd.z * range };
    return { basis, muzzle, barrel, wall, foe, point: foe?.point ?? wall?.point ?? far };
  }

  private spend(w: MainWeaponId): number {
    const def = WEAPONS[w];
    const s = this.st[w];
    s.nextFire = Math.max(s.nextFire, this.time - 1 / 60) + this.deps.stats(w).fireInterval;
    s.mag -= 1;
    const rc = def.recoil;
    this.recoilPitch += (rc.pitch * Math.PI) / 180;
    this.recoilYaw += ((this.deps.rng.next() * 2 - 1) * rc.yawJitter * Math.PI) / 180;
    this.kick = 1;
    this.sinceShot = 0;
    return ++this.shotCounter;
  }

  // -- shear caster ------------------------------------------------------------

  private throwDisc(view: WeaponView): void {
    const w = 'shear_caster';
    const d = WEAPONS[w].disc!;
    const aim = this.aimFrom(w, view, 40);
    // Barrel tucked into geometry: the blade starts at the eye instead.
    const start = aim.barrel ? { ...view.eye } : aim.muzzle;
    const dir = normalize(sub(aim.point, start));
    const shotId = this.spend(w);
    this.discs.push({ id: this.nextDiscId++, shotId, pos: { ...start }, vel: { x: dir.x * d.speed, y: dir.y * d.speed, z: dir.z * d.speed }, age: 0, bounces: 0, hit: new Set() });
    this.deps.emit({ type: 'shot', shotId, weapon: w, origin: aim.muzzle, dir: aim.basis.forward, hits: [] });
  }

  private stepDiscs(dt: number): void {
    const d = WEAPONS.shear_caster.disc!;
    for (let i = this.discs.length - 1; i >= 0; i--) {
      const b = this.discs[i]!;
      b.age += dt;
      if (b.age >= d.life || !this.flyDisc(b, dt)) this.discs.splice(i, 1);
    }
  }

  /** Moves one blade; false once it is spent. */
  private flyDisc(b: Disc, dt: number): boolean {
    const d = WEAPONS.shear_caster.disc!;
    const traits = this.traits();
    const max = d.bounces + traits.extraBounces;
    const len = d.speed * dt;
    const dir = normalize(b.vel);
    const wall = this.deps.phys.raycast(b.pos, dir, len + 0.1);
    const reach = wall ? wall.dist : len;
    const foe = this.deps.enemies.raycast(b.pos, dir, reach, 4).find((h) => !b.hit.has(h.enemy));
    const world = this.deps.world();
    const turn = (to: Vec3) => {
      const v = normalize(sub(to, b.pos));
      b.vel = { x: v.x * d.speed, y: v.y * d.speed, z: v.z * d.speed };
    };
    const next = () => world.enemiesInRadius(b.pos, d.seekRange).find((e) => e.alive && !b.hit.has(e.id) && world.lineOfSight(b.pos, e.center));
    if (foe) {
      b.pos = { ...foe.point };
      b.hit.add(foe.enemy);
      const mul = (traits.bounceMul ?? d.bounceMul) ** b.bounces;
      this.deps.cards.resolveTargets?.('shear_caster', b.shotId, { ...b.pos }, [{ id: foe.enemy, mul, dist: 0 }], world);
      this.deps.emit({ type: 'impact', weapon: 'shear_caster', point: { ...b.pos }, normal: { x: -dir.x, y: -dir.y, z: -dir.z }, surface: 'enemy' });
      if (++b.bounces > max) return false;
      const e = next();
      if (e) turn(e.center);
      return true;
    }
    if (!wall) {
      b.pos = add(b.pos, { x: dir.x * len, y: dir.y * len, z: dir.z * len });
      return true;
    }
    const n = wall.normal;
    b.pos = { x: wall.point.x + n.x * 0.15, y: wall.point.y + n.y * 0.15, z: wall.point.z + n.z * 0.15 };
    this.deps.emit({ type: 'impact', weapon: 'shear_caster', point: wall.point, normal: n, surface: 'world' });
    if (++b.bounces > max) return false;
    const dot = b.vel.x * n.x + b.vel.y * n.y + b.vel.z * n.z;
    b.vel = { x: b.vel.x - 2 * dot * n.x, y: b.vel.y - 2 * dot * n.y, z: b.vel.z - 2 * dot * n.z };
    // Off a surface the blade turns for a target on the open side of it.
    const e = next();
    if (e && (e.center.x - b.pos.x) * n.x + (e.center.y - b.pos.y) * n.y + (e.center.z - b.pos.z) * n.z > 0) turn(e.center);
    return true;
  }

  // -- tow harpoon ---------------------------------------------------------------

  private harpoon(view: WeaponView): void {
    const w = 'tow_harpoon';
    const def = WEAPONS[w];
    const h = def.harpoon!;
    const stats = this.deps.stats(w);
    const aim = this.aimFrom(w, view, stats.rangeMax);
    const shotId = this.spend(w);
    const world = this.deps.world();
    const target = aim.foe ? world.getEnemy(aim.foe.enemy) : undefined;
    this.deps.emit({ type: 'shot', shotId, weapon: w, origin: aim.muzzle, dir: aim.basis.forward, hits: [aim.barrel ? aim.barrel.point : aim.point] });
    if (!target?.alive) {
      const wall = aim.barrel ?? aim.wall;
      if (wall) this.deps.emit({ type: 'impact', weapon: w, point: wall.point, normal: wall.normal, surface: 'world' });
      return;
    }
    this.deps.cards.resolveTargets?.(w, shotId, { ...view.eye }, [{ id: target.id, mul: target.heavy ? h.heavyMul : 1, dist: aim.foe!.dist }], world);
    this.deps.emit({ type: 'impact', weapon: w, point: aim.point, normal: { x: -aim.basis.forward.x, y: 0, z: -aim.basis.forward.z }, surface: 'enemy' });
    const traits = this.traits();
    const wreck = traits.wreck;
    if (wreck) {
      const near = world
        .enemiesInRadius(target.center, wreck.radius)
        .filter((e) => e.alive && e.id !== target.id && world.lineOfSight(target.center, e.center))
        .slice(0, wreck.maxTargets);
      if (near.length > 0) this.deps.emit({ type: 'burst', pos: { ...target.center }, radius: wreck.radius, origin: 'burst' });
      for (const e of near) {
        world.damageEnemy(e.id, wreck.damage * (1 + stats.damageBonus), 'burst', shotId, w, e.center);
        world.staggerEnemy(e.id, wreck.stagger);
      }
    }
    if (!world.getEnemy(target.id)?.alive) return;
    if (!target.heavy) world.staggerEnemy(target.id, h.pinSeconds);
    // Hooking the same body again restarts its drag and bleed instead of stacking them.
    this.hooks = this.hooks.filter((k) => k.id !== target.id);
    this.hooks.push({ id: target.id, shotId, reel: target.heavy ? 0 : h.reelSeconds, bleed: traits.bleed?.seconds ?? 0, acc: 0 });
  }

  private stepHooks(dt: number): void {
    const h = WEAPONS.tow_harpoon.harpoon!;
    const world = this.deps.world();
    const bleed = this.hooks.length ? this.traits().bleed : null;
    for (let i = this.hooks.length - 1; i >= 0; i--) {
      const k = this.hooks[i]!;
      const e = world.getEnemy(k.id);
      if (!e?.alive) {
        this.hooks.splice(i, 1);
        continue;
      }
      if (k.reel > 0) {
        k.reel -= dt;
        const dx = this.feet.x - e.pos.x;
        const dz = this.feet.z - e.pos.z;
        const d = Math.hypot(dx, dz);
        if (d <= h.minPullDist) k.reel = 0;
        else world.pushEnemy(k.id, { x: dx / d, y: 0, z: dz / d }, h.pull);
      }
      if (k.bleed > 0 && bleed) {
        k.bleed -= dt;
        k.acc += dt;
        if (k.acc >= bleed.tick - EPS) {
          k.acc -= bleed.tick;
          world.damageEnemy(k.id, bleed.dps * bleed.tick * (1 + this.deps.stats('tow_harpoon').damageBonus), 'burst', k.shotId, 'tow_harpoon', e.center);
        }
      }
      if (k.reel <= 0 && (k.bleed <= EPS || !bleed)) this.hooks.splice(i, 1);
    }
  }

  /** Centre of the enemy currently being reeled in (the cable is drawn to it). */
  cablePoint(): Vec3 | null {
    if (this.current !== 'tow_harpoon') return null;
    const k = this.hooks.find((q) => q.reel > 0);
    const e = k ? this.deps.world().getEnemy(k.id) : undefined;
    return e?.alive ? { ...e.center } : null;
  }

  // -- undertow driver -----------------------------------------------------------

  private launchOrb(view: WeaponView): void {
    const w = 'undertow_driver';
    const v = WEAPONS[w].vortex!;
    const aim = this.aimFrom(w, view, v.range);
    const start = aim.barrel ? { ...view.eye } : aim.muzzle;
    const dir = normalize(sub(aim.point, start));
    const shotId = this.spend(w);
    this.orbs.push({ id: this.nextShellId++, shotId, pos: { ...start }, vel: { x: dir.x * v.speed, y: dir.y * v.speed, z: dir.z * v.speed }, travelled: 0 });
    this.deps.emit({ type: 'shot', shotId, weapon: w, origin: aim.muzzle, dir: aim.basis.forward, hits: [] });
  }

  private stepOrbs(dt: number): void {
    const v = WEAPONS.undertow_driver.vortex!;
    for (let i = this.orbs.length - 1; i >= 0; i--) {
      const o = this.orbs[i]!;
      const len = v.speed * dt;
      const dir = normalize(o.vel);
      const wall = this.deps.phys.raycast(o.pos, dir, len + 0.1);
      const foe = this.deps.enemies.raycast(o.pos, dir, wall ? wall.dist : len, 1)[0];
      o.travelled += len;
      let open: Vec3 | null = null;
      let normal = { x: -dir.x, y: -dir.y, z: -dir.z };
      if (foe) open = { ...foe.point };
      else if (wall) {
        // Stand the well off the surface so it has room to gather.
        normal = wall.normal;
        open = { x: wall.point.x + normal.x * 0.8, y: wall.point.y + normal.y * 0.8, z: wall.point.z + normal.z * 0.8 };
      } else {
        o.pos = add(o.pos, { x: dir.x * len, y: dir.y * len, z: dir.z * len });
        if (o.travelled >= v.range) open = { ...o.pos };
      }
      if (!open) continue;
      this.orbs.splice(i, 1);
      const deep = this.traits().deepWell;
      const seconds = v.seconds + (deep?.seconds ?? 0);
      this.wells.push({ id: o.id, shotId: o.shotId, pos: open, radius: v.radius + (deep?.radius ?? 0), left: seconds, total: seconds, acc: 0 });
      this.deps.emit({ type: 'impact', weapon: 'undertow_driver', point: open, normal, surface: foe ? 'enemy' : 'world' });
    }
  }

  /** Drags light enemies in and grinds what it holds, then collapses. */
  private stepWells(dt: number): void {
    const v = WEAPONS.undertow_driver.vortex!;
    const world = this.deps.world();
    for (let i = this.wells.length - 1; i >= 0; i--) {
      const q = this.wells[i]!;
      q.left -= dt;
      q.acc += dt;
      for (const e of world.enemiesInRadius(q.pos, q.radius)) {
        if (!e.alive || e.heavy || !world.lineOfSight(q.pos, e.center)) continue;
        const dx = q.pos.x - e.pos.x;
        const dz = q.pos.z - e.pos.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.5) world.pushEnemy(e.id, { x: dx / d, y: 0, z: dz / d }, v.pull * Math.min(1, d / 2));
        world.staggerEnemy(e.id, 0.12);
      }
      if (q.acc >= v.tick - EPS) {
        q.acc -= v.tick;
        this.deps.cards.resolveArea?.('undertow_driver', q.shotId, q.pos, q.radius, v.tickDamage * (1 + this.deps.stats('undertow_driver').damageBonus), v.maxTargets, world);
      }
      if (q.left > EPS) continue;
      this.wells.splice(i, 1);
      this.collapse(q);
    }
  }

  private collapse(q: Well): void {
    const v = WEAPONS.undertow_driver.vortex!;
    const world = this.deps.world();
    const reach = q.radius * v.collapseFrac;
    this.deps.emit({ type: 'blast', weapon: 'undertow_driver', pos: { ...q.pos }, radius: reach });
    const caught = world
      .enemiesInRadius(q.pos, reach + 1.6)
      .filter((e) => e.alive && dist(q.pos, e.center) - (e.heavy ? 1.3 : 0.5) <= reach && world.lineOfSight(q.pos, e.center))
      .slice(0, v.maxTargets);
    if (caught.length === 0) return;
    const crush = this.traits().crush;
    const mul = 1 + (crush ? Math.min(crush.cap, crush.perBody * (caught.length - 1)) : 0);
    this.deps.cards.resolveTargets?.('undertow_driver', q.shotId, { ...q.pos }, caught.map((e) => ({ id: e.id, mul, dist: 0 })), world);
  }

  // -- flak culverin ---------------------------------------------------------------

  private flak(view: WeaponView): void {
    const w = 'flak_culverin';
    const f = WEAPONS[w].flak!;
    const aim = this.aimFrom(w, view, f.range);
    const start = aim.barrel ? { ...view.eye } : aim.muzzle;
    const dir = normalize(sub(aim.point, start));
    const shotId = this.spend(w);
    this.shells.push({ id: this.nextShellId++, shotId, pos: { ...start }, vel: { x: dir.x * f.speed, y: dir.y * f.speed, z: dir.z * f.speed }, travelled: 0, fuse: dist(start, aim.point) });
    this.deps.emit({ type: 'shot', shotId, weapon: w, origin: aim.muzzle, dir: aim.basis.forward, hits: [] });
  }

  private stepShells(dt: number): void {
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const s = this.shells[i]!;
      const at = this.flyShell(s, dt);
      if (!at) continue;
      this.shells.splice(i, 1);
      this.airburst(s.shotId, at, 1);
      const echo = this.traits().echo;
      if (echo) this.echoes.push({ shotId: s.shotId, pos: at, left: echo.delay });
    }
    for (let i = this.echoes.length - 1; i >= 0; i--) {
      const e = this.echoes[i]!;
      e.left -= dt;
      if (e.left > EPS) continue;
      this.echoes.splice(i, 1);
      this.airburst(e.shotId, e.pos, this.traits().echo?.gain ?? 0);
    }
  }

  /** Moves one shell; returns where it bursts, or null while it flies on. */
  private flyShell(s: Shell, dt: number): Vec3 | null {
    const f = WEAPONS.flak_culverin.flak!;
    const prox = f.proximity + (this.traits().net?.proximity ?? 0);
    const dir = normalize(s.vel);
    const len = Math.min(f.speed * dt, Math.max(0.01, s.fuse - s.travelled));
    const wall = this.deps.phys.raycast(s.pos, dir, len + 0.1);
    const reach = wall ? Math.min(len, wall.dist) : len;
    const from = s.pos;
    const along = (t: number): Vec3 => ({ x: from.x + dir.x * t, y: from.y + dir.y * t, z: from.z + dir.z * t });
    const world = this.deps.world();
    // The fuse arms a few metres out, then trips at the closest point to anything it passes.
    if (s.travelled + reach > 3) {
      let trip: number | null = null;
      for (const e of world.enemiesInRadius(along(reach / 2), prox + reach / 2 + 0.5)) {
        if (!e.alive) continue;
        const t = clamp((e.center.x - from.x) * dir.x + (e.center.y - from.y) * dir.y + (e.center.z - from.z) * dir.z, 0, reach);
        // Still closing: wait for the next step.
        if (t >= reach - 1e-6 && s.travelled + reach < s.fuse && !wall) continue;
        if (dist(along(t), e.center) <= prox && (trip === null || t < trip)) trip = t;
      }
      if (trip !== null) return along(trip);
    }
    if (wall && wall.dist <= len + 0.1) return { x: wall.point.x + wall.normal.x * 0.2, y: wall.point.y + wall.normal.y * 0.2, z: wall.point.z + wall.normal.z * 0.2 };
    s.pos = along(len);
    s.travelled += len;
    return s.travelled >= s.fuse - 1e-6 ? { ...s.pos } : null;
  }

  private airburst(shotId: number, center: Vec3, gain: number): void {
    const f = WEAPONS.flak_culverin.flak!;
    const world = this.deps.world();
    const radius = f.radius + (this.traits().net?.radius ?? 0);
    this.deps.emit({ type: 'blast', weapon: 'flak_culverin', pos: { ...center }, radius });
    const picks: DirectTarget[] = [];
    for (const e of world.enemiesInRadius(center, radius + 1.6)) {
      if (!e.alive) continue;
      const d = Math.max(0, dist(center, e.center) - (e.heavy ? 1.3 : 0.5));
      if (d > radius || !world.lineOfSight(center, e.center)) continue;
      picks.push({ id: e.id, dist: d, mul: gain * (1 + (f.edgeMul - 1) * (d / radius)) * (e.kind === 'drone' ? f.airMul : 1) });
    }
    picks.sort((a, b) => a.dist - b.dist || a.id - b.id);
    this.deps.cards.resolveTargets?.('flak_culverin', shotId, center, picks.slice(0, f.maxTargets), world);
  }

  private fire(w: WeaponId, view: WeaponView, charge?: number): void {
    const def = WEAPONS[w];
    const s = this.st[w];
    const stats = this.deps.stats(w);
    // Cadence with carry-over so the long-run rate equals 1/fireInterval at 60 Hz.
    s.nextFire = Math.max(s.nextFire, this.time - 1 / 60) + stats.fireInterval;
    if (w === 'service_emitter') this.charge = Math.max(0, this.charge - 1);
    else if (!def.heat) s.mag -= 1;

    const shape = { ...this.deps.cards.shotShape(w) };
    let damageMul: number | undefined;
    if (def.charge && charge !== undefined) {
      shape.pierce += Math.floor(def.charge.maxPierce * charge + EPS);
      damageMul = def.charge.minDamageMul + (1 - def.charge.minDamageMul) * charge;
    }
    if (def.heat) {
      const hot = this.traits().hot;
      if (hot && this.heat >= hot.threshold) damageMul = 1 + hot.bonus;
      this.addHeat();
    }
    const shotId = ++this.shotCounter;
    const yaw = view.yaw + this.recoilYaw;
    const pitch = clamp(view.pitch + this.recoilPitch, -1.55, 1.55);
    const basis = basisOf(yaw, pitch);
    const eye = view.eye;
    const muzzle = cameraToWorld(eye, basis, MUZZLE_OFFSET[w]);
    const maxRange = stats.rangeMax;

    // Muzzle reconciliation (1): the barrel itself is tucked into geometry.
    const toMuzzle = sub(muzzle, eye);
    const muzzleLen = Math.hypot(toMuzzle.x, toMuzzle.y, toMuzzle.z);
    const muzzleDir = normalize(toMuzzle);
    const barrel = this.deps.phys.raycast(eye, muzzleDir, muzzleLen);

    const spreadHalf = (Math.max(0, shape.spreadDeg) * Math.PI) / 360;
    const tanHalf = Math.tan(spreadHalf);
    const pellets: PelletTrace[] = [];
    const rng = this.deps.rng;
    for (let i = 0; i < shape.pellets; i++) {
      let dir = basis.forward;
      if (def.heat) {
        // A fixed horizontal fan: a sweep, not a scatter.
        const a = shape.pellets > 1 ? ((i / (shape.pellets - 1)) * 2 - 1) * ((def.heat.fanDeg * Math.PI) / 180) : 0;
        dir = basisOf(yaw + a, pitch).forward;
      } else if (tanHalf > 0) {
        const r = tanHalf * Math.sqrt(rng.next());
        const a = rng.next() * Math.PI * 2;
        dir = normalize({
          x: basis.forward.x + basis.right.x * r * Math.cos(a) + basis.up.x * r * Math.sin(a),
          y: basis.forward.y + basis.right.y * r * Math.cos(a) + basis.up.y * r * Math.sin(a),
          z: basis.forward.z + basis.right.z * r * Math.cos(a) + basis.up.z * r * Math.sin(a),
        });
      }
      if (barrel) {
        pellets.push({
          dir,
          enemyHits: [],
          worldHit: { dist: barrel.dist, point: barrel.point, normal: barrel.normal },
        });
        continue;
      }
      let wh = this.deps.phys.raycast(eye, dir, maxRange);
      let worldHit: PelletTrace['worldHit'] = wh ? { dist: wh.dist, point: wh.point, normal: wh.normal } : null;
      // Muzzle reconciliation (2): the tracer from the muzzle must reach the aim point.
      const end = worldHit ? worldHit.point : { x: eye.x + dir.x * maxRange, y: eye.y + dir.y * maxRange, z: eye.z + dir.z * maxRange };
      const m2e = sub(end, muzzle);
      const l = Math.hypot(m2e.x, m2e.y, m2e.z);
      if (l > 0.1) {
        const blocked = this.deps.phys.raycast(muzzle, { x: m2e.x / l, y: m2e.y / l, z: m2e.z / l }, l - 0.04);
        if (blocked) {
          wh = blocked;
          worldHit = { dist: dist(eye, blocked.point), point: blocked.point, normal: blocked.normal };
        }
      }
      const reach = worldHit ? worldHit.dist : maxRange;
      const maxHits = def.charge ? Math.max(0, shape.pierce) + 1 : Math.min(MAX_ENEMY_HITS, Math.max(0, shape.pierce) + 1);
      const enemyHits = this.deps.enemies.raycast(eye, dir, reach, maxHits).filter((h) => h.dist <= reach + 1e-6).slice(0, maxHits);
      pellets.push({ dir, enemyHits, worldHit });
    }

    const trace: ShotTrace = { shotId, weaponId: w, origin: { ...eye }, muzzle, pellets, slug: shape.slug, time: view.time, damageMul, charge, pierce: def.charge ? shape.pierce : undefined };

    // Recoil before resolving so cards that emit events see consistent state.
    const rc = def.recoil;
    this.recoilPitch += (rc.pitch * Math.PI) / 180;
    this.recoilYaw += ((rng.next() * 2 - 1) * rc.yawJitter * Math.PI) / 180;
    this.kick = 1;
    this.sinceShot = 0;

    const outcome = this.deps.cards.resolveShot(trace, this.deps.world()) as { tracerEnds: Vec3[]; kills?: number };
    const recapture = def.charge && (charge ?? 0) >= 1 - EPS && outcome.kills ? this.traits().recapture : null;
    if (recapture) {
      s.nextFire = this.time + stats.fireInterval * recapture.recoveryMul;
      this.refundReserve(w as MainWeaponId, recapture.refund);
    }

    let hits = outcome.tracerEnds;
    if (!hits || hits.length === 0) hits = pellets.map((p) => endOf(eye, p, maxRange));
    this.deps.emit({ type: 'shot', shotId, weapon: w, origin: muzzle, dir: basis.forward, hits: hits.map((h) => ({ ...h })), slug: shape.slug || undefined });

    let impacts = 0;
    for (const p of def.heat ? [pellets[pellets.length >> 1]!] : pellets) {
      if (!p.worldHit || p.enemyHits.length > Math.max(0, shape.pierce)) continue;
      if (impacts++ >= 12) break;
      this.deps.emit({ type: 'impact', weapon: w, point: p.worldHit.point, normal: p.worldHit.normal, surface: 'world' });
    }
  }
}

function endOf(eye: Vec3, p: PelletTrace, maxRange: number): Vec3 {
  if (p.worldHit && p.enemyHits.length === 0) return p.worldHit.point;
  const last = p.enemyHits[p.enemyHits.length - 1];
  if (last) return last.point;
  return add(eye, { x: p.dir.x * maxRange, y: p.dir.y * maxRange, z: p.dir.z * maxRange });
}
