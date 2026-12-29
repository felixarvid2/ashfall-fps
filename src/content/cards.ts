import type { CardDef, TriggerKind, TriggeredEffect } from '../sim/types';

/**
 * First-slice card catalog (plain data). Every number the runtime or the
 * preview uses lives in `modifiers` / `effects[].params`; `text` and `drawback`
 * are templates filled from those same values by `fillText` (src/sim/cards/text.ts).
 *
 * Placeholders: `{key}` = |value|, `{key%}` = round(|value| * 100). Keys come from
 * the merged effect params and the modifier values (keyed by stat name).
 *
 * Two data-only effect kinds are local extensions of TriggerKind (the shared
 * union has no slot for them): 'mass_driver' (pierce damage multiplier) and
 * 'on_pick' (one-shot heal when the card is taken).
 */
export type LocalTriggerKind = TriggerKind | 'mass_driver' | 'on_pick';
const fx = (kind: LocalTriggerKind, params: Record<string, number>): TriggeredEffect => ({
  kind: kind as TriggerKind,
  params,
});

export const CARDS: CardDef[] = [
  {
    id: 'alloy_windings', name: 'Alloy Windings', rarity: 'common', scope: 'both_mains', maxRank: 3,
    requires: [], modifiers: [{ stat: 'damageBonus', value: 0.1 }], effects: [],
    text: '+{damageBonus%}% direct damage per rank.', group: 'damage', affectsWeapons: true,
  },
  {
    id: 'quick_swap_coupler', name: 'Quick-Swap Coupler', rarity: 'common', scope: 'both_mains', maxRank: 2,
    requires: [], modifiers: [{ stat: 'reloadSpeed', value: 0.15 }], effects: [],
    text: '+{reloadSpeed%}% reload speed per rank.', group: 'handling', affectsWeapons: true,
  },
  {
    id: 'extended_cells', name: 'Extended Cells', rarity: 'common', scope: 'both_mains', maxRank: 2,
    requires: [], modifiers: [{ stat: 'capacityBonus', value: 0.2 }], effects: [],
    text: '+{capacityBonus%}% magazine capacity per rank, rounded up. Fill the extra space by reloading from reserve.',
    group: 'ammo', affectsWeapons: true,
  },
  {
    id: 'salvage_funnel', name: 'Salvage Funnel', rarity: 'common', scope: 'ammo', maxRank: 2,
    requires: [], modifiers: [{ stat: 'pickupAmmo', value: 0.25 }], effects: [],
    text: '+{pickupAmmo%}% ammo from pickups per rank.', group: 'ammo', affectsWeapons: false,
  },
  {
    id: 'reactive_liner', name: 'Reactive Liner', rarity: 'common', scope: 'player', maxRank: 2,
    requires: [], modifiers: [{ stat: 'maxHealth', value: 20 }], effects: [fx('on_pick', { heal: 20 })],
    text: '+{maxHealth} maximum health and restore {heal} health immediately.', group: 'survival', affectsWeapons: false,
  },
  {
    id: 'step_assist', name: 'Step Assist', rarity: 'common', scope: 'player', maxRank: 2,
    requires: [], modifiers: [{ stat: 'dashCooldown', value: 0.15 }], effects: [],
    text: '-{dashCooldown%}% base dash cooldown per rank.', group: 'mobility', affectsWeapons: false,
  },
  {
    id: 'hot_cycle', name: 'Hot Cycle', rarity: 'rare', scope: 'both_mains', maxRank: 1,
    requires: [], modifiers: [{ stat: 'fireRate', value: 0.3 }, { stat: 'reloadSpeed', value: -0.2 }], effects: [],
    text: '+{fireRate%}% fire rate.', drawback: '-{reloadSpeed%}% reload speed.', group: 'handling', affectsWeapons: true,
  },
  {
    id: 'chargeback', name: 'Chargeback', rarity: 'uncommon', scope: 'both_mains', maxRank: 1,
    requires: [], modifiers: [], effects: [fx('chargeback', { amount: 1, cooldown: 1.5 })],
    text: 'A direct kill returns {amount} unit of matching ammo to reserve. One refund per {cooldown} s across both weapons.',
    group: 'proc', affectsWeapons: true,
  },
  {
    id: 'ion_primer', name: 'Ion Primer', rarity: 'uncommon', scope: 'both_mains', maxRank: 1,
    requires: [], modifiers: [], effects: [fx('ion_primer', { duration: 3, ionizedBonus: 0.1 })],
    text: 'Direct hits apply or refresh Ionized for {duration} s. Ionized targets take {ionizedBonus%}% more direct damage from subsequent hits.',
    group: 'proc', affectsWeapons: true,
  },
  {
    id: 'breaker_fuse', name: 'Breaker Fuse', rarity: 'rare', scope: 'both_mains', maxRank: 1,
    requires: ['ion_primer'], modifiers: [],
    effects: [fx('breaker_fuse', { damageFrac: 0.3, radius: 3, maxTargets: 4, maxBursts: 1 })],
    text: 'A direct kill on a target already Ionized before the shot bursts for {damageFrac%}% of base shot damage in a {radius} m radius. Up to {maxTargets} nearby targets in line of sight; one burst per shot.',
    group: 'proc', affectsWeapons: true,
  },
  {
    id: 'coil_covenant', name: 'Coil Covenant', rarity: 'rare', scope: 'pact', maxRank: 1,
    requires: [], pactWeapon: 'coil_carbine', modifiers: [], effects: [fx('pact', { damageBonus: 0.1 })],
    text: 'Commit to the Coil Carbine and unlock its exclusive cards. +{damageBonus%}% damage with the carbine.',
    drawback: 'The Arc Scattergun is surrendered for this run.', group: 'pact', affectsWeapons: true,
  },
  {
    id: 'arc_covenant', name: 'Arc Covenant', rarity: 'rare', scope: 'pact', maxRank: 1,
    requires: [], pactWeapon: 'arc_scattergun', modifiers: [], effects: [fx('pact', { damageBonus: 0.1 })],
    text: 'Commit to the Arc Scattergun and unlock its exclusive cards. +{damageBonus%}% damage with the scattergun.',
    drawback: 'The Coil Carbine is surrendered for this run.', group: 'pact', affectsWeapons: true,
  },
  {
    id: 'cascade_bus', name: 'Cascade Bus', rarity: 'uncommon', scope: 'coil_pact', maxRank: 1,
    requires: [], requiresPact: 'coil_carbine', modifiers: [],
    effects: [fx('cascade_bus', { every: 6, damageFrac: 0.4, range: 6, maxTargets: 1 })],
    text: 'Every {every}th Coil shot that deals direct damage arcs from its first hit to one other visible enemy within {range} m for {damageFrac%}% of base shot damage. The charge is consumed even if the arc has no target.',
    group: 'proc', affectsWeapons: true,
  },
  {
    id: 'mass_driver', name: 'Mass Driver', rarity: 'rare', scope: 'coil_pact', maxRank: 1,
    requires: [], requiresPact: 'coil_carbine', modifiers: [{ stat: 'pierce', value: 1, weapons: ['coil_carbine'] }],
    effects: [fx('mass_driver', { pierceDamageMul: 0.6 })],
    text: 'Shots pierce {pierce} additional enemy for {pierceDamageMul%}% of normal direct damage against that second target. Solid geometry stops the shot.',
    group: 'damage', affectsWeapons: true,
  },
  {
    id: 'ground_loop', name: 'Ground Loop', rarity: 'uncommon', scope: 'coil_pact', maxRank: 1,
    requires: [], requiresPact: 'coil_carbine', modifiers: [],
    effects: [fx('ground_loop', { amount: 2, cooldown: 0.75 })],
    text: 'A direct Coil kill while moving transfers up to {amount} cells from reserve to available magazine space. At most once per {cooldown} s.',
    group: 'ammo', affectsWeapons: true,
  },
  {
    id: 'rupture_relay', name: 'Rupture Relay', rarity: 'legendary', scope: 'coil_pact', maxRank: 1,
    requires: ['cascade_bus', 'ion_primer'], requiresPact: 'coil_carbine', modifiers: [],
    effects: [fx('rupture_relay', { range: 5, damageFrac: 0.5, maxChain: 1 })],
    text: 'If the first arc recipient is Ionized, arc once more to a third distinct visible enemy within {range} m of it for {damageFrac%}% of the first arc\'s damage.',
    group: 'proc', affectsWeapons: true,
  },
  {
    id: 'repulsion_chamber', name: 'Repulsion Chamber', rarity: 'uncommon', scope: 'arc_pact', maxRank: 1,
    requires: [], requiresPact: 'arc_scattergun', modifiers: [],
    effects: [fx('repulsion_chamber', { range: 7, strength: 7 })],
    text: 'The first pellet contact within {range} m per enemy per shot pushes light enemies away. Heavies resist the push and give visible hit feedback.',
    group: 'proc', affectsWeapons: true,
  },
  {
    id: 'ion_fan', name: 'Ion Fan', rarity: 'uncommon', scope: 'arc_pact', maxRank: 1,
    requires: [], requiresPact: 'arc_scattergun',
    modifiers: [
      { stat: 'pellets', value: 2, weapons: ['arc_scattergun'] },
      { stat: 'spread', value: 0.25, weapons: ['arc_scattergun'] },
    ],
    effects: [],
    text: '+{pellets} pellets on standard discharges, using the same ammo.', drawback: '+{spread%}% spread.',
    group: 'damage', affectsWeapons: true,
  },
  {
    id: 'cold_chamber', name: 'Cold Chamber', rarity: 'legendary', scope: 'arc_pact', maxRank: 1,
    requires: [], requiresPact: 'arc_scattergun', modifiers: [],
    effects: [fx('cold_chamber', { pellets: 1, pierce: 1, damageFrac1: 0.8, damageFrac2: 0.45 })],
    text: 'The first trigger pull after a completed reload fires a narrow slug. It hits up to two enemies for {damageFrac1%}% then {damageFrac2%}% of base shot damage, using one ammo. The slug replaces the spread and pellet changes for that shot.',
    group: 'damage', affectsWeapons: true,
  },
  {
    id: 'backwash', name: 'Backwash', rarity: 'rare', scope: 'arc_pact', maxRank: 1,
    requires: ['ion_fan'], requiresPact: 'arc_scattergun', modifiers: [],
    effects: [fx('backwash', { minTargets: 3, range: 5.5, halfAngleDeg: 40, maxTargets: 5, cooldown: 1, stagger: 0.9 })],
    text: 'A normal shot that damages at least {minTargets} different enemies emits a short-range stagger cone. Affects up to {maxTargets} nearby targets; at most once per {cooldown} s.',
    group: 'proc', affectsWeapons: true,
  },
  {
    id: 'lance_covenant', name: 'Lance Covenant', rarity: 'rare', scope: 'pact', maxRank: 1,
    requires: [], pactWeapon: 'rivet_lance', modifiers: [], effects: [fx('pact', { damageBonus: 0.1 })],
    text: 'Commit to the Rivet Lance and unlock its exclusive cards. +{damageBonus%}% damage with the lance.',
    drawback: 'Your other main weapon is surrendered for this run.', group: 'pact', affectsWeapons: true,
  },
  {
    id: 'line_breaker', name: 'Line Breaker', rarity: 'rare', scope: 'lance_pact', maxRank: 1,
    requires: [], requiresPact: 'rivet_lance', modifiers: [],
    effects: [fx('line_breaker', { perPierce: 0.2, maxBonus: 0.8 })],
    text: 'Each enemy a line shot passes through raises its damage against the next by {perPierce%}%, up to {maxBonus%}%.',
    group: 'damage', affectsWeapons: true,
  },
  {
    id: 'recoil_recapture', name: 'Recoil Recapture', rarity: 'uncommon', scope: 'lance_pact', maxRank: 1,
    requires: [], requiresPact: 'rivet_lance', modifiers: [],
    effects: [fx('recoil_recapture', { recoveryCut: 0.6, refund: 1 })],
    text: 'A full-charge shot that kills cuts its recovery by {recoveryCut%}% and returns {refund} rivet to reserve.',
    group: 'handling', affectsWeapons: true,
  },
  {
    id: 'array_covenant', name: 'Array Covenant', rarity: 'rare', scope: 'pact', maxRank: 1,
    requires: [], pactWeapon: 'induction_array', modifiers: [], effects: [fx('pact', { damageBonus: 0.1 })],
    text: 'Commit to the Induction Array and unlock its exclusive cards. +{damageBonus%}% damage with the array.',
    drawback: 'Your other main weapon is surrendered for this run.', group: 'pact', affectsWeapons: true,
  },
  {
    id: 'white_hot', name: 'White Hot', rarity: 'uncommon', scope: 'array_pact', maxRank: 1,
    requires: [], requiresPact: 'induction_array', modifiers: [],
    effects: [fx('white_hot', { threshold: 0.6, bonus: 0.35 })],
    text: 'Above {threshold%}% heat, pulses deal {bonus%}% more damage.',
    group: 'damage', affectsWeapons: true,
  },
  {
    id: 'purge_coil', name: 'Purge Coil', rarity: 'rare', scope: 'array_pact', maxRank: 1,
    requires: [], requiresPact: 'induction_array', modifiers: [],
    effects: [fx('purge_coil', { damage: 110, radius: 5, maxTargets: 6 })],
    text: 'Venting releases the dumped heat as a blast: up to {damage} damage, scaled by heat vented, to {maxTargets} enemies within {radius} m in line of sight.',
    group: 'proc', affectsWeapons: true,
  },
  {
    id: 'lobber_covenant', name: 'Furnace Covenant', rarity: 'rare', scope: 'pact', maxRank: 1,
    requires: [], pactWeapon: 'furnace_lobber', modifiers: [], effects: [fx('pact', { damageBonus: 0.1 })],
    text: 'Commit to the Furnace Lobber and unlock its exclusive cards. +{damageBonus%}% damage with the lobber.',
    drawback: 'Your other main weapon is surrendered for this run.', group: 'pact', affectsWeapons: true,
  },
  {
    id: 'tar_jacket', name: 'Tar Jacket', rarity: 'uncommon', scope: 'lobber_pact', maxRank: 1,
    requires: [], requiresPact: 'furnace_lobber', modifiers: [], effects: [fx('tar_jacket', {})],
    text: 'Canisters stick to the first enemy they touch and carry the fuse with it.',
    group: 'proc', affectsWeapons: true,
  },
  {
    id: 'afterburn', name: 'Afterburn', rarity: 'rare', scope: 'lobber_pact', maxRank: 1,
    requires: [], requiresPact: 'furnace_lobber', modifiers: [],
    effects: [fx('afterburn', { seconds: 3, dps: 24, radius: 2.6, maxTargets: 6, tick: 0.5 })],
    text: 'Each blast leaves a burning pool for {seconds} s that deals {dps} damage per second to up to {maxTargets} enemies within {radius} m.',
    group: 'proc', affectsWeapons: true,
  },
  {
    id: 'splicer_covenant', name: 'Lumen Covenant', rarity: 'rare', scope: 'pact', maxRank: 1,
    requires: [], pactWeapon: 'lumen_splicer', modifiers: [], effects: [fx('pact', { damageBonus: 0.1 })],
    text: 'Commit to the Lumen Splicer and unlock its exclusive cards. +{damageBonus%}% damage with the splicer.',
    drawback: 'Your other main weapon is surrendered for this run.', group: 'pact', affectsWeapons: true,
  },
  {
    id: 'branching_graft', name: 'Branching Graft', rarity: 'uncommon', scope: 'splicer_pact', maxRank: 1,
    requires: [], requiresPact: 'lumen_splicer', modifiers: [], effects: [fx('branching_graft', { links: 2 })],
    text: 'The tether chains to {links} more targets.',
    group: 'proc', affectsWeapons: true,
  },
  {
    id: 'siphon_graft', name: 'Siphon Graft', rarity: 'rare', scope: 'splicer_pact', maxRank: 1,
    requires: [], requiresPact: 'lumen_splicer', modifiers: [], effects: [fx('siphon_graft', { charge: 18 })],
    text: 'A tether kill restores {charge} charge.',
    group: 'ammo', affectsWeapons: true,
  },
  {
    id: 'caster_covenant', name: 'Shear Covenant', rarity: 'rare', scope: 'pact', maxRank: 1,
    requires: [], pactWeapon: 'shear_caster', modifiers: [], effects: [fx('pact', { damageBonus: 0.1 })],
    text: 'Commit to the Shear Caster and unlock its exclusive cards. +{damageBonus%}% damage with the caster.',
    drawback: 'Your other main weapon is surrendered for this run.', group: 'pact', affectsWeapons: true,
  },
  {
    id: 'flywheel', name: 'Flywheel', rarity: 'uncommon', scope: 'caster_pact', maxRank: 1,
    requires: [], requiresPact: 'shear_caster', modifiers: [], effects: [fx('flywheel', { bounces: 3 })],
    text: 'Saw blades ricochet {bounces} more times before they are spent.',
    group: 'proc', affectsWeapons: true,
  },
  {
    id: 'honed_rim', name: 'Honed Rim', rarity: 'rare', scope: 'caster_pact', maxRank: 1,
    requires: [], requiresPact: 'shear_caster', modifiers: [], effects: [fx('honed_rim', { gain: 0.15 })],
    text: 'Blades gain {gain%}% damage with every ricochet instead of losing it.',
    group: 'damage', affectsWeapons: true,
  },
  {
    id: 'harpoon_covenant', name: 'Winch Covenant', rarity: 'rare', scope: 'pact', maxRank: 1,
    requires: [], pactWeapon: 'tow_harpoon', modifiers: [], effects: [fx('pact', { damageBonus: 0.1 })],
    text: 'Commit to the Tow Harpoon and unlock its exclusive cards. +{damageBonus%}% damage with the harpoon.',
    drawback: 'Your other main weapon is surrendered for this run.', group: 'pact', affectsWeapons: true,
  },
  {
    id: 'barbed_line', name: 'Barbed Line', rarity: 'uncommon', scope: 'harpoon_pact', maxRank: 1,
    requires: [], requiresPact: 'tow_harpoon', modifiers: [],
    effects: [fx('barbed_line', { dps: 22, seconds: 3, tick: 0.5 })],
    text: 'A hooked enemy bleeds {dps} damage per second for {seconds} s.',
    group: 'damage', affectsWeapons: true,
  },
  {
    id: 'wrecking_tow', name: 'Wrecking Tow', rarity: 'rare', scope: 'harpoon_pact', maxRank: 1,
    requires: [], requiresPact: 'tow_harpoon', modifiers: [],
    effects: [fx('wrecking_tow', { damage: 40, radius: 3.5, maxTargets: 4, stagger: 1 })],
    text: 'Hooking an enemy rips the line through its neighbours: {damage} damage and a stagger to up to {maxTargets} enemies within {radius} m.',
    group: 'proc', affectsWeapons: true,
  },
  {
    id: 'undertow_covenant', name: 'Undertow Covenant', rarity: 'rare', scope: 'pact', maxRank: 1,
    requires: [], pactWeapon: 'undertow_driver', modifiers: [], effects: [fx('pact', { damageBonus: 0.1 })],
    text: 'Commit to the Undertow Driver and unlock its exclusive cards. +{damageBonus%}% damage with the driver.',
    drawback: 'Your other main weapon is surrendered for this run.', group: 'pact', affectsWeapons: true,
  },
  {
    id: 'deep_well', name: 'Deep Well', rarity: 'uncommon', scope: 'undertow_pact', maxRank: 1,
    requires: [], requiresPact: 'undertow_driver', modifiers: [],
    effects: [fx('deep_well', { seconds: 1, radius: 1.5 })],
    text: 'Wells hold {seconds} s longer and pull from {radius} m further out.',
    group: 'proc', affectsWeapons: true,
  },
  {
    id: 'crush_depth', name: 'Crush Depth', rarity: 'rare', scope: 'undertow_pact', maxRank: 1,
    requires: [], requiresPact: 'undertow_driver', modifiers: [],
    effects: [fx('crush_depth', { perBody: 0.15, cap: 0.9 })],
    text: 'A collapse gains {perBody%}% damage for every extra enemy caught, up to +{cap%}%.',
    group: 'damage', affectsWeapons: true,
  },
  {
    id: 'flak_covenant', name: 'Flak Covenant', rarity: 'rare', scope: 'pact', maxRank: 1,
    requires: [], pactWeapon: 'flak_culverin', modifiers: [], effects: [fx('pact', { damageBonus: 0.1 })],
    text: 'Commit to the Flak Culverin and unlock its exclusive cards. +{damageBonus%}% damage with the culverin.',
    drawback: 'Your other main weapon is surrendered for this run.', group: 'pact', affectsWeapons: true,
  },
  {
    id: 'proximity_net', name: 'Proximity Net', rarity: 'uncommon', scope: 'flak_pact', maxRank: 1,
    requires: [], requiresPact: 'flak_culverin', modifiers: [],
    effects: [fx('proximity_net', { radius: 1.2, proximity: 1 })],
    text: 'Shells trip {proximity} m further from a target and burst {radius} m wider.',
    group: 'proc', affectsWeapons: true,
  },
  {
    id: 'aftershock', name: 'Aftershock', rarity: 'rare', scope: 'flak_pact', maxRank: 1,
    requires: [], requiresPact: 'flak_culverin', modifiers: [],
    effects: [fx('aftershock', { delay: 0.3, gain: 0.5 })],
    text: 'Every burst is followed by a second at {gain%}% damage.',
    group: 'damage', affectsWeapons: true,
  },
];

const BY_ID = new Map(CARDS.map((c) => [c.id, c]));

export function getCard(id: string): CardDef | undefined {
  return BY_ID.get(id);
}

export function effectOf(card: CardDef, kind: LocalTriggerKind): TriggeredEffect | undefined {
  return card.effects.find((e) => e.kind === (kind as TriggerKind));
}

/** Params of a card's effect (empty object when absent). */
export function paramsOf(cardId: string, kind: LocalTriggerKind): Record<string, number> {
  const c = BY_ID.get(cardId);
  return (c && effectOf(c, kind)?.params) || {};
}

export type SupplyId = 'supply_ammo' | 'supply_health' | 'supply_salvage';
export const SUPPLY_IDS: SupplyId[] = ['supply_ammo', 'supply_health', 'supply_salvage'];

/** Supply filler data (shared by the draft, the views and the integrator). */
export const SUPPLY_DEFS: Record<SupplyId, { name: string; text: string; ammoFraction?: number; heal?: number; salvage?: number }> = {
  supply_ammo: { name: 'Reserve Ammo', text: 'Refill {ammoFraction%}% of reserve capacity for the current weapon.', ammoFraction: 0.5 },
  supply_health: { name: 'Health Kit', text: 'Restore {heal} health.', heal: 40 },
  supply_salvage: { name: 'Salvage Cache', text: 'Gain {salvage} Salvage.', salvage: 30 },
};

export const DRAFT_RULES = {
  rerollCost: 20,
  skipSalvage: 10,
  offerSize: 3,
  /** Base rarity weights; deeper rewards lean stronger (KRYPTA-style, t = depth * 0.25). */
  rarityWeight: { common: 60, uncommon: 28, rare: 10, legendary: 2 },
  /** Weight multiplier for upgrades of the pledged weapon. */
  pactUpgradeWeight: 7,
  weaponSlotChance: 2 / 3,
};

export const DEBUG_LOADOUTS: Record<string, string[]> = {
  'coil-cascade': ['ion_primer', 'coil_covenant', 'cascade_bus', 'rupture_relay'],
  'arc-backwash': ['quick_swap_coupler', 'arc_covenant', 'ion_fan', 'backwash'],
  'lance-breaker': ['lance_covenant', 'line_breaker', 'recoil_recapture'],
  'array-purge': ['array_covenant', 'white_hot', 'purge_coil'],
  'lobber-tar': ['lobber_covenant', 'tar_jacket', 'afterburn'],
  'splicer-graft': ['splicer_covenant', 'branching_graft', 'siphon_graft'],
  'caster-wheel': ['caster_covenant', 'flywheel', 'honed_rim'],
  'harpoon-barb': ['harpoon_covenant', 'barbed_line', 'wrecking_tow'],
  'undertow-deep': ['undertow_covenant', 'deep_well', 'crush_depth'],
  'flak-net': ['flak_covenant', 'proximity_net', 'aftershock'],
};
