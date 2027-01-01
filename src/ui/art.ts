/** UI art helpers. Image URLs are built from Vite's BASE_URL (relative base './'). */

const BASE = import.meta.env.BASE_URL;

/** Path relative to public/assets/meshy/, e.g. 'ui/keyart.webp'. */
export function artUrl(path: string): string {
  return `${BASE}assets/meshy/${path}`;
}

/** CSS background value: a gradient scrim layered over one image. */
export function artBackground(path: string, scrim: string): string {
  return `${scrim}, url("${artUrl(path)}")`;
}

/** Card ids that have an illustration in public/assets/meshy/cards/. Others get a neutral header. */
export const CARD_ART_IDS: ReadonlySet<string> = new Set([
  'alloy_windings', 'arc_covenant', 'backwash', 'breaker_fuse', 'cascade_bus', 'chargeback',
  'coil_covenant', 'cold_chamber', 'extended_cells', 'ground_loop', 'hot_cycle', 'ion_fan',
  'ion_primer', 'mass_driver', 'quick_swap_coupler', 'reactive_liner', 'repulsion_chamber',
  'rupture_relay', 'salvage_funnel', 'step_assist',
  'lance_covenant', 'line_breaker', 'recoil_recapture', 'array_covenant', 'white_hot', 'purge_coil',
  'lobber_covenant', 'tar_jacket', 'afterburn', 'splicer_covenant', 'branching_graft', 'siphon_graft', 'caster_covenant', 'flywheel', 'honed_rim', 'harpoon_covenant', 'barbed_line', 'wrecking_tow', 'undertow_covenant', 'deep_well', 'crush_depth', 'flak_covenant', 'proximity_net', 'aftershock',
]);

export function cardArtUrl(id: string): string | null {
  return CARD_ART_IDS.has(id) ? artUrl(`cards/${id}.webp`) : null;
}

export type SectorKey = 'yard' | 'slag' | 'relay' | 'cinder' | 'vaults';

export const SECTOR_INFO: Record<SectorKey, { name: string; img: string }> = {
  yard: { name: 'Conveyor Loading Yard', img: 'ui/sector_yard.webp' },
  slag: { name: 'Slag Fields', img: 'ui/sector_slag.webp' },
  relay: { name: 'Relay Platform', img: 'ui/sector_relay.webp' },
  cinder: { name: 'Cinder Flats', img: 'ui/sector_cinder.webp' },
  vaults: { name: 'Hydroponic Vaults', img: 'ui/sector_vaults.webp' },
};

/**
 * Infers the arena from an objective string. Returns null for texts with no
 * arena keyword (e.g. "Sector clear. Push on."), which must not change the sector.
 */
export function sectorForObjective(text: string): SectorKey | null {
  const t = text.toLowerCase();
  const hits: SectorKey[] = [];
  if (/relay|uplink/.test(t)) hits.push('relay');
  if (/cinder|route 7/.test(t)) hits.push('cinder');
  if (/vault|hydroponic/.test(t)) hits.push('vaults');
  if (/slag/.test(t)) hits.push('slag');
  if (/yard|loading/.test(t)) hits.push('yard');
  // A line that names several sectors (e.g. the fork prompt "north to the Slag Fields or west to
  // the Cinder Flats") is a choice, not a location: it must not switch the sector card.
  if (hits.length !== 1) return null;
  return hits[0]!;
}
