import type { EnemyKind } from '../sim/types';

/**
 * Enemy profiles. All tuning numbers live here (meters, seconds, m/s, hp).
 * `pos` of every enemy is its model base; drones hover with `hoverMin..hoverMax`
 * meters between the ground and their base.
 */

interface BaseProfile {
  kind: EnemyKind;
  name: string;
  hp: number;
  /** Footprint radius (steering + capsule ray radius). */
  radius: number;
  /** Capsule height (base to top). */
  height: number;
  heavy: boolean;
  /** Fraction of push impulse applied (0 = immune). */
  pushResist: number;
  /** Director budget cost. */
  cost: number;
  /** Salvage-style score weight (informational). */
  threat: number;
  /** Seconds the spawn-in state lasts. */
  spawnTime: number;
}

export interface WalkerProfile extends BaseProfile {
  kind: 'walker';
  walkSpeed: number;
  chargeSpeed: number;
  /** Starts a wind-up when within this distance of the player. */
  attackRange: number;
  windup: number;
  /** Duration of the swing itself. */
  swing: number;
  /** Damage reach measured at release (center to center). */
  reach: number;
  damage: number;
  recover: number;
}

export interface HoundProfile extends BaseProfile {
  kind: 'hound';
  runSpeed: number;
  /** Starts circling when closer than this. */
  flankRange: number;
  flankRadius: [number, number];
  flankTime: [number, number];
  /** Crouch before the lunge. */
  windup: number;
  lungeSpeed: number;
  lungeTime: number;
  lungeReach: number;
  damage: number;
  recover: number;
}

export interface DroneProfile extends BaseProfile {
  kind: 'drone';
  speed: number;
  hoverMin: number;
  hoverMax: number;
  keepMin: number;
  keepMax: number;
  /** Seconds between attacks (after the recovery gap). */
  cooldown: [number, number];
  fireball: { windup: number; speed: number; damage: number; radius: number; life: number; lead: number };
  flame: { windup: number; duration: number; range: number; arcDeg: number; hitHalfArcDeg: number; damage: number };
  /** Gap after an attack during which the drone only repositions. */
  recover: number;
}

export interface LoaderProfile extends BaseProfile {
  kind: 'loader';
  walkSpeed: number;
  /** Delay after a recovery before the next attack may start. */
  attackDelay: number;
  sweep: { range: number; windup: number; duration: number; arcDeg: number; hitHalfArcDeg: number; damage: number; recover: number };
  slam: { range: number; windup: number; duration: number; radius: number; damage: number; recover: number; leadDist: number };
  call: { windup: number; recover: number; thresholds: number[]; adds: number[] };
  /** Damage multiplier while the joint is exposed. */
  jointMul: number;
  /** Damage multiplier while the joint is covered. */
  shellMul?: number;
}

export const WALKER: WalkerProfile = {
  kind: 'walker',
  name: 'Scorched Walker',
  hp: 60,
  radius: 0.45,
  height: 1.8,
  heavy: false,
  pushResist: 1,
  cost: 1,
  threat: 1,
  spawnTime: 0.5,
  walkSpeed: 2.1,
  chargeSpeed: 4.4,
  attackRange: 2.0,
  windup: 0.6,
  swing: 0.15,
  reach: 2.5,
  damage: 12,
  recover: 0.9,
};

export const HOUND: HoundProfile = {
  kind: 'hound',
  name: 'Slag Hound',
  hp: 40,
  radius: 0.5,
  height: 1.0,
  heavy: false,
  pushResist: 0.7,
  cost: 2,
  threat: 2,
  spawnTime: 0.4,
  runSpeed: 7.5,
  flankRange: 20,
  flankRadius: [8, 12],
  flankTime: [1.0, 1.9],
  windup: 0.5,
  lungeSpeed: 16,
  lungeTime: 0.45,
  lungeReach: 1.7,
  damage: 14,
  recover: 0.9,
};

export const DRONE: DroneProfile = {
  kind: 'drone',
  name: 'Flame Drone',
  hp: 50,
  radius: 0.6,
  height: 1.0,
  heavy: false,
  pushResist: 0.4,
  cost: 3,
  threat: 3,
  spawnTime: 0.5,
  speed: 5.5,
  hoverMin: 3,
  hoverMax: 5,
  keepMin: 9,
  keepMax: 15,
  cooldown: [2.4, 4.2],
  fireball: { windup: 0.8, speed: 14, damage: 14, radius: 0.7, life: 4, lead: 1 },
  flame: { windup: 0.9, duration: 0.7, range: 12, arcDeg: 70, hitHalfArcDeg: 12, damage: 16 },
  recover: 1.5,
};

export const LOADER: LoaderProfile = {
  kind: 'loader',
  name: 'Cargo Loader',
  hp: 4600,
  radius: 1.5,
  height: 3.2,
  heavy: true,
  pushResist: 0,
  cost: 20,
  threat: 20,
  spawnTime: 1.2,
  walkSpeed: 2.3,
  attackDelay: 0.8,
  sweep: { range: 8, windup: 1.0, duration: 0.55, arcDeg: 110, hitHalfArcDeg: 16, damage: 22, recover: 2.4 },
  slam: { range: 12, windup: 1.3, duration: 0.3, radius: 5, damage: 28, recover: 2.8, leadDist: 4.5 },
  call: { windup: 1.4, recover: 1.6, thresholds: [0.66, 0.33], adds: [7, 8] },
  jointMul: 2,
  shellMul: 0.6,
};

export interface BloaterProfile extends BaseProfile {
  kind: 'bloater';
  speed: number;
  /** Starts the detonation tell inside this range of the player. */
  triggerRange: number;
  tell: number;
  /** Fuse after a kill before it still goes off. */
  deathFuse: number;
  blastRadius: number;
  /** Player damage at the center; falls off to `edgeMul` at the edge. */
  playerDamage: number;
  /** Damage to other enemies at the center (hazard origin, same falloff). */
  enemyDamage: number;
  /** Heavies take this fraction of enemyDamage. */
  heavyMul: number;
  edgeMul: number;
}

export interface SlagbornProfile extends BaseProfile {
  kind: 'slagborn';
  speed: number;
  /** Stops and holds the lane inside this distance of the player. */
  holdRange: number;
  holdTime: [number, number];
  /** Advance burst length after a hold. */
  burstTime: [number, number];
  slamRange: number;
  slam: { windup: number; duration: number; radius: number; damage: number; recover: number; reach: number };
  /** Raw damage absorbed (at armorMul) before the armor breaks. */
  armorHp: number;
  armorMul: number;
}

export const BLOATER: BloaterProfile = {
  kind: 'bloater',
  name: 'Fire Bloater',
  hp: 120,
  radius: 0.7,
  height: 1.85,
  heavy: false,
  pushResist: 0.8,
  cost: 4,
  threat: 4,
  spawnTime: 0.5,
  speed: 1.6,
  triggerRange: 6,
  tell: 1.4,
  deathFuse: 0.5,
  blastRadius: 5,
  playerDamage: 45,
  enemyDamage: 120,
  heavyMul: 0.35,
  edgeMul: 0.5,
};

export const SLAGBORN: SlagbornProfile = {
  kind: 'slagborn',
  name: 'Slagborn',
  hp: 600,
  radius: 0.9,
  height: 2.4,
  heavy: true,
  pushResist: 0,
  cost: 10,
  threat: 10,
  spawnTime: 0.8,
  speed: 1.7,
  holdRange: 14,
  holdTime: [2.0, 3.2],
  burstTime: [1.6, 2.4],
  slamRange: 4.2,
  slam: { windup: 1.8, duration: 0.3, radius: 3.5, damage: 34, recover: 1.6, reach: 2.2 },
  armorHp: 150,
  armorMul: 0.5,
};

/**
 * Lumen Crawler (Cinder Flats): a burrowing ambush pack. It spawns BURIED at an emerge point near the
 * player (`spawnTime` = the ash-plume tell, untargetable meanwhile), pops out, then scuttles straight at the
 * player on a weaving line (no circling like the hound) and bites fast and low. Fragile, packs of 5 to 8.
 */
export interface CrawlerProfile extends BaseProfile {
  kind: 'crawler';
  runSpeed: number;
  /** Heading wobble while closing in: radians amplitude and Hz. */
  weaveAmp: number;
  weaveHz: number;
  /** The weave fades out inside this distance so the bite lands. */
  weaveFade: number;
  /** Starts a bite when closer than this. */
  biteRange: number;
  windup: number;
  swing: number;
  /** Damage reach measured at release (centre to centre). */
  reach: number;
  damage: number;
  recover: number;
  /** Emerge-point ring around the player (m). */
  emergeRing: [number, number];
}

export const CRAWLER: CrawlerProfile = {
  kind: 'crawler',
  name: 'Lumen Crawler',
  hp: 30,
  // Capsule sized for the Meshy rig scaled to ~0.8 m tall / 1.5 m long (the rig itself is 1.0 x 1.86 m, head toward +Z).
  radius: 0.45,
  height: 0.8,
  heavy: false,
  pushResist: 0.9,
  cost: 1,
  threat: 1,
  /** Buried for this long (the visible ash-plume tell) before it surfaces. */
  spawnTime: 1.0,
  runSpeed: 6.6,
  weaveAmp: 0.5,
  weaveHz: 1.3,
  weaveFade: 4,
  biteRange: 1.5,
  windup: 0.2,
  swing: 0.1,
  reach: 1.9,
  damage: 5,
  recover: 0.55,
  emergeRing: [7, 15],
};

/**
 * Vine Stalker (Hydroponic Vaults): an ambusher. After spawning it lies DORMANT in the overgrowth (sim state
 * 'flank') until the player comes within `wakeRange`, it is hit, or `dormant` runs out; then it sprints in,
 * rears back (the tell), lunges, and breaks away before trying again.
 */
export interface StalkerProfile extends BaseProfile {
  kind: 'vine_stalker';
  runSpeed: number;
  wakeRange: number;
  dormant: [number, number];
  lungeRange: number;
  windup: number;
  lungeSpeed: number;
  lungeTime: number;
  lungeReach: number;
  damage: number;
  recover: number;
  retreatTime: number;
}

/** A lingering damage volume left on the ground (spore cloud, burning slag). */
export interface ZoneDef {
  radius: number;
  duration: number;
  /** Seconds before it starts to hurt (it is visibly forming). */
  arm: number;
  dps: number;
}

export interface CarrierProfile extends BaseProfile {
  kind: 'spore_carrier';
  speed: number;
  /** Seconds between spore vents (only while the player is within `ventRange`). */
  ventEvery: number;
  ventRange: number;
  /** Swell tell before a vent. */
  windup: number;
  cloud: ZoneDef;
}

export interface RootHoundProfile extends BaseProfile {
  kind: 'root_hound';
  runSpeed: number;
  biteRange: number;
  windup: number;
  lungeSpeed: number;
  lungeTime: number;
  lungeReach: number;
  damage: number;
  recover: number;
  /** A landed bite slows the player to `rootMul` of move speed for `rootTime` seconds... */
  rootTime: number;
  rootMul: number;
  /** ...and cannot root again (any hound) for this long afterwards. */
  rootGuard: number;
}

interface BossProfileBase extends BaseProfile {
  walkSpeed: number;
  attackDelay: number;
  /** Damage multiplier while the core is exposed (recovery after an attack). */
  coreMul: number;
  /** Damage multiplier the rest of the time: the plating of the sector mini-bosses (1 when absent). */
  shellMul?: number;
  call: { windup: number; recover: number; thresholds: number[]; adds: number[] };
}

export interface MatriarchProfile extends BossProfileBase {
  kind: 'matriarch';
  /** Vine lane: a straight strip toward the player's locked position. */
  sweep: { range: number; halfWidth: number; windup: number; duration: number; damage: number; recover: number };
  /** Root eruption field: one circle on the player plus `count - 1` around them. */
  eruption: { range: number; windup: number; count: number; radius: number; spread: [number, number]; damage: number; recover: number; duration: number };
}

export interface ColossusProfile extends BossProfileBase {
  kind: 'colossus';
  /** Flame breath cone that leaves burning slag behind. */
  wave: { range: number; halfArcDeg: number; windup: number; duration: number; damage: number; recover: number; patches: number; patch: ZoneDef };
  /** Ground slam: a ring expands from the Colossus; jump over it or dash through it. */
  shock: { windup: number; duration: number; speed: number; maxRadius: number; damage: number; recover: number; impactRadius: number; clearHeight: number };
}

export const VINE_STALKER: StalkerProfile = {
  kind: 'vine_stalker',
  name: 'Vine Stalker',
  hp: 45,
  radius: 0.45,
  height: 1.95,
  heavy: false,
  pushResist: 0.9,
  cost: 2,
  threat: 2,
  spawnTime: 0.5,
  runSpeed: 6.4,
  wakeRange: 13,
  dormant: [2.5, 7],
  lungeRange: 6.5,
  windup: 0.65,
  lungeSpeed: 15,
  lungeTime: 0.42,
  lungeReach: 1.6,
  damage: 13,
  recover: 0.45,
  retreatTime: 1.3,
};

export const SPORE_CARRIER: CarrierProfile = {
  kind: 'spore_carrier',
  name: 'Spore Carrier',
  hp: 90,
  radius: 0.65,
  height: 1.9,
  heavy: false,
  pushResist: 0.6,
  cost: 4,
  threat: 4,
  spawnTime: 0.6,
  speed: 1.5,
  ventEvery: 7,
  ventRange: 16,
  windup: 0.9,
  cloud: { radius: 3.2, duration: 6, arm: 0.7, dps: 9 },
};

export const ROOT_HOUND: RootHoundProfile = {
  kind: 'root_hound',
  name: 'Root Hound',
  hp: 50,
  radius: 0.5,
  height: 1.1,
  heavy: false,
  pushResist: 0.7,
  cost: 2,
  threat: 2,
  spawnTime: 0.4,
  runSpeed: 6.8,
  biteRange: 3.2,
  windup: 0.5,
  lungeSpeed: 11,
  lungeTime: 0.3,
  lungeReach: 1.5,
  damage: 8,
  recover: 0.8,
  rootTime: 0.8,
  rootMul: 0.35,
  rootGuard: 2.2,
};

export const MATRIARCH: MatriarchProfile = {
  kind: 'matriarch',
  name: 'Vault Matriarch',
  hp: 4200,
  radius: 1.5,
  height: 4.2,
  heavy: true,
  pushResist: 0,
  cost: 20,
  threat: 20,
  spawnTime: 1.6,
  walkSpeed: 1.5,
  attackDelay: 0.9,
  coreMul: 2,
  shellMul: 0.6,
  call: { windup: 1.4, recover: 1.6, thresholds: [0.66, 0.33], adds: [6, 6] },
  sweep: { range: 18, halfWidth: 1.7, windup: 1.3, duration: 0.45, damage: 22, recover: 2.6 },
  eruption: { range: 30, windup: 1.5, count: 7, radius: 2, spread: [2.8, 6.5], damage: 19, recover: 2.8, duration: 0.4 },
};

export const COLOSSUS: ColossusProfile = {
  kind: 'colossus',
  name: 'Pyre Colossus',
  hp: 4600,
  radius: 1.5,
  height: 4.2,
  heavy: true,
  pushResist: 0,
  cost: 20,
  threat: 20,
  spawnTime: 1.4,
  walkSpeed: 2.1,
  attackDelay: 0.9,
  coreMul: 2,
  shellMul: 0.6,
  call: { windup: 1.4, recover: 1.6, thresholds: [0.66, 0.33], adds: [7, 8] },
  wave: { range: 13, halfArcDeg: 30, windup: 1.2, duration: 0.6, damage: 18, recover: 2.4, patches: 3, patch: { radius: 1.9, duration: 4, arm: 0.5, dps: 12 } },
  shock: { windup: 1.35, duration: 0.3, speed: 11, maxRadius: 20, damage: 23, recover: 2.8, impactRadius: 4, clearHeight: 0.4 },
};

/** Signal Warden: a hovering relay construct. It never lunges; it draws lines on the deck and sweeps a beam. */
export interface WardenProfile extends BossProfileBase {
  kind: 'warden';
  /** A fan of `spokes` straight arc lanes, `spreadDeg` apart, the middle one on the player; then an echo half a lane over. */
  lattice: { range: number; spokes: number; spreadDeg: number; halfWidth: number; windup: number; duration: number; damage: number; recover: number };
  /** A shin-high beam sweeping `arcDeg` around the Warden: jump it, dash through it or stand behind cover. */
  scythe: { range: number; arcDeg: number; windup: number; duration: number; damage: number; recover: number; clearHeight: number };
  /** Point-blank answer: a ring like the other bosses'. */
  nova: { range: number; windup: number; duration: number; speed: number; maxRadius: number; damage: number; recover: number; impactRadius: number; clearHeight: number };
}

/**
 * Ash Sapper (relay approach): keeps its distance and seeds the ground with proximity mines. A mine arms,
 * trips when the player comes close and bursts after a short fuse. Killing the sapper defuses its mines.
 */
export interface SapperProfile extends BaseProfile {
  kind: 'sapper';
  speed: number;
  keepMin: number;
  keepMax: number;
  plantEvery: number;
  windup: number;
  recover: number;
  maxMines: number;
  mine: { arm: number; trigger: number; fuse: number; radius: number; damage: number; life: number };
}

/**
 * Slag Brute (Slag Fields): a shielded heavy. Direct fire from its front arc is mostly stopped by the door
 * slab; shots from behind (the glowing back vent) do extra damage. It turns slowly, and after a shield
 * charge it stands open. Card procs, hazards and blasts ignore the shield.
 */
export interface BruteProfile extends BaseProfile {
  kind: 'slag_brute';
  speed: number;
  /** Radians per second the body (and the shield) can turn. */
  turnRate: number;
  /** Half angle of the shielded front arc. */
  shieldArcDeg: number;
  frontMul: number;
  /** Hits from further than this off the facing direction reach the back vent. */
  ventArcDeg: number;
  ventMul: number;
  bashRange: number;
  windup: number;
  chargeSpeed: number;
  chargeTime: number;
  reach: number;
  damage: number;
  /** Open (shield down) after a charge. */
  recover: number;
}

/**
 * Ash Lancer (Cinder Flats): a long-range marksman for open ground. It keeps its distance, paints an aim line
 * that tracks the player and locks near the end of the windup, then fires along it. Sidestep the locked line,
 * break line of sight, or hit it hard enough to spoil the shot.
 */
export interface LancerProfile extends BaseProfile {
  kind: 'ash_lancer';
  speed: number;
  keepMin: number;
  keepMax: number;
  cooldown: [number, number];
  windup: number;
  /** Fraction of the windup after which the aim line stops tracking. */
  lockAt: number;
  range: number;
  /** Half width of the shot (player radius included). */
  halfWidth: number;
  damage: number;
  recover: number;
  /** Damage taken during one windup that spoils the shot. */
  flinchDamage: number;
  /** Height of the lance above its base. */
  muzzle: number;
}

export interface SowProfile extends BossProfileBase {
  kind: 'crucible_sow';
  /** Lobs slag onto marked circles; each leaves a burning pool. */
  pour: { range: number; windup: number; count: number; spread: [number, number]; damage: number; recover: number; duration: number; pool: ZoneDef };
  /** Ladle slam around her. */
  slam: { range: number; windup: number; duration: number; radius: number; damage: number; recover: number };
}

export interface BombardProfile extends BossProfileBase {
  kind: 'ash_bombard';
  /** Holds its ground inside this distance of the player. */
  holdRange: number;
  /** It only shells a player it can see within this distance; otherwise it walks closer. */
  fireRange: number;
  /** Walking barrage: `count` shells, one every `interval` seconds, each marked for `fall` seconds. */
  barrage: { windup: number; count: number; interval: number; fall: number; radius: number; damage: number; lead: number; jitter: number; recover: number };
  /** Breech vent: a ring that punishes hugging it; jump or dash through. */
  vent: { range: number; windup: number; duration: number; speed: number; maxRadius: number; damage: number; recover: number; impactRadius: number; clearHeight: number };
}

export const SLAG_BRUTE: BruteProfile = {
  kind: 'slag_brute',
  name: 'Slag Brute',
  hp: 210,
  radius: 0.85,
  height: 2.3,
  heavy: true,
  pushResist: 0,
  cost: 7,
  threat: 7,
  spawnTime: 0.7,
  speed: 2.1,
  turnRate: 1.6,
  shieldArcDeg: 65,
  frontMul: 0.4,
  ventArcDeg: 115,
  ventMul: 1.75,
  bashRange: 4.5,
  windup: 0.85,
  chargeSpeed: 11,
  chargeTime: 0.45,
  reach: 2.1,
  damage: 20,
  recover: 1.8,
};

export const ASH_LANCER: LancerProfile = {
  kind: 'ash_lancer',
  name: 'Ash Lancer',
  hp: 55,
  radius: 0.45,
  height: 2.4,
  heavy: false,
  pushResist: 0.8,
  cost: 4,
  threat: 4,
  spawnTime: 0.6,
  speed: 3.4,
  keepMin: 15,
  keepMax: 32,
  cooldown: [2.6, 4.2],
  windup: 1.5,
  lockAt: 0.7,
  range: 55,
  halfWidth: 0.75,
  damage: 20,
  recover: 1.1,
  flinchDamage: 28,
  muzzle: 1.6,
};

export const CRUCIBLE_SOW: SowProfile = {
  kind: 'crucible_sow',
  name: 'Crucible Sow',
  hp: 4500,
  radius: 1.5,
  height: 4.0,
  heavy: true,
  pushResist: 0,
  cost: 20,
  threat: 20,
  spawnTime: 1.6,
  walkSpeed: 1.6,
  attackDelay: 1.0,
  coreMul: 2,
  shellMul: 0.55,
  call: { windup: 1.4, recover: 1.6, thresholds: [0.66, 0.33], adds: [7, 1] },
  pour: { range: 34, windup: 1.4, count: 4, spread: [3.2, 6], damage: 18, recover: 2.6, duration: 0.45, pool: { radius: 2.4, duration: 6, arm: 0.5, dps: 9 } },
  slam: { range: 6, windup: 1.1, duration: 0.35, radius: 5.5, damage: 28, recover: 2.6 },
};

export const ASH_BOMBARD: BombardProfile = {
  kind: 'ash_bombard',
  name: 'Dune Bombard',
  hp: 3900,
  radius: 1.5,
  height: 4.2,
  heavy: true,
  pushResist: 0,
  cost: 20,
  threat: 20,
  spawnTime: 1.6,
  walkSpeed: 2.0,
  attackDelay: 1.0,
  coreMul: 2,
  shellMul: 0.55,
  call: { windup: 1.4, recover: 1.6, thresholds: [0.66, 0.33], adds: [10, 3] },
  holdRange: 20,
  fireRange: 42,
  barrage: { windup: 1.3, count: 7, interval: 0.36, fall: 1.25, radius: 2.4, damage: 15, lead: 0.55, jitter: 1.6, recover: 2.8 },
  vent: { range: 8, windup: 1.1, duration: 0.3, speed: 11, maxRadius: 14, damage: 24, recover: 2.4, impactRadius: 3.5, clearHeight: 0.4 },
};

/**
 * Branch elites: one per branch, a slow melee body with one rule that changes how its wave is fought.
 *  - Slag Foreman: everything near him (bosses aside) takes reduced damage; kill him first.
 *  - Ash Broodback: bursts into a clutch of crawlers when killed; do not finish it at your feet.
 *  - Graft Tender: regrows lost health once left alone; finish what you start.
 */
export interface EliteProfile extends BaseProfile {
  kind: 'slag_foreman' | 'ash_broodback' | 'graft_tender';
  speed: number;
  attackRange: number;
  windup: number;
  swing: number;
  reach: number;
  damage: number;
  recover: number;
  aura?: { radius: number; mul: number };
  split?: { count: number; spread: number };
  regen?: { delay: number; perSec: number };
}

const ELITE = { heavy: true, pushResist: 0, spawnTime: 0.8, attackRange: 2.4, swing: 0.2, reach: 2.8, recover: 1.3 } as const;

export const SLAG_FOREMAN: EliteProfile = {
  ...ELITE, kind: 'slag_foreman', name: 'Slag Foreman', hp: 280, radius: 0.7, height: 2.5, cost: 8, threat: 8,
  speed: 1.8, windup: 0.8, damage: 14, aura: { radius: 8, mul: 0.6 },
};

export const ASH_BROODBACK: EliteProfile = {
  ...ELITE, kind: 'ash_broodback', name: 'Ash Broodback', hp: 260, radius: 0.8, height: 2.3, cost: 8, threat: 8,
  speed: 1.9, windup: 0.75, damage: 16, split: { count: 5, spread: 1.4 },
};

export const GRAFT_TENDER: EliteProfile = {
  ...ELITE, kind: 'graft_tender', name: 'Graft Tender', hp: 280, radius: 0.7, height: 2.2, cost: 7, threat: 7,
  speed: 2.2, windup: 0.7, damage: 16, regen: { delay: 1.5, perSec: 45 },
};

export const WARDEN: WardenProfile = {
  kind: 'warden',
  name: 'Signal Warden',
  hp: 5600,
  radius: 1.6,
  height: 4.2,
  heavy: true,
  pushResist: 0,
  cost: 20,
  threat: 20,
  spawnTime: 1.6,
  walkSpeed: 2.3,
  attackDelay: 0.9,
  coreMul: 2,
  shellMul: 0.6,
  call: { windup: 1.4, recover: 1.6, thresholds: [0.66, 0.33], adds: [7, 4] },
  lattice: { range: 32, spokes: 5, spreadDeg: 24, halfWidth: 1.0, windup: 1.3, duration: 1.05, damage: 18, recover: 2.6 },
  scythe: { range: 24, arcDeg: 220, windup: 1.3, duration: 2.2, damage: 26, recover: 2.8, clearHeight: 0.4 },
  nova: { range: 7.5, windup: 1.1, duration: 0.3, speed: 11, maxRadius: 16, damage: 22, recover: 2.4, impactRadius: 5, clearHeight: 0.4 },
};

export const SAPPER: SapperProfile = {
  kind: 'sapper',
  name: 'Ash Sapper',
  hp: 65,
  radius: 0.55,
  height: 1.85,
  heavy: false,
  pushResist: 0.7,
  cost: 3,
  threat: 3,
  spawnTime: 0.6,
  speed: 3.6,
  keepMin: 8,
  keepMax: 17,
  plantEvery: 3.4,
  windup: 0.6,
  recover: 0.4,
  maxMines: 3,
  mine: { arm: 1.0, trigger: 2.3, fuse: 0.55, radius: 3.2, damage: 20, life: 22 },
};

export const BOSS_KINDS = ['warden', 'loader', 'matriarch', 'colossus', 'crucible_sow', 'ash_bombard'] as const;
export function isBoss(kind: EnemyKind): boolean {
  return (BOSS_KINDS as readonly EnemyKind[]).includes(kind);
}

export const ENEMIES = {
  walker: WALKER, hound: HOUND, drone: DRONE, loader: LOADER, bloater: BLOATER, slagborn: SLAGBORN, crawler: CRAWLER,
  vine_stalker: VINE_STALKER, spore_carrier: SPORE_CARRIER, root_hound: ROOT_HOUND, matriarch: MATRIARCH, colossus: COLOSSUS,
  slag_brute: SLAG_BRUTE, ash_lancer: ASH_LANCER, crucible_sow: CRUCIBLE_SOW, ash_bombard: ASH_BOMBARD,
  warden: WARDEN, sapper: SAPPER,
  slag_foreman: SLAG_FOREMAN, ash_broodback: ASH_BROODBACK, graft_tender: GRAFT_TENDER,
} as const;

export type AnyEnemyProfile = (typeof ENEMIES)[EnemyKind];

export function enemyCost(kind: EnemyKind): number {
  return ENEMIES[kind].cost;
}

/** Seconds a corpse stays before it is recycled. */
export const CORPSE_TIME = 2.5;
/** Corpse fade starts after this many seconds. */
export const CORPSE_FADE_START = 1.4;
/** Seconds outside the arena before an enemy is teleported back to a lane spawn. */
export const OUT_OF_BOUNDS_TIME = 6;
