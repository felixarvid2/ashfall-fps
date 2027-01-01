/**
 * Fixed camera views of the graphics benchmark and of scripts/bench/capture.mjs.
 * Pure data (only erasable TypeScript, no runtime imports) so Node can load it directly.
 * Yaw 0 looks toward -Z, positive yaw turns left; pitch > 0 looks up (see game/math.ts).
 */
export interface BenchView {
  id: string;
  label: string;
  /** Camera (eye) position, world metres. */
  pos: { x: number; y: number; z: number };
  yaw: number;
  pitch: number;
}

export const BENCH_VIEWS: readonly BenchView[] = [
  { id: 'yard_spawn', label: 'Yard, spawn point', pos: { x: 0, y: 1.65, z: 126 }, yaw: 0, pitch: 0 },
  { id: 'yard_overview', label: 'Yard overview', pos: { x: -27, y: 7, z: 95 }, yaw: -0.68, pitch: -0.2 },
  { id: 'slag_fields', label: 'Slag Fields', pos: { x: -6, y: 3, z: -5 }, yaw: -0.12, pitch: -0.08 },
  { id: 'cinder_flats', label: 'Cinder Flats', pos: { x: -96, y: 4, z: 52 }, yaw: 1.05, pitch: -0.08 },
  { id: 'vaults_nursery', label: 'Vaults, seed nursery', pos: { x: 90, y: 3.2, z: 93 }, yaw: -0.72, pitch: -0.04 },
  { id: 'vaults_farm', label: 'Vaults, great farm', pos: { x: 126, y: 6.8, z: 34 }, yaw: 0, pitch: -0.14 },
  { id: 'vaults_pumps', label: 'Vaults, pump hall', pos: { x: 108, y: 3.2, z: -84 }, yaw: -0.62, pitch: -0.02 },
  { id: 'relay_platform', label: 'Relay platform', pos: { x: -5, y: 5, z: -178 }, yaw: -0.1, pitch: -0.05 },
];

/** Camera of the crowd view (in-game benchmark only: it needs the stress spawn). */
export const BENCH_FIGHT_VIEW: BenchView = { id: 'fight_crowd', label: 'Slag Fields, crowd', pos: { x: 0, y: 20, z: 14 }, yaw: 0, pitch: -0.5 };
