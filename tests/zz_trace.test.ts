import { it } from 'vitest';
import { REFINERY } from '../src/content/level';
import { Run } from '../src/game/run';
import { DEFAULT_FACTORIES } from '../src/game/factories';
import { Bot, type PactPolicy } from '../src/game/bot';
const BASE: any = { moveX: 0, moveZ: 0, fireHeld: false, firePressed: false, jump: false, dash: false, reload: false, slot1: false, slot2: false, backup: false, interactPressed: false, interactHeld: false, yaw: 0, pitch: 0 };
for (const POL of ['none', 'coil', 'arc'] as PactPolicy[]) for (const ASSIST of [false, true]) it(`trace ${POL} ${ASSIST}`, async () => {
  const run = await Run.create({ level: REFINERY, seed: 'AUTOPLAY-1', starter: 'coil_carbine' }, DEFAULT_FACTORIES);
  const bot = new Bot(POL, REFINERY.playerStart.yaw); run.start(); bot.assistOn = ASSIST;
  let peak = 0, slagSpawns = 0;
  while (!run.finished && run.time < 20 * 60) {
    if (run.draft) { const o = run.draft.offer; const d = bot.pickDraft(o); if (d.action === 'pick') run.draftPick(o.offerId, d.index); else run.draftSkip(o.offerId); continue; }
    run.step({ ...BASE, ...bot.step(run) });
    for (const e of run.drainEvents()) if (e.type === 'enemy_spawn' && run.director.status.arena === 'slag') slagSpawns++;
    if (Math.floor(run.time*60) % 1800 === 0) { const w = run.weapons, st = run.director.status; if ((Math.floor(run.time*60)%600===0 && run.time>440 && run.time<520)) for (const e of run.enemies.renderStates(1)) if (e.state!=='dead') console.log(`TR   t=${run.time.toFixed(0)} #${e.id} ${e.kind} ${e.state} ${e.pos.x.toFixed(0)},${e.pos.y.toFixed(1)},${e.pos.z.toFixed(0)}`);
 console.log(`TR t=${run.time.toFixed(0)} hp=${run.player.health.toFixed(0)} pos=${run.player.pos.x.toFixed(0)},${run.player.pos.z.toFixed(0)} coil=${w.magazine('coil_carbine')}/${w.reserve('coil_carbine')} arena=${st.arena} wave=${st.wave} live=${st.live} q=${st.queued}`); }
    if (run.director.status.arena === 'slag') peak = Math.max(peak, run.director.status.live);
  }
  console.log(`TR ${POL} assist=${ASSIST} outcome=${run.outcome} time=${(run.time/60).toFixed(1)}min slagPeak=${peak} slagSpawns=${slagSpawns}`);
  run.dispose();
}, 300000);
