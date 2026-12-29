import type { PlayerStats, WeaponDef, WeaponId, MainWeaponId, AmmoType } from '../sim/types';

/**
 * Base weapon definitions. Tuning targets (unmodified):
 *  - Coil Carbine: Scorched Walker (60 hp) down in 5 hits at mid range.
 *  - Arc Scattergun: close shot (≤ 7 m) lands ~7 of 9 pellets → kills a walker,
 *    stray pellets threaten neighbours; ineffective past ~20 m.
 *  - Service Emitter: ~6 s to kill a walker; a recovery tool only.
 *  - Rivet Lance: a full charge (150) goes through a file of walkers; taps are weak.
 *  - Induction Array: ~100 dps across a 9° fan, ~3 s of fire before overheating.
 *  - Furnace Lobber: 140 at the centre of a 4.2 m blast, delayed by the fuse.
 *  - Lumen Splicer: 60 dps on the first target, 42 on each chained one, within 11 m.
 *  - Shear Caster: a 62 damage blade that ricochets four times (-15% each), blade to body or off walls.
 *  - Tow Harpoon: 42 per bolt, drags and pins light enemies; 2x on anything too heavy to move.
 */
export const WEAPONS: Record<WeaponId, WeaponDef> = {
  coil_carbine: {
    id: 'coil_carbine',
    name: 'Coil Carbine',
    slot: 'main',
    fireModel: 'hitscan',
    automatic: true,
    ammo: 'coil_cells',
    damage: 13,
    pellets: 1,
    spreadDeg: 0.9,
    rangeEffective: 40,
    rangeMax: 120,
    falloffMinMul: 0.55,
    fireInterval: 0.105,
    capacity: 32,
    reloadTime: 1.4,
    reserveMax: 256,
    startReserve: 140,
    equipTime: 0.32,
    recoil: { pitch: 0.55, yawJitter: 0.25, recover: 0.09, kickBack: 0.045 },
    sockets: 2,
    audio: { fire: 'coil_fire', reload: 'coil_reload', empty: 'coil_empty', impact: 'impact_world', equip: 'coil_equip' },
    fx: { tracerColor: 0xffb347, flashColor: 0xffc070, tracerWidth: 0.035, tracerLife: 0.06 },
  },
  arc_scattergun: {
    id: 'arc_scattergun',
    name: 'Arc Scattergun',
    slot: 'main',
    fireModel: 'pellets',
    automatic: false,
    ammo: 'arc_charges',
    damage: 90,
    pellets: 9,
    spreadDeg: 13,
    rangeEffective: 7,
    rangeMax: 24,
    falloffMinMul: 0.15,
    fireInterval: 0.78,
    capacity: 6,
    reloadTime: 1.8,
    reserveMax: 48,
    startReserve: 24,
    equipTime: 0.4,
    recoil: { pitch: 4.5, yawJitter: 0.8, recover: 0.16, kickBack: 0.14 },
    sockets: 2,
    audio: { fire: 'arc_fire', reload: 'arc_reload', empty: 'arc_empty', impact: 'impact_world', equip: 'arc_equip' },
    fx: { tracerColor: 0x9fd8ff, flashColor: 0xd8f0ff, tracerWidth: 0.05, tracerLife: 0.045 },
  },
  rivet_lance: {
    id: 'rivet_lance',
    name: 'Rivet Lance',
    slot: 'main',
    fireModel: 'charge',
    automatic: false,
    ammo: 'lance_rivets',
    damage: 150,
    pellets: 1,
    spreadDeg: 0,
    rangeEffective: 70,
    rangeMax: 140,
    falloffMinMul: 0.8,
    fireInterval: 0.8,
    capacity: 5,
    reloadTime: 1.9,
    reserveMax: 40,
    startReserve: 24,
    equipTime: 0.45,
    charge: { time: 0.6, minTime: 0.1, minDamageMul: 0.3, maxPierce: 5 },
    recoil: { pitch: 4, yawJitter: 0.5, recover: 0.18, kickBack: 0.16 },
    sockets: 2,
    audio: { fire: 'lance_fire', reload: 'lance_reload', empty: 'lance_empty', impact: 'rivet_impact', equip: 'lance_equip' },
    fx: { tracerColor: 0xffe2b8, flashColor: 0xfff0d8, tracerWidth: 0.09, tracerLife: 0.22 },
  },
  induction_array: {
    id: 'induction_array',
    name: 'Induction Array',
    slot: 'main',
    fireModel: 'stream',
    automatic: true,
    ammo: 'array_cells',
    damage: 9,
    pellets: 5,
    spreadDeg: 9,
    rangeEffective: 18,
    rangeMax: 32,
    falloffMinMul: 0.4,
    fireInterval: 0.09,
    capacity: 30,
    reloadTime: 1.7,
    reserveMax: 180,
    startReserve: 110,
    equipTime: 0.4,
    heat: { perPulse: 0.028, coolPerSec: 0.25, coolDelay: 0.3, unlockAt: 0.3, lockCoolPerSec: 0.32, ventTime: 0.8, ventCooldown: 5, ventMinHeat: 0.15, pulsesPerCell: 3, fanDeg: 4.5 },
    procDamage: 36,
    recoil: { pitch: 0.16, yawJitter: 0.12, recover: 0.08, kickBack: 0.018 },
    sockets: 2,
    audio: { fire: 'array_fire', reload: 'array_reload', empty: 'array_empty', impact: 'impact_world', equip: 'array_equip' },
    fx: { tracerColor: 0xb48cff, flashColor: 0xcbb0ff, tracerWidth: 0.05, tracerLife: 0.05 },
  },
  furnace_lobber: {
    id: 'furnace_lobber',
    name: 'Furnace Lobber',
    slot: 'main',
    fireModel: 'lob',
    automatic: false,
    ammo: 'heat_canisters',
    damage: 140,
    pellets: 1,
    spreadDeg: 0.6,
    rangeEffective: 40,
    rangeMax: 60,
    falloffMinMul: 1,
    fireInterval: 0.9,
    capacity: 4,
    reloadTime: 2.2,
    reserveMax: 24,
    startReserve: 14,
    equipTime: 0.45,
    lob: { speed: 22, gravity: 15, upDeg: 4, fuse: 0.6, life: 4, radius: 4.2, edgeMul: 0.35, maxTargets: 8 },
    procDamage: 90,
    recoil: { pitch: 3, yawJitter: 0.5, recover: 0.16, kickBack: 0.12 },
    sockets: 2,
    audio: { fire: 'lobber_fire', reload: 'lobber_reload', empty: 'lobber_empty', impact: 'canister_clunk', equip: 'lobber_equip' },
    fx: { tracerColor: 0xff7020, flashColor: 0xff9040, tracerWidth: 0.05, tracerLife: 0.08 },
  },
  lumen_splicer: {
    id: 'lumen_splicer',
    name: 'Lumen Splicer',
    slot: 'main',
    fireModel: 'tether',
    automatic: true,
    ammo: 'lumen_charge',
    damage: 6,
    pellets: 1,
    spreadDeg: 2,
    rangeEffective: 11,
    rangeMax: 11,
    falloffMinMul: 1,
    fireInterval: 0.1,
    capacity: 100,
    reloadTime: 0,
    reserveMax: 400,
    startReserve: 260,
    equipTime: 0.4,
    tether: { range: 11, acquireDeg: 22, linkRange: 6, links: 3, chainMul: 0.7, costPerTick: 1, regenPerSec: 14, regenDelay: 0.8 },
    procDamage: 36,
    recoil: { pitch: 0.05, yawJitter: 0.08, recover: 0.08, kickBack: 0.008 },
    sockets: 2,
    audio: { fire: 'splicer_fire', reload: 'splicer_equip', empty: 'splicer_empty', impact: 'impact_world', equip: 'splicer_equip' },
    fx: { tracerColor: 0x6dff7a, flashColor: 0x8cff98, tracerWidth: 0.05, tracerLife: 0.08 },
  },
  shear_caster: {
    id: 'shear_caster',
    name: 'Shear Caster',
    slot: 'main',
    fireModel: 'disc',
    automatic: false,
    ammo: 'saw_discs',
    damage: 62,
    pellets: 1,
    spreadDeg: 0.4,
    rangeEffective: 60,
    rangeMax: 70,
    falloffMinMul: 1,
    fireInterval: 0.55,
    capacity: 6,
    reloadTime: 1.9,
    reserveMax: 36,
    startReserve: 24,
    equipTime: 0.4,
    disc: { speed: 30, life: 2.2, bounces: 4, bounceMul: 0.85, seekRange: 10 },
    recoil: { pitch: 2.2, yawJitter: 0.4, recover: 0.14, kickBack: 0.1 },
    sockets: 2,
    audio: { fire: 'caster_fire', reload: 'caster_reload', empty: 'caster_empty', impact: 'disc_ricochet', equip: 'caster_equip' },
    fx: { tracerColor: 0xffc860, flashColor: 0xffd890, tracerWidth: 0.04, tracerLife: 0.08 },
  },
  tow_harpoon: {
    id: 'tow_harpoon',
    name: 'Tow Harpoon',
    slot: 'main',
    fireModel: 'harpoon',
    automatic: false,
    ammo: 'gaff_bolts',
    damage: 42,
    pellets: 1,
    spreadDeg: 0,
    rangeEffective: 30,
    rangeMax: 30,
    falloffMinMul: 1,
    fireInterval: 0.8,
    capacity: 4,
    reloadTime: 2.0,
    reserveMax: 32,
    startReserve: 20,
    equipTime: 0.45,
    harpoon: { pull: 1.6, reelSeconds: 0.55, pinSeconds: 1.3, heavyMul: 2, minPullDist: 3.5 },
    recoil: { pitch: 2.8, yawJitter: 0.3, recover: 0.16, kickBack: 0.13 },
    sockets: 2,
    audio: { fire: 'harpoon_fire', reload: 'harpoon_reload', empty: 'harpoon_empty', impact: 'harpoon_impact', equip: 'harpoon_equip' },
    fx: { tracerColor: 0xd8c8a8, flashColor: 0xffe8c0, tracerWidth: 0.045, tracerLife: 0.22 },
  },
  service_emitter: {
    id: 'service_emitter',
    name: 'Service Emitter',
    slot: 'backup',
    fireModel: 'hitscan',
    automatic: false,
    ammo: null,
    damage: 7,
    pellets: 1,
    spreadDeg: 0.6,
    rangeEffective: 25,
    rangeMax: 60,
    falloffMinMul: 0.5,
    fireInterval: 0.32,
    capacity: 10,
    reloadTime: 0,
    reserveMax: 0,
    startReserve: 0,
    equipTime: 0.25,
    rechargePerSec: 1.4,
    recoil: { pitch: 0.4, yawJitter: 0.1, recover: 0.08, kickBack: 0.02 },
    sockets: 0,
    audio: { fire: 'emitter_fire', reload: 'emitter_equip', empty: 'emitter_empty', impact: 'impact_world', equip: 'emitter_equip' },
    fx: { tracerColor: 0x8affc8, flashColor: 0x8affc8, tracerWidth: 0.02, tracerLife: 0.05 },
  },
};

/** Coil and arc stay first: iteration order feeds the drop rolls. */
export const MAIN_WEAPONS: MainWeaponId[] = ['coil_carbine', 'arc_scattergun', 'rivet_lance', 'induction_array', 'furnace_lobber', 'lumen_splicer', 'shear_caster', 'tow_harpoon'];

/** Weapons found on the mid-run racks (their covenants are offered at reward 2/3). */
export const RACK_WEAPONS: MainWeaponId[] = ['rivet_lance', 'induction_array', 'furnace_lobber', 'lumen_splicer', 'shear_caster', 'tow_harpoon'];

export const AMMO_LABEL: Record<AmmoType, string> = {
  coil_cells: 'COIL CELLS',
  arc_charges: 'ARC CHARGES',
  lance_rivets: 'RIVETS',
  array_cells: 'INDUCTION CELLS',
  heat_canisters: 'HEAT CANISTERS',
  lumen_charge: 'LUMEN CHARGE',
  saw_discs: 'SAW DISCS',
  gaff_bolts: 'GAFF BOLTS',
};

export const AMMO_OF: Record<MainWeaponId, AmmoType> = {
  coil_carbine: 'coil_cells',
  arc_scattergun: 'arc_charges',
  rivet_lance: 'lance_rivets',
  induction_array: 'array_cells',
  furnace_lobber: 'heat_canisters',
  lumen_splicer: 'lumen_charge',
  shear_caster: 'saw_discs',
  tow_harpoon: 'gaff_bolts',
};

/** Ammo pickup sizes (before Salvage Funnel). */
export const AMMO_PICKUP: Record<AmmoType, number> = { coil_cells: 60, arc_charges: 10, lance_rivets: 8, array_cells: 45, heat_canisters: 5, lumen_charge: 90, saw_discs: 8, gaff_bolts: 6 };

/** World pickup kind carrying each ammo type. */
export const AMMO_PICKUP_KIND = {
  coil_cells: 'ammo_coil',
  arc_charges: 'ammo_arc',
  lance_rivets: 'ammo_rivet',
  array_cells: 'ammo_cell',
  heat_canisters: 'ammo_canister',
  lumen_charge: 'ammo_lumen',
  saw_discs: 'ammo_disc',
  gaff_bolts: 'ammo_gaff',
} as const satisfies Record<AmmoType, string>;

export const AMMO_OF_PICKUP: Record<string, AmmoType> = Object.fromEntries(
  Object.entries(AMMO_PICKUP_KIND).map(([type, kind]) => [kind, type as AmmoType]),
);

/** Relative worth of one round, in coil cells (drives pact / replacement redirection). */
export const AMMO_WORTH: Record<AmmoType, number> = { coil_cells: 1, arc_charges: 5, lance_rivets: 7, array_cells: 1.5, heat_canisters: 10, lumen_charge: 0.6, saw_discs: 7, gaff_bolts: 8 };

/** Rounds of `to` one round of `from` turns into. */
export function ammoConversion(from: AmmoType, to: AmmoType): number {
  return AMMO_WORTH[from] / AMMO_WORTH[to];
}

/** A full-size weapon pickup under a pact turns into this. */
export const PACT_WEAPON_PICKUP = { ammoFraction: 0.5, salvage: 15 };

export const BASE_PLAYER: PlayerStats = {
  maxHealth: 100,
  dashCooldown: 2.0,
  pickupAmmoMul: 1,
  moveSpeed: 9.5,
};

/** Clamp floors shared by stat computation (documented in docs/ARCHITECTURE.md). */
export const STAT_LIMITS = {
  minReloadTime: 0.35,
  minFireInterval: 0.045,
  maxCapacityMul: 3,
  minDashCooldown: 0.6,
  maxPellets: 24,
  maxSpreadDeg: 30,
};
