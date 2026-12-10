import { createStreetView, findStartPano, LinkExplorer, TilesClient, type ExplorerState, type StreetView, type Turn } from '../src/lib/street-view';

const START = { lat: 46.3772696, lon: 7.6247067 };
const START_HEADING_DEG = 180;
const KEY_STORAGE = 'streetViewSpikeKey';
const SPEED_STORAGE = 'streetViewSpikeSpeed';
const WALLS_STORAGE = 'streetViewSpikeWalls';
const FADE_STORAGE = 'streetViewSpikeFade';
const PARALLAX_STORAGE = 'streetViewSpikeParallax';
const GROUND_STORAGE = 'streetViewSpikeGround';

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const keyInput = byId<HTMLInputElement>('key');
const speedInput = byId<HTMLInputElement>('speed');
const wallsInput = byId<HTMLInputElement>('walls');
const fadeInput = byId<HTMLInputElement>('fade');
const parallaxInput = byId<HTMLInputElement>('parallax');
const groundInput = byId<HTMLInputElement>('ground');
const startButton = byId<HTMLButtonElement>('start');
const playButton = byId<HTMLButtonElement>('play');
const stage = byId<HTMLDivElement>('stage');
const log = byId<HTMLPreElement>('log');
const turns = byId<HTMLDivElement>('turns');
const turnLeft = byId<HTMLButtonElement>('turn-left');
const turnRight = byId<HTMLButtonElement>('turn-right');
const junctionDistance = byId<HTMLSpanElement>('junction-distance');

function report(message: string) {
  log.textContent = `${new Date().toISOString().slice(11, 23)} ${message}\n${log.textContent}`.slice(0, 4000);
}

const speedMs = () => Math.max(1, Number(speedInput.value) || 1) / 3.6;
const percentOf = (input: HTMLInputElement) => Math.min(100, Math.max(0, Number(input.value) || 0)) / 100;
const options = () => ({
  wallsM: Math.max(1, Number(wallsInput.value) || 1),
  fadeShare: percentOf(fadeInput),
  parallax: percentOf(parallaxInput),
  groundM: Math.max(1, Number(groundInput.value) || 1),
});

let streetView: StreetView | undefined;
let explorer: LinkExplorer | undefined;
let playing = false;
let distanceM = 0;
let lastMs = performance.now();

const distanceAt = (nowMs: number) => {
  if (playing && explorer) {
    distanceM = Math.min(explorer.lengthM, distanceM + (speedMs() * Math.max(0, nowMs - lastMs)) / 1000);
  }
  lastMs = nowMs;
  return distanceM;
};

function showTurns(state: ExplorerState) {
  const options = state.junction?.options ?? [];
  turns.hidden = options.length === 0;
  for (const [button, turn] of [[turnLeft, 'left'], [turnRight, 'right']] as const) {
    button.hidden = !options.includes(turn);
    button.classList.toggle('active', state.turn === turn);
  }
}

const updateJunctionDistance = () => {
  const junction = explorer?.state.junction;
  junctionDistance.textContent = junction ? `${Math.max(0, junction.pathM - distanceM).toFixed(0)} m` : '';
  requestAnimationFrame(updateJunctionDistance);
};
requestAnimationFrame(updateJunctionDistance);

const chooseTurn = (turn: Turn) => explorer?.setTurn(turn);
turnLeft.onclick = () => chooseTurn('left');
turnRight.onclick = () => chooseTurn('right');
window.addEventListener('keydown', (event) => {
  if (event.target instanceof HTMLInputElement) {
    return;
  }
  if (event.key === 'ArrowLeft') {
    chooseTurn('left');
  } else if (event.key === 'ArrowRight') {
    chooseTurn('right');
  }
});

keyInput.value = localStorage.getItem(KEY_STORAGE) ?? '';
for (const [input, storageKey] of [
  [speedInput, SPEED_STORAGE],
  [wallsInput, WALLS_STORAGE],
  [fadeInput, FADE_STORAGE],
  [parallaxInput, PARALLAX_STORAGE],
  [groundInput, GROUND_STORAGE],
] as const) {
  input.value = localStorage.getItem(storageKey) ?? input.value;
  input.addEventListener('input', () => {
    localStorage.setItem(storageKey, input.value);
    streetView?.setOptions(options());
  });
}

async function start() {
  const key = keyInput.value.trim();
  if (!key) {
    report('set the key');
    return;
  }
  localStorage.setItem(KEY_STORAGE, key);
  startButton.disabled = true;
  keyInput.disabled = true;

  const client = await TilesClient.create(key);
  const startPano = await findStartPano(client, START);
  explorer = await LinkExplorer.create(client, startPano.panoId, START_HEADING_DEG, showTurns);
  streetView = await createStreetView({
    container: stage,
    client,
    source: explorer,
    distanceAt,
    speedMs,
    options: options(),
    onLog: report,
    onError: (error) => report(`error: ${String(error)}`),
  });
  playButton.disabled = false;
  playButton.onclick = () => {
    distanceAt(performance.now());
    playing = !playing;
    playButton.textContent = playing ? 'Pause' : 'Play';
  };
}

startButton.onclick = () =>
  start().catch((error) => {
    report(String(error));
    startButton.disabled = false;
    keyInput.disabled = false;
  });
