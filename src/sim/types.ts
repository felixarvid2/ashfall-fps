/**
 * Shared simulation contracts for ASHFALL: SLAGWIRE.
 *
 * Everything under src/sim, src/content and src/core is plain TypeScript with
 * no Three.js scene objects and no DOM access. Render, audio and UI read the
 * simulation through `RunSnapshot`-style state and the `GameEvent` queue.
 *
 * World units are meters, +Y is up. Yaw 0 looks down -Z (Three.js default),
 * positive yaw turns left (counter-clockwise seen from above).
 */

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export const SIM_HZ = 60;
export const SIM_DT = 1 / SIM_HZ;

// ---------------------------------------------------------------------------
// Weapons
// ---------------------------------------------------------------------------

export type MainWeaponId =
  | 'coil_carbine'
  | 'arc_scattergun'
  | 'rivet_lance'
  | 'induction_array'
  | 'furnace_lobber'
  | 'lumen_splicer'
  | 'shear_caster'
  | 'tow_harpoon'
  | 'undertow_driver'
  | 'flak_culverin';
export type WeaponId = MainWeaponId | 'service_emitter';
export type AmmoType =
  | 'coil_cells'
  | 'arc_charges'
  | 'lance_rivets'
  | 'array_cells'
  | 'heat_canisters'
  | 'lumen_charge'
  | 'saw_discs'
  | 'gaff_bolts'
  | 'well_cores'
  | 'flak_shells';

/** 'charge' = hold/release line shot, 'stream' = heat-limited pulses, 'lob' = fused canisters, 'tether' = chaining links, 'disc' = ricocheting saw blades, 'harpoon' = winch that drags or anchors, 'vortex' = a charge that opens a pulling well, 'flak' = airbursting shells. */
export type FireModel = 'hitscan' | 'pellets' | 'charge' | 'stream' | 'lob' | 'tether' | 'disc' | 'harpoon' | 'vortex' | 'flak';

export interface ChargeDef {
  /** Seconds of holding fire for a full charge. */
  time: number;
  /** A release before this is a cancel. */
  minTime: number;
  /** Damage multiplier of a release at zero charge (1 at full). */
  minDamageMul: number;
  /** Extra enemies passed through at full charge. */
  maxPierce: number;
}

export interface HeatDef {
  perPulse: number;
  coolPerSec: number;
  coolDelay: number;
  /** After overheating the weapon unlocks once heat drops to this. */
  unlockAt: number;
  lockCoolPerSec: number;
  ventTime: number;
  ventCooldown: number;
  ventMinHeat: number;
  pulsesPerCell: number;
  /** Half width of the pulse fan in degrees. */
  fanDeg: number;
}

export interface LobDef {
  speed: number;
  gravity: number;
  /** Launch pitch added to the aim. */
  upDeg: number;
  /** Seconds from first contact to the blast. */
  fuse: number;
  /** Hard cap on airtime. */
  life: number;
  radius: number;
  /** Damage fraction at the rim. */
  edgeMul: number;
  maxTargets: number;
}

export interface TetherDef {
  range: number;
  /** Half angle of the cone the first link latches in. */
  acquireDeg: number;
  linkRange: number;
  /** Total linked targets, the first included. */
  links: number;
  /** Damage fraction of chained links. */
  chainMul: number;
  /** Charge (magazine) spent per tick with at least one link. */
  costPerTick: number;
  regenPerSec: number;
  regenDelay: number;
}

export interface DiscDef {
  speed: number;
  /** Seconds a blade stays in the air. */
  life: number;
  /** Ricochets (off surfaces or from body to body) before the blade is spent. */
  bounces: number;
  /** Damage multiplier applied per ricochet already made. */
  bounceMul: number;
  /** How far a blade will turn towards the next enemy after a hit. */
  seekRange: number;
}

export interface HarpoonDef {
  /** Impulse (m/s) added every tick while reeling a light target towards the player. */
  pull: number;
  reelSeconds: number;
  /** Seconds a dragged light target is pinned. */
  pinSeconds: number;
  /** Damage multiplier on targets too heavy to move. */
  heavyMul: number;
  /** Light targets closer than this are pinned but not dragged. */
  minPullDist: number;
}

export interface VortexDef {
  speed: number;
  /** The charge opens here at the latest. */
  range: number;
  /** Reach of the pull and of the tick damage. */
  radius: number;
  /** How long the well holds before it collapses. */
  seconds: number;
  /** Impulse (m/s) towards the centre added every tick to light enemies. */
  pull: number;
  tick: number;
  tickDamage: number;
  /** Collapse reach as a fraction of `radius`; the collapse deals the weapon's shot damage. */
  collapseFrac: number;
  maxTargets: number;
}

export interface FlakDef {
  speed: number;
  /** A shell that meets nothing bursts at the aim point, never further than this. */
  range: number;
  /** A shell passing this close to an enemy bursts. */
  proximity: number;
  radius: number;
  /** Damage fraction at the rim. */
  edgeMul: number;
  /** Damage multiplier against fliers. */
  airMul: number;
  maxTargets: number;
}

export interface RecoilDef {
  /** Camera kick per shot, degrees. */
  pitch: number;
  yawJitter: number;
  /** Seconds to recover 1/e of the kick. */
  recover: number;
  /** Viewmodel kick back in meters. */
  kickBack: number;
}

export interface WeaponDef {
  id: WeaponId;
  name: string;
  slot: 'main' | 'backup';
  fireModel: FireModel;
  automatic: boolean;
  /** null for the rechargeable Service Emitter. */
  ammo: AmmoType | null;
  /** Damage of a complete trigger pull (all pellets summed for pellet weapons). */
  damage: number;
  pellets: number;
  /** Full cone angle in degrees. */
  spreadDeg: number;
  /** Damage is full up to this range... */
  rangeEffective: number;
  /** ...and falls linearly to `falloffMinMul` at this range; nothing beyond. */
  rangeMax: number;
  falloffMinMul: number;
  /** Seconds between trigger pulls at base fire rate. */
  fireInterval: number;
  capacity: number;
  reloadTime: number;
  reserveMax: number;
  startReserve: number;
  equipTime: number;
  charge?: ChargeDef;
  heat?: HeatDef;
  lob?: LobDef;
  tether?: TetherDef;
  disc?: DiscDef;
  harpoon?: HarpoonDef;
  vortex?: VortexDef;
  flak?: FlakDef;
  /** Base shot damage card procs scale from, for weapons whose single pulse is tiny (default: `damage`). */
  procDamage?: number;
  /** Emitter only: charge regen per second and capacity. */
  rechargePerSec?: number;
  recoil: RecoilDef;
  /** Card/mod sockets (informational; cards are global in the first slice). */
  sockets: number;
  audio: { fire: string; reload: string; empty: string; impact: string; equip: string };
  fx: { tracerColor: number; flashColor: number; tracerWidth: number; tracerLife: number };
}

/** Derived per-weapon stats after cards. Produced by the card engine. */
export interface WeaponStats {
  id: WeaponId;
  damage: number;
  /** Additive damage bonus already folded into `damage`; kept for previews. */
  damageBonus: number;
  pellets: number;
  spreadDeg: number;
  fireInterval: number;
  reloadTime: number;
  capacity: number;
  rangeEffective: number;
  rangeMax: number;
  falloffMinMul: number;
  /** Mass Driver style pierce count (0 = stops at first enemy). */
  pierce: number;
  pierceDamageMul: number;
  /** false when surrendered by a pact. */
  active: boolean;
  /** Charge weapons: seconds to full charge. */
  chargeTime?: number;
  /** Heat weapons: seconds a vent takes. */
  ventTime?: number;
  /** Tether weapons: charge regained per second from reserve. */
  regenPerSec?: number;
}

export interface PlayerStats {
  maxHealth: number;
  dashCooldown: number;
  pickupAmmoMul: number;
  moveSpeed: number;
}

// ---------------------------------------------------------------------------
// Cards
// ---------------------------------------------------------------------------

export type Rarity = 'common' | 'uncommon' | 'rare' | 'legendary';
export type CardScope =
  | 'both_mains'
  | 'ammo'
  | 'player'
  | 'pact'
  | 'coil_pact'
  | 'arc_pact'
  | 'lance_pact'
  | 'array_pact'
  | 'lobber_pact'
  | 'splicer_pact'
  | 'caster_pact'
  | 'harpoon_pact'
  | 'undertow_pact'
  | 'flak_pact';

export type StatKey =
  | 'damageBonus' // additive, +0.10 per rank
  | 'reloadSpeed' // additive, reload = base / (1 + sum), floored
  | 'capacityBonus' // additive, capacity = ceil(base * (1 + sum))
  | 'fireRate' // additive, interval = base / (1 + sum), floored
  | 'pickupAmmo' // additive multiplier on ammo pickups
  | 'maxHealth' // flat
  | 'dashCooldown' // additive reduction, cooldown = base * (1 - sum), floored
  | 'pellets' // flat
  | 'spread' // additive multiplier on spread
  | 'pierce'; // flat

export interface StatModifier {
  stat: StatKey;
  /** Per rank. */
  value: number;
  /** Which weapons the modifier applies to; omitted for player/global stats. */
  weapons?: MainWeaponId[];
}

export type TriggerKind =
  | 'chargeback' // direct kill refunds ammo
  | 'ion_primer' // direct hits apply Ionized
  | 'breaker_fuse' // direct kill on pre-Ionized target bursts
  | 'cascade_bus' // every Nth coil shot arcs
  | 'rupture_relay' // cascade arc chains to a third target if first recipient Ionized
  | 'ground_loop' // moving coil kill moves reserve to magazine
  | 'repulsion_chamber' // arc pellets push light enemies
  | 'cold_chamber' // first pull after reload fires a piercing slug
  | 'backwash' // a shot that damages >= N enemies emits stagger cone
  | 'mass_driver' // pierce damage multiplier marker
  | 'on_pick' // one-shot effect applied when picked (e.g. heal)
  | 'pact' // weapon pact commitment marker
  | 'line_breaker' // lance: each pierced enemy raises damage on the next
  | 'recoil_recapture' // lance: full-charge kill shortens recovery, refunds a rivet
  | 'white_hot' // array: bonus damage above a heat threshold
  | 'purge_coil' // array: venting releases a blast
  | 'tar_jacket' // lobber: canisters stick to enemies
  | 'afterburn' // lobber: blasts leave burning pools
  | 'branching_graft' // splicer: more links
  | 'siphon_graft' // splicer: kills restore charge
  | 'flywheel' // caster: more ricochets
  | 'honed_rim' // caster: ricochets gain damage instead of losing it
  | 'barbed_line' // harpoon: hooked targets bleed
  | 'wrecking_tow' // harpoon: the drag flattens neighbours
  | 'deep_well' // vortex: wider, longer wells
  | 'crush_depth' // vortex: the collapse grows with the bodies caught
  | 'proximity_net' // flak: wider fuse and burst
  | 'aftershock'; // flak: every burst repeats

export interface TriggeredEffect {
  kind: TriggerKind;
  /** Free-form numeric parameters read by both preview text and runtime. */
  params: Record<string, number>;
}

export interface CardDef {
  id: string;
  name: string;
  rarity: Rarity;
  scope: CardScope;
  maxRank: number;
  /** Card ids that must be owned (rank >= 1). */
  requires: string[];
  /** Weapon whose pact must be active for the card to be eligible. */
  requiresPact?: MainWeaponId;
  /** Pact cards: the weapon pledged. */
  pactWeapon?: MainWeaponId;
  modifiers: StatModifier[];
  effects: TriggeredEffect[];
  /** Short rules text with {param} placeholders filled from the first effect / modifiers. */
  text: string;
  drawback?: string;
  /** Grouping for the inspection panel. */
  group: 'damage' | 'handling' | 'ammo' | 'survival' | 'mobility' | 'proc' | 'pact';
  /** Weapon cards count toward the ~2/3 weapon-offer target. */
  affectsWeapons: boolean;
}

export type SupplyKind = 'supply_ammo' | 'supply_health' | 'supply_salvage';

export interface DraftOption {
  /** Card id, or a supply filler. */
  kind: 'card' | 'supply';
  id: string;
  /** Rank the player would reach (cards only). */
  nextRank?: number;
}

export interface DraftOffer {
  /** Monotonic id; a pick must quote the offer id it was made against. */
  offerId: number;
  rewardIndex: number;
  options: DraftOption[];
  rerollsLeft: number;
  rerollCost: number;
  skipSalvage: number;
}

// ---------------------------------------------------------------------------
// Combat
// ---------------------------------------------------------------------------

export type DamageOrigin =
  | 'direct' // weapon trigger pull (hitscan / pellet / slug)
  | 'emitter' // Service Emitter, counts as direct for its own shot but no card procs
  | 'cascade'
  | 'rupture'
  | 'burst'
  | 'backwash'
  | 'hazard'
  | 'enemy';

export interface DamageEvent {
  shotId: number;
  weaponId: WeaponId | null;
  attacker: 'player' | number;
  /** Enemy id, or -1 for the player. */
  target: number;
  amount: number;
  origin: DamageOrigin;
  killed: boolean;
  /** Was the target Ionized before this shot resolved? */
  wasIonized: boolean;
  point: Vec3;
}

export type EnemyKind =
  | 'walker' | 'hound' | 'drone' | 'loader' | 'bloater' | 'slagborn' | 'crawler'
  // Hydroponic Vaults natives and the new bosses (profiles in content/enemies.ts)
  | 'vine_stalker' | 'spore_carrier' | 'root_hound' | 'matriarch' | 'colossus'
  | 'warden' | 'sapper'
  // Slag Fields / Cinder Flats natives and mini-bosses
  | 'slag_brute' | 'ash_lancer' | 'crucible_sow' | 'ash_bombard'
  // Branch elites
  | 'slag_foreman' | 'ash_broodback' | 'graft_tender';

export type EnemyState =
  | 'spawning'
  | 'advance'
  | 'flank'
  | 'windup'
  | 'attack'
  | 'recover'
  | 'stagger'
  | 'dead';

// ---------------------------------------------------------------------------
// Events: the one-way channel from simulation to presentation.
// ---------------------------------------------------------------------------

export type GameEvent =
  | { type: 'shot'; shotId: number; weapon: WeaponId; origin: Vec3; dir: Vec3; hits: Vec3[]; slug?: boolean }
  | { type: 'impact'; weapon: WeaponId | null; point: Vec3; normal: Vec3; surface: 'world' | 'enemy' }
  | { type: 'dry_fire'; weapon: WeaponId }
  | { type: 'reload_start'; weapon: WeaponId; duration: number }
  | { type: 'reload_done'; weapon: WeaponId }
  | { type: 'reload_cancel'; weapon: WeaponId }
  | { type: 'charge_start'; weapon: WeaponId; duration: number }
  | { type: 'vent'; weapon: WeaponId; duration: number; heat: number }
  | { type: 'overheat'; weapon: WeaponId }
  | { type: 'blast'; weapon: WeaponId; pos: Vec3; radius: number }
  | { type: 'swap'; from: WeaponId; to: WeaponId; duration: number }
  | { type: 'enemy_hit'; id: number; kind: EnemyKind; amount: number; point: Vec3; origin: DamageOrigin; armorBreak?: boolean }
  | { type: 'enemy_die'; id: number; kind: EnemyKind; pos: Vec3; origin: DamageOrigin }
  | { type: 'enemy_spawn'; id: number; kind: EnemyKind; pos: Vec3 }
  | { type: 'enemy_tell'; id: number; kind: EnemyKind; attack: string; pos: Vec3; duration: number }
  | { type: 'enemy_attack'; id: number; kind: EnemyKind; attack: string; pos: Vec3 }
  | { type: 'arc'; from: Vec3; to: Vec3; origin: DamageOrigin }
  | { type: 'burst'; pos: Vec3; radius: number; origin: DamageOrigin }
  | { type: 'cone'; pos: Vec3; dir: Vec3; range: number }
  | { type: 'player_hurt'; amount: number; from: Vec3 | null }
  | { type: 'player_die' }
  | { type: 'player_jump' }
  | { type: 'player_land'; speed: number }
  | { type: 'player_step' }
  | { type: 'player_dash'; dir: Vec3 }
  | { type: 'pickup'; item: string; amount: number; pos: Vec3 }
  | { type: 'hazard_warn'; id: string; pos: Vec3; duration: number }
  | { type: 'hazard_active'; id: string; pos: Vec3; duration: number }
  | { type: 'wave_warn'; label: string; lane: string; pos: Vec3 }
  | { type: 'wave_start'; encounter: string; wave: number; total: number }
  | { type: 'encounter_clear'; encounter: string; salvage: number }
  | { type: 'objective'; text: string }
  | { type: 'subtitle'; speaker: string; text: string; duration: number }
  | { type: 'draft_open'; rewardIndex: number }
  | { type: 'card_picked'; id: string; rank: number }
  | { type: 'pact'; weapon: MainWeaponId }
  | { type: 'boss_phase'; phase: number }
  | { type: 'relay_progress'; value: number }
  | { type: 'run_end'; outcome: 'extracted' | 'dead' };

// ---------------------------------------------------------------------------
// Shot pipeline contracts (geometry from the weapon sim → damage in combat).
// ---------------------------------------------------------------------------

export interface RayEnemyHit {
  enemy: number;
  /** Distance from the shot origin (eye) along the ray. */
  dist: number;
  point: Vec3;
}

export interface PelletTrace {
  dir: Vec3;
  /** Every enemy the ray passes through before the world obstruction, sorted by distance (max 4). */
  enemyHits: RayEnemyHit[];
  /** First solid world obstruction (after muzzle reconciliation), or null if none within rangeMax. */
  worldHit: { dist: number; point: Vec3; normal: Vec3 } | null;
}

export interface ShotTrace {
  shotId: number;
  weaponId: WeaponId;
  /** Eye position the rays were cast from. */
  origin: Vec3;
  /** Viewmodel muzzle in world space (for tracers). */
  muzzle: Vec3;
  pellets: PelletTrace[];
  /** Cold Chamber slug shot. */
  slug: boolean;
  time: number;
  /** Multiplier on direct damage (lance charge, array heat). Default 1. */
  damageMul?: number;
  /** Lance charge 0..1. */
  charge?: number;
  /** Extra enemies this shot's rays may pass through, when the weapon (not the cards) decides. */
  pierce?: number;
}

/** A target picked by the weapon sim itself (blast, tether), resolved as direct damage. */
export interface DirectTarget {
  id: number;
  /** Fraction of the weapon's shot damage (falloff, chain). */
  mul: number;
  dist: number;
}

/** Weapon-specific pact upgrade mechanics, read by the weapon sim. */
export interface WeaponTraits {
  recapture: { recoveryMul: number; refund: number } | null;
  hot: { threshold: number; bonus: number } | null;
  stick: boolean;
  burn: { dps: number; radius: number; seconds: number; maxTargets: number; tick: number } | null;
  extraLinks: number;
  /** Charge restored per tether kill. */
  siphon: number;
  /** Saw discs: extra ricochets, and the per-ricochet multiplier that replaces the base one. */
  extraBounces: number;
  bounceMul: number | null;
  /** Harpoon pact upgrades. */
  bleed: { dps: number; seconds: number; tick: number } | null;
  wreck: { damage: number; radius: number; maxTargets: number; stagger: number } | null;
  /** Vortex pact upgrades. */
  deepWell: { seconds: number; radius: number } | null;
  crush: { perBody: number; cap: number } | null;
  /** Flak pact upgrades. */
  net: { radius: number; proximity: number } | null;
  echo: { delay: number; gain: number } | null;
}

/** What a trigger pull looks like after cards (asked right before tracing). */
export interface ShotShape {
  pellets: number;
  spreadDeg: number;
  slug: boolean;
  /** Extra enemies a ray may pass through (Mass Driver / slug). */
  pierce: number;
}

/** Read-only enemy facts the combat/card layer may query. */
export interface EnemyInfo {
  id: number;
  kind: EnemyKind;
  pos: Vec3;
  /** Center of mass used for arc endpoints and LOS checks. */
  center: Vec3;
  hp: number;
  maxHp: number;
  heavy: boolean;
  alive: boolean;
  ionizedUntil: number;
}

/**
 * The world as seen by the combat + card layer. Implemented by the run
 * (src/game) on top of the enemy manager and physics; faked in unit tests.
 */
export interface CombatWorld {
  /** Simulation time in seconds (frozen during drafts). */
  readonly time: number;
  getEnemy(id: number): EnemyInfo | undefined;
  /** Alive enemies whose center is within `radius`, sorted by (distance, id). */
  enemiesInRadius(center: Vec3, radius: number): EnemyInfo[];
  /** True when no static world geometry blocks the segment. */
  lineOfSight(a: Vec3, b: Vec3): boolean;
  /** Applies damage once; marks the enemy dead when hp <= 0. Returns the resulting event. */
  damageEnemy(
    id: number,
    amount: number,
    origin: DamageOrigin,
    shotId: number,
    weaponId: WeaponId | null,
    point: Vec3,
  ): DamageEvent | null;
  setIonized(id: number, until: number): void;
  /** Horizontal impulse in m/s; heavies may ignore it. */
  pushEnemy(id: number, dir: Vec3, strength: number): void;
  staggerEnemy(id: number, seconds: number): void;
  /** Adds ammo to the weapon's reserve (respecting reserveMax); returns amount actually added. */
  refundReserve(weapon: MainWeaponId, amount: number): number;
  /** Moves up to `amount` from reserve into free magazine space; returns amount moved. */
  transferReserveToMagazine(weapon: MainWeaponId, amount: number): number;
  playerIsMoving(): boolean;
  emit(ev: GameEvent): void;
}
