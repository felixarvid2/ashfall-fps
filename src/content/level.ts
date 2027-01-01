import type { BoxDef, HazardDef, LaneDef, LevelDef, PickupDef, PropDef, SignDef, SurfaceMat } from './levelTypes';
import type { Vec3 } from '../sim/types';

/**
 * REFINERY: the SLAGWIRE slice. One continuous route running NORTH (-Z):
 *
 *   deployment pad (z 135..100) -> Conveyor Loading Yard (70x70, z 100..30)
 *   -> connector A (z 30..0, gate 'yard') -> Slag Fields (110x90, z 0..-90)
 *   -> connector B (z -90..-120, gate 'slag') -> Relay approach (z -120..-166)
 *   -> ramp up (gate 'approach') -> Relay platform (deck y=3, z -172..-236)
 *   -> ramp down -> extraction pad (0, 0, -258).
 *
 * Branch (docs/cinder-flats-plan.md): after the yard clears TWO exits open. North gate -> Slag Fields (above).
 * West gate (x -35, z 52) -> Route 7 corridor -> the Cinder Flats (x -215..-90, z 76..-168, open ash dunes) ->
 * Route 7 exit corridor (z -145) -> gate_cinder_x (x -42) -> relay approach (via its west alcove). Entering
 * one branch's arena trigger locks the other branch's gates for good (`gateLocksOn`).
 * Third exit (docs/vaults-weapons-bosses-plan.md): yard east wall (x 35, z 79) -> freight stairwell -> the
 * Hydroponic Vaults (interior, x 74..178, z 96..-152: nursery hall, great farm, pump hall) -> gate_vault_x
 * (x 42, z -145) -> relay approach (via its east alcove). The floor stays at y = 0 (enemy nav is single-level).
 *
 * Conventions: box `pos` is the center, ramps are pitched boxes whose id starts
 * with "ramp" (positive pitch raises the local -Z end, yaw is applied outside
 * pitch). Collider proxy `offset` is relative to the prop `pos`, which sits on
 * the ground (so offset.y = height / 2 for a prop standing on the floor).
 * Boxes whose id starts with "floor" are ground slabs (top at the stated y).
 */

const V = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

const boxes: BoxDef[] = [];
const props: PropDef[] = [];
const landmarks: PropDef[] = [];

function box(
  id: string,
  cx: number,
  cy: number,
  cz: number,
  sx: number,
  sy: number,
  sz: number,
  mat: SurfaceMat,
  extra: Partial<BoxDef> = {},
): BoxDef {
  const b: BoxDef = { id, pos: V(cx, cy, cz), size: V(sx, sy, sz), mat, ...extra };
  boxes.push(b);
  return b;
}

/** Ground slab with its top face at y = 0 (or `top`). */
function floorRect(id: string, x0: number, z0: number, x1: number, z1: number, mat: SurfaceMat, top = 0): void {
  box(`floor_${id}`, (x0 + x1) / 2, top - 0.5, (z0 + z1) / 2, Math.abs(x1 - x0), 1, Math.abs(z1 - z0), mat);
}

type Gap = [number, number];

function segments(a: number, b: number, gaps: Gap[]): Gap[] {
  const sorted = [...gaps].sort((p, q) => p[0] - q[0]);
  const out: Gap[] = [];
  let cur = a;
  for (const [g0, g1] of sorted) {
    if (g0 > cur) out.push([cur, g0]);
    cur = Math.max(cur, g1);
  }
  if (cur < b) out.push([cur, b]);
  return out;
}

/** Wall running along X at fixed z, with openings. */
function wallX(id: string, z: number, x0: number, x1: number, h: number, gaps: Gap[], mat: SurfaceMat, t = 1): void {
  segments(x0, x1, gaps).forEach(([a, b], i) => box(`${id}_${i}`, (a + b) / 2, h / 2, z, b - a, h, t, mat));
}

/** Wall running along Z at fixed x, with openings. */
function wallZ(id: string, x: number, z0: number, z1: number, h: number, gaps: Gap[], mat: SurfaceMat, t = 1): void {
  segments(z0, z1, gaps).forEach(([a, b], i) => box(`${id}_${i}`, x, h / 2, (a + b) / 2, t, h, b - a, mat));
}

/** Pitched box whose TOP surface runs from (x0,y0,z0) to (x1,y1,z1). */
function ramp(id: string, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, width: number, mat: SurfaceMat, thick = 0.3): void {
  const dx = x1 - x0;
  const dz = z1 - z0;
  const run = Math.hypot(dx, dz);
  const rise = y1 - y0;
  const dirx = dx / run;
  const dirz = dz / run;
  const theta = Math.atan2(rise, run);
  const len = Math.hypot(run, rise);
  const nx = -dirx * Math.sin(theta);
  const ny = Math.cos(theta);
  const nz = -dirz * Math.sin(theta);
  box(
    id,
    (x0 + x1) / 2 - (nx * thick) / 2,
    (y0 + y1) / 2 - (ny * thick) / 2,
    (z0 + z1) / 2 - (nz * thick) / 2,
    width,
    thick,
    len,
    mat,
    { yaw: Math.atan2(-dirx, -dirz), pitch: theta },
  );
}

const CYL = (h: number, r: number) => ({ type: 'cylinder' as const, radius: r, height: h, offset: V(0, h / 2, 0) });
const BOXC = (sx: number, sy: number, sz: number) => ({ type: 'box' as const, size: V(sx, sy, sz), offset: V(0, sy / 2, 0) });

function tank(x: number, z: number, h: number, y = 0): void {
  props.push({ asset: 'prop.fuel_tank', pos: V(x, y, z), height: h, collider: CYL(h, h * 0.42) });
}
function crate(x: number, z: number, yaw = 0, h = 1.1, y = 0): void {
  props.push({ asset: 'prop.cargo_crate', pos: V(x, y, z), yaw, height: h, collider: BOXC(h * 1.2, h, h * 1.2) });
}
function barricade(x: number, z: number, yaw = 0, y = 0): void {
  props.push({ asset: 'prop.barricade', pos: V(x, y, z), yaw, height: 1.3, collider: BOXC(2.6, 1.3, 0.6) });
}
function pipes(x: number, z: number, yaw = 0, h = 3): void {
  props.push({ asset: 'env.pipe_cluster', pos: V(x, 0, z), yaw, height: h, collider: BOXC(h * 1.3, h, h * 0.7) });
}
function vent(id: string, x: number, z: number): void {
  props.push({ asset: 'meshy.props.vent_grate', pos: V(x, 0, z), height: 0.6, collider: null });
  void id;
}

// ---------------------------------------------------------------------------
// Bounds and ground slabs
// ---------------------------------------------------------------------------

// min.x = -75 - 24 * 7: a multiple of every enemy-grid cell size (2, 3, 8 m) away from the original -75, so the
// Slag/yard enemy simulation keeps its original grid alignment (bit-identical behaviour on the Slag branch).
const BOUNDS = { min: V(-243, -30, -285), max: V(186, 120, 140) }; // max.x covers the Vaults

// Deployment pad, yard, gate corridor, connector A.
floorRect('pad', -14, 100, 14, 135, 'concrete');
floorRect('yard', -35, 30, 35, 100, 'grit');
floorRect('gate_corridor', -22, 8, -8, 30, 'grit');
floorRect('conn_a', -4, 0, 4, 30, 'hazard');
floorRect('yard_pocket_w', -52, 61, -35, 75, 'grit');
floorRect('yard_pocket_e', 35, 47, 52, 59, 'grit');
// Slag Fields.
floorRect('slag', -55, -90, 55, 0, 'slag');
floorRect('slag_pocket_w', -70, -51, -55, -35, 'slag');
floorRect('slag_pocket_e', 55, -51, 70, -35, 'slag');
floorRect('slag_pocket_nw', -50, -104, -40, -90, 'slag');
floorRect('slag_pocket_ne', 40, -104, 50, -90, 'slag');
floorRect('slag_pocket_sw', -52, 0, -44, 14, 'slag');
floorRect('slag_pocket_se', 44, 0, 52, 14, 'slag');
// Cooling slag patches (decorative, 5 cm proud of the floor).
box('slag_patch_a', -22, 0.025, -20, 14, 0.05, 10, 'cooling_slag', { blocksShots: false });
box('slag_patch_b', 24, 0.025, -34, 12, 0.05, 16, 'cooling_slag', { blocksShots: false });
box('slag_patch_c', -4, 0.025, -74, 16, 0.05, 8, 'cooling_slag', { blocksShots: false });
// Connector B, approach, extraction.
floorRect('conn_b', -4, -120, 4, -90, 'hazard');
floorRect('approach', -28, -166, 28, -120, 'concrete');
floorRect('approach_pocket_w', -42, -151, -28, -139, 'concrete');
floorRect('approach_pocket_e', 28, -151, 42, -139, 'concrete');
floorRect('extraction', -14, -275, 14, -236, 'concrete');

// ---------------------------------------------------------------------------
// Pad + yard shell
// ---------------------------------------------------------------------------

wallX('wall_pad_s', 135, -14, 14, 6, [], 'concrete');
wallZ('wall_pad_w', -14, 100, 135, 6, [], 'concrete');
wallZ('wall_pad_e', 14, 100, 135, 6, [], 'concrete');
// Yard south wall (gap to pad), north wall (main gate opening + closed exit gate).
wallX('wall_yard_s', 100, -35, 35, 6, [[-8, 8]], 'concrete');
wallX('wall_yard_n', 30, -35, 35, 6, [[-22, -8], [-4, 4]], 'concrete');
box('gate_yard', 0, 3, 30, 8, 6, 1.2, 'metal', { gateOpensAfter: 'yard', gateLocksOn: ['cinder', 'vaults'] });
// Fork: the second yard exit (west wall) onto Route 7 and the Cinder Flats.
box('gate_yard_w', -35, 3, 52, 1, 6, 10, 'metal', { gateOpensAfter: 'yard', gateLocksOn: ['slag', 'vaults'] });
// Fork: the third yard exit (east wall) down the freight stairwell to the Hydroponic Vaults.
box('gate_yard_e', 35, 3, 79, 1, 6, 10, 'metal', { gateOpensAfter: 'yard', gateLocksOn: ['slag', 'cinder'] });
// Yard west wall (outer lane opening) and east wall (lateral opening).
wallZ('wall_yard_w', -35, 30, 100, 6, [[47, 57], [62, 74]], 'concrete');
wallZ('wall_yard_e', 35, 30, 100, 6, [[48, 58], [74, 84]], 'concrete');
// Lateral pockets.
wallX('wall_ypw_n', 61, -52, -35, 6, [], 'rust');
wallX('wall_ypw_s', 75, -52, -35, 6, [], 'rust');
wallZ('wall_ypw_w', -52, 61, 75, 6, [], 'rust');
wallX('wall_ype_n', 47, 35, 52, 6, [], 'rust');
wallX('wall_ype_s', 59, 35, 52, 6, [], 'rust');
wallZ('wall_ype_e', 52, 47, 59, 6, [], 'rust');
// Main gate corridor (visible slow pack approaches down it) + connector A walls.
wallZ('wall_corr_w', -22, 8, 30, 6, [], 'rust');
wallX('wall_corr_n', 8, -22, -8, 6, [], 'rust');
box('wall_corr_e', -6, 3, 19, 4, 6, 22, 'concrete'); // thick wall x -8..-4, z 8..30
wallZ('wall_conn_a_e', 4, 0, 30, 6, [], 'concrete');
wallZ('wall_conn_a_w', -4, 0, 8, 6, [], 'concrete');

// ---------------------------------------------------------------------------
// Conveyor Loading Yard dressing: central conveyor, catwalk, three big covers
// ---------------------------------------------------------------------------

// Invisible 2.4 m housing collider (cover, not standable); the visual is six conveyor_section props.
box('conveyor_main', 0, 1.2, 65, 2.4, 2.4, 40, 'invisible');
for (let i = 0; i < 6; i++) {
  props.push({ asset: 'meshy.props.conveyor_section', pos: V(0, 0, 45 + 3.33 + i * 6.67), yaw: Math.PI / 2, height: 2.6, collider: null });
}
box('conveyor_motor_n', 0, 1.6, 43.5, 4.5, 3.2, 3, 'metal');
box('conveyor_motor_s', 0, 1.6, 86.5, 4.5, 3.2, 3, 'metal');
// Catwalk beside the belt: deck top y=3.2, ramps at both ends (25 degrees).
const DECK_Y = 3.2;
box('deck_yard', 8, DECK_Y - 0.15, 64, 4, 0.3, 32, 'metal');
ramp('ramp_yard_up', 8, 0, 86.9, 8, DECK_Y, 80, 4, 'metal');
ramp('ramp_yard_down', 8, 0, 41.1, 8, DECK_Y, 48, 4, 'metal');
for (const z of [49, 56, 64, 72, 79]) {
  box(`deck_col_w_${z}`, 6.3, 1.45, z, 0.4, 2.9, 0.4, 'metal');
  box(`deck_col_e_${z}`, 9.7, 1.45, z, 0.4, 2.9, 0.4, 'metal');
}
box('deck_rail_w', 6.05, DECK_Y + 0.5, 64, 0.1, 1, 32, 'metal', { blocksShots: false });
box('deck_rail_e', 9.95, DECK_Y + 0.5, 64, 0.1, 1, 32, 'metal', { blocksShots: false });
// Big cover A: the fuel tank. B: container stack. C: machine block.
tank(-22, 58, 6.5);
box('cover_b_container', 23, 1.6, 66, 5, 3.2, 12, 'rust', { yaw: 0.15 });
box('cover_b_top', 23.6, 3.5, 66, 4, 0.8, 8, 'rust', { yaw: 0.15 });
box('cover_c_machine', -3, 1.9, 40, 7, 3.8, 5, 'metal');
// Small cover scatter.
barricade(-8, 76, 0.3);
barricade(-12, 70, -0.5);
barricade(16, 52, 0.2);
barricade(14, 84, -0.3);
crate(-28, 84, 0.4);
crate(-26.6, 85, 0.1, 1.1);
crate(30, 46, 0.2);
pipes(-30, 44, 0.2, 3.2);
pipes(30, 90, -0.4, 3.2);
crate(-20, 94, 0.2);

// ---------------------------------------------------------------------------
// Slag Fields shell
// ---------------------------------------------------------------------------

wallX('wall_slag_s', 0, -55, 55, 6, [[-4, 4], [-52, -44], [44, 52]], 'concrete');
wallX('wall_slag_n', -90, -55, 55, 6, [[-4, 4], [-50, -40], [40, 50]], 'concrete');
box('gate_slag', 0, 3, -90, 8, 6, 1.2, 'metal', { gateOpensAfter: 'slag', gateLocksOn: ['cinder', 'vaults'] });
wallZ('wall_slag_w', -55, -90, 0, 6, [[-51, -35]], 'concrete');
wallZ('wall_slag_e', 55, -90, 0, 6, [[-51, -35]], 'concrete');
// Side pockets.
wallX('wall_spw_n', -51, -70, -55, 6, [], 'rust');
wallX('wall_spw_s', -35, -70, -55, 6, [], 'rust');
wallZ('wall_spw_w', -70, -51, -35, 6, [], 'rust');
wallX('wall_spe_n', -51, 55, 70, 6, [], 'rust');
wallX('wall_spe_s', -35, 55, 70, 6, [], 'rust');
wallZ('wall_spe_e', 70, -51, -35, 6, [], 'rust');
// Far (north) pockets.
wallZ('wall_snw_w', -50, -104, -90, 6, [], 'rust');
wallZ('wall_snw_e', -40, -104, -90, 6, [], 'rust');
wallX('wall_snw_n', -104, -50, -40, 6, [], 'rust');
wallZ('wall_sne_w', 40, -104, -90, 6, [], 'rust');
wallZ('wall_sne_e', 50, -104, -90, 6, [], 'rust');
wallX('wall_sne_n', -104, 40, 50, 6, [], 'rust');
// Rear (south) pockets.
wallZ('wall_ssw_w', -52, 0, 14, 6, [], 'rust');
wallZ('wall_ssw_e', -44, 0, 14, 6, [], 'rust');
wallX('wall_ssw_s', 14, -52, -44, 6, [], 'rust');
wallZ('wall_sse_w', 44, 0, 14, 6, [], 'rust');
wallZ('wall_sse_e', 52, 0, 14, 6, [], 'rust');
wallX('wall_sse_s', 14, 44, 52, 6, [], 'rust');
// Connector A north end into the slag field; connector B.
wallZ('wall_conn_b_w', -4, -120, -90, 6, [], 'concrete');
wallZ('wall_conn_b_e', 4, -120, -90, 6, [], 'concrete');

// ---------------------------------------------------------------------------
// Slag Fields dressing. Center lane (x -9..9) is the exposed shortcut under
// the crane; the outside paths hug x +-40 behind cover.
// ---------------------------------------------------------------------------

// Big cover: slag kettle tank, container block, gantry frame.
tank(-30, -30, 7.5);
box('cover_slag_block', 28, 2, -50, 14, 4, 6, 'rust', { yaw: 0.3 });
box('cover_slag_gantry_a', -22, 2.5, -72, 3, 5, 3, 'metal');
box('cover_slag_gantry_b', -14, 2.5, -72, 3, 5, 3, 'metal');
box('cover_slag_gantry_top', -18, 5.25, -72, 11, 0.5, 3, 'metal');
// Low obstructions (1.5 m): break shooter LOS, force routing.
for (const [x, z, w] of [[-14, -22, 6], [14, -26, 6], [-14, -58, 6], [14, -62, 6], [-36, -62, 8], [38, -18, 8], [40, -74, 8], [-40, -8, 6]] as const) {
  box(`low_${x}_${-z}`, x, 0.75, z, w, 1.5, 0.8, 'concrete');
}
barricade(-20, -12, 0.2);
barricade(22, -10, -0.4);
barricade(-46, -50, 1.4);
barricade(46, -30, 1.2);
crate(-40, -44, 0.2);
crate(41, -50, 0.5, 1.3);
pipes(-48, -20, 1.5, 3.2);
pipes(48, -66, -1.2, 3.2);
tank(36, -84, 4);
tank(-34, -84, 4);

// ---------------------------------------------------------------------------
// Relay approach shell
// ---------------------------------------------------------------------------

wallX('wall_appr_s', -120, -28, 28, 6, [[-4, 4]], 'concrete');
wallX('wall_appr_n', -166, -28, 28, 6, [[-8, 8]], 'concrete');
box('gate_approach', 0, 3, -166, 16, 6, 1.2, 'metal', { gateOpensAfter: 'approach' });
wallZ('wall_appr_w', -28, -166, -120, 6, [[-151, -139]], 'concrete');
wallZ('wall_appr_e', 28, -166, -120, 6, [[-151, -139]], 'concrete');
wallX('wall_apw_n', -151, -42, -28, 6, [], 'rust');
wallX('wall_apw_s', -139, -42, -28, 6, [], 'rust');
// (the alcove's west wall is the Route 7 exit gate, gate_cinder_x, below)
wallX('wall_ape_n', -151, 28, 42, 6, [], 'rust');
wallX('wall_ape_s', -139, 28, 42, 6, [], 'rust');
// (the east alcove's far wall is the Vaults exit gate, gate_vault_x, below)
// Approach cover and rear alcoves.
box('cover_appr_block', 0, 1.75, -142, 10, 3.5, 4, 'metal');
tank(-14, -152, 4.5);
tank(15, -130, 4.5);
barricade(-18, -135, 0.2);
barricade(18, -148, -0.3);
barricade(-6, -128, 0);
crate(20, -158, 0.3);
crate(-22, -158, -0.2);
box('alcove_rear_w', -22, 1, -126, 8, 2, 0.8, 'concrete');
box('alcove_rear_e', 22, 1, -126, 8, 2, 0.8, 'concrete');

// ---------------------------------------------------------------------------
// Relay platform: solid deck at y=3, ramp up from the approach, ramp down to
// extraction, invisible edge walls above the deck.
// ---------------------------------------------------------------------------

const PLAT_Y = 3;
ramp('ramp_relay_up', 0, 0, -165.6, 0, PLAT_Y, -172.4, 12, 'metal');
box('platform_relay', 0, PLAT_Y / 2, -204.2, 68, PLAT_Y, 63.6, 'metal');
// Solid deck either side of the ramp, out to the approach wall, so nothing falls beside it.
box('platform_relay_notch_w', -20.15, PLAT_Y / 2, -169.2, 28.3, PLAT_Y, 6.4, 'metal');
box('platform_relay_notch_e', 20.15, PLAT_Y / 2, -169.2, 28.3, PLAT_Y, 6.4, 'metal');
// Edge walls (shoulder-high rails collide, do not block shots).
box('plat_rail_w', -34.3, PLAT_Y + 1, -204.2, 0.6, 2, 63.6, 'invisible', { blocksShots: false });
box('plat_rail_e', 34.3, PLAT_Y + 1, -204.2, 0.6, 2, 63.6, 'invisible', { blocksShots: false });
box('plat_rail_sw', -20.2, PLAT_Y + 1, -166.2, 28, 2, 0.6, 'invisible', { blocksShots: false });
box('plat_rail_se', 20.2, PLAT_Y + 1, -166.2, 28, 2, 0.6, 'invisible', { blocksShots: false });
box('plat_rail_nw', -19.3, PLAT_Y + 1, -236, 29.6, 2, 0.6, 'invisible', { blocksShots: false });
box('plat_rail_ne', 19.3, PLAT_Y + 1, -236, 29.6, 2, 0.6, 'invisible', { blocksShots: false });
ramp('ramp_extract_down', 0, PLAT_Y, -236, 0, 0, -243.4, 8, 'metal');
box('rail_extract_w', -4.3, 3, -240, 0.4, 3, 8, 'invisible', { blocksShots: false });
box('rail_extract_e', 4.3, 3, -240, 0.4, 3, 8, 'invisible', { blocksShots: false });
// Extraction pad enclosure.
wallZ('wall_ext_w', -14, -275, -236, 6, [], 'concrete');
wallZ('wall_ext_e', 14, -275, -236, 6, [], 'concrete');
wallX('wall_ext_n', -275, -14, 14, 6, [], 'concrete');
// Relay platform cover.
box('relay_cover_w', -20, PLAT_Y + 1.5, -195, 6, 3, 3, 'rust');
box('relay_cover_e', 20, PLAT_Y + 1.5, -195, 6, 3, 3, 'rust');
box('relay_cover_nw', -18, PLAT_Y + 1.5, -222, 5, 3, 3, 'rust');
box('relay_cover_ne', 18, PLAT_Y + 1.5, -222, 5, 3, 3, 'rust');
box('relay_pylon_w', -8, PLAT_Y + 2, -208, 2.2, 4, 2.2, 'metal');
box('relay_pylon_e', 8, PLAT_Y + 2, -208, 2.2, 4, 2.2, 'metal');
props.push({ asset: 'meshy.props.relay_uplink', pos: V(0, PLAT_Y, -231), height: 9, collider: CYL(9, 1.2) });
props.push({ asset: 'meshy.props.relay_console', pos: V(2.2, PLAT_Y, -227.5), yaw: 0, height: 1.4, collider: BOXC(1.38, 1.4, 1.15) });
crate(-29, -185, 0.3, 1.1, PLAT_Y);
crate(29, -185, -0.3, 1.1, PLAT_Y);
crate(-30, -228, 0.5, 1.1, PLAT_Y);

// ---------------------------------------------------------------------------
// Meshy dressing: per-arena cover, lore and gate visuals
// ---------------------------------------------------------------------------

function dress(asset: string, x: number, z: number, h: number, collider: PropDef['collider'], yaw = 0, y = 0): void {
  props.push({ asset: `meshy.props.${asset}`, pos: V(x, y, z), yaw, height: h, collider });
}
// Gate visuals (colliders stay on the gate boxes so they open with the arena).
dress('blast_gate', 0, 30, 5.6, null);
dress('blast_gate', 0, -90, 5.6, null);
dress('blast_gate', -4.2, -166, 6, null);
dress('blast_gate', 4.2, -166, 6, null);
// Yard.
dress('shipping_container', -31, 38, 2.6, BOXC(4.8, 2.6, 2.6), 0.3);
dress('shipping_container', 31, 94, 2.6, BOXC(4.8, 2.6, 2.6), -0.2);
dress('forklift', 14, 88, 2.2, BOXC(2.8, 2.2, 1.2), 0.5);
dress('pallet_stack', -27, 92, 2, BOXC(0.9, 2, 0.87), 0.2);
dress('pallet_stack', -25.6, 93.4, 2, BOXC(0.9, 2, 0.87), -0.3);
dress('pallet_stack', 30, 70, 2, BOXC(0.9, 2, 0.87), 0.4);
dress('pallet_stack', -33, 52, 2, BOXC(0.9, 2, 0.87), 0);
dress('ore_hopper', -24, 42, 4, BOXC(2.26, 2, 2.25), 0);
dress('hazard_barrier', -16, 88, 0.8, BOXC(2.17, 0.8, 0.62), 0.3);
dress('hazard_barrier', 18, 78, 0.8, BOXC(2.17, 0.8, 0.62), -0.4);
dress('hazard_barrier', 20, 44, 0.8, BOXC(2.17, 0.8, 0.62), 0.1);
dress('floodlight_tower', 29, 89, 4.5, BOXC(3.1, 4.5, 1.57), 0.5);
dress('ore_sacks', -30, 34, 1.2, BOXC(1.43, 1.2, 1.07), 0.2);
dress('cable_spool', 26, 38, 1.6, BOXC(1.6, 1.6, 0.96), 0.3);
dress('valve_junction', -31, 80, 2.5, BOXC(1.55, 2.5, 1.51), 0);
// Story beats: shrine and banners by the yard entrance, fallen operator + radio on the pad.
dress('smelter_shrine', 15, 96, 2, BOXC(1.85, 2, 1.66), -0.6);
dress('smelter_banner', 11, 98.5, 4, CYL(4, 0.25));
dress('smelter_banner', 19, 94, 4, CYL(4, 0.25));
dress('fallen_operator', -9, 108, 1.2, BOXC(0.85, 1.2, 1.85), 0.4);
dress('damaged_radio', -7.6, 107, 0.5, null, 0.3);
// Slag Fields.
dress('slag_heap', -14, -44, 1.1, CYL(1.1, 1.4));
dress('slag_heap', 15, -46, 1.1, CYL(1.1, 1.4));
for (const [x, z] of [[-32, -14], [34, -12], [-26, -66], [27, -70], [-6, -16], [6, -16]] as const) dress('slag_boulder', x, z, 1.5, CYL(1.5, 0.77), x * 0.3);
dress('mine_cart', -40, -28, 1.2, BOXC(1.6, 1.2, 0.94), 0.5);
dress('mine_cart', 40, -26, 1.2, BOXC(1.6, 1.2, 0.94), -0.6);
dress('crane_hook', 3, -48, 2.5, CYL(2.5, 0.9));
dress('broken_pipe', -24, -80, 2.4, BOXC(8.2, 2.4, 2.8), 0);
dress('broken_pipe', 22, -80, 2.4, BOXC(8.2, 2.4, 2.8), 0.1);
dress('slag_ladle', -30, -52, 1.75, BOXC(2.55, 1.75, 1.82), 0.4);
dress('scaffold', 36, -30, 4, BOXC(2.52, 4, 2), 0);
dress('hazard_barrier', 6, -12, 0.8, BOXC(2.17, 0.8, 0.62), 0.2);
dress('hazard_barrier', -10, -34, 0.8, BOXC(2.17, 0.8, 0.62), 0.9);
dress('valve_junction', 20, -70, 2.5, BOXC(1.55, 2.5, 1.51), 0);
dress('ore_sacks', -40, -70, 1.2, BOXC(1.43, 1.2, 1.07), 0.3);
dress('cable_spool', 30, -8, 1.6, BOXC(1.6, 1.6, 0.96), 0.2);
dress('floodlight_tower', -50, -30, 4.5, BOXC(3.1, 4.5, 1.57), 1.2);
dress('burnt_effigy_cage', -18, -72, 1.8, null, 0, 3.2); // hangs from the gantry top frame
dress('smelter_banner', -6, -4, 4, CYL(4, 0.25));
dress('smelter_banner', 6, -4, 4, CYL(4, 0.25));
// Relay approach.
dress('antenna_array', -26, -160, 3, BOXC(1.04, 3, 1.03), 0.2);
dress('antenna_array', 26, -160, 3, BOXC(1.04, 3, 1.03), -0.2);
dress('transformer', 14, -160, 2.2, BOXC(1.77, 2.2, 1.33), 0.1);
dress('transformer', -14, -161, 2.2, BOXC(1.77, 2.2, 1.33), -0.1);
dress('cable_bundle', -6, -148, 0.75, BOXC(2.0, 0.75, 0.85), 0.5);
dress('cable_bundle', 8, -152, 0.75, BOXC(2.0, 0.75, 0.85), -0.3);
dress('server_cabinet', -27, -156, 2, BOXC(1.13, 2, 1), 0.3);
dress('server_cabinet', 27, -156, 2, BOXC(1.13, 2, 1), -0.3);
dress('sandbag_wall', -12, -146, 1.2, BOXC(2.5, 1.2, 1.15), 0.3);
dress('sandbag_wall', 12, -146, 1.2, BOXC(2.5, 1.2, 1.15), -0.3);
dress('scaffold', -20, -161, 4, BOXC(2.52, 4, 2), 0.3);
dress('floodlight_tower', 10, -122, 4.5, BOXC(3.1, 4.5, 1.57), 0.4);
dress('fallen_operator', -25, -152, 1.2, BOXC(0.85, 1.2, 1.85), -0.5);
dress('damaged_radio', -23.8, -151, 0.5, null, 0.2);
// Relay platform + extraction.
dress('lumen_growth', -28, -200, 1.5, BOXC(1.04, 1.5, 1.19), 0.5, PLAT_Y);
dress('lumen_growth', 28, -212, 1.5, BOXC(1.04, 1.5, 1.19), -0.4, PLAT_Y);
dress('lumen_growth', 6, -232, 1.5, BOXC(1.04, 1.5, 1.19), 0.9, PLAT_Y);
dress('dropship', 0, -270, 5, BOXC(9.2, 3.5, 5.6), -Math.PI / 2);
for (const [x, z] of [[-8, -248], [8, -248], [-8, -262], [8, -262]] as const) dress('landing_beacon', x, z, 1.6, CYL(1.6, 0.3));
dress('equipment_crates', -11, -252, 1, BOXC(0.94, 1, 0.81), 0.2);
dress('equipment_crates', 11, -262, 1, BOXC(0.94, 1, 0.81), -0.4);
dress('equipment_crates', -10, -265, 1, BOXC(0.94, 1, 0.81), 0.7);
// Far landmarks (no collision).
landmarks.push({ asset: 'meshy.props.cooling_tower', pos: V(-100, 0, 108), height: 55 }); // moved out of the Cinder Flats
landmarks.push({ asset: 'meshy.props.cooling_tower', pos: V(-236, 0, -70), height: 62 }); // Flats backdrop
landmarks.push({ asset: 'meshy.props.cooling_tower', pos: V(232, 0, 90), height: 45 });
landmarks.push({ asset: 'meshy.props.smelter_furnace', pos: V(222, 0, -130), height: 30 });
landmarks.push({ asset: 'meshy.props.smelter_furnace', pos: V(-115, 0, -240), height: 28 });

// ---------------------------------------------------------------------------
// Cinder Flats (branch alternative to the Slag Fields)
// ---------------------------------------------------------------------------
// Frame: x -215..-90 (east wall = refinery outer wall at x -90), z 76 (south) .. -168 (north). Route 7 enters the
// Flats from the yard's west gate at z 52 and leaves through the exit corridor at z -145. Wide ash dunes: solid
// mesas with thick walkable ramps (<= 25 deg), single-tier plateaus, long sightlines, wrecks for cover.

const CF = { x0: -215, x1: -90, zS: 76, zN: -168 };

floorRect('cinder', CF.x0, CF.zN, CF.x1, CF.zS, 'ash');
floorRect('r7_in', CF.x1, 47, -35, 57, 'asphalt');
floorRect('r7_out', CF.x1, -151, -42, -139, 'asphalt');
// Route 7 corridors (refinery perimeter walls).
wallX('wall_r7_n', 47, CF.x1, -35, 6, [], 'concrete');
wallX('wall_r7_s', 57, CF.x1, -35, 6, [], 'concrete');
wallX('wall_r7x_n', -151, CF.x1, -42, 6, [], 'concrete');
wallX('wall_r7x_s', -139, CF.x1, -42, 6, [], 'concrete');
// Refinery outer wall = the Flats' east edge, with the two Route 7 mouths.
wallZ('wall_cinder_e', CF.x1, CF.zN, CF.zS, 8, [[47, 57], [-151, -139]], 'concrete');
// Flats perimeter: tall ash cliffs (no way out, nothing to see past them).
box('cliff_cinder_w', CF.x0 - 3, 6, (CF.zN + CF.zS) / 2, 6, 12, CF.zS - CF.zN + 12, 'ash');
box('cliff_cinder_n', (CF.x0 + CF.x1) / 2, 6, CF.zN - 3, CF.x1 - CF.x0 + 12, 12, 6, 'ash');
box('cliff_cinder_s', (CF.x0 + CF.x1) / 2, 6, CF.zS + 3, CF.x1 - CF.x0 + 12, 12, 6, 'ash');
// Route 7 exit gate: the relay-approach west alcove opens onto the exit corridor once the Flats are cleared.
box('gate_cinder_x', -42, 3, -145, 1.2, 6, 12, 'metal', { gateOpensAfter: 'cinder', gateLocksOn: ['slag', 'vaults'] });
// Cracked-asphalt road decals (5 cm proud): Route 7 snaking through the Flats.
const ROAD: [number, number][] = [[-90, 52], [-112, 50], [-128, 38], [-124, 12], [-110, -14], [-124, -44], [-118, -76], [-108, -104], [-100, -132], [-94, -145]];
for (let i = 0; i + 1 < ROAD.length; i++) {
  const [ax, az] = ROAD[i]!;
  const [bx, bz] = ROAD[i + 1]!;
  const len = Math.hypot(bx - ax, bz - az);
  box(`road_r7_${i}`, (ax + bx) / 2, 0.02, (az + bz) / 2, 5, 0.04, len + 1, 'asphalt', { yaw: Math.atan2(-(bx - ax), -(bz - az)), blocksShots: false });
}

/** Dune: a solid body with a flat top at `h`, thick walkable ramps (no hollow underside) on the listed sides. */
const RAMP_RUN = 2.2; // run per metre of rise (24 degrees)
function mesa(id: string, cx: number, cz: number, w: number, d: number, h: number, sides: string): void {
  box(`dune_${id}`, cx, h / 2, cz, w, h, d, 'ash');
  const run = h * RAMP_RUN;
  const thick = h * Math.cos(Math.atan2(h, run)) + 0.15;
  if (sides.includes('n')) ramp(`ramp_${id}_n`, cx, 0, cz - d / 2 - run, cx, h, cz - d / 2, w, 'ash', thick);
  if (sides.includes('s')) ramp(`ramp_${id}_s`, cx, 0, cz + d / 2 + run, cx, h, cz + d / 2, w, 'ash', thick);
  if (sides.includes('e')) ramp(`ramp_${id}_e`, cx + w / 2 + run, 0, cz, cx + w / 2, h, cz, d, 'ash', thick);
  if (sides.includes('w')) ramp(`ramp_${id}_w`, cx - w / 2 - run, 0, cz, cx - w / 2, h, cz, d, 'ash', thick);
}
// id, cx, cz, w, d, h, ramp sides (n = toward -z, s = +z, e = +x, w = -x)
const MESAS: [string, number, number, number, number, number, string][] = [
  ['a', -150, 63, 18, 8, 2.0, 'n'],
  ['b', -180, 46, 20, 12, 3.0, 'ne'],
  ['c', -152, 24, 12, 10, 1.6, 'ns'],
  ['d', -198, 12, 14, 16, 2.4, 'e'],
  ['e', -168, -6, 14, 12, 2.8, 'es'],
  ['f', -203, -38, 12, 18, 3.0, 'e'],
  ['g', -142, -34, 10, 10, 2.0, 'nw'],
  ['h', -196, -78, 16, 12, 2.6, 'es'],
  ['i', -140, -92, 14, 10, 2.2, 'ns'],
  ['j', -172, -108, 20, 12, 3.0, 'sw'],
  ['k', -205, -134, 16, 16, 2.2, 'e'],
  ['l', -132, -140, 14, 8, 1.8, 'ns'],
  ['m', -170, -152, 24, 10, 2.8, 's'],
];
for (const m of MESAS) mesa(...m);

// Hero landmark: the Meridian freighter hull (collidable cover) mid-Flats; wrecks around it and along the road.
const wreck = (asset: string, x: number, z: number, h: number, collider: PropDef['collider'], yaw = 0, modelOffset?: PropDef['modelOffset']): void => {
  props.push({ asset, pos: V(x, 0, z), yaw, height: h, collider, modelOffset });
};
// The box is the hull; the engine sticks out behind it, high enough to walk under.
wreck('ashfall.props.meridian_freighter', -176, -58, 15, BOXC(27, 12, 12.5), 0.3, { x: 3.7, z: 0.8 });
// Crashed landers, pods and tankers.
wreck('ashfall.props.crashed_lander', -118, 38, 2.9, BOXC(5.4, 2.6, 1.8), 0.5);
wreck('ashfall.props.crashed_lander', -210, 24, 2.9, BOXC(5.4, 2.6, 1.8), 2.0);
wreck('ashfall.props.crashed_lander', -160, -96, 2.9, BOXC(5.4, 2.6, 1.8), 1.0);
wreck('ashfall.props.crashed_lander', -112, -64, 2.9, BOXC(5.4, 2.6, 1.8), -0.6);
wreck('ashfall.props.crashed_lander', -190, -122, 2.9, BOXC(5.4, 2.6, 1.8), 0.2);
wreck('ashfall.props.escape_pod', -134, 60, 2.2, BOXC(4.0, 2.2, 2.8), 0.9);
wreck('ashfall.props.escape_pod', -150, -126, 2.2, BOXC(4.0, 2.2, 2.8), -0.4);
wreck('ashfall.props.water_tanker', -124, -22, 3.4, BOXC(5.2, 3.2, 2.4), 0.2);
wreck('ashfall.props.water_tanker', -148, 6, 3.4, BOXC(5.2, 3.2, 2.4), 1.2);
wreck('ashfall.props.water_tanker', -102, -92, 3.4, BOXC(5.2, 3.2, 2.4), -0.3);
wreck('ashfall.props.fuel_station', -208, 56, 6, BOXC(7, 5, 4), 0);
wreck('ashfall.props.generator', -114, 54, 1.8, BOXC(2.3, 1.8, 1.1), 0.1);
wreck('ashfall.props.generator', -96, -128, 1.8, BOXC(2.3, 1.8, 1.1), 3.0);
wreck('ashfall.props.motorbike', -121, 46, 1.1, BOXC(1.9, 1.0, 0.6), 0.7);
wreck('ashfall.props.motorbike', -113, -52, 1.1, BOXC(1.9, 1.0, 0.6), 2.2);
wreck('ashfall.props.explosive_barrel', -128, 14, 1.1, CYL(1.1, 0.6));
wreck('ashfall.props.explosive_barrel', -129.2, 13, 1.1, CYL(1.1, 0.6));
wreck('ashfall.props.explosive_barrel', -136, -46, 1.1, CYL(1.1, 0.6));
// Meshy later-kit wrecks and rocks (promoted into public/assets/meshy/props).
wreck('meshy.props.wrecked_crawler_truck', -112, 22, 1.6, BOXC(3.0, 1.5, 1.4), 0.4);
wreck('meshy.props.wrecked_crawler_truck', -150, -14, 1.6, BOXC(3.0, 1.5, 1.4), 1.9);
wreck('meshy.props.wrecked_crawler_truck', -140, -112, 1.6, BOXC(3.0, 1.5, 1.4), -0.8);
wreck('meshy.props.wrecked_crawler_truck', -185, -90, 1.6, BOXC(3.0, 1.5, 1.4), 0.1);
wreck('meshy.props.wrecked_crawler_truck', -120, -126, 1.6, BOXC(3.0, 1.5, 1.4), 1.2);
wreck('meshy.props.burnt_hab_module', -164, 30, 2, BOXC(2.4, 2, 3.0), 0.3);
wreck('meshy.props.burnt_hab_module', -122, -86, 2, BOXC(2.4, 2, 3.0), 1.6);
wreck('meshy.props.burnt_hab_module', -186, -150, 2, BOXC(2.4, 2, 3.0), -0.2);
wreck('meshy.props.burnt_hab_module', -204, 50, 2, BOXC(2.4, 2, 3.0), 2.4);
for (const [x, z, y] of [[-100, 30, 0], [-132, -6, 0], [-156, -72, 0], [-110, -116, 0], [-186, 28, 0], [-200, -96, 0], [-150, 44, 0], [-128, -150, 0]] as const) {
  wreck('meshy.props.ash_dune_rock', x, z + y, 2.5, CYL(2.5, 2.0), x * 0.7);
}
for (const [x, z, yaw] of [[-106, 44, 0.3], [-134, 26, 1.1], [-100, -34, -0.4], [-100, -78, 0.7], [-162, -22, 1.6], [-138, -106, 0.2]] as const) {
  wreck('meshy.props.broken_pylon', x, z, 0.88, BOXC(3.6, 0.8, 1.4), yaw);
}
for (const [x, z, yaw] of [[-96, 41, 0.0], [-98, -138, Math.PI], [-126, 44, 0.8], [-120, -3, -0.5], [-104, -62, 0.4]] as const) {
  wreck('meshy.props.road_sign_post', x, z, 3, CYL(3, 0.25), yaw);
}
// Ground clutter (no collision): deterministic scatter off the road.
{
  let seed = 90210;
  const rnd = (): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
    return (seed >>> 0) / 4294967296;
  };
  const clutter = ['ashfall.env.moon_rock_a', 'ashfall.env.moon_rock_b', 'ashfall.env.moon_rock_c', 'ashfall.env.debris_rock', 'ashfall.env.old_tyre', 'ashfall.env.wheel_rim', 'ashfall.env.jerrycan'];
  const heights = [0.6, 0.6, 0.6, 0.4, 0.9, 0.7, 0.5];
  for (let i = 0; i < 44; i++) {
    const x = CF.x0 + 6 + rnd() * (CF.x1 - CF.x0 - 14);
    const z = CF.zN + 8 + rnd() * (CF.zS - CF.zN - 16);
    const k = Math.floor(rnd() * clutter.length);
    const onMesa = MESAS.some(([, cx, cz, w, d, h]) => Math.abs(x - cx) < w / 2 + h * RAMP_RUN + 1 && Math.abs(z - cz) < d / 2 + h * RAMP_RUN + 1);
    if (onMesa) continue;
    props.push({ asset: clutter[k]!, pos: V(x, 0, z), yaw: rnd() * 6.28, height: heights[k]!, collider: null });
  }
}
// Road gate dressing + the freighter's rear approach.
dress('blast_gate', -35, 52, 5.6, null, Math.PI / 2);
dress('blast_gate', -42, -145, 5.6, null, Math.PI / 2);

// ---------------------------------------------------------------------------
// Hydroponic Vaults (third branch alternative): an interior. Floor y = 0, roofed everywhere.
//   freight stairwell x 35..84, z 74..84 (roof 6)
//   A  Seed Nursery  x 84..132,  z 48..96     (roof 12)   entry hall, Splicer rack spot
//      short link     x 100..120, z 38..48     (roof 7)    ARENA TRIGGER
//   B  Great Farm    x 84..168,  z -62..38    (roof 13)   the fight: rack rows, channels, galleries, 4 bay doors
//      short link     x 102..126, z -80..-62   (roof 7)
//   C  Pump Hall     x 84..152,  z -152..-80  (roof 12)   tanks, supply cache
//   exit corridor    x 42..84,  z -151..-139  (roof 6) -> gate_vault_x -> relay approach east alcove
// ---------------------------------------------------------------------------

/** [from, to, doorHeight]: an opening in an interior wall, closed again above `doorHeight`. */
type Door = [number, number, number];
/** Interior wall along X (`axis` 'x', at z = `at`) or along Z (`axis` 'z', at x = `at`) with lintelled doors. */
function vaultWall(id: string, axis: 'x' | 'z', at: number, a: number, b: number, h: number, doors: Door[] = []): void {
  const piece = (pid: string, from: number, to: number, y0: number, y1: number): void => {
    const c = (from + to) / 2;
    if (axis === 'x') box(pid, c, (y0 + y1) / 2, at, to - from, y1 - y0, 1, 'vault_wall');
    else box(pid, at, (y0 + y1) / 2, c, 1, y1 - y0, to - from, 'vault_wall');
  };
  segments(a, b, doors.map(([g0, g1]) => [g0, g1] as Gap)).forEach(([f, t], i) => piece(`wall_vault_${id}_${i}`, f, t, 0, h));
  doors.forEach(([g0, g1, dh], i) => {
    if (dh < h) piece(`wall_vault_${id}_lintel${i}`, g0, g1, dh, h);
  });
}
/** Ceiling slab (a real collider) whose underside is at `h`. */
function vaultRoof(id: string, x0: number, z0: number, x1: number, z1: number, h: number): void {
  box(`ceil_vault_${id}`, (x0 + x1) / 2, h + 0.3, (z0 + z1) / 2, x1 - x0, 0.6, z1 - z0, 'vault_roof');
}
/** Flat decal on the floor (moss, roots, shallow water): walked over, ignored by shots and nav. */
function vaultPatch(id: string, mat: SurfaceMat, x: number, z: number, w: number, d: number, y = 0.025, yaw = 0): void {
  box(`patch_vault_${id}`, x, y, z, w, 0.05, d, mat, { blocksShots: false, yaw });
}

// Floors.
floorRect('vault_stair', 35, 74, 84, 84, 'overgrown');
floorRect('vault_a', 84, 48, 132, 96, 'tiles');
floorRect('vault_link_ab', 100, 38, 120, 48, 'grate');
floorRect('vault_b', 84, -62, 168, 38, 'soil');
floorRect('vault_bay_w1', 74, 20, 84, 30, 'grate');
floorRect('vault_bay_w2', 74, -50, 84, -40, 'grate');
floorRect('vault_bay_e1', 168, 20, 178, 30, 'grate');
floorRect('vault_bay_e2', 168, -50, 178, -40, 'grate');
floorRect('vault_link_bc', 102, -80, 126, -62, 'grate');
floorRect('vault_c', 84, -152, 152, -80, 'tiles');
floorRect('vault_exit', 42, -151, 84, -139, 'overgrown');

// Stairwell from the yard.
vaultWall('st_n', 'x', 73.5, 35.5, 84, 6);
vaultWall('st_s', 'x', 84.5, 35.5, 84, 6);
vaultRoof('stair', 35, 73, 84, 85, 6);
// Dogleg: two overlapping baffle walls, so the interior is not seen from the yard until you are on the stairs.
box('wall_vault_st_baffle_a', 50, 3, 77.25, 1, 6, 6.5, 'vault_wall'); // way past: z 80.5..84
box('wall_vault_st_baffle_b', 62, 3, 80.75, 1, 6, 6.5, 'vault_wall'); // way past: z 74..77.5
// Hall A.
vaultWall('a_w', 'z', 84, 48, 96.5, 12, [[74, 84, 6]]);
vaultWall('a_e', 'z', 132, 48, 96.5, 12);
vaultWall('a_s', 'x', 96, 84, 132, 12);
vaultWall('a_n', 'x', 48, 84, 132, 12, [[100, 120, 7]]);
vaultRoof('a', 83.5, 47.5, 132.5, 96.5, 12);
// Link A-B.
vaultWall('ab_w', 'z', 99.5, 38.5, 47.5, 7);
vaultWall('ab_e', 'z', 120.5, 38.5, 47.5, 7);
vaultRoof('link_ab', 99, 38.5, 121, 47.5, 7);
// Hall B, the Great Farm, with four seed-lock bays.
vaultWall('b_s', 'x', 38, 83.5, 168.5, 13, [[100, 120, 7]]);
vaultWall('b_n', 'x', -62, 83.5, 168.5, 13, [[102, 126, 7]]);
vaultWall('b_w', 'z', 84, -61.5, 37.5, 13, [[20, 30, 3.6], [-50, -40, 3.6]]);
vaultWall('b_e', 'z', 168, -61.5, 37.5, 13, [[20, 30, 3.6], [-50, -40, 3.6]]);
vaultRoof('b', 83.5, -62.5, 168.5, 38.5, 13);
for (const [id, x0, x1, z0] of [['w1', 74, 83.5, 20], ['w2', 74, 83.5, -50], ['e1', 168.5, 178, 20], ['e2', 168.5, 178, -50]] as const) {
  vaultWall(`bay_${id}_n`, 'x', z0 - 0.5, x0, x1, 4.2);
  vaultWall(`bay_${id}_s`, 'x', z0 + 10.5, x0, x1, 4.2);
  vaultWall(`bay_${id}_back`, 'z', id.startsWith('w') ? x0 - 0.5 : x1 + 0.5, z0 - 1, z0 + 11, 4.2);
  vaultRoof(`bay_${id}`, x0, z0 - 1, x1, z0 + 11, 4.2);
}
// Link B-C.
vaultWall('bc_w', 'z', 101.5, -79.5, -62.5, 7);
vaultWall('bc_e', 'z', 126.5, -79.5, -62.5, 7);
vaultRoof('link_bc', 101, -79.5, 127, -62.5, 7);
// Hall C, the Pump Hall.
vaultWall('c_s', 'x', -80, 83.5, 152.5, 12, [[102, 126, 7]]);
vaultWall('c_n', 'x', -152.5, 83.5, 152.5, 12);
vaultWall('c_w', 'z', 84, -152, -80.5, 12, [[-151, -139, 6]]);
vaultWall('c_e', 'z', 152, -152, -80.5, 12);
vaultRoof('c', 83.5, -153, 152.5, -79.5, 12);
// Exit corridor to the refinery (the approach's east alcove).
vaultWall('x_n', 'x', -151.5, 42.5, 83.5, 6);
vaultWall('x_s', 'x', -138.5, 42.5, 83.5, 6);
vaultRoof('exit', 42, -152, 83.5, -138, 6);
box('gate_vault_x', 42, 3, -145, 1.2, 6, 12, 'metal', { gateOpensAfter: 'vaults', gateLocksOn: ['slag', 'cinder'] });

// Great Farm galleries: a deck along each side wall (top 4.8 m) with a ramp at both ends, joined by a catwalk.
// The underside (4.5 m) must clear the Vault Matriarch (4.2 m), or the catwalk cuts the hall in two for her.
const VD = 4.8;
for (const [side, x, inner] of [['w', 87, 89.5], ['e', 165, 162.5]] as const) {
  box(`deck_vault_${side}`, x, VD - 0.15, -9, 5, 0.3, 34, 'grate');
  ramp(`ramp_vault_${side}_n`, x, 0, -35, x, VD, -26, 5, 'grate');
  ramp(`ramp_vault_${side}_s`, x, 0, 17, x, VD, 8, 5, 'grate');
  for (const z of [-23, -15, -3, 5]) box(`col_vault_${side}_${z}`, inner - (side === 'w' ? 0.4 : -0.4), (VD - 0.3) / 2, z, 0.4, VD - 0.3, 0.4, 'metal');
  // Inner rails, open where the catwalk joins.
  box(`rail_vault_${side}_n`, inner, VD + 0.5, -18.25, 0.1, 1, 15.5, 'invisible', { blocksShots: false });
  box(`rail_vault_${side}_s`, inner, VD + 0.5, 0.25, 0.1, 1, 15.5, 'invisible', { blocksShots: false });
}
box('deck_vault_cross', 126, VD - 0.15, -9, 73, 0.3, 3, 'grate');
box('rail_vault_cross_n', 126, VD + 0.5, -10.45, 73, 1, 0.1, 'invisible', { blocksShots: false });
box('rail_vault_cross_s', 126, VD + 0.5, -7.55, 73, 1, 0.1, 'invisible', { blocksShots: false });
for (const x of [100, 114, 138, 152]) box(`col_vault_cross_${x}`, x, (VD - 0.3) / 2, -9, 0.5, VD - 0.3, 0.5, 'metal');

// Irrigation channels down the farm and across the nursery (shallow: decals only).
vaultPatch('chan_w', 'water', 110, -12, 3, 92, 0.035);
vaultPatch('chan_e', 'water', 142, -12, 3, 92, 0.035);
vaultPatch('chan_a', 'water', 108, 62, 40, 3, 0.035);
vaultPatch('chan_c', 'water', 118, -116, 3, 56, 0.035);
for (const [id, x, z] of [['w1', 110, 16], ['w2', 110, -38], ['e1', 142, 16], ['e2', 142, -38]] as const) vaultPatch(`bridge_${id}`, 'grate', x, z, 3.6, 3, 0.06);
// Overgrowth underfoot.
for (const [i, [mat, x, z, w, d, yaw]] of ([
  ['moss', 92, 42, 14, 9, 0.3], ['moss', 158, -54, 16, 12, -0.4], ['moss', 160, 30, 12, 10, 0.2], ['roots', 96, -52, 18, 12, 0.5],
  ['roots', 152, -20, 10, 14, 0.2], ['moss', 90, 8, 9, 14, -0.2], ['moss', 126, 88, 9, 10, 0.4], ['roots', 90, 90, 8, 9, -0.3],
  ['moss', 142, -140, 14, 14, 0.1], ['roots', 94, -100, 12, 16, -0.5], ['infested', 138, -96, 14, 10, 0.3],
] as const).entries()) vaultPatch(`growth${i}`, mat, x, z, w, d, 0.02 + (i % 3) * 0.004, yaw);

// Grow-rack rows (cover lines). Racks are 1.94 m wide at 2.6 m tall; each row runs along Z.
function rackRow(x: number, z0: number, n: number, wilt = true): void {
  for (let i = 0; i < n; i++) {
    const tall = i % 3 === 1; // taller overgrown racks break up the row's silhouette
    const wilted = wilt && i % 4 === 2; // failed crops, so the farm rows do not read as one stamp
    const h = tall ? 3.2 : wilted ? 3 : 2.6;
    props.push({ asset: `meshy.props.${tall ? 'overgrown_rack_tall' : wilted ? 'grow_rack_wilted' : 'grow_rack'}`, pos: V(x, 0, z0 + i * 1.94), yaw: Math.PI / 2, height: h, collider: BOXC(1.94, h, 0.9) });
  }
}
// Great Farm: the centre aisle (x 120..132) stays open end to end; cross aisles at z -22..-4 and around z 8.
for (const x of [98, 116, 136, 154]) {
  rackRow(x, -46, 7);
  rackRow(x, 8, 6);
}
for (const x of [104, 148]) rackRow(x, -24, 5);
// Nursery: two short rows either side of the way through.
rackRow(94, 54, 4, false); // the nursery keeps to two rack kinds (draw-call budget)
rackRow(124, 56, 5, false);
rackRow(124, 78, 5, false);
// Overhead grow lamps above the rows and aisles (non-colliding).
for (const [x, z] of [[98, -40], [98, 14], [116, -40], [116, 14], [136, -40], [136, 14], [154, -40], [154, 14], [126, 22], [104, -18], [148, -18]] as const) {
  props.push({ asset: 'meshy.props.lamp_array', pos: V(x, 6.4, z), yaw: Math.PI / 2, height: 1.5, collider: null });
}
for (const [x, z] of [[96, 62], [120, 62], [108, 82], [100, -98], [136, -98], [100, -134], [136, -134]] as const) {
  props.push({ asset: 'meshy.props.lamp_array', pos: V(x, 6.4, z), yaw: 0, height: 1.5, collider: null });
}
// Pump Hall: tank farm cover; tanks in the nursery corners.
const RUPTURED = new Set(['99,-96', '137,-108', '99,-126', '134,-130', '163,-56', '163,34']);
const tankKind = (x: number, z: number): string => (RUPTURED.has(`${x},${z}`) ? 'meshy.props.ruptured_tank' : 'meshy.props.irrigation_tank');
for (const [x, z] of [[96, -96], [99, -96], [134, -108], [137, -108], [96, -126], [99, -126], [134, -130], [137, -130], [145, -88], [88, -131]] as const) {
  props.push({ asset: tankKind(x, z), pos: V(x, 0, z), yaw: x * 0.7, height: 3.4, collider: CYL(3.4, 0.95) });
}
for (const [x, z] of [[88, 92], [128, 92], [90, -56], [163, -56], [163, 34]] as const) {
  props.push({ asset: tankKind(x, z), pos: V(x, 0, z), yaw: z, height: 3.4, collider: CYL(3.4, 0.95) });
}
// Infested planters: knee-high cover in the aisles and along the walls.
for (const [x, z, yaw] of [
  [122, 4, 0.2], [131, -30, -0.3], [121, -52, 0.4], [106, 32, 0], [146, 32, 0.1], [92, -34, 1.6], [160, -36, 1.5], [92, 70, 1.6], [116, 90, 0.2],
  [110, -92, 0.5], [128, -118, -0.4], [108, -146, 0], [146, -118, 1.6], [88, -112, 1.5],
] as const) {
  props.push({ asset: 'meshy.props.infested_planter', pos: V(x, 0, z), yaw, height: 0.9, collider: BOXC(2.66, 0.9, 1.13) });
}
// Lumen growth bursting out of corners.
for (const [x, z, h] of [
  [86.5, -59, 2.6], [165.5, -59, 3], [165.5, 35, 2.2], [86.5, 35, 2], [86, 50, 1.8], [130, 50, 2.2], [86, -82.5, 2], [150, -150, 3], [150, -83, 2.2],
] as const) {
  props.push({ asset: 'meshy.props.lumen_growth', pos: V(x, 0, z), yaw: x + z, height: h, collider: CYL(h, h * 0.35) });
}
// Sealed vault doors: the yard exit, the refinery exit, and the four seed-lock bays.
dress('vault_door', 35, 79, 6, null, -Math.PI / 2); // front faces the yard
dress('vault_door', 42, -145, 6, null, Math.PI / 2);
dress('vault_door', 41.35, -145, 6, null, -Math.PI / 2); // the same gate from the refinery side
for (const [x, z] of [[74.6, 25], [74.6, -45], [177.4, 25], [177.4, -45]] as const) dress('vault_door', x, z, 3.4, null, Math.PI / 2);

// Ashfall set dressing: spore pods on their vents, feeders, stim pylons at the doors, pipework, valves, lamps.
{
  const put = (asset: string, x: number, z: number, h: number, collider: PropDef['collider'], yaw = 0): void => {
    props.push({ asset: `ashfall.props.${asset}`, pos: V(x, 0, z), yaw, height: h, collider });
  };
  for (const [x, z] of [[91, 33], [161, 32], [147, -146], [89, -90]] as const) put('spore_feeder', x, z, 2.4, CYL(2.4, 1.3), z);
  for (const [x, z] of [[97, 36], [123, 36], [100, -60], [128, -60], [100, -82], [128, -82]] as const) put('stim_pylon', x, z, 2.6, CYL(2.6, 0.32));
  for (const [x, z, yaw] of [
    [96, 94.7, 0], [120, 94.7, 0], [92, 36.7, 0], [158, 36.7, 0], [94, -60.7, 0], [156, -60.7, 0],
    [106, -151, 0], [132, -151, 0], [150.8, -100, Math.PI / 2], [150.8, -120, Math.PI / 2], [130.8, 90, Math.PI / 2],
  ] as const) put('pipe_section', x, z, 1.2, BOXC(6, 1.2, 1.11), yaw);
  for (const [x, z, yaw] of [[94, 49.2, 0], [134, -80.9, Math.PI], [85, -135, Math.PI / 2], [85, 66, Math.PI / 2]] as const)
    put('control_terminal', x, z, 1.6, BOXC(0.88, 1.6, 0.68), yaw);
  for (const [x, z, yaw] of [[130.6, 66, -Math.PI / 2], [150.6, -138, -Math.PI / 2], [85.4, -12, Math.PI / 2], [166.6, -4, -Math.PI / 2]] as const)
    put('coolant_valve', x, z, 1.4, BOXC(1.23, 1.4, 1.67), yaw);
  for (const [x, z] of [
    [48, 74.8], [70, 83.2], [54, -150.2], [72, -139.8], [101, 39], [119, 47], [103, -78.6], [125, -63.4],
    [85.2, 95.2], [130.8, 49.2], [85.2, -81.2], [150.8, -151.2],
  ] as const) put('emergency_light', x, z, 3.2, CYL(3.2, 0.25));
}

// ---------------------------------------------------------------------------
// Vaults set dressing (assets-src/meshy/manifest-vaults.json). Models face +Z; long pieces run along X.
// Everything sits inside the Vaults arena bounds, so it loads with that branch only.
// ---------------------------------------------------------------------------
{
  const N = 0, S = Math.PI, W = Math.PI / 2, E = -Math.PI / 2; // yaw of a piece on that wall (N = the -z wall)
  /** Wall bay kinds: [asset, width, depth] at height 5.2. */
  const BAY = { d: ['wall_duct_bay', 7.09, 0.82], b: ['wall_breach_bay', 8.57, 1.49], g: ['wall_grow_bay', 6.28, 1.59], f: ['wall_fan_bay', 5.95, 1.68], s: ['wall_seed_bay', 5.17, 1.63] } as const;
  /** Bays against the wall face at `face` (x for W/E, z for N/S). Raised rows (y > 0) need no collider. */
  const bays = (yaw: number, face: number, list: readonly (readonly [keyof typeof BAY, number])[], h = 5.2, y = 0): void => {
    for (const [k, along] of list) {
      const [asset, width, depth] = BAY[k];
      const f = h / 5.2;
      const off = face + (yaw === N || yaw === W ? 1 : -1) * (depth * f * 0.5 - 0.04);
      const sideWall = yaw === W || yaw === E;
      dress(asset, sideWall ? off : along, sideWall ? along : off, h, y > 0 ? null : BOXC(width * f, h, depth * f), yaw, y);
    }
  };
  // Seed Nursery.
  bays(S, 95.5, [['g', 90], ['s', 99], ['b', 109], ['g', 118.5], ['d', 126.8]]);
  bays(E, 131.5, [['d', 55], ['g', 65.5], ['b', 76], ['s', 87]]);
  bays(W, 84.5, [['s', 54], ['g', 63], ['d', 90]]);
  bays(N, 48.5, [['d', 92], ['g', 125.5]]);
  bays(S, 95.5, [['d', 94.5], ['d', 112], ['d', 122]], 5.2, 5.6);
  bays(E, 131.5, [['d', 60], ['d', 82]], 5.2, 5.6);
  // Links.
  for (const z of [43]) { bays(W, 100, [['d', z]]); bays(E, 120, [['d', z]]); }
  bays(W, 102, [['b', -71]]);
  bays(E, 126, [['d', -71]]);
  // Great Farm: a ground row, a low row under the galleries and a high row near the roof.
  bays(S, 37.5, [['d', 92], ['g', 128.5], ['s', 137], ['b', 146.5], ['f', 156]]);
  bays(N, -61.5, [['f', 92], ['d', 143], ['b', 152.5], ['g', 162]]); // the water wheel stands at x 133
  for (const [yaw, face] of [[W, 84.5], [E, 167.5]] as const) {
    bays(yaw, face, [['g', 33.8], ['b', -55.8]]);
    bays(yaw, face, [['d', -19], ['b', -9], ['d', 1]], 4.4);
    bays(yaw, face, [['f', -54], ['d', -20], ['f', 2], ['s', 30]], 5.2, 6.4);
  }
  bays(S, 37.5, [['f', 92], ['d', 110], ['f', 128], ['b', 147], ['s', 162]], 5.2, 6.4);
  bays(N, -61.5, [['d', 92], ['f', 110], ['b', 130], ['s', 148], ['f', 162]], 5.2, 6.4);
  // Pump Hall.
  bays(W, 84.5, [['d', -88], ['b', -100], ['g', -112], ['d', -124]]);
  bays(E, 151.5, [['d', -90], ['b', -114], ['f', -130], ['d', -143]]);
  bays(N, -151.5, [['d', 92], ['g', 103], ['g', 137]]);
  bays(S, -80.5, [['d', 93], ['g', 136], ['d', 145.5]]);
  bays(W, 84.5, [['d', -94], ['d', -118]], 5.2, 5.6);
  bays(E, 151.5, [['f', -124]], 5.2, 5.6);
  bays(N, -151.5, [['f', 96], ['f', 140]], 5.2, 5.6);

  // Ceiling: girders wrapped in roots and duct runs, end to end across each hall (no colliders, 2.4 m deep).
  const ceiling = (z: number, x0: number, x1: number, roof: number): void => {
    const n = Math.round((x1 - x0) / 9);
    for (let i = 0; i < n; i++) {
      const duct = (i + Math.round(Math.abs(z))) % 4 === 2;
      dress(duct ? 'ceiling_duct_cluster' : 'ceiling_beam_roots', x0 + ((i + 0.5) * (x1 - x0)) / n, z, 2.4, null, i % 2 ? Math.PI : 0, roof - 2.4);
    }
  };
  for (const z of [-44, -10, 24]) ceiling(z, 84.5, 167.5, 13);
  for (const z of [62, 82]) ceiling(z, 84.5, 131.5, 12);
  for (const z of [-96, -134]) ceiling(z, 84.5, 151.5, 12);
  // Hanging vines (visual only; the lowest tip stays well above head height).
  for (const [x, z, roof] of [
    [95, -30, 13], [120, -32, 13], [133, -20, 13], [157, -28, 13], [104, 22, 13], [140, 14, 13], [160, 4, 13], [92, -6, 13], [122, -54, 13],
    [150, -52, 13], [130, 30, 13], [93, 58, 12], [118, 66, 12], [106, 90, 12], [128, 76, 12], [98, -104, 12], [122, -100, 12], [142, -138, 12], [106, -142, 12],
  ] as const) dress('hanging_vines', x, z, 4, null, x + z, roof - 4);

  // The Great Farm's mother root: only the trunk collides; aisles stay open all round it.
  dress('great_root', 126, -25, 12.8, CYL(10, 1.9));
  // Freight lift frame just inside the stair door ("down to level -3"); the posts collide, the passage is open.
  dress('lift_cage', 86.6, 78, 7, null, W);
  for (const [i, z] of [75.8, 80.2].entries()) box(`col_vault_lift_${i}`, 86.6, 2.5, z, 1.2, 5, 0.8, 'invisible');
  // Hall landmarks: the cracked seed dome (nursery), the irrigation wheel and two lamp rigs (farm), the valve
  // manifolds standing in floodwater (pumps). Rigs hang from the roof, their undersides well above the galleries.
  dress('seed_dome', 111, 76, 4.4, CYL(4.4, 2.6));
  for (const [x, z] of [[93.5, 93], [123, 70], [87, 63]] as const) dress('germination_tanks', x, z, 2.8, BOXC(2, 2.8, 1.7), x > 100 ? E : W);
  dress('irrigation_wheel', 133, -56.2, 8, BOXC(8, 3, 4));
  for (const z of [12, -42]) dress('lamp_rig', 126, z, 4.5, null, z, 8.5);
  dress('pump_manifold', 120, -150.95, 7, BOXC(11.3, 7, 2), N);
  dress('pump_manifold', 150.6, -101, 6, BOXC(9.7, 6, 1.8), E);
  vaultPatch('flood_n', 'water', 120, -144.5, 18, 9, 0.018);
  vaultPatch('flood_e', 'water', 146, -101, 7, 13, 0.019);
  for (const [x, z, yaw] of [[87, -104, W], [148.5, -134, E], [93, -83, S], [141, -83, S], [110.5, -149.5, N], [130, -149.5, N]] as const) {
    dress('standpipe_cluster', x, z, 4.2, BOXC(1.7, 4.2, 1), yaw);
  }
  // Open airlocks just inside the stair (below the yard gate) and before gate_vault_x. The models are sunk so
  // the sill is flush; the colliders are the two jambs and the swung door leaf, leaving a 2.6 m way through.
  const airlock = (id: string, x: number, z: number, dir: 1 | -1): void => {
    dress('vault_airlock', x, z, 6, null, (dir * Math.PI) / 2, -0.45);
    // local (x, z) of the model -> world, for yaw +-90 degrees
    const at = (part: string, lx: number, lz: number, w: number, d: number): void =>
      void box(`col_vault_airlock_${id}_${part}`, x + dir * lz, 2.75, z - dir * lx, d, 5.5, w, 'invisible');
    at('a', -3.2, -1.55, 2.6, 1.3);
    at('b', 3, -1.55, 3.1, 1.3);
    at('leaf', -2.4, 0.45, 2.2, 2.7);
  };
  airlock('stair', 39.5, 79.3, -1);
  airlock('exit', 46.5, -144.9, 1);
  // Pump Hall centrepiece and machinery.
  dress('pump_turbine', 134, -120, 7.5, CYL(6, 3.3));
  for (const [x, z, yaw] of [[90, -118, W], [145, -112, E], [139, -146, 0]] as const) dress('drain_grate_pump', x, z, 2.4, BOXC(4.6, 2, 1.6), yaw);

  // Support columns up to the roof.
  for (const [x, z, h] of [
    [106, 28, 13], [146, 28, 13], [108, -55, 13], [144, -55, 13], [97, 87, 12], [119, 87, 12], [100, -112, 12], [137, -90, 12], [126, -140, 12],
  ] as const) dress('support_column', x, z, h, BOXC(1.6, h, 1.6));

  // Cover: planting beds (1 m, shoot over) and tall racks (break sight lines).
  for (const [x, z, yaw] of [
    [103, 1, 0], [149, 1, 0], [141, 28, 0], [104, -33, W], [148, -33, W], [112, -56, 0], [141, -56, 0],
    [100, 64, W], [100, 84, W], [116, 82, 0], [122, -92, 0], [100, -120, W], [122, -126, 0], [143, -92, W],
  ] as const) dress('planting_bed', x, z, 1.3, BOXC(4, 1.05, 1.3), yaw);
  for (const [x, z, yaw] of [
    [111, -33, 0], [141, -33, 0], [101, 27, W], [151, 27, W], [105, -103, 0], [141, -135, 0], [108, 90, 0],
  ] as const) {
    for (const k of [-0.9, 0.9]) dress('overgrown_rack_tall', x + Math.cos(yaw) * k, z - Math.sin(yaw) * k, 3.2, BOXC(1.55, 3.2, 0.95), yaw);
  }

  // Nursery: lab benches, cryo storage, specimen vats.
  for (const [x, z, yaw] of [[104, 92.4, S], [124, 92.4, S], [127.6, 71, E], [89, 68, W], [97, 52, N], [123, 52, N]] as const) {
    dress('lab_bench', x, z, 1.8, BOXC(2.1, 1.05, 1.1), yaw);
  }
  for (const [x, z, yaw] of [[128.6, 60, E], [128.6, 63, E], [128.6, 82, E], [88, 56, W], [88, 59, W]] as const) {
    dress('cryo_seed_unit', x, z, 2.3, BOXC(2, 2.3, 1.5), yaw);
  }
  for (const [x, z] of [[89, 89], [127, 54], [96, -57], [157, 33], [147, -85]] as const) dress('specimen_vat', x, z, 3.6, CYL(3.6, 0.9), x);

  // Overgrowth underfoot (visual only): root mounds along the walls and round the mother root, pods in the corners.
  for (const [x, z, h] of [
    [121.5, -22, 0.8], [130.5, -28, 1], [127, -30.5, 0.7], [87, -58, 1.2], [165, -58, 1], [87, 34, 0.9], [164, 12, 0.8], [87, -30, 0.9],
    [86.5, 93, 0.9], [129, 93.5, 0.8], [87, -83, 1], [149, -149, 1.1], [149, -83, 0.8], [130, -124, 0.8], [116, -60, 0.6],
  ] as const) dress('root_mound', x, z, h, null, x + z);
  for (const [x, z, h] of [
    [123, -21, 1.3], [129.5, -22.5, 1], [88, -53, 1.4], [163, -59, 1.1], [88, 36, 1.1], [165, -34, 1.2], [112, 93, 1], [130, 47, 0.9],
    [85.8, -137, 1.2], [149.5, -108, 1.1], [130, -115.5, 1.2], [96, -150, 0.9], [122, 36, 0.9],
  ] as const) dress('lumen_pod_cluster', x, z, h, null, x * 0.7);

  // Blast frames round the four seed-lock openings (the posts collide; the lane through stays 5 m wide).
  for (const [x, z, yaw] of [[85.3, 25, W], [85.3, -45, W], [166.7, 25, E], [166.7, -45, E]] as const) {
    dress('seed_lock_arch', x, z, 5.5, null, yaw);
    for (const k of [-3.2, 3.2]) box(`col_vault_lock_${x}_${z}_${k}`, x, 2, z + k, 1.6, 4, 1, 'invisible');
  }
  // Roots climbing the bare stretches of wall.
  for (const [x, z, yaw] of [
    [122.8, 36.2, S], [98, -60.2, N], [97, 49.8, N], [86, -151, N], [149, -151, N], [85.8, -131.5, W], [150.2, -136.5, E],
  ] as const) dress('wall_vine_growth', x, z, 7, CYL(4, 1.1), yaw);
  // Infected crop beds in the soil (shin high, walked over) and collapsed ceiling heaps (low cover).
  for (const [x, z] of [[106, -40], [103.5, 14], [148.5, 14], [161, 15], [93, -13], [159, -17], [129, -44], [147, -41], [95, 30], [158, -5]] as const) {
    dress('crop_patch', x, z, 0.55, null, (Math.round(x + z) % 2) * W);
  }
  for (const [x, z] of [[108.5, -19], [140, 4], [157, -31], [104, -90], [146, -106], [120.5, 90]] as const) dress('ceiling_debris', x, z, 1.2, CYL(1, 1.2), x);

  // Gallery girders and railings along every rail (the rail boxes above are the colliders; visual only).
  // The girders hang from y 4.3: above the Vault Matriarch's head (4.2 m).
  const girders = (x0: number, z0: number, x1: number, z1: number): void => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.round(len / 3.15);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      dress('gallery_girder', x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, 1.25, null, x0 === x1 ? W : 0, VD - 0.5);
    }
  };
  for (const x of [89.5, 162.5]) {
    girders(x, -26, x, -10.5);
    girders(x, -7.5, x, 8);
  }
  girders(89.5, -10.45, 162.5, -10.45);
  girders(89.5, -7.55, 162.5, -7.55);

  // The freight stair down from the yard (x 35..84, z 74..84) and the exit corridor to gate_vault_x
  // (x 42..84, z -151..-139). Wall bays stay clear of the baffles' ways past; nothing solid stands in the route.
  bays(N, 74, [['d', 41.5], ['g', 55.5], ['d', 77]], 4.6);
  bays(S, 84, [['g', 42.5], ['d', 57], ['b', 70], ['d', 78.5]], 4.6);
  bays(N, -151, [['d', 48], ['g', 62.5], ['d', 78]], 4.6);
  bays(S, -139, [['b', 49], ['d', 63], ['g', 81]], 4.6);
  // Low ceiling runs and a few trailing roots (lowest tips about 3.6 m).
  for (const [z, x0, x1] of [[79, 36, 83.5], [-145, 43, 83.5]] as const) {
    for (let i = 0; i < 7; i++) {
      dress(i % 3 === 1 ? 'ceiling_duct_cluster' : 'ceiling_beam_roots', x0 + ((i + 0.5) * (x1 - x0)) / 7, z, 1.9, null, i % 2 ? S : N, 4.1);
    }
  }
  for (const [x, z] of [[44, 82], [57.5, 76], [74, 81.5], [67, -148], [52, -142]] as const) dress('hanging_vines', x, z, 2.4, null, x, 3.6);
  // The exit frames the way back up: a blast frame before the gate (posts collide, 5 m passage).
  dress('seed_lock_arch', 70, -145, 5.5, null, W);
  for (const k of [-3.2, 3.2]) box(`col_vault_exit_arch_${k}`, 70, 2, -145 + k, 1, 4, 1.6, 'invisible');
  // Overgrowth and leftovers along the foot of the walls (all visual; under knee height or flat to the wall).
  for (const [x, z, h] of [[37, 74.7, 0.7], [48.6, 83.4, 0.8], [63.5, 83.3, 0.9], [66, 74.7, 0.8], [83, 83, 0.8], [44, -150.2, 0.9], [57, -139.8, 0.8], [68, -150.3, 0.7], [83, -140, 0.9]] as const) {
    dress('root_mound', x, z, h, null, x);
  }
  for (const [x, z, h] of [[50.8, 74.7, 1.1], [63.2, 83.2, 1], [83.2, 74.8, 0.9], [43.5, -139.9, 1], [55.5, -150, 1.2], [70.5, -140.6, 0.9]] as const) {
    dress('lumen_pod_cluster', x, z, h, null, x);
  }
  for (const [x, z, yaw] of [[63.8, 82.6, N], [52.3, 75, S], [73, -149.8, N]] as const) dress('ceiling_debris', x, z, 1, CYL(0.8, 0.9), yaw);
  dress('cryo_seed_unit', 46.5, 74.9, 2.3, BOXC(2, 2.3, 1.5), N);
  dress('cryo_seed_unit', 55.5, -139.9, 2.3, BOXC(2, 2.3, 1.5), S);
  props.push({ asset: 'ashfall.props.control_terminal', pos: V(36.8, 0, 83.4), yaw: S, height: 1.6, collider: BOXC(0.88, 1.6, 0.68) });
  props.push({ asset: 'ashfall.props.control_terminal', pos: V(45.2, 0, -150.5), yaw: N, height: 1.6, collider: BOXC(0.88, 1.6, 0.68) });
  // What the last shift left on the way out.
  props.push({ asset: 'meshy.props.equipment_crates', pos: V(38.5, 0, 75), yaw: 0.2, height: 1, collider: BOXC(1.4, 1, 1) });
  props.push({ asset: 'meshy.props.barrel_cluster', pos: V(81.5, 0, -150), yaw: 0.6, height: 1, collider: CYL(1, 0.8) });
  props.push({ asset: 'meshy.props.fallen_operator', pos: V(59, 0, 74.9), yaw: 1.3, height: 0.8, collider: null });
  props.push({ asset: 'meshy.props.damaged_radio', pos: V(57.8, 0, 74.8), yaw: -0.4, height: 0.45, collider: null });
}

// Outer invisible boundary walls (safety net around the playable envelope), derived from BOUNDS.
{
  const bx = (BOUNDS.min.x + BOUNDS.max.x) / 2;
  const bz = (BOUNDS.min.z + BOUNDS.max.z) / 2;
  const lx = BOUNDS.max.x - BOUNDS.min.x + 2;
  const lz = BOUNDS.max.z - BOUNDS.min.z + 2;
  box('bound_w', BOUNDS.min.x - 0.5, 20, bz, 1, 60, lz, 'invisible');
  box('bound_e', BOUNDS.max.x + 0.5, 20, bz, 1, 60, lz, 'invisible');
  box('bound_s', bx, 20, BOUNDS.max.z + 0.5, lx, 60, 1, 'invisible');
  box('bound_n', bx, 20, BOUNDS.min.z - 0.5, lx, 60, 1, 'invisible');
}

// ---------------------------------------------------------------------------
// Landmarks (no collision, except the crane's legs)
// ---------------------------------------------------------------------------

landmarks.push({ asset: 'prop.the_pillar', pos: V(0, 0, -310), height: 70 });
landmarks.push({ asset: 'prop.giant_crane', pos: V(0, 0, -48), height: 35 });
// The crane itself has no collider; its legs are cover up to the cross beams (the leaning parts above 8.5 m stay open).
for (const [side, x] of [['w', -13.15], ['e', 12.45]] as const) {
  for (const [end, dz] of [['n', -9.6], ['s', 9.6]] as const) {
    box(`col_crane_foot_${side}${end}`, x, 0.75, -48 + dz, 2.5, 1.5, 7, 'invisible');
    box(`col_crane_leg_${side}${end}`, x, 4.2, -48 + dz - Math.sign(dz) * 0.05, 2.5, 5.4, 3.4, 'invisible');
  }
  box(`col_crane_beam_${side}`, x, 7.7, -48, 2.5, 1.6, 18, 'invisible');
}
for (const [x, z, h] of [
  [-62, 100, 16], [66, 112, 18], [-66, 20, 17], [64, -12, 16], [-80, -70, 18], [200, -100, 16],
  [-78, -166, 17], [80, -170, 16], [-62, -215, 18], [64, -225, 16], [-40, -300, 19], [44, -296, 18],
] as const) {
  landmarks.push({ asset: 'env.smokestack', pos: V(x, 0, z), height: h, yaw: x * 0.1 });
}
for (const [x, z] of [
  [-262, 50], [250, 40], [-268, -70], [255, -90], [-252, -200], [125, -200], [-100, -300], [110, -310], [0, -360],
] as const) {
  landmarks.push({ asset: 'prop.refinery_silhouette', pos: V(x, 0, z), height: 45, yaw: z * 0.01 });
}

// ---------------------------------------------------------------------------
// Arenas and lanes
// ---------------------------------------------------------------------------

const lane = (id: string, label: string, spawns: Vec3[], path: Vec3[], air = false): LaneDef =>
  air ? { id, label, spawns, path, air: true } : { id, label, spawns, path };

const yardLanes: LaneDef[] = [
  lane('yard_main', 'MAIN GATE', [V(-12.5, 0, 12), V(-15, 0, 12), V(-18, 0, 12), V(-15, 0, 15.5)], [V(-15, 0, 26), V(-15, 0, 37), V(-17, 0, 50), V(-9, 0, 68)]),
  lane('yard_outer', 'OUTER LANE', [V(-49, 0, 65), V(-49, 0, 68), V(-49, 0, 71)], [V(-37, 0, 68), V(-27, 0, 72), V(-15, 0, 78)]),
  lane('yard_east', 'EAST SIDE', [V(49, 0, 50), V(49, 0, 53), V(49, 0, 56)], [V(38, 0, 53), V(28, 0, 55), V(16, 0, 60)]),
  lane('yard_air', 'AIR - NORTH', [V(-30, 16, 12), V(30, 16, 12), V(0, 18, 10)], [V(0, 10, 48)], true),
];
const slagLanes: LaneDef[] = [
  lane('slag_nw', 'NORTH-WEST BREACH', [V(-45, 0, -100), V(-42, 0, -98), V(-47, 0, -98)], [V(-45, 0, -86), V(-45, 0, -62), V(-36, 0, -40), V(-20, 0, -26)]),
  lane('slag_ne', 'NORTH-EAST BREACH', [V(45, 0, -100), V(42, 0, -98), V(47, 0, -98)], [V(45, 0, -86), V(45, 0, -62), V(36, 0, -40), V(22, 0, -26)]),
  lane('slag_west', 'WEST FLANK', [V(-66, 0, -46), V(-66, 0, -40), V(-62, 0, -43)], [V(-50, 0, -43), V(-40, 0, -40), V(-26, 0, -34)]),
  lane('slag_east', 'EAST FLANK', [V(66, 0, -46), V(66, 0, -40), V(62, 0, -43)], [V(50, 0, -43), V(40, 0, -40), V(26, 0, -34)]),
  lane('slag_rear_w', 'REAR - WEST', [V(-48, 0, 10), V(-48, 0, 6)], [V(-48, 0, -4), V(-40, 0, -14), V(-26, 0, -24)]),
  lane('slag_rear_e', 'REAR - EAST', [V(48, 0, 10), V(48, 0, 6)], [V(48, 0, -4), V(40, 0, -14), V(26, 0, -24)]),
  // The Crucible Sow's way in: from the north end of the open floor, not from a far breach pocket.
  lane('slag_boss', 'THE CRUCIBLE', [V(4, 0, -79), V(-4, 0, -79), V(12, 0, -76)], [V(0, 0, -62), V(0, 0, -44)]),
  lane('slag_air', 'AIR - NORTH', [V(-40, 18, -100), V(40, 18, -100), V(0, 20, -100)], [V(0, 12, -40)], true),
];
const cinderLanes: LaneDef[] = [
  lane('cinder_s', 'SOUTH DUNES', [V(-135, 0, 72), V(-165, 0, 72), V(-190, 0, 70)], [V(-150, 0, 48), V(-140, 0, 18), V(-130, 0, -8)]),
  lane('cinder_sw', 'SOUTH-WEST FLATS', [V(-209, 0, 62), V(-209, 0, 40), V(-212, 0, 30)], [V(-190, 0, 36), V(-170, 0, 12), V(-146, 0, -8)]),
  lane('cinder_w', 'WEST FLATS', [V(-211, 0, -12), V(-211, 0, -62), V(-211, 0, -100)], [V(-188, 0, -30), V(-160, 0, -36), V(-134, 0, -42)]),
  lane('cinder_nw', 'NORTH-WEST FLATS', [V(-212, 0, -112), V(-190, 0, -163), V(-212, 0, -160)], [V(-188, 0, -112), V(-160, 0, -84), V(-134, 0, -64)]),
  lane('cinder_n', 'NORTH DUNES', [V(-150, 0, -163), V(-120, 0, -163), V(-100, 0, -160)], [V(-135, 0, -128), V(-128, 0, -100), V(-122, 0, -72)]),
  // The Dune Bombard walks in from the open west side, close enough to be seen and fought.
  lane('cinder_boss', 'WEST DUNE', [V(-166, 0, -42), V(-162, 0, -62), V(-162, 0, -22)], [V(-146, 0, -42), V(-128, 0, -44)]),
  lane('cinder_emerge', 'THE ASH', [V(-125, 0, -48), V(-150, 0, -40), V(-132, 0, -76), V(-120, 0, -20)], []),
  lane('cinder_air', 'AIR - OPEN ASH', [V(-160, 18, 70), V(-200, 18, -20), V(-150, 18, -160)], [V(-140, 12, -40)], true),
];
const vaultLanes: LaneDef[] = [
  lane('vault_nursery', 'NURSERY - REAR', [V(88, 0, 87), V(128, 0, 87), V(116, 0, 70)], [V(110, 0, 56), V(110, 0, 42), V(116, 0, 28)]),
  lane('vault_w1', 'WEST SEED LOCK 1', [V(77, 0, 23), V(77, 0, 27), V(79, 0, 25)], [V(87, 0, 25), V(94, 0, 25), V(108, 0, 3)]),
  lane('vault_w2', 'WEST SEED LOCK 2', [V(77, 0, -47), V(77, 0, -43), V(79, 0, -45)], [V(87, 0, -45), V(92, 0, -50), V(122, 0, -50)]),
  lane('vault_e1', 'EAST SEED LOCK 1', [V(175, 0, 23), V(175, 0, 27), V(173, 0, 25)], [V(165, 0, 25), V(158, 0, 25), V(144, 0, 3)]),
  lane('vault_e2', 'EAST SEED LOCK 2', [V(175, 0, -47), V(175, 0, -43), V(173, 0, -45)], [V(165, 0, -45), V(160, 0, -50), V(130, 0, -50)]),
  lane('vault_pumps', 'PUMP HALL', [V(92, 0, -112), V(146, 0, -100), V(120, 0, -140)], [V(114, 0, -86), V(114, 0, -66), V(122, 0, -50)]),
  lane('vault_air', 'AIR - GALLERIES', [V(92, 9, -54), V(160, 9, -54), V(126, 10, 32)], [V(112, 8, -22)], true),
];
const approachLanes: LaneDef[] = [
  lane('appr_west', 'WEST FLANK', [V(-40, 0, -147), V(-40, 0, -143)], [V(-32, 0, -145), V(-22, 0, -140), V(-8, 0, -134)]),
  lane('appr_east', 'EAST FLANK', [V(40, 0, -147), V(40, 0, -143)], [V(32, 0, -145), V(22, 0, -140), V(8, 0, -134)]),
  lane('appr_rear', 'REAR ALCOVES', [V(-24, 0, -123.5), V(24, 0, -123.5)], [V(-16, 0, -134), V(16, 0, -134)]),
  lane('appr_air', 'AIR - NORTH', [V(-20, 16, -165), V(20, 16, -165)], [V(0, 10, -140)], true),
];
const relayLanes: LaneDef[] = [
  lane('relay_loader', 'LOADER BAY', [V(0, PLAT_Y, -216)], [V(0, PLAT_Y, -200)]),
  lane('relay_west', 'WEST DECK', [V(-30, PLAT_Y, -226), V(-30, PLAT_Y, -214)], [V(-20, PLAT_Y, -205)]),
  lane('relay_east', 'EAST DECK', [V(30, PLAT_Y, -226), V(30, PLAT_Y, -214)], [V(20, PLAT_Y, -205)]),
  lane('relay_north', 'NORTH DECK', [V(-12, PLAT_Y, -233), V(12, PLAT_Y, -233)], [V(0, PLAT_Y, -214)]),
  lane('relay_air', 'AIR - NORTH', [V(-25, PLAT_Y + 16, -224), V(25, PLAT_Y + 16, -224)], [V(0, PLAT_Y + 9, -200)], true),
];

// ---------------------------------------------------------------------------
// Pickups, hazards, signs, radio
// ---------------------------------------------------------------------------

const pickups: PickupDef[] = [
  // Deployment / rack.
  { kind: 'ammo_coil', pos: V(-9, 0, 94), amount: 40 },
  { kind: 'ammo_arc', pos: V(-15, 0, 94), amount: 12 },
  { kind: 'health', pos: V(10, 0, 92), amount: 25 },
  // Yard, inside the fight (crates along the outer lanes).
  { kind: 'ammo_coil', pos: V(-30, 0, 86), amount: 60 },
  { kind: 'ammo_coil', pos: V(30, 0, 44), amount: 60 },
  { kind: 'ammo_coil', pos: V(8, 3.2, 56), amount: 40 },
  { kind: 'health', pos: V(-28, 0, 50), amount: 25 },
  // After the yard (predictable top-up before the connector).
  { kind: 'health', pos: V(-2, 0, 22), amount: 40, afterArena: 'yard' },
  { kind: 'ammo_coil', pos: V(-2, 0, 16), amount: 90, afterArena: 'yard' },
  { kind: 'ammo_coil', pos: V(2, 0, 12), amount: 90, afterArena: 'yard' },
  { kind: 'ammo_arc', pos: V(0, 0, 8), amount: 14, afterArena: 'yard' },
  { kind: 'salvage', pos: V(0, 0, 4), amount: 20, afterArena: 'yard' },
  // Slag Fields, inside the fight: outside paths and the crane shortcut.
  { kind: 'ammo_coil', pos: V(-44, 0, -14), amount: 70 },
  { kind: 'ammo_coil', pos: V(44, 0, -22), amount: 70 },
  { kind: 'ammo_coil', pos: V(-42, 0, -56), amount: 70 },
  { kind: 'ammo_coil', pos: V(42, 0, -58), amount: 70 },
  { kind: 'ammo_arc', pos: V(0, 0, -30), amount: 10 },
  { kind: 'ammo_arc', pos: V(43, 0, -52), amount: 10 },
  { kind: 'health', pos: V(-42, 0, -44), amount: 30 },
  { kind: 'health', pos: V(0, 0, -78), amount: 30 },
  // After the Slag Fields.
  { kind: 'health', pos: V(-2, 0, -100), amount: 50, afterArena: 'slag' },
  { kind: 'ammo_coil', pos: V(2, 0, -104), amount: 90, afterArena: 'slag' },
  { kind: 'ammo_coil', pos: V(-2, 0, -96), amount: 90, afterArena: 'slag' },
  { kind: 'ammo_arc', pos: V(-2, 0, -108), amount: 16, afterArena: 'slag' },
  { kind: 'armor', pos: V(0, 0, -112), amount: 25, afterArena: 'slag' },
  // Cinder Flats, inside the fight: along Route 7 and tucked behind wrecks.
  { kind: 'ammo_coil', pos: V(-117, 0, 42), amount: 70 },
  { kind: 'ammo_coil', pos: V(-132, 0, 8), amount: 70 },
  { kind: 'ammo_coil', pos: V(-132, 0, -58), amount: 70 },
  { kind: 'ammo_coil', pos: V(-114, 0, -108), amount: 70 },
  { kind: 'ammo_arc', pos: V(-118, 0, -10), amount: 10 },
  { kind: 'ammo_arc', pos: V(-128, 0, -82), amount: 10 },
  { kind: 'health', pos: V(-136, 0, 22), amount: 30 },
  { kind: 'health', pos: V(-116, 0, -90), amount: 30 },
  // After the Cinder Flats (the cache stands at the Route 7 exit).
  { kind: 'health', pos: V(-100, 0, -142), amount: 50, afterArena: 'cinder' },
  { kind: 'ammo_coil', pos: V(-96, 0, -148), amount: 90, afterArena: 'cinder' },
  { kind: 'ammo_coil', pos: V(-106, 0, -148), amount: 90, afterArena: 'cinder' },
  { kind: 'ammo_arc', pos: V(-110, 0, -142), amount: 16, afterArena: 'cinder' },
  { kind: 'armor', pos: V(-92, 0, -142), amount: 25, afterArena: 'cinder' },
  // Hydroponic Vaults: the nursery, then around the Great Farm (aisles and galleries).
  { kind: 'ammo_arc', pos: V(116, 0, 84), amount: 10 },
  { kind: 'ammo_coil', pos: V(94, 0, 3), amount: 70 },
  { kind: 'ammo_coil', pos: V(158, 0, 3), amount: 70 },
  { kind: 'ammo_coil', pos: V(126, 0, -40), amount: 70 },
  { kind: 'ammo_coil', pos: V(126, 0, 30), amount: 70 },
  { kind: 'ammo_arc', pos: V(92, 0, -20), amount: 10 },
  { kind: 'ammo_arc', pos: V(160, 0, -20), amount: 10 },
  { kind: 'health', pos: V(87, 4.8, -9), amount: 30 },
  { kind: 'health', pos: V(165, 4.8, -9), amount: 30 },
  { kind: 'health', pos: V(126, 0, -56), amount: 30 },
  // After the Vaults (the cache stands by the Pump Hall exit).
  { kind: 'health', pos: V(100, 0, -142), amount: 50, afterArena: 'vaults' },
  { kind: 'ammo_coil', pos: V(94, 0, -148), amount: 90, afterArena: 'vaults' },
  { kind: 'ammo_coil', pos: V(104, 0, -148), amount: 90, afterArena: 'vaults' },
  { kind: 'ammo_arc', pos: V(108, 0, -140), amount: 16, afterArena: 'vaults' },
  { kind: 'armor', pos: V(90, 0, -141), amount: 25, afterArena: 'vaults' },
  // Relay approach, inside the fight.
  { kind: 'ammo_coil', pos: V(-25, 0, -132), amount: 60 },
  { kind: 'ammo_coil', pos: V(25, 0, -132), amount: 60 },
  { kind: 'ammo_arc', pos: V(0, 0, -124), amount: 8 },
  // After the approach.
  { kind: 'health', pos: V(-6, 0, -158), amount: 50, afterArena: 'approach' },
  { kind: 'ammo_coil', pos: V(6, 0, -158), amount: 90, afterArena: 'approach' },
  { kind: 'ammo_coil', pos: V(-10, 0, -154), amount: 90, afterArena: 'approach' },
  { kind: 'ammo_arc', pos: V(0, 0, -160), amount: 16, afterArena: 'approach' },
  // Relay platform: crates at the ramp head for the loader fight.
  { kind: 'ammo_coil', pos: V(-26, PLAT_Y, -192), amount: 70 },
  { kind: 'ammo_coil', pos: V(26, PLAT_Y, -192), amount: 70 },
  { kind: 'ammo_arc', pos: V(0, PLAT_Y, -180), amount: 10 },
  { kind: 'health', pos: V(0, PLAT_Y, -178), amount: 30 },
  { kind: 'health', pos: V(-30, PLAT_Y, -200), amount: 50 },
  { kind: 'health', pos: V(30, PLAT_Y, -200), amount: 50 },
  { kind: 'armor', pos: V(0, PLAT_Y, -186), amount: 25 },
  // After the loader.
  { kind: 'health', pos: V(-4, PLAT_Y, -224), amount: 50, afterArena: 'relay' },
  { kind: 'salvage', pos: V(4, PLAT_Y, -224), amount: 40, afterArena: 'relay' },
];

const hazards: HazardDef[] = [
  { id: 'vent_shortcut', kind: 'vent', pos: V(0, 0, -62), radius: 4, period: 7, warn: 1.5, active: 1.2, offset: 0, damagePerSec: 28 },
  { id: 'vent_entry', kind: 'vent', pos: V(-8, 0, -26), radius: 3, period: 8, warn: 1.5, active: 1.0, offset: 3, damagePerSec: 24 },
  { id: 'vent_outside', kind: 'vent', pos: V(40, 0, -62), radius: 3.5, period: 7.5, warn: 1.5, active: 1.2, offset: 4, damagePerSec: 28 },
  // Cinder Flats: burning fuel seams (same warn -> active cycle as the vents, ember look).
  { id: 'pit_south', kind: 'ember_pit', pos: V(-142, 0, 42), radius: 3.5, period: 9, warn: 1.5, active: 1.6, offset: 0, damagePerSec: 24 },
  { id: 'pit_west', kind: 'ember_pit', pos: V(-186, 0, -16), radius: 4, period: 8.5, warn: 1.5, active: 1.6, offset: 3, damagePerSec: 24 },
  { id: 'pit_mid', kind: 'ember_pit', pos: V(-146, 0, -72), radius: 4, period: 9.5, warn: 1.5, active: 1.6, offset: 5, damagePerSec: 26 },
  { id: 'pit_road', kind: 'ember_pit', pos: V(-132, 0, -30), radius: 3, period: 8, warn: 1.5, active: 1.4, offset: 2, damagePerSec: 24 },
  { id: 'pit_north', kind: 'ember_pit', pos: V(-152, 0, -128), radius: 3.5, period: 9, warn: 1.5, active: 1.6, offset: 6, damagePerSec: 24 },
  // Hydroponic Vaults: spore pods in the Great Farm (away from the lane spawns).
  { id: 'spore_farm_s', kind: 'spore_vent', pos: V(126, 0, 12), radius: 3.5, period: 10, warn: 1.5, active: 3, offset: 0, damagePerSec: 12 },
  { id: 'spore_farm_w', kind: 'spore_vent', pos: V(100, 0, -9), radius: 3, period: 9, warn: 1.5, active: 2.5, offset: 4, damagePerSec: 12 },
  { id: 'spore_farm_e', kind: 'spore_vent', pos: V(152, 0, -9), radius: 3, period: 9, warn: 1.5, active: 2.5, offset: 7, damagePerSec: 12 },
  { id: 'spore_farm_n', kind: 'spore_vent', pos: V(126, 0, -36), radius: 3.5, period: 11, warn: 1.5, active: 3, offset: 2, damagePerSec: 12 },
  { id: 'spore_pumps', kind: 'spore_vent', pos: V(128, 0, -104), radius: 3, period: 10, warn: 1.5, active: 3, offset: 5, damagePerSec: 12 },
];
vent('vent_shortcut', 0, -62);
vent('vent_entry', -8, -26);
vent('vent_outside', 40, -62);
// Final Meshy dressing: steam stacks beside the vents, drum clusters, service stairs.
props.push({ asset: 'meshy.props.steam_vent_stack', pos: V(-12.5, 0, -26), yaw: 0.4, height: 3, collider: CYL(3, 0.8) });
props.push({ asset: 'meshy.props.steam_vent_stack', pos: V(44.5, 0, -58), yaw: -0.6, height: 3, collider: CYL(3, 0.8) });
props.push({ asset: 'meshy.props.barrel_cluster', pos: V(-28, 0, 50), yaw: 0.9, height: 1, collider: BOXC(2.2, 1, 2.2) });
props.push({ asset: 'meshy.props.barrel_cluster', pos: V(-10, 0, -263), yaw: -0.3, height: 1, collider: BOXC(2.2, 1, 2.2) });
props.push({ asset: 'meshy.props.barrel_cluster', pos: V(10.5, 0, -262), yaw: 2.1, height: 1, collider: BOXC(2.2, 1, 2.2) });
props.push({ asset: 'meshy.props.catwalk_stairs', pos: V(37.2, 0, -200), yaw: Math.PI / 2, height: 3, collider: null });

// ---------------------------------------------------------------------------
// Cinder Flats dressing (Meshy fill kit): ash ridges, rock outcrops, cliff faces, wreck ribs, dead Lumen,
// cairns, Route 7 barriers / guard rails / lamps, fuel-seam pipes. Placement checks keep spawns, paths, ember
// pits, the road and existing cover clear.
// ---------------------------------------------------------------------------
{
  const cinderLaneList = cinderLanes.filter((l) => !l.air);
  const keepPts: Vec3[] = cinderLaneList.flatMap((l) => [...l.spawns, ...l.path]);
  const pits = hazards.filter((h) => h.kind === 'ember_pit');
  const distSeg = (px: number, pz: number, ax: number, az: number, bx: number, bz: number): number => {
    const dx = bx - ax;
    const dz = bz - az;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz)));
    return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
  };
  const roadDist = (x: number, z: number): number => {
    let d = Infinity;
    for (let i = 0; i + 1 < ROAD.length; i++) d = Math.min(d, distSeg(x, z, ROAD[i]![0], ROAD[i]![1], ROAD[i + 1]![0], ROAD[i + 1]![1]));
    // the bot's exit leg (-100,-132) -> (-104,-145) -> (-90,-145) leaves the decals
    d = Math.min(d, distSeg(x, z, -100, -132, -104, -145), distSeg(x, z, -104, -145, -90, -145));
    return d;
  };
  /** Circle (x, z, r) against an existing collidable prop's yawed footprint. */
  const hitsProp = (x: number, z: number, r: number): boolean =>
    props.some((p) => {
      const c = p.collider;
      if (!c || Math.abs(p.pos.x - x) > 30 || Math.abs(p.pos.z - z) > 30) return false;
      const dx = x - p.pos.x;
      const dz = z - p.pos.z;
      const cy = Math.cos(p.yaw ?? 0);
      const sy = Math.sin(p.yaw ?? 0);
      const lx = dx * cy - dz * sy;
      const lz = dx * sy + dz * cy;
      const hx = c.type === 'box' ? c.size.x / 2 : c.radius;
      const hz = c.type === 'box' ? c.size.z / 2 : c.radius;
      return Math.abs(lx) < hx + r && Math.abs(lz) < hz + r;
    });
  const nearPit = (x: number, z: number, r: number): boolean => pits.some((h) => Math.hypot(x - h.pos.x, z - h.pos.z) < h.radius + r + 1);
  const nearKeep = (x: number, z: number, r: number): boolean => keepPts.some((k) => Math.hypot(x - k.x, z - k.z) < r + 4);
  const onMesa = (x: number, z: number, r: number): boolean =>
    MESAS.some(([, cx, cz, w, d, h]) => Math.abs(x - cx) < w / 2 + h * RAMP_RUN + r && Math.abs(z - cz) < d / 2 + h * RAMP_RUN + r);
  const inFlats = (x: number, z: number, m: number): boolean => x > CF.x0 + m && x < CF.x1 - m && z > CF.zN + m && z < CF.zS - m;
  /** Free ground for a blocking prop of footprint radius r. */
  const freeSpot = (x: number, z: number, r: number): boolean =>
    inFlats(x, z, r + 1) && !hitsProp(x, z, r) && !nearPit(x, z, r) && !nearKeep(x, z, r) && !onMesa(x, z, r) && roadDist(x, z) > r + 3.5;
  const dress2 = (asset: string, x: number, z: number, h: number, collider: PropDef['collider'], yaw: number, y = 0): void => {
    props.push({ asset, pos: V(x, y, z), yaw, height: h, collider });
  };
  const RIDGE_A = 0.757; // model-space angle of the ridge's long axis
  const ridge = (x: number, z: number, h: number, phi: number): void => {
    if (!nearPit(x, z, 2) && inFlats(x, z, 1)) dress2('meshy.props.ash_ridge', x, z, h, null, RIDGE_A - phi);
  };
  const PI2 = Math.PI / 2;
  // Ridges hugging the vertical faces of the mesas (x, z, height, axis angle: 0 = along X, PI/2 = along Z).
  const hug: [number, number, number, number][] = [
    [-150, 69, 0.8, 0], [-192, 46, 0.9, PI2], [-180, 54, 0.9, 0], [-144.5, 24, 0.6, PI2], [-159.5, 24, 0.6, PI2],
    [-207, 12, 1.0, PI2], [-198, 2.2, 0.8, 0], [-198, 22, 0.8, 0], [-177, -6, 0.8, PI2], [-168, -14, 0.8, 0],
    [-203, -49, 0.6, 0], [-203, -27, 0.6, 0], [-142, -27, 0.6, 0], [-206, -78, 0.9, PI2], [-196, -86, 0.8, 0],
    [-149, -92, 0.6, PI2], [-131, -92, 0.6, PI2], [-172, -116.5, 0.9, 0], [-160, -108, 0.8, PI2], [-205, -144, 0.8, 0],
    [-205, -124, 0.8, 0], [-123, -140, 0.5, PI2], [-141, -140, 0.5, PI2], [-184, -152, 0.8, PI2], [-156, -152, 0.8, PI2],
  ];
  for (const [x, z, h, a] of hug) ridge(x, z, h, a);
  // Free-standing crests across the open stretches.
  for (const [x, z, h, a] of [[-172, 66, 0.9, 0.15], [-112, 68, 0.8, 0.1], [-176, -28, 1.0, 1.2], [-150, -52, 0.7, 0.5], [-205, -60, 1.0, PI2], [-196, -100, 1.0, 0.4], [-100, 20, 1.0, 1.4], [-100, -60, 1.0, PI2], [-98, -100, 0.9, PI2], [-120, -100, 0.7, 1.3]] as const) ridge(x, z, h, a);

  // Rock outcrops on the mesa tops (cover, blocking).
  for (const [id, x, z, yaw] of [['a', -155, 62, 0.2], ['b', -186, 43, 0.4], ['d', -200, 16, 1.2], ['e', -171, -9, 0.7], ['f', -204, -43, 1.5], ['h', -199, -81, 0.3], ['j', -176, -111, 0.9], ['k', -208, -138, 0.1], ['m', -176, -154, 0.5]] as const) {
    const mh = MESAS.find((m) => m[0] === id)![5];
    dress2('meshy.props.rock_ridge', x, z, 1.8, BOXC(3.3, 1.5, 2.2), yaw, mh);
  }

  // Perimeter cliff faces: visual dressing proud of the ash cliff boxes (the boxes keep the collision).
  const FACE_D = 1.415; // model depth / height
  const faceHs = [6.5, 7.5, 7, 8];
  let fi = 0;
  for (let z = CF.zS - 8; z > CF.zN + 8; z -= 14.5) {
    const h = faceHs[fi++ % 4]!;
    dress2('meshy.props.cliff_face', CF.x0 + 1.7 - (FACE_D * h) / 2, z, h, null, PI2);
  }
  for (let x = CF.x0 + 22; x < CF.x1 - 8; x += 14.5) {
    const h = faceHs[fi++ % 4]!;
    dress2('meshy.props.cliff_face', x, CF.zN + 1.7 - (FACE_D * h) / 2, h, null, 0);
  }
  for (let x = CF.x0 + 22; x < CF.x1 - 8; x += 14.5) {
    const h = faceHs[fi++ % 4]!;
    dress2('meshy.props.cliff_face', x, CF.zS - 1.7 + (FACE_D * h) / 2, h, null, Math.PI);
  }

  // Keep the player out of the cliff faces' proud ledges: thin invisible strips flush with the cliff boxes.
  const LEDGE = 1.7;
  box('cliff_ledge_w', CF.x0 + LEDGE / 2, 3, (CF.zS + CF.zN) / 2, LEDGE, 6, CF.zS - CF.zN, 'invisible', { blocksShots: false });
  box('cliff_ledge_n', (CF.x0 + CF.x1) / 2, 3, CF.zN + LEDGE / 2, CF.x1 - CF.x0, 6, LEDGE, 'invisible', { blocksShots: false });
  box('cliff_ledge_s', (CF.x0 + CF.x1) / 2, 3, CF.zS - LEDGE / 2, CF.x1 - CF.x0, 6, LEDGE, 'invisible', { blocksShots: false });

  // Half-buried hauler ribs (blocking cover).
  for (const [x, z, yaw] of [[-157, 50, 0.5], [-140, -58, 1.0], [-198, -58, 2.2], [-182, -128, 0.3]] as const)
    if (freeSpot(x, z, 3)) dress2('meshy.props.wreck_ribs', x, z, 4, BOXC(3.4, 1.7, 3.4), yaw, 0);
  // Dead Lumen husks.
  for (const [x, z, yaw] of [[-120, 60, 0.4], [-176, 62, 1.9], [-198, 34, 0.8], [-135, 4, 2.6], [-203, -22, 1.1], [-160, -122, 0.2], [-146, -150, 2.0], [-100, -20, 0.7], [-120, -112, 1.4], [-182, 4, 2.4]] as const)
    if (freeSpot(x, z, 0.8)) dress2('meshy.props.dead_lumen', x, z, 1.5, CYL(1.5, 0.45), yaw);
  // Colonist cairns, in small groups.
  for (const [x, z] of [[-108, 40], [-109.6, 41.2], [-192, -96], [-193.4, -94.8], [-150, -141], [-151.4, -142.2], [-208, -60], [-209.4, -58.8], [-168, 18], [-169.4, 19.2]] as const)
    if (freeSpot(x, z, 0.8)) dress2('meshy.props.colonist_cairn', x, z, 1.2, CYL(1.2, 0.5), x * 1.7);

  // Route 7 furniture: barriers, guard rails and leaning lamps flanking the road decals.
  const nrm = (i: number): { ax: number; az: number; dx: number; dz: number; len: number } => {
    const [ax, az] = ROAD[i]!;
    const [bx, bz] = ROAD[i + 1]!;
    const len = Math.hypot(bx - ax, bz - az);
    return { ax, az, dx: (bx - ax) / len, dz: (bz - az) / len, len };
  };
  for (let i = 0; i + 1 < ROAD.length; i++) {
    const { ax, az, dx, dz, len } = nrm(i);
    const yaw = Math.atan2(-dz, dx);
    const at = (t: number, off: number): [number, number] => [ax + dx * len * t - dz * off, az + dz * len * t + dx * off];
    const side = i % 2 === 0 ? 1 : -1;
    let [x, z] = at(0.55, side * 4.0);
    if (freeSpot(x, z, 1.3) || (roadDist(x, z) > 3 && !hitsProp(x, z, 1.3) && inFlats(x, z, 3))) dress2('meshy.props.hazard_barrier', x, z, 0.8, BOXC(2.17, 0.8, 0.62), yaw + (i % 3) * 0.12);
    [x, z] = at(0.3, -side * 4.6);
    if (roadDist(x, z) > 3.5 && !hitsProp(x, z, 2.2) && !nearKeep(x, z, 1) && inFlats(x, z, 3)) dress2('meshy.props.guard_rail', x, z, 0.75, BOXC(4.0, 0.7, 0.3), yaw + 0.08 * (i % 2 ? 1 : -1));
    if (i % 2 === 1) {
      [x, z] = at(0.8, side * 5.2);
      if (roadDist(x, z) > 4 && !hitsProp(x, z, 1) && !nearKeep(x, z, 1) && inFlats(x, z, 3)) dress2('meshy.props.street_lamp', x, z, 5, CYL(5, 0.25), yaw + PI2 * side);
    }
  }
  // Inside the Route 7 entry corridor (x -90..-35, z 47..57): barriers hugging the walls, lamps near the mouth.
  for (const [x, z, yaw] of [[-76, 48.6, 0.04], [-64, 55.4, -0.05], [-50, 48.8, 0.06], [-44, 55.2, 0]] as const)
    dress2('meshy.props.hazard_barrier', x, z, 0.8, BOXC(2.17, 0.8, 0.62), yaw);
  dress2('meshy.props.guard_rail', -70, 55.6, 0.75, BOXC(4.0, 0.7, 0.3), 0.05);
  dress2('meshy.props.street_lamp', -84, 48.6, 5, CYL(5, 0.25), 1.0);
  dress2('meshy.props.street_lamp', -56, 55.7, 5, CYL(5, 0.25), -2.0);
  // Fuel-seam pipes beside the ember pits.
  for (const [pid, ang] of [['pit_south', 2.4], ['pit_west', 0.6], ['pit_mid', 3.6], ['pit_road', -0.7], ['pit_north', 1.2]] as const) {
    const pit = pits.find((p) => p.id === pid)!;
    const rr = pit.radius + 2.6;
    const x = pit.pos.x + Math.cos(ang) * rr;
    const z = pit.pos.z + Math.sin(ang) * rr;
    if (!hitsProp(x, z, 1.6) && !nearKeep(x, z, 1) && roadDist(x, z) > 4.5 && inFlats(x, z, 3))
      dress2('meshy.props.fuel_seam_pipe', x, z, 1.0, BOXC(3.8, 0.8, 0.9), Math.atan2(-Math.cos(ang), -Math.sin(ang)) + 0.2);
  }
}

const signs: SignDef[] = [
  { pos: V(-6, 3.4, 134.47), yaw: Math.PI, width: 5, height: 1.6, style: 'stencil', lines: ['RECOVERY TEAM 7', 'DEPLOYMENT PAD', 'FOLLOW THE SIGNAL NORTH'] },
  { pos: V(-14.4, 2.2, 97), yaw: Math.PI / 2, width: 3.2, height: 1.4, style: 'stencil', lines: ['SIDEARM LOCKER', 'ARC SCATTERGUN - ISSUE 2', 'TAKE IT. YOU WILL NEED IT.'] },
  { pos: V(-14, 3.6, 30.7), yaw: 0, width: 5.5, height: 1.6, style: 'warning', lines: ['MAIN GATE - LINE 5', 'DO NOT OPEN VALVE 6', 'WHATEVER COMES OUT IS NOT COOLANT'] },
  { pos: V(0, 4.5, 30.7), yaw: 0, width: 5, height: 1.4, style: 'stencil', lines: ['NORTH GATE - SLAG FIELDS', 'LINE 5. VENTS CYCLE.', 'THE OTHER GATES LOCK'] },
  { pos: V(-34.3, 4.5, 52), yaw: Math.PI / 2, width: 5, height: 1.4, style: 'stencil', lines: ['WEST GATE - ROUTE 7', 'CINDER FLATS. OPEN ASH.', 'THE OTHER GATES LOCK'] },
  { pos: V(34.3, 4.5, 79), yaw: -Math.PI / 2, width: 5, height: 1.4, style: 'stencil', lines: ['EAST STAIR - HYDROPONICS', 'VAULTS, LEVEL -3', 'THE OTHER GATES LOCK'] },
  { pos: V(62, 3.6, 74.2), yaw: 0, width: 4, height: 1.3, style: 'scrawl', lines: ['IT IS WARM DOWN THERE.', 'THE PLANTS TURN TO LOOK.'] },
  { pos: V(49.45, 2.6, 77.25), yaw: -Math.PI / 2, width: 5, height: 1.2, style: 'stencil', lines: ['SEED NURSERY', 'BEAR RIGHT  >'] },
  { pos: V(61.45, 2.6, 80.75), yaw: -Math.PI / 2, width: 5, height: 1.2, style: 'warning', lines: ['BIOHAZARD', '<  BEAR LEFT'] },
  { pos: V(72.2, 4.5, -145), yaw: Math.PI / 2, width: 4, height: 0.9, style: 'stencil', lines: ['REFINERY - RELAY'] },
  { pos: V(110, 9, 38.7), yaw: 0, width: 7, height: 1.8, style: 'warning', lines: ['GREAT FARM', 'SPORE COUNT CRITICAL', 'SEED LOCKS UNSEALED'] },
  { pos: V(84.7, 3.4, -145), yaw: Math.PI / 2, width: 3.6, height: 1.2, style: 'stencil', lines: ['SERVICE TUNNEL 9', 'RELAY APPROACH'] },
  { pos: V(-62, 3.2, 47.6), yaw: 0, width: 4, height: 1.3, style: 'scrawl', lines: ['ROUTE 7', 'THE GROUND MOVES OUT THERE.', 'DO NOT STAND STILL.'] },
  { pos: V(-94, 4.4, 46.6), yaw: 0, width: 4.5, height: 1.4, style: 'warning', lines: ['CINDER FLATS', 'NO WALLS. NO COVER. NO RESCUE.'] },
  { pos: V(-60, 3.2, -150.4), yaw: 0, width: 4, height: 1.3, style: 'stencil', lines: ['ROUTE 7 - REFINERY GATE 9', 'RELAY APPROACH AHEAD'] },
  { pos: V(-3.47, 1.8, 6), yaw: Math.PI / 2, width: 3, height: 1.2, style: 'scrawl', lines: ['LINE 5 RUNNING BACKWARDS', 'SINCE TUESDAY. NOBODY KNOWS WHY.'] },
  { pos: V(0, 3.6, -0.55), yaw: 0, width: 5, height: 1.6, style: 'warning', lines: ['SLAG FIELDS', 'VENTS CYCLE - WATCH THE GLOW'] },
  { pos: V(-12.47, 2.6, -72), yaw: Math.PI / 2, width: 2.7, height: 1.1, style: 'warning', lines: ['VENT 3', 'STAND CLEAR WHEN GLOWING'] },
  { pos: V(54.47, 2.6, -62), yaw: -Math.PI / 2, width: 3, height: 1.2, style: 'warning', lines: ['VENT 4', 'STEAM - 1.5 S WARNING'] },
  { pos: V(-54.4, 3, -20), yaw: Math.PI / 2, width: 4, height: 1.4, style: 'scrawl', lines: ['THE LUMEN IS ROT.', 'ONLY THE FURNACE MAKES THE FLESH PURE.', '- SMELTERS'] },
  { pos: V(0, 4, -119.3), yaw: 0, width: 5, height: 1.4, style: 'stencil', lines: ['RELAY 9 - UPLINK', 'AUTHORISED PERSONNEL'] },
  { pos: V(0, 4.6, -165.3), yaw: 0, width: 6, height: 1.6, style: 'warning', lines: ['RELAY PLATFORM', 'CARGO LOADER 3 - OFFLINE', 'DO NOT APPROACH'] },
  { pos: V(0, 7.5, -235.7), yaw: 0, width: 6, height: 1.6, style: 'stencil', lines: ['UPLINK 9 - SHUT DOWN', 'EXTRACTION NORTH'] },
];

const radio: LevelDef['radio'] = [
  {
    pos: V(0, 0, 118),
    lines: [
      { speaker: 'DISPATCH', text: 'Team 7, signal is still pinging from Relay 9. North through the refinery.' },
      { speaker: 'DISPATCH', text: 'Cut the uplink before the Lumen reaches orbit. Then get out.' },
    ],
  },
  {
    pos: V(-9, 0, 106),
    lines: [{ speaker: 'OPERATOR 4', text: 'Team 4 followed the same signal. The valves were already open. Do not trust the quiet.' }],
  },
  {
    pos: V(0, 0, 90),
    lines: [{ speaker: 'DISPATCH', text: 'Your carbine will hold. There is a scattergun in the rack by the gate. Take it.' }],
  },
  {
    pos: V(0, 0, 3),
    lines: [{ speaker: 'DISPATCH', text: 'Slag Fields ahead. Keep moving between the vents.' }],
  },
  {
    pos: V(-62, 0, 52),
    lines: [{ speaker: 'DISPATCH', text: 'Route 7 runs out through the walls. Open ash all the way. Watch for plumes: something is under it.' }],
  },
  {
    pos: V(-122, 0, -18),
    lines: [{ speaker: 'OPERATOR 4', text: 'Team 4 came this way. The dunes moved. Do not stand still on the ash.' }],
  },
  {
    pos: V(-100, 0, -143),
    lines: [{ speaker: 'DISPATCH', text: 'Route 7 rejoins the refinery at the next gate. The relay approach is behind it.' }],
  },
  {
    pos: V(60, 0, 79),
    lines: [{ speaker: 'DISPATCH', text: 'Hydroponics fed the whole district. No one has answered from down there in nine days.' }],
  },
  {
    pos: V(110, 0, 56),
    lines: [{ speaker: 'OPERATOR 4', text: 'The seed locks are open. Whatever grew in there, it did not stay in the trays.' }],
  },
  {
    pos: V(0, 0, -104),
    lines: [
      { speaker: 'RELAY 9', text: '...recovery... recovery... send recovery... uplink open... 71 percent...' },
      { speaker: 'DISPATCH', text: 'That is the relay talking. It is not a person. Do not answer it.' },
    ],
  },
  {
    pos: V(0, 0, -160),
    lines: [{ speaker: 'DISPATCH', text: 'Loader 3 is on that platform. Lumen got into the drive. It is still working.' }],
  },
  {
    pos: V(-25, 0, -152),
    lines: [{ speaker: 'OPERATOR 4', text: 'Loader 3 still has its keys. The Lumen found them first. Aim for the joint.' }],
  },
  {
    pos: V(0, PLAT_Y, -224),
    lines: [{ speaker: 'DISPATCH', text: 'Uplink is yours. Hold the relay. Then run north.' }],
  },
];

const VAULTS_HAZE = {
  fogColor: 0x23463a,
  fogDensity: 0.016,
  ambientColor: 0xb4e4c8,
  ambientIntensity: 1.5,
  sunColor: 0xa8e0bc,
  sunIntensity: 0,
  skyTop: 0x23463a,
  skyHorizon: 0x23463a,
  particleColor: 0x8aff6a,
  particleDensity: 1,
  interior: true,
};

/** Mid-run weapon racks. The run floats the held weapon over each; the locker itself is a prop. */
const WEAPON_RACKS: NonNullable<LevelDef['racks']> = [
  { arena: 'slag', weapon: 'furnace_lobber', pos: V(7, 0, -74), yaw: -Math.PI / 2 },
  { arena: 'cinder', weapon: 'rivet_lance', pos: V(-117, 0, -34), yaw: Math.PI / 2 },
  { arena: 'vaults', weapon: 'lumen_splicer', pos: V(104, 0, 72), yaw: 0 },
  // Yard: against the north wall beside the closed Slag gate, clear of all three exits and the lanes.
  { arena: 'yard', weapon: 'induction_array', pos: V(-6.2, 0, 31.3), yaw: 0 },
  // Each branch's own weapon (appended: rack index is the pickup id).
  { arena: 'slag', weapon: 'shear_caster', pos: V(-7, 0, -74), yaw: Math.PI / 2 },
  { arena: 'cinder', weapon: 'tow_harpoon', pos: V(-117, 0, -40), yaw: Math.PI / 2 },
  // Second yard choice, mirroring the Array across the closed Slag gate; and a last one beside the approach cache.
  { arena: 'yard', weapon: 'flak_culverin', pos: V(6.2, 0, 31.3), yaw: 0 },
  { arena: 'approach', weapon: 'undertow_driver', pos: V(-6.5, 0, -156), yaw: 0 },
];
for (const r of WEAPON_RACKS) props.push({ asset: 'meshy.props.weapon_rack_t25', pos: r.pos, yaw: r.yaw, height: 1.5, collider: null });

export const REFINERY: LevelDef = {
  name: 'Refinery District - Relay 9',
  playerStart: { pos: V(0, 0, 126), yaw: 0 },
  boxes,
  props,
  landmarks,
  arenas: [
    {
      id: 'yard',
      name: 'Conveyor Loading Yard',
      trigger: { min: V(-30, 0, 58), max: V(30, 10, 88) },
      bounds: { min: V(-54, -30, 6), max: V(54, 60, 101) },
      lanes: yardLanes,
      cache: V(12, 0, 37),
      objective: 'Clear the yard. Open the exit gates.',
    },
    {
      id: 'slag',
      name: 'Slag Fields',
      trigger: { min: V(-14, 0, -14), max: V(14, 10, -2) },
      bounds: { min: V(-72, -30, -106), max: V(72, 60, 16) },
      lanes: slagLanes,
      cache: V(0, 0, -84),
      objective: 'Cross the Slag Fields. Break the swarm.',
    },
    {
      id: 'cinder',
      name: 'Cinder Flats',
      trigger: { min: V(-104, 0, 44), max: V(-91, 10, 60) },
      bounds: { min: V(-217, -30, -168), max: V(-88, 60, 78) },
      lanes: cinderLanes,
      cache: V(-104, 0, -145),
      objective: 'Cross the Cinder Flats. Keep moving: the ash is not empty.',
    },
    {
      id: 'vaults',
      name: 'Hydroponic Vaults',
      trigger: { min: V(100, 0, 39), max: V(120, 6, 47) },
      bounds: { min: V(73, -30, -153), max: V(180, 60, 98) },
      lanes: vaultLanes,
      cache: V(96, 0, -145),
      objective: 'Purge the Hydroponic Vaults. The overgrowth is awake.',
    },
    {
      id: 'approach',
      name: 'Relay Approach',
      trigger: { min: V(-20, 0, -136), max: V(20, 10, -122) },
      bounds: { min: V(-44, -30, -168), max: V(44, 60, -118) },
      lanes: approachLanes,
      cache: V(0, 0, -156),
      objective: 'Clear the approach. Reach the relay platform.',
    },
    {
      id: 'relay',
      name: 'Relay Platform',
      trigger: { min: V(-30, 2, -190), max: V(30, 12, -174) },
      bounds: { min: V(-34, -30, -238), max: V(34, 60, -170) },
      lanes: relayLanes,
      cache: V(-14, PLAT_Y, -230),
      objective: 'Destroy the Cargo Loader. Cut the Relay 9 uplink.',
    },
  ],
  pickups,
  hazards,
  weaponRack: { pos: V(-12, 0, 97), yaw: 0, weapon: 'arc_scattergun' },
  // New weapons, one rack per mid-branch arena plus one in the yard (docs/vaults-weapons-bosses-plan.md).
  racks: WEAPON_RACKS,
  relay: { pos: V(0, PLAT_Y, -226.5), interactRadius: 3.5, shutdownTime: 14, arena: 'relay' },
  extraction: { pos: V(0, 0, -258), radius: 4.5 },
  radio,
  signs,
  killY: -20,
  bounds: BOUNDS,
  zones: [
    {
      // Colder, paler ash haze outside the refinery walls (Ashfall cinderFlats.ts palette, lifted to read against the smoke).
      id: 'cinder_flats',
      min: V(-218, -30, -170),
      max: V(-88, 60, 80),
      blend: 25,
      fogColor: 0x4d4e54,
      fogDensity: 0.0125,
      ambientColor: 0x7d8799,
      ambientIntensity: 2.2,
      sunColor: 0xa9b8d2,
      sunIntensity: 2.0,
      skyTop: 0x10131c,
      skyHorizon: 0x6a6a70,
      particleColor: 0xb8bfcc,
      particleDensity: 1.5,
    },
    // Hydroponic Vaults: humid green-white haze under grow lamps (Ashfall hydroponicVaults.ts, lifted for an
    // interior; same values as VAULTS_LOOK in render/atmosphere.ts). Stairwell and exit tunnel share the look.
    ...(
      [
        ['vaults', 73, -154, 180, 98],
        ['vaults_stair', 42, 73, 73, 85],
        ['vaults_exit', 46, -153, 73, -137],
      ] as const
    ).map(([id, x0, z0, x1, z1]) => ({ id, min: V(x0, -30, z0), max: V(x1, 60, z1), blend: 6, ...VAULTS_HAZE })),
  ],
  branches: [{ id: 'mid', arenas: ['slag', 'cinder', 'vaults'] }],
};
