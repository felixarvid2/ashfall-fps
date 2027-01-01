import type { EnemyKind } from '../sim/types';
import { ENEMIES } from './enemies';

/**
 * Seeded encounter templates. An encounter is a block of short waves. Each wave
 * has a finite budget (sum of enemy costs), a live cap, groups that are rolled
 * into bursts (count ranges, lane choice) using the director's RNG stream, and
 * rules for when the next wave starts.
 */

export interface SpawnGroup {
  kind: EnemyKind;
  /** Fixed count or inclusive range (rolled when the wave starts). */
  count: number | [number, number];
  /** Candidate lane ids; each burst takes one (see `pick`). */
  lanes: string[];
  /** Enemies per burst. */
  burst: number;
  /** Seconds between bursts of this group. */
  gap: number;
  /** Offset from wave start of the first burst. */
  delay?: number;
  /** 'random' (default) picks a lane per burst, 'cycle' rotates from a random start. */
  pick?: 'random' | 'cycle';
  /** Walkers only: chance that a spawned walker charges (runs) instead of walking. */
  charge?: number;
  /** HP multiplier for this group's enemies (swarm walkers keep the same look). */
  hpMul?: number;
  /** Probability the group is included at all (default 1). */
  chance?: number;
}

export interface WaveTemplate {
  label: string;
  groups: SpawnGroup[];
  /** Max enemies alive (whole arena) before queued spawns wait. */
  liveCap: number;
  /** Total cost of enemies this wave may spawn (rolled plans are truncated). */
  budget: number;
  /** Next wave starts when pending == 0 and live <= advanceAt ... */
  advanceAt: number;
  /** ...plus this cooldown in seconds. */
  cooldown: number;
  /** Forces the next wave after this many seconds (pressure timer). */
  maxTime: number;
  /** Seconds between wave_warn and contact. */
  warn: number;
  /** Supply crates dropped (visible, on lanes) when the wave starts. */
  resupply?: { kind: 'ammo_coil' | 'ammo_arc' | 'health'; pos: { x: number; y: number; z: number }; amount: number }[];  /** Cinder Flats: starts an ash-storm gust (full intensity held this many seconds) when the wave begins. */
  storm?: number;
}

export interface EncounterTemplate {
  arena: string;
  salvage: number;
  waves: WaveTemplate[];
  /** Boss add groups, keyed by call phase (0-based), used by the Cargo Loader. */
  calls?: SpawnGroup[];
}

const wave = (label: string, groups: SpawnGroup[], o: Partial<WaveTemplate> & { liveCap: number; budget: number }): WaveTemplate => ({
  label,
  groups,
  advanceAt: 0,
  cooldown: 6,
  maxTime: 70,
  warn: 2.5,
  ...o,
});

const YARD: EncounterTemplate = {
  arena: 'yard',
  salvage: 40,
  waves: [
    wave('SLOW PACK', [{ kind: 'walker', count: [6, 7], lanes: ['yard_main'], burst: 3, gap: 4.5 }], {
      liveCap: 8, budget: 9, advanceAt: 1, cooldown: 5, warn: 3,
    }),
    wave(
      'OUTER LANE',
      [
        { kind: 'walker', count: [7, 9], lanes: ['yard_outer'], burst: 4, gap: 3.5 },
        { kind: 'walker', count: [2, 3], lanes: ['yard_main'], burst: 3, gap: 3, delay: 3 },
      ],
      { liveCap: 12, budget: 14, advanceAt: 2, cooldown: 4 },
    ),
    wave(
      'HOUNDS',
      [
        { kind: 'hound', count: 3, lanes: ['yard_east', 'yard_outer'], burst: 1, gap: 2.5, pick: 'cycle' },
        { kind: 'walker', count: [4, 5], lanes: ['yard_main'], burst: 3, gap: 4, delay: 1 },
      ],
      { liveCap: 12, budget: 16, advanceAt: 1, cooldown: 4 },
    ),
    wave(
      'FLAME DRONES',
      [
        { kind: 'drone', count: 2, lanes: ['yard_air'], burst: 1, gap: 3, delay: 1 },
        { kind: 'hound', count: 2, lanes: ['yard_east'], burst: 1, gap: 4, delay: 2 },
        { kind: 'walker', count: [6, 8], lanes: ['yard_main', 'yard_outer'], burst: 4, gap: 4, pick: 'cycle', charge: 0.4 },
      ],
      { liveCap: 16, budget: 28, advanceAt: 2, cooldown: 5 },
    ),
    wave(
      'PINCER',
      [
        { kind: 'walker', count: [8, 10], lanes: ['yard_outer', 'yard_east'], burst: 4, gap: 4, pick: 'cycle', charge: 0.5 },
        { kind: 'hound', count: 2, lanes: ['yard_main'], burst: 1, gap: 4, delay: 4 },
        { kind: 'drone', count: 1, lanes: ['yard_air'], burst: 1, gap: 3, delay: 6 },
      ],
      { liveCap: 16, budget: 24, advanceAt: 0, cooldown: 3 },
    ),
  ],
};

/** Supply crates laid out around an arena point when a mini-boss arrives. */
const bossSupply = (x: number, z: number): NonNullable<WaveTemplate['resupply']> => [
  { kind: 'ammo_coil', pos: { x: x - 8, y: 0, z }, amount: 90 },
  { kind: 'ammo_coil', pos: { x: x + 8, y: 0, z }, amount: 90 },
  // The plated mini-bosses take a while: two more cells, and shells for the reinforcements.
  { kind: 'ammo_coil', pos: { x: x - 3, y: 0, z: z + 14 }, amount: 90 },
  { kind: 'ammo_coil', pos: { x: x + 3, y: 0, z: z - 12 }, amount: 90 },
  { kind: 'ammo_arc', pos: { x, y: 0, z: z + 8 }, amount: 14 },
  { kind: 'health', pos: { x: x - 6, y: 0, z: z + 10 }, amount: 50 },
  { kind: 'health', pos: { x: x + 6, y: 0, z: z - 8 }, amount: 50 },
];

/** Slag Fields finale: the Crucible Sow wades in, calling walkers, then a Slag Brute. */
export function sowBlock(lanes: { boss: string; adds: string[] }): { wave: WaveTemplate; calls: SpawnGroup[] } {
  const [first, second] = ENEMIES.crucible_sow.call.adds;
  return {
    wave: wave('CRUCIBLE SOW', [{ kind: 'crucible_sow', count: 1, lanes: [lanes.boss], burst: 1, gap: 1 }], {
      liveCap: 16, budget: ENEMIES.crucible_sow.cost, advanceAt: 0, cooldown: 4, warn: 3.5, maxTime: 9999, resupply: bossSupply(0, -44),
    }),
    calls: [
      { kind: 'walker', count: first!, lanes: lanes.adds, burst: 3, gap: 1.8, pick: 'cycle', charge: 0.4 },
      { kind: 'slag_brute', count: second!, lanes: lanes.adds, burst: 1, gap: 2, pick: 'cycle' },
    ],
  };
}

/** Cinder Flats finale: the Dune Bombard shells the open ash, calling walkers, then Ash Lancers. */
export function bombardBlock(lanes: { boss: string; adds: string[] }): { wave: WaveTemplate; calls: SpawnGroup[] } {
  const [first, second] = ENEMIES.ash_bombard.call.adds;
  return {
    wave: wave('DUNE BOMBARD', [{ kind: 'ash_bombard', count: 1, lanes: [lanes.boss], burst: 1, gap: 1 }], {
      liveCap: 16, budget: ENEMIES.ash_bombard.cost, advanceAt: 0, cooldown: 4, warn: 3.5, maxTime: 9999, resupply: bossSupply(-130, -40),
    }),
    calls: [
      { kind: 'walker', count: first!, lanes: lanes.adds, burst: 3, gap: 1.8, pick: 'cycle', charge: 0.6 },
      { kind: 'ash_lancer', count: second!, lanes: lanes.adds, burst: 1, gap: 2.5, pick: 'cycle' },
    ],
  };
}

const SLAG_GROUND = ['slag_nw', 'slag_ne', 'slag_west', 'slag_east', 'slag_rear_w', 'slag_rear_e'];

const SLAG_BOSS = sowBlock({ boss: 'slag_boss', adds: ['slag_nw', 'slag_ne', 'slag_west', 'slag_east'] });

const SLAG: EncounterTemplate = {
  arena: 'slag',
  salvage: 70,
  waves: [
    wave(
      'CHARGING PACKS',
      [{ kind: 'walker', count: [10, 12], lanes: ['slag_nw', 'slag_ne'], burst: 5, gap: 4, pick: 'cycle', charge: 1 }],
      { liveCap: 14, budget: 14, advanceAt: 3, cooldown: 6, warn: 3 },
    ),
    wave(
      'ROUTE BREAKERS',
      [
        { kind: 'hound', count: [5, 6], lanes: ['slag_west', 'slag_east'], burst: 2, gap: 3.5, pick: 'cycle' },
        { kind: 'walker', count: [6, 7], lanes: ['slag_nw', 'slag_ne', 'slag_rear_w', 'slag_rear_e'], burst: 4, gap: 4, delay: 2 },
        { kind: 'slag_brute', count: 1, lanes: ['slag_nw', 'slag_ne'], burst: 1, gap: 1, delay: 5 },
      ],
      { liveCap: 24, budget: 41, advanceAt: 5, cooldown: 3 },
    ),
    wave(
      'STRAIGHT LINES',
      [
        { kind: 'drone', count: [3, 4], lanes: ['slag_air'], burst: 2, gap: 6 },
        { kind: 'walker', count: [8, 9], lanes: ['slag_west', 'slag_east'], burst: 6, gap: 5, pick: 'cycle', charge: 0.5, delay: 1 },
        { kind: 'slag_brute', count: 1, lanes: ['slag_west', 'slag_east'], burst: 1, gap: 1, delay: 4 },
      ],
      { liveCap: 30, budget: 58, advanceAt: 12, cooldown: 1 },
    ),
    wave(
      'CRANE DROP',
      [
        { kind: 'drone', count: 3, lanes: ['slag_air'], burst: 1, gap: 5 },
        { kind: 'hound', count: 4, lanes: ['slag_nw', 'slag_ne', 'slag_rear_w', 'slag_rear_e'], burst: 2, gap: 5, delay: 2 },
        { kind: 'walker', count: [7, 8], lanes: SLAG_GROUND, burst: 5, gap: 4, delay: 1, charge: 0.4 },
        { kind: 'slag_brute', count: 1, lanes: ['slag_nw', 'slag_ne'], burst: 1, gap: 1, delay: 8 },
        { kind: 'slagborn', count: 1, lanes: ['slag_west', 'slag_east'], burst: 1, gap: 1, delay: 3 },
      ],
      { liveCap: 28, budget: 57, advanceAt: 4, cooldown: 6 },
    ),
    wave(
      'THE SWARM',
      [
        { kind: 'walker', count: [56, 60], lanes: SLAG_GROUND, burst: 18, gap: 2.4, charge: 0.35, hpMul: 0.6 },
        { kind: 'slag_brute', count: 2, lanes: ['slag_west', 'slag_east'], burst: 1, gap: 14, delay: 8, pick: 'cycle' },
        { kind: 'hound', count: 8, lanes: ['slag_west', 'slag_east', 'slag_rear_w', 'slag_rear_e'], burst: 2, gap: 5, delay: 3 },
        { kind: 'drone', count: 4, lanes: ['slag_air'], burst: 2, gap: 9, delay: 5 },
        { kind: 'bloater', count: 4, lanes: SLAG_GROUND, burst: 1, gap: 6, delay: 5 },
        { kind: 'slagborn', count: 1, lanes: ['slag_nw', 'slag_ne'], burst: 1, gap: 1, delay: 9 },
      ],
      {
        liveCap: 76, budget: 136, advanceAt: 10, cooldown: 2, maxTime: 90,
        resupply: [
          { kind: 'ammo_coil', pos: { x: -6, y: 0, z: -40 }, amount: 90 },
          { kind: 'ammo_coil', pos: { x: 6, y: 0, z: -48 }, amount: 90 },
          { kind: 'ammo_coil', pos: { x: 0, y: 0, z: -56 }, amount: 90 },
          { kind: 'ammo_arc', pos: { x: -4, y: 0, z: -44 }, amount: 12 },
          { kind: 'ammo_arc', pos: { x: 4, y: 0, z: -52 }, amount: 12 },
          { kind: 'health', pos: { x: 0, y: 0, z: -34 }, amount: 50 },
          { kind: 'health', pos: { x: -8, y: 0, z: -60 }, amount: 50 },
          { kind: 'health', pos: { x: 8, y: 0, z: -60 }, amount: 50 },
        ],
      },
    ),
    wave(
      'STRAGGLERS',
      [
        { kind: 'walker', count: 8, lanes: ['slag_nw', 'slag_ne'], burst: 4, gap: 3, pick: 'cycle', charge: 0.6 },
        { kind: 'hound', count: 3, lanes: ['slag_rear_w', 'slag_rear_e'], burst: 1, gap: 3, pick: 'cycle' },
        { kind: 'slag_foreman', count: 1, lanes: ['slag_nw', 'slag_ne'], burst: 1, gap: 1, delay: 3 },
      ],
      { liveCap: 16, budget: 28, advanceAt: 0, cooldown: 2 },
    ),
    SLAG_BOSS.wave,
  ],
  calls: SLAG_BOSS.calls,
};

const CINDER_GROUND = ['cinder_s', 'cinder_sw', 'cinder_w', 'cinder_nw', 'cinder_n'];
const CINDER_WEST = ['cinder_sw', 'cinder_w', 'cinder_nw'];
const ASH = ['cinder_emerge'];

/**
 * Cinder Flats: open ground, long sightlines. Walkers advance in plain view from the far edges, drones punish
 * the open ash, and the signature Lumen Crawlers burrow up around the player (ash-plume tell, then fast bites).
 * Peak live count ~50 (wave 6, THE ASH RISES): the branch's own climax instead of the Slag swarm.
 */
const CINDER_BOSS = bombardBlock({ boss: 'cinder_boss', adds: ['cinder_w', 'cinder_nw', 'cinder_n'] });

const CINDER: EncounterTemplate = {
  arena: 'cinder',
  salvage: 70,
  waves: [
    wave(
      'FIRST PLUMES',
      [
        { kind: 'walker', count: [6, 7], lanes: ['cinder_s'], burst: 3, gap: 5 },
        { kind: 'crawler', count: 5, lanes: ASH, burst: 5, gap: 1, delay: 4 },
      ],
      { liveCap: 14, budget: 14, advanceAt: 2, cooldown: 5, warn: 3 },
    ),
    wave(
      'OPEN GROUND',
      [
        { kind: 'walker', count: [10, 12], lanes: CINDER_WEST, burst: 4, gap: 5, pick: 'cycle', charge: 0.2 },
        { kind: 'drone', count: 2, lanes: ['cinder_air'], burst: 1, gap: 6, delay: 3 },
        { kind: 'ash_lancer', count: 1, lanes: CINDER_WEST, burst: 1, gap: 1, delay: 6 },
        { kind: 'crawler', count: 5, lanes: ASH, burst: 5, gap: 1, delay: 14 },
      ],
      { liveCap: 22, budget: 34, advanceAt: 3, cooldown: 4, maxTime: 50 },
    ),
    wave(
      'BURROW PACK',
      [
        { kind: 'crawler', count: [16, 18], lanes: ASH, burst: 6, gap: 6, delay: 1 },
        { kind: 'walker', count: [6, 8], lanes: ['cinder_n', 'cinder_nw'], burst: 4, gap: 5, delay: 2, pick: 'cycle' },
      ],
      { liveCap: 26, budget: 28, advanceAt: 3, cooldown: 3, maxTime: 50 },
    ),
    wave(
      'ASH FRONT',
      [
        { kind: 'crawler', count: [18, 20], lanes: ASH, burst: 6, gap: 5.5, delay: 3 },
        { kind: 'walker', count: [8, 9], lanes: CINDER_GROUND, burst: 5, gap: 5, pick: 'cycle', charge: 0.6, delay: 1 },
        { kind: 'ash_lancer', count: 2, lanes: ['cinder_w', 'cinder_n'], burst: 1, gap: 6, delay: 4, pick: 'cycle' },
        { kind: 'bloater', count: 1, lanes: ['cinder_n', 'cinder_w'], burst: 1, gap: 1, delay: 8 },
        { kind: 'ash_broodback', count: 1, lanes: ['cinder_w', 'cinder_n'], burst: 1, gap: 1, delay: 6 },
      ],
      { liveCap: 35, budget: 58, advanceAt: 4, cooldown: 3, storm: 14 },
    ),
    wave(
      'DUNE WALKER',
      [
        { kind: 'slagborn', count: 1, lanes: ['cinder_w', 'cinder_nw'], burst: 1, gap: 1 },
        { kind: 'walker', count: [6, 8], lanes: CINDER_GROUND, burst: 5, gap: 5, pick: 'cycle', delay: 2 },
        { kind: 'ash_lancer', count: 2, lanes: ['cinder_n', 'cinder_sw'], burst: 1, gap: 8, delay: 8, pick: 'cycle' },
        { kind: 'crawler', count: 12, lanes: ASH, burst: 6, gap: 9, delay: 7 },
        { kind: 'drone', count: 3, lanes: ['cinder_air'], burst: 1, gap: 6, delay: 5 },
        { kind: 'bloater', count: 1, lanes: ['cinder_s'], burst: 1, gap: 1, delay: 10 },
      ],
      { liveCap: 34, budget: 57, advanceAt: 5, cooldown: 3, maxTime: 50 },
    ),
    wave(
      'THE ASH RISES',
      [
        { kind: 'crawler', count: [30, 32], lanes: ASH, burst: 6, gap: 5.5, delay: 4 },
        { kind: 'walker', count: [26, 28], lanes: CINDER_GROUND, burst: 10, gap: 4, pick: 'cycle', charge: 0.35, hpMul: 0.8 },
        { kind: 'ash_lancer', count: 3, lanes: ['cinder_w', 'cinder_nw', 'cinder_n'], burst: 1, gap: 9, delay: 6, pick: 'cycle' },
        { kind: 'drone', count: 4, lanes: ['cinder_air'], burst: 2, gap: 8, delay: 6 },
        { kind: 'bloater', count: 2, lanes: ['cinder_w', 'cinder_n'], burst: 1, gap: 7, delay: 8, pick: 'cycle' },
        { kind: 'ash_broodback', count: 2, lanes: ['cinder_w', 'cinder_nw'], burst: 1, gap: 16, delay: 10, pick: 'cycle' },
      ],
      {
        liveCap: 54, budget: 134, advanceAt: 8, cooldown: 2, maxTime: 90, storm: 18,
        resupply: [
          { kind: 'ammo_coil', pos: { x: -118, y: 0, z: -44 }, amount: 90 },
          { kind: 'ammo_coil', pos: { x: -128, y: 0, z: -50 }, amount: 90 },
          { kind: 'ammo_coil', pos: { x: -120, y: 0, z: -58 }, amount: 90 },
          { kind: 'ammo_arc', pos: { x: -124, y: 0, z: -38 }, amount: 12 },
          { kind: 'ammo_arc', pos: { x: -114, y: 0, z: -52 }, amount: 12 },
          { kind: 'health', pos: { x: -122, y: 0, z: -30 }, amount: 50 },
          { kind: 'health', pos: { x: -112, y: 0, z: -40 }, amount: 50 },
          { kind: 'health', pos: { x: -126, y: 0, z: -64 }, amount: 50 },
        ],
      },
    ),
    wave(
      'LAST PLUMES',
      [
        { kind: 'crawler', count: 12, lanes: ASH, burst: 6, gap: 6 },
        { kind: 'walker', count: 6, lanes: ['cinder_s', 'cinder_n'], burst: 3, gap: 4, pick: 'cycle', charge: 0.5, delay: 2 },
      ],
      { liveCap: 18, budget: 18, advanceAt: 0, cooldown: 2 },
    ),
    CINDER_BOSS.wave,
  ],
  calls: CINDER_BOSS.calls,
};

const APPROACH: EncounterTemplate = {
  arena: 'approach',
  salvage: 45,
  waves: [
    wave(
      'RELAY GUARD',
      [
        { kind: 'walker', count: [8, 9], lanes: ['appr_west', 'appr_east'], burst: 4, gap: 4, pick: 'cycle', charge: 0.3 },
        { kind: 'hound', count: 2, lanes: ['appr_rear'], burst: 1, gap: 3, delay: 3 },
        { kind: 'sapper', count: 1, lanes: ['appr_west', 'appr_east'], burst: 1, gap: 1, delay: 2, pick: 'cycle' },
      ],
      { liveCap: 15, budget: 21, advanceAt: 2, cooldown: 3 },
    ),
    wave(
      'LAST PACK',
      [
        { kind: 'drone', count: 2, lanes: ['appr_air'], burst: 1, gap: 3 },
        { kind: 'walker', count: [6, 8], lanes: ['appr_rear', 'appr_west', 'appr_east'], burst: 4, gap: 3.5, pick: 'cycle', delay: 1 },
        { kind: 'hound', count: 2, lanes: ['appr_west', 'appr_east'], burst: 1, gap: 4, delay: 3, pick: 'cycle' },
        { kind: 'bloater', count: 2, lanes: ['appr_west', 'appr_east'], burst: 1, gap: 6, delay: 5, pick: 'cycle' },
        { kind: 'sapper', count: 2, lanes: ['appr_west', 'appr_east'], burst: 1, gap: 5, delay: 2, pick: 'cycle' },
      ],
      { liveCap: 18, budget: 40, advanceAt: 2, cooldown: 5 },
    ),
    wave(
      'SECOND SQUAD',
      [
        { kind: 'walker', count: [8, 10], lanes: ['appr_west', 'appr_east', 'appr_rear'], burst: 4, gap: 4, pick: 'cycle', charge: 0.4 },
        { kind: 'drone', count: 2, lanes: ['appr_air'], burst: 1, gap: 5, delay: 3 },
        { kind: 'slagborn', count: 1, lanes: ['appr_west', 'appr_east'], burst: 1, gap: 1, delay: 2, pick: 'cycle' },
        { kind: 'bloater', count: 1, lanes: ['appr_rear'], burst: 1, gap: 1, delay: 6 },
        { kind: 'sapper', count: 2, lanes: ['appr_west', 'appr_east'], burst: 1, gap: 8, delay: 4, pick: 'cycle' },
      ],
      { liveCap: 20, budget: 52, advanceAt: 0, cooldown: 3 },
    ),
  ],
};

/** The plated relay boss is a long fight on an open deck (y = 3): cells, shells and two med packs. */
const RELAY_SUPPLY: NonNullable<WaveTemplate['resupply']> = [
  { kind: 'ammo_coil', pos: { x: -12, y: 3, z: -188 }, amount: 90 },
  { kind: 'ammo_coil', pos: { x: 12, y: 3, z: -188 }, amount: 90 },
  { kind: 'ammo_coil', pos: { x: -12, y: 3, z: -216 }, amount: 90 },
  { kind: 'ammo_coil', pos: { x: 12, y: 3, z: -216 }, amount: 90 },
  { kind: 'ammo_arc', pos: { x: 0, y: 3, z: -190 }, amount: 14 },
  { kind: 'health', pos: { x: -11, y: 3, z: -182 }, amount: 50 },
  { kind: 'health', pos: { x: 11, y: 3, z: -182 }, amount: 50 },
  { kind: 'health', pos: { x: -14, y: 3, z: -214 }, amount: 50 },
  { kind: 'health', pos: { x: 14, y: 3, z: -214 }, amount: 50 },
];

const RELAY: EncounterTemplate = {
  arena: 'relay',
  salvage: 100,
  waves: [
    wave('CARGO LOADER', [{ kind: 'loader', count: 1, lanes: ['relay_loader'], burst: 1, gap: 1 }], {
      liveCap: 20, budget: ENEMIES.loader.cost, advanceAt: 0, cooldown: 0, warn: 3.5, maxTime: 9999, resupply: RELAY_SUPPLY,
    }),
  ],
  calls: [
    { kind: 'walker', count: ENEMIES.loader.call.adds[0]!, lanes: ['relay_west', 'relay_east', 'relay_north'], burst: 3, gap: 1.6, pick: 'cycle', charge: 0.3 },
    { kind: 'walker', count: ENEMIES.loader.call.adds[1]!, lanes: ['relay_west', 'relay_east', 'relay_north'], burst: 4, gap: 1.6, pick: 'cycle', charge: 0.5 },
  ],
};

export type RelayBoss = 'loader' | 'colossus' | 'warden';
export const RELAY_BOSSES: readonly RelayBoss[] = ['colossus', 'loader', 'warden'];

const RELAY_ADDS = ['relay_west', 'relay_east', 'relay_north'];

const RELAY_COLOSSUS: EncounterTemplate = {
  arena: 'relay',
  salvage: 100,
  waves: [
    wave('PYRE COLOSSUS', [{ kind: 'colossus', count: 1, lanes: ['relay_loader'], burst: 1, gap: 1 }], {
      liveCap: 20, budget: ENEMIES.colossus.cost, advanceAt: 0, cooldown: 0, warn: 3.5, maxTime: 9999, resupply: RELAY_SUPPLY,
    }),
  ],
  calls: [
    { kind: 'walker', count: ENEMIES.colossus.call.adds[0]!, lanes: RELAY_ADDS, burst: 3, gap: 1.6, pick: 'cycle', charge: 0.3 },
    { kind: 'walker', count: ENEMIES.colossus.call.adds[1]!, lanes: RELAY_ADDS, burst: 4, gap: 1.6, pick: 'cycle', charge: 0.5 },
  ],
};

const RELAY_WARDEN: EncounterTemplate = {
  arena: 'relay',
  salvage: 100,
  waves: [
    wave('SIGNAL WARDEN', [{ kind: 'warden', count: 1, lanes: ['relay_loader'], burst: 1, gap: 1 }], {
      liveCap: 20, budget: ENEMIES.warden.cost, advanceAt: 0, cooldown: 0, warn: 3.5, maxTime: 9999, resupply: RELAY_SUPPLY,
    }),
  ],
  calls: [
    { kind: 'walker', count: ENEMIES.warden.call.adds[0]!, lanes: RELAY_ADDS, burst: 3, gap: 1.6, pick: 'cycle', charge: 0.3 },
    // Second call: the uplink wakes its drones.
    { kind: 'drone', count: ENEMIES.warden.call.adds[1]!, lanes: ['relay_air'], burst: 1, gap: 2.2 },
  ],
};

/** The relay boss pool: the run picks one per seed. */
export function relayEncounter(boss: RelayBoss): EncounterTemplate {
  return boss === 'colossus' ? RELAY_COLOSSUS : boss === 'warden' ? RELAY_WARDEN : RELAY;
}

/**
 * The Vault Matriarch climax, ready to drop into the Vaults encounter: put `wave` last in `waves` and
 * assign `calls` to the encounter's `calls`. `boss` is the lane (with a roomy spawn) she enters from,
 * `adds` the ground lanes her reinforcements use.
 */
export function matriarchBlock(lanes: { boss: string; adds: string[] }): { wave: WaveTemplate; calls: SpawnGroup[] } {
  const [first, second] = ENEMIES.matriarch.call.adds;
  return {
    wave: wave('VAULT MATRIARCH', [{ kind: 'matriarch', count: 1, lanes: [lanes.boss], burst: 1, gap: 1 }], {
      liveCap: 16, budget: ENEMIES.matriarch.cost, advanceAt: 0, cooldown: 0, warn: 3.5, maxTime: 9999,
    }),
    calls: [
      { kind: 'vine_stalker', count: first!, lanes: lanes.adds, burst: 2, gap: 2, pick: 'cycle' },
      // Second call: carriers, to deny ground around the player.
      { kind: 'spore_carrier', count: Math.max(2, second! - 2), lanes: lanes.adds, burst: 1, gap: 2.5, pick: 'cycle' },
    ],
  };
}

const VAULT_DOORS = ['vault_w1', 'vault_w2', 'vault_e1', 'vault_e2'];
const VAULT_GROUND = [...VAULT_DOORS, 'vault_pumps', 'vault_nursery'];
const VAULT_BOSS = matriarchBlock({ boss: 'vault_pumps', adds: VAULT_DOORS });

/**
 * Hydroponic Vaults: an interior fight in the Great Farm. Pressure comes through the seed-lock bay doors from
 * several sides at once, Vine Stalkers ambush out of the overgrowth, Root Hounds pin the player in the rack
 * aisles, Spore Carriers deny ground, drones shoot from the gallery height. Climax: a full-room push, then the
 * Vault Matriarch. Peak live in autoplay: 43-56 (THE HARVEST).
 */
const VAULTS: EncounterTemplate = {
  arena: 'vaults',
  salvage: 70,
  waves: [
    wave(
      'SPROUTING',
      [
        { kind: 'walker', count: [6, 7], lanes: ['vault_w1', 'vault_e1'], burst: 3, gap: 4.5, pick: 'cycle' },
        { kind: 'vine_stalker', count: 3, lanes: ['vault_w2', 'vault_e2'], burst: 1, gap: 3, pick: 'cycle', delay: 6 },
      ],
      { liveCap: 12, budget: 13, advanceAt: 2, cooldown: 5, warn: 3 },
    ),
    wave(
      'ROOT RUNNERS',
      [
        { kind: 'root_hound', count: [5, 6], lanes: ['vault_e1', 'vault_e2'], burst: 2, gap: 4, pick: 'cycle' },
        { kind: 'walker', count: [8, 9], lanes: ['vault_w1', 'vault_w2', 'vault_pumps'], burst: 4, gap: 4, pick: 'cycle', delay: 2, charge: 0.3 },
      ],
      { liveCap: 18, budget: 22, advanceAt: 3, cooldown: 4, maxTime: 55 },
    ),
    wave(
      'GALLERY FIRE',
      [
        { kind: 'drone', count: 4, lanes: ['vault_air'], burst: 2, gap: 7 },
        { kind: 'walker', count: [10, 12], lanes: ['vault_pumps', 'vault_nursery'], burst: 5, gap: 5, pick: 'cycle', charge: 0.4, delay: 1 },
        { kind: 'spore_carrier', count: 2, lanes: ['vault_w1', 'vault_e1'], burst: 1, gap: 8, delay: 5, pick: 'cycle' },
      ],
      { liveCap: 22, budget: 34, advanceAt: 4, cooldown: 3 },
    ),
    wave(
      'EVERY DOOR',
      [
        { kind: 'walker', count: [20, 22], lanes: VAULT_GROUND, burst: 5, gap: 2.6, pick: 'cycle', charge: 0.5 },
        { kind: 'vine_stalker', count: 6, lanes: VAULT_DOORS, burst: 2, gap: 5, pick: 'cycle', delay: 4 },
        { kind: 'bloater', count: 2, lanes: ['vault_pumps', 'vault_nursery'], burst: 1, gap: 9, delay: 6, pick: 'cycle' },
        { kind: 'graft_tender', count: 1, lanes: ['vault_w1', 'vault_e1'], burst: 1, gap: 1, delay: 8 },
      ],
      { liveCap: 31, budget: 51, advanceAt: 5, cooldown: 3 },
    ),
    wave(
      'THE HARVEST',
      [
        { kind: 'walker', count: [44, 46], lanes: VAULT_GROUND, burst: 12, gap: 2.8, pick: 'cycle', charge: 0.35, hpMul: 0.65 },
        { kind: 'root_hound', count: 8, lanes: VAULT_DOORS, burst: 2, gap: 6, pick: 'cycle', delay: 3 },
        { kind: 'vine_stalker', count: 6, lanes: VAULT_DOORS, burst: 2, gap: 7, pick: 'cycle', delay: 8 },
        { kind: 'spore_carrier', count: 2, lanes: ['vault_pumps'], burst: 1, gap: 10, delay: 6 },
        { kind: 'drone', count: 3, lanes: ['vault_air'], burst: 1, gap: 8, delay: 7 },
        { kind: 'slagborn', count: 1, lanes: ['vault_pumps'], burst: 1, gap: 1, delay: 12 },
        { kind: 'graft_tender', count: 2, lanes: ['vault_w2', 'vault_e2'], burst: 1, gap: 18, delay: 10, pick: 'cycle' },
      ],
      {
        liveCap: 57, budget: 124, advanceAt: 6, cooldown: 4, maxTime: 90,
        resupply: [
          { kind: 'ammo_coil', pos: { x: 120, y: 0, z: -14 }, amount: 90 },
          { kind: 'ammo_coil', pos: { x: 132, y: 0, z: -14 }, amount: 90 },
          { kind: 'ammo_coil', pos: { x: 126, y: 0, z: 2 }, amount: 90 },
          { kind: 'ammo_arc', pos: { x: 122, y: 0, z: -4 }, amount: 12 },
          { kind: 'ammo_arc', pos: { x: 130, y: 0, z: -4 }, amount: 12 },
          { kind: 'health', pos: { x: 126, y: 0, z: -18 }, amount: 50 },
          { kind: 'health', pos: { x: 110, y: 0, z: 26 }, amount: 50 },
          { kind: 'health', pos: { x: 142, y: 0, z: 26 }, amount: 50 },
        ],
      },
    ),
    {
      ...VAULT_BOSS.wave,
      resupply: [
        { kind: 'ammo_coil', pos: { x: 108, y: 0, z: -52 }, amount: 90 },
        { kind: 'ammo_coil', pos: { x: 144, y: 0, z: -52 }, amount: 90 },
        { kind: 'ammo_coil', pos: { x: 118, y: 0, z: -78 }, amount: 140 },
        { kind: 'ammo_coil', pos: { x: 101, y: 0, z: -120 }, amount: 140 },
        { kind: 'health', pos: { x: 112, y: 0, z: -92 }, amount: 50 },
        { kind: 'ammo_coil', pos: { x: 134, y: 0, z: -78 }, amount: 140 },
        { kind: 'ammo_arc', pos: { x: 126, y: 0, z: -48 }, amount: 14 },
        { kind: 'health', pos: { x: 110, y: 0, z: 0 }, amount: 50 },
        { kind: 'health', pos: { x: 142, y: 0, z: 0 }, amount: 50 },
      ],
    },
  ],
  calls: VAULT_BOSS.calls,
};

export const ENCOUNTERS: Record<string, EncounterTemplate> = {
  yard: YARD,
  slag: SLAG,
  cinder: CINDER,
  vaults: VAULTS,
  approach: APPROACH,
  relay: RELAY,
};

/** Kind mix used by `Director.startStress`. */
export const STRESS_MIX: { kind: EnemyKind; weight: number }[] = [
  { kind: 'walker', weight: 0.72 },
  { kind: 'hound', weight: 0.2 },
  { kind: 'drone', weight: 0.08 },
];

/** Total cost of the fixed part of a wave (upper bound of rolled counts). */
export function waveMaxCost(w: WaveTemplate): number {
  let c = 0;
  for (const g of w.groups) {
    const n = typeof g.count === 'number' ? g.count : g.count[1];
    c += n * ENEMIES[g.kind].cost;
  }
  return c;
}
