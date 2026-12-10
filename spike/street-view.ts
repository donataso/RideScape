import { importLibrary, setOptions } from '@googlemaps/js-api-loader';

const START = { lat: 46.3772696, lng: 7.6247067 };
const START_HEADING = 180;
const FADE_MS = 500;
const DEFAULT_HOP_M = 10;
const ZOOM_DISTANCE_M = 10;
const OVERSCAN = 1.3;
const BLUR_PX = 8;
const KEY_STORAGE = 'streetViewSpikeKey';
const SPEED_STORAGE = 'streetViewSpikeSpeed';
const ZOOM_STORAGE = 'streetViewSpikeZoom';
const MODE_STORAGE = 'streetViewSpikeMode';
const TURN_STORAGE = 'streetViewSpikeTurn';
const TURN_SHARE_STORAGE = 'streetViewSpikeTurnShare';

type Panorama = google.maps.StreetViewPanorama;
interface Hop {
  distanceM: number;
  heading: number;
  pano: string;
}

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const keyInput = byId<HTMLInputElement>('key');
const modeSelect = byId<HTMLSelectElement>('mode');
const speedInput = byId<HTMLInputElement>('speed');
const zoomInput = byId<HTMLInputElement>('zoom');
const turnSelect = byId<HTMLSelectElement>('turn');
const turnShareInput = byId<HTMLInputElement>('turn-share');
const blurInput = byId<HTMLInputElement>('blur');
const startButton = byId<HTMLButtonElement>('start');
const playButton = byId<HTMLButtonElement>('play');
const stepButton = byId<HTMLButtonElement>('step');
const instancesLabel = byId<HTMLSpanElement>('instances');
const stage = byId<HTMLDivElement>('stage');
const log = byId<HTMLPreElement>('log');

keyInput.value = localStorage.getItem(KEY_STORAGE) ?? '';
for (const [input, storageKey] of [[speedInput, SPEED_STORAGE], [zoomInput, ZOOM_STORAGE], [modeSelect, MODE_STORAGE], [turnSelect, TURN_STORAGE], [turnShareInput, TURN_SHARE_STORAGE]] as const) {
  input.value = localStorage.getItem(storageKey) ?? input.value;
  input.addEventListener('input', () => localStorage.setItem(storageKey, input.value));
}

let instances = 0;
let heading = START_HEADING;
let playing = false;
let busy = false;

function report(message: string) {
  log.textContent = `${new Date().toISOString().slice(11, 23)} ${message}\n${log.textContent}`.slice(0, 4000);
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const speedMs = () => Math.max(1, Number(speedInput.value) || 1) / 3.6;
const zoomScale = () => Math.max(1, Number(zoomInput.value) || 1);
const signedAngle = (from: number, to: number) => ((((to - from) % 360) + 540) % 360) - 180;
const angleDiff = (a: number, b: number) => Math.abs(signedAngle(a, b));

function distanceM(a: google.maps.LatLng, b: google.maps.LatLng): number {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const h =
    Math.sin(rad(b.lat() - a.lat()) / 2) ** 2 +
    Math.cos(rad(a.lat())) * Math.cos(rad(b.lat())) * Math.sin(rad(b.lng() - a.lng()) / 2) ** 2;
  return 2 * 6_371_008.8 * Math.asin(Math.min(1, Math.sqrt(h)));
}

function nearestLink(panorama: Panorama, wanted = heading): google.maps.StreetViewLink | undefined {
  const links = (panorama.getLinks() ?? []).filter((l): l is google.maps.StreetViewLink => !!l?.pano && l.heading != null);
  return links.sort((a, b) => angleDiff(a.heading!, wanted) - angleDiff(b.heading!, wanted))[0];
}

function arrival(panorama: Panorama): Promise<void> {
  return new Promise((resolve, reject) => {
    const onLinks = panorama.addListener('links_changed', () => {
      onLinks.remove();
      onStatus.remove();
      resolve();
    });
    const onStatus = panorama.addListener('status_changed', () => {
      if (panorama.getStatus() !== google.maps.StreetViewStatus.OK) {
        onLinks.remove();
        onStatus.remove();
        reject(new Error(`status ${panorama.getStatus()}`));
      }
    });
  });
}

function createPanorama(StreetViewPanorama: typeof google.maps.StreetViewPanorama, zIndex: number) {
  const element = document.createElement('div');
  element.style.zIndex = String(zIndex);
  stage.append(element);
  instances++;
  instancesLabel.textContent = `Panorama instances: ${instances}`;
  const panorama = new StreetViewPanorama(element, {
    disableDefaultUI: true,
    linksControl: false,
    clickToGo: false,
    showRoadLabels: false,
    motionTracking: false,
    pov: { heading, pitch: 0 },
  });
  return { element, panorama };
}

async function load(panorama: Panorama, link: google.maps.StreetViewLink, from = panorama.getPosition()): Promise<Hop> {
  panorama.setPov({ heading: link.heading!, pitch: 0 });
  const started = performance.now();
  const arrived = arrival(panorama);
  panorama.setPano(link.pano!);
  await arrived;
  const hop = { distanceM: from && panorama.getPosition() ? distanceM(from, panorama.getPosition()!) : 0, heading: link.heading!, pano: link.pano! };
  report(`${hop.pano} ${hop.distanceM.toFixed(1)} m, links after ${(performance.now() - started).toFixed(0)} ms`);
  return hop;
}

interface Player {
  step(): Promise<boolean>;
}

interface Ride {
  handover: Promise<void>;
  done: Promise<void>;
}

type View = ReturnType<typeof createPanorama>;

const hopMs = (distance: number) => (distance / speedMs()) * 1000;
const hopScale = (distance: number) => zoomScale() ** (distance / ZOOM_DISTANCE_M);

const turnedHeading = (from: number, to: number, progress: number) => from + signedAngle(from, to) * progress;
const handoverMs = (distance: number) => hopMs(distance) - Math.min(FADE_MS, hopMs(distance));

const turnShare = () => Math.min(1, Math.max(0.01, (Number(turnShareInput.value) || 100) / 100));
const turnProgress = (elapsed: number, endMs: number, share: number) =>
  Math.min(1, Math.max(0, (elapsed - endMs * (1 - share)) / Math.max(1, endMs * share)));

function faceAhead(arriving: View, hop: Hop, from: number): number | undefined {
  if (turnSelect.value === 'none') {
return undefined;
}
  const ahead = nearestLink(arriving.panorama, hop.heading)?.heading ?? hop.heading;
  const target = turnSelect.value === 'half' ? turnedHeading(from, ahead, 0.5) : ahead;
  arriving.panorama.setPov({ heading: target, pitch: 0 });
  return target;
}

function turn(panorama: Panorama, to: number | undefined, endMs: number): Promise<void> {
  if (to === undefined) {
return Promise.resolve();
}
  const from = panorama.getPov().heading ?? to;
  const share = turnShare();
  const started = performance.now();
  return new Promise((resolve) => {
    const frame = (now: number) => {
      const progress = turnProgress(now - started, endMs, share);
      panorama.setPov({ heading: turnedHeading(from, to, progress), pitch: 0 });
      if (progress < 1) {
requestAnimationFrame(frame);
} else {
resolve();
}
    };
    requestAnimationFrame(frame);
  });
}

function overscan(view: View) {
  view.element.style.inset = `${(-(OVERSCAN - 1) / 2) * 100}%`;
  view.panorama.setZoom(1 - Math.log2(OVERSCAN));
}

const arrivingScale = () => Math.max(1 / OVERSCAN, zoomScale() ** (-(speedMs() * FADE_MS) / 1000 / ZOOM_DISTANCE_M));

function presetScale(element: HTMLElement, scale: number) {
  element.style.transition = 'none';
  element.style.transform = `scale(${scale})`;
}

function blurHandover(leaving: HTMLElement, arriving: HTMLElement, fadeMs: number) {
  if (!blurInput.checked) {
return;
}
  const blurred = `blur(${BLUR_PX}px)`;
  leaving.animate([{ filter: 'blur(0px)' }, { filter: blurred }], { duration: fadeMs, fill: 'forwards' });
  arriving.animate([{ filter: blurred }, { filter: 'blur(0px)' }], { duration: fadeMs });
}

function resetRide(element: HTMLElement) {
  element.getAnimations().forEach((animation) => animation.cancel());
  element.style.transition = 'none';
  element.style.transform = '';
  element.style.opacity = '1';
}

function ride(element: HTMLElement, distance: number, fadeOut: boolean, fromScale = 1): Ride {
  const durationMs = hopMs(distance);
  const fadeMs = fadeOut ? Math.min(FADE_MS, durationMs) : 0;
  element.style.transition = `transform ${durationMs}ms linear, opacity ${fadeMs}ms ease-in ${durationMs - fadeMs}ms`;
  element.style.transform = `scale(${fromScale * hopScale(distance)})`;
  if (fadeOut) {
element.style.opacity = '0';
}
  return { handover: sleep(durationMs - fadeMs), done: sleep(durationMs).then(() => resetRide(element)) };
}

function rideUntilLoaded(
  view: View,
  arriving: View,
  pending: Promise<Hop | undefined>,
  estimateM: number,
  fromScale: number,
): Promise<(Ride & { hop: Hop; nextScale: number }) | undefined> {
  return new Promise((resolve, reject) => {
    let loaded = false;
    let failed = false;
    let hop: Hop | undefined;
    let fadeFrom: number | undefined;
    let ahead: number | undefined;
    let aheadChosen = false;
    let nextScale = 1;
    const share = turnShare();
    let finish = () => {};
    const done = new Promise<void>((resolveDone) => (finish = resolveDone));
    pending.then(
      (result) => {
        loaded = true;
        hop = result;
      },
      (error) => {
        failed = true;
        resetRide(view.element);
        reject(error);
      },
    );
    const { element, panorama } = view;
    const startHeading = panorama.getPov().heading ?? heading;
    const started = performance.now();
    element.style.transition = 'none';
    const frame = (now: number) => {
      if (failed) {
return;
}
      if (loaded && !hop) {
        resetRide(element);
        resolve(undefined);
        return;
      }
      const elapsed = now - started;
      const distance = hop?.distanceM ?? estimateM;
      const durationMs = hopMs(distance);
      element.style.transform = `scale(${fromScale * hopScale(distance) ** (elapsed / durationMs)})`;
      if (hop) {
        if (!aheadChosen) {
          nextScale = arrivingScale();
          presetScale(arriving.element, nextScale);
          ahead = faceAhead(arriving, hop, startHeading);
          aheadChosen = true;
        }
        if (ahead !== undefined) {
          const progress = turnProgress(elapsed, durationMs - FADE_MS, share);
          panorama.setPov({ heading: turnedHeading(startHeading, ahead, progress), pitch: 0 });
        }
      }
      if (hop && fadeFrom === undefined && elapsed >= durationMs - FADE_MS) {
        fadeFrom = elapsed;
        resolve({ hop, nextScale, handover: Promise.resolve(), done });
      }
      if (fadeFrom !== undefined) {
        const opacity = 1 - (elapsed - fadeFrom) / FADE_MS;
        if (opacity <= 0) {
          resetRide(element);
          finish();
          return;
        }
        element.style.opacity = String(opacity);
      }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
}

function preloadAfter(ready: Promise<void>, from: View, into: View, wanted: number): Promise<Hop | undefined> {
  return ready.then(() => {
    const link = nearestLink(from.panorama, wanted);
    if (!link) {
      report('no link ahead');
      return undefined;
    }
    return load(into.panorama, link, from.panorama.getPosition());
  });
}

function singlePlayer(front: View): Player {
  let lastHopM = DEFAULT_HOP_M;
  return {
    async step() {
      const link = nearestLink(front.panorama);
      if (!link) {
        report('no link ahead');
        return false;
      }
      await ride(front.element, lastHopM, false).done;
      const hop = await load(front.panorama, link);
      lastHopM = hop.distanceM || DEFAULT_HOP_M;
      heading = hop.heading;
      return true;
    },
  };
}

function fadePlayer(StreetViewPanorama: typeof google.maps.StreetViewPanorama, first: View): Player {
  let front = first;
  let back = createPanorama(StreetViewPanorama, 1);
  let backFree = Promise.resolve();
  let upcoming: Promise<Hop | undefined> | undefined;

  return {
    async step() {
      const pending = upcoming ?? preloadAfter(backFree, front, back, heading);
      upcoming = undefined;
      const hop = await pending;
      if (!hop) {
return false;
}
      const [leaving, arriving] = [front, back];
      const { handover, done } = ride(leaving.element, hop.distanceM, true);
      await handover;
      [front, back] = [arriving, leaving];
      heading = hop.heading;
      backFree = done.then(() => {
        leaving.element.style.zIndex = '1';
        arriving.element.style.zIndex = '2';
      });
      upcoming = preloadAfter(backFree, front, back, heading);
      upcoming.catch(() => undefined);
      return true;
    },
  };
}

function overlapPlayer(StreetViewPanorama: typeof google.maps.StreetViewPanorama, first: View): Player {
  let front = first;
  let back = createPanorama(StreetViewPanorama, 1);
  let backFree = Promise.resolve();
  let upcoming: Promise<Hop | undefined> | undefined;
  let lastHopM = DEFAULT_HOP_M;
  let frontScale = 1;
  [front, back].forEach(overscan);

  return {
    async step() {
      const pending = upcoming ?? preloadAfter(backFree, front, back, heading);
      upcoming = undefined;
      const [leaving, arriving] = [front, back];
      const handover = await rideUntilLoaded(leaving, arriving, pending, lastHopM, frontScale);
      if (!handover) {
return false;
}
      blurHandover(leaving.element, arriving.element, FADE_MS);
      frontScale = handover.nextScale;
      [front, back] = [arriving, leaving];
      heading = handover.hop.heading;
      lastHopM = handover.hop.distanceM || DEFAULT_HOP_M;
      backFree = handover.done.then(() => {
        leaving.element.style.zIndex = '1';
        arriving.element.style.zIndex = '2';
      });
      upcoming = preloadAfter(backFree, front, back, heading);
      upcoming.catch(() => undefined);
      return true;
    },
  };
}

function lookaheadPlayer(StreetViewPanorama: typeof google.maps.StreetViewPanorama, first: View): Player {
  let front = first;
  let next = createPanorama(StreetViewPanorama, 1);
  let spare = createPanorama(StreetViewPanorama, 0);
  let spareFree = Promise.resolve();
  let nextHop: Promise<Hop | undefined> | undefined;
  let frontScale = 1;
  [front, next, spare].forEach(overscan);

  return {
    async step() {
      const pending = nextHop ?? preloadAfter(Promise.resolve(), front, next, heading);
      nextHop = undefined;
      const hop = await pending;
      if (!hop) {
return false;
}
      const afterNext = preloadAfter(spareFree, next, spare, hop.heading);
      afterNext.catch(() => undefined);
      const [leaving, arriving, queued] = [front, next, spare];
      const nextScale = arrivingScale();
      presetScale(arriving.element, nextScale);
      const { handover, done } = ride(leaving.element, hop.distanceM, true, frontScale);
      const turned = turn(leaving.panorama, faceAhead(arriving, hop, leaving.panorama.getPov().heading ?? heading), handoverMs(hop.distanceM));
      await handover;
      blurHandover(leaving.element, arriving.element, Math.min(FADE_MS, hopMs(hop.distanceM)));
      frontScale = nextScale;
      [front, next, spare] = [arriving, queued, leaving];
      heading = hop.heading;
      nextHop = afterNext;
      spareFree = Promise.all([done, turned]).then(() => {
        leaving.element.style.zIndex = '0';
        queued.element.style.zIndex = '1';
        arriving.element.style.zIndex = '2';
      });
      return true;
    },
  };
}

const players = {
  single: (_: typeof google.maps.StreetViewPanorama, first: View) => singlePlayer(first),
  fade: fadePlayer,
  overlap: overlapPlayer,
  lookahead: lookaheadPlayer,
};

async function start() {
  const key = keyInput.value.trim();
  if (!key) {
    report('set the key');
    return;
  }
  localStorage.setItem(KEY_STORAGE, key);
  startButton.disabled = true;
  keyInput.disabled = true;
  modeSelect.disabled = true;
  (window as unknown as { gm_authFailure: () => void }).gm_authFailure = () => report('auth failure: check the key');
  setOptions({ key, v: 'weekly' });
  const { StreetViewPanorama } = await importLibrary('streetView');

  const first = createPanorama(StreetViewPanorama, 2);
  const arrived = arrival(first.panorama);
  first.panorama.setPosition(START);
  await arrived;
  report(`start ${first.panorama.getPano()}`);

  const player = players[modeSelect.value as keyof typeof players](StreetViewPanorama, first);

  const runStep = async () => {
    busy = true;
    try {
      return await player.step();
    } catch (error) {
      report(String(error));
      return false;
    } finally {
      busy = false;
    }
  };

  stepButton.disabled = false;
  playButton.disabled = false;
  stepButton.onclick = () => !busy && runStep();
  playButton.onclick = async () => {
    playing = !playing;
    playButton.textContent = playing ? 'Pause' : 'Play';
    stepButton.disabled = playing;
    while (playing) {
      if (busy) {
        await sleep(50);
        continue;
      }
      if (!(await runStep())) {
        playing = false;
        playButton.textContent = 'Play';
        stepButton.disabled = false;
      }
    }
  };
}

startButton.onclick = () => start().catch((error) => report(String(error)));
