import type { Settings } from '../ui/types';

/** Graphics presets. Picking one in the menu writes `ao`, `bloom` and `shadows` too; those can then be changed on their own. */
export type Quality = 'low' | 'medium' | 'high' | 'ultra';
export type ShadowQuality = 'low' | 'medium' | 'high';
export const QUALITIES: readonly Quality[] = ['low', 'medium', 'high', 'ultra'];
export const SHADOW_QUALITIES: readonly ShadowQuality[] = ['low', 'medium', 'high'];

export interface QualityDef {
  label: string;
  /** false = the original direct-to-canvas path (no HDR buffer, AO, bloom or grading). */
  post: boolean;
  /** MSAA samples of the HDR buffer. */
  msaa: number;
  /** AO buffer size relative to the frame. */
  aoScale: number;
  aoSamples: number;
  /** Pooled point lights. */
  lights: number;
  /** Cap on devicePixelRatio before `renderScale`. */
  maxPixelRatio: number;
  /** Surface shader: false = albedo only, as before. */
  surfaceDetail: boolean;
  /** Chamfered level boxes, wall add-ons, ground piles and painted decals. */
  levelDetail: boolean;
  /** Two-cascade sun shadows (three's SunLight); false = the single shadow box that follows the player. */
  cascades: boolean;
  /** Reflections and fill light rendered from each sector's own sky; false = the neutral studio room. */
  sectorEnv: boolean;
  /** Photographed HDR sky with silhouettes (sky.ts), also as the source of the reflections; false = the drawn dome. */
  hdrSky: boolean;
  /** Height fog and a brighter haze toward the sun. */
  heightFog: boolean;
  /** Baked sky visibility and lamp light (sceneLight.ts). */
  lightVolume: boolean;
  /** Light shafts: grow lamps, furnaces, relay beacon. */
  shafts: boolean;
  /** Shadow-casting spot lights that follow the player through the Vaults. */
  spotShadows: number;
  /** Combat effects: lit flipbook smoke with soft edges, instanced lit decals, heat haze. false = as before. */
  fxDetail: boolean;
  /** Decals that stay on walls and floors at once. */
  decals: number;
  /** What picking the preset writes into the settings. */
  preset: Pick<Settings, 'ao' | 'bloom' | 'shadows'>;
}

/** `high` is the default and is aimed at an RTX 5060 Laptop (8 GB). */
export const QUALITY: Record<Quality, QualityDef> = {
  low: { label: 'Low', post: false, msaa: 0, aoScale: 0.5, aoSamples: 8, lights: 3, maxPixelRatio: 1, surfaceDetail: false, cascades: false, sectorEnv: false, hdrSky: false, heightFog: false, lightVolume: false, shafts: false, spotShadows: 0, levelDetail: false, fxDetail: false, decals: 28, preset: { ao: false, bloom: 0, shadows: 'low' } },
  medium: { label: 'Medium', post: true, msaa: 2, aoScale: 0.5, aoSamples: 8, lights: 4, maxPixelRatio: 1.25, surfaceDetail: true, cascades: true, sectorEnv: true, hdrSky: true, heightFog: true, lightVolume: true, shafts: true, spotShadows: 0, levelDetail: true, fxDetail: true, decals: 64, preset: { ao: true, bloom: 0.6, shadows: 'medium' } },
  high: { label: 'High', post: true, msaa: 4, aoScale: 0.5, aoSamples: 16, lights: 8, maxPixelRatio: 2, surfaceDetail: true, cascades: true, sectorEnv: true, hdrSky: true, heightFog: true, lightVolume: true, shafts: true, spotShadows: 1, levelDetail: true, fxDetail: true, decals: 128, preset: { ao: true, bloom: 0.6, shadows: 'high' } },
  ultra: { label: 'Ultra', post: true, msaa: 4, aoScale: 1, aoSamples: 16, lights: 12, maxPixelRatio: 2, surfaceDetail: true, cascades: true, sectorEnv: true, hdrSky: true, heightFog: true, lightVolume: true, shafts: true, spotShadows: 2, levelDetail: true, fxDetail: true, decals: 192, preset: { ao: true, bloom: 0.6, shadows: 'high' } },
};

/** Sun shadows per level: map size and half-extent (m) of the single box; size per cascade and reach (m) of the cascades. */
export const SHADOWS: Record<ShadowQuality, { size: number; half: number; cascadeSize: number; cascadeFar: number }> = {
  low: { size: 1536, half: 26, cascadeSize: 1024, cascadeFar: 45 },
  medium: { size: 2048, half: 32, cascadeSize: 1536, cascadeFar: 70 },
  high: { size: 4096, half: 48, cascadeSize: 2048, cascadeFar: 110 },
};

/** The settings a preset writes. */
export function applyPreset(s: Settings, quality: Quality): Settings {
  return { ...s, quality, ...QUALITY[quality].preset };
}
