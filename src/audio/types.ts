import type { Vec3 } from '../sim/types';

/** Every sound the game can request. Implementations synthesize or sample them. */
export type SfxId =
  | 'coil_fire' | 'coil_reload' | 'coil_empty' | 'coil_equip'
  | 'arc_fire' | 'arc_reload' | 'arc_empty' | 'arc_equip' | 'arc_slug'
  | 'emitter_fire' | 'emitter_empty' | 'emitter_equip'
  | 'impact_world' | 'impact_flesh' | 'impact_metal' | 'armor_break'
  | 'enemy_die' | 'walker_tell' | 'walker_growl' | 'hound_charge' | 'hound_lunge'
  | 'drone_hum' | 'drone_tell' | 'drone_flame' | 'loader_tell' | 'loader_swing' | 'loader_slam' | 'loader_call'
  | 'stalker_tell' | 'stalker_lunge' | 'spore_tell' | 'spore_vent' | 'root_tell' | 'root_snare'
  | 'matriarch_tell' | 'matriarch_strike' | 'colossus_tell' | 'colossus_wave' | 'colossus_shock' | 'boss_call' | 'lancer_tell' | 'lancer_shot'
  | 'lance_fire' | 'lance_charge' | 'lance_reload' | 'lance_empty' | 'lance_equip' | 'rivet_impact'
  | 'array_fire' | 'array_reload' | 'array_empty' | 'array_equip' | 'array_vent' | 'array_overheat'
  | 'lobber_fire' | 'lobber_reload' | 'lobber_empty' | 'lobber_equip' | 'lobber_blast' | 'canister_clunk'
  | 'splicer_fire' | 'splicer_empty' | 'splicer_equip'
  | 'caster_fire' | 'caster_reload' | 'caster_empty' | 'caster_equip' | 'disc_ricochet'
  | 'harpoon_fire' | 'harpoon_reload' | 'harpoon_empty' | 'harpoon_equip' | 'harpoon_impact'
  | 'undertow_fire' | 'undertow_reload' | 'undertow_empty' | 'undertow_equip' | 'well_open' | 'well_collapse'
  | 'flak_fire' | 'flak_reload' | 'flak_empty' | 'flak_equip' | 'flak_burst'
  | 'arc_proc' | 'burst_proc' | 'backwash_proc' | 'ion_tag'
  | 'player_hurt' | 'player_die' | 'footstep' | 'jump' | 'land' | 'dash'
  | 'pickup_ammo' | 'pickup_health' | 'pickup_salvage' | 'pickup_weapon'
  | 'vent_warn' | 'vent_burst' | 'wave_warn' | 'encounter_clear' | 'radio_blip'
  | 'ui_hover' | 'ui_select' | 'ui_reroll' | 'ui_open' | 'relay_hum' | 'relay_down';

/** Looping soundtrack, one per region (`audio.music.*` in the asset registry). */
export type MusicId = 'refinery' | 'cinder' | 'vaults';

export interface PlayOptions {
  /** World position for 3D panning/attenuation; omit for UI / first-person sounds. */
  pos?: Vec3;
  volume?: number;
  /** Playback-rate / pitch multiplier. */
  rate?: number;
}

export interface AudioSystem {
  /** Must be called from a user gesture (Play / Continue). */
  resume(): Promise<void>;
  play(id: SfxId, opts?: PlayOptions): void;
  /** Camera position + forward each frame. */
  setListener(pos: Vec3, forward: Vec3): void;
  setVolumes(master: number, sfx: number, ambience: number, music?: number): void;
  /**
   * Crossfades to a looping track (null fades out). `level` scales it, e.g. a quiet bed on the menu.
   * Cheap to call every frame; before the first `resume()` it only remembers the request.
   */
  setMusic(track: MusicId | null, level?: number): void;
  /** Loops `public/assets/audio/amb/industrial.ogg` (or a fallback drone). */
  startAmbience(): void;
  stopAll(): void;
  /** 0..1 combat intensity; ducks ambience and music, raises the tension layer. */
  setIntensity(v: number): void;
}
