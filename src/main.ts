import './styles/ui.css';
import { Game, parseDevParams } from './game/game';

const canvas = document.getElementById('game') as HTMLCanvasElement;
const uiRoot = document.getElementById('ui') as HTMLElement;
const errorBox = document.getElementById('boot-error') as HTMLElement;

function showError(err: unknown): void {
  const msg = err instanceof Error ? `${err.message}\n${err.stack ?? ''}` : String(err);
  errorBox.style.display = 'flex';
  errorBox.style.whiteSpace = 'pre-wrap';
  errorBox.textContent = `ASHFALL: SLAGWIRE failed to start\n\n${msg}`;
}

function webglAvailable(): boolean {
  try {
    const probe = document.createElement('canvas');
    return !!(probe.getContext('webgl2') || probe.getContext('webgl'));
  } catch {
    return false;
  }
}

const dev = parseDevParams(window.location.search);
if (!webglAvailable()) {
  showError('This game needs WebGL, and it is turned off or unavailable in this browser.\nEnable hardware acceleration, or open it in desktop Chrome or Firefox.');
} else {
  try {
    const game = new Game(canvas, uiRoot, dev);
    if (dev.active) (window as unknown as { __ashfall: Game }).__ashfall = game;
    game.boot().catch(showError);
  } catch (err) {
    showError(err);
  }
}
window.addEventListener('unhandledrejection', (e) => console.error('[ashfall] unhandled rejection', e.reason));
