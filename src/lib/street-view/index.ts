// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as THREE from 'three';
import { createNode, loadStrip, localFrame, stripCovers, turnedHeading, type Look, type PanoNode, type ViewMetrics } from './panorama';
import { bindPano, panoUniforms, streetShader } from './shader';
import { signedAngle, wrap, type PanoStop, type StopSource, type UTurn } from './stops';
import type { TilesClient } from './tiles-client';

export { findStartPano, LinkExplorer, type ExplorerState, type Junction, type Turn } from './link-explorer';
export type { Metadata } from './tiles-client';
export { RouteStops, type StreetViewPath } from './route-stops';
export type { LatLon, PanoStop, StopSource, UTurn } from './stops';
export { TilesClient } from './tiles-client';

const CAMERA_HEIGHT_M = 2.5;
const WALL_HEIGHT_M = 15;
const FAR_DISTANCE_M = 1000;
const SKY_RADIUS = 100;
const PANOS_AHEAD = 2;
const CAMERA_FOV_DEG = 60;
const MIN_HOP_S = 1.5;
const DETAIL_MAX_SPEED_MS = 35 / 3.6;
const LONG_FRAME_MS = 50;
const MAX_LOOK_PITCH_DEG = 60;
const LOOK_RESET_MS = 150;
const LOOKING_DEG = 0.5;
const U_TURN_MS = 1000;

export interface StreetViewOptions {
  wallsM: number;
  fadeShare: number;
  parallax: number;
  groundM: number;
}

export const DEFAULT_STREET_VIEW_OPTIONS: StreetViewOptions = { wallsM: 12, fadeShare: 0.1, parallax: 0.5, groundM: 150 };

export interface StreetViewConfig {
  container: HTMLElement;
  client: TilesClient;
  source: StopSource;
  distanceAt: (nowMs: number) => number;
  speedMs: () => number;
  options?: Partial<StreetViewOptions>;
  onLog?: (message: string) => void;
  onError?: (error: unknown) => void;
  /** True while the view is turned away from the riding direction. */
  onLookChange?: (looking: boolean) => void;
}

export interface StreetView {
  setOptions(options: Partial<StreetViewOptions>): void;
  /** Turns the view back to the riding direction. */
  resetLook(): void;
  dispose(): void;
}

interface Stop {
  node: PanoNode;
  pathM: number;
}

export async function createStreetView(config: StreetViewConfig): Promise<StreetView> {
  const { client, source } = config;
  const log = config.onLog ?? (() => {});
  const options = { ...DEFAULT_STREET_VIEW_OPTIONS, ...config.options };
  const riderM = () => config.distanceAt(performance.now());

  let seenUTurn = source.uTurn?.id;
  const firstStop = await source.next(-Infinity, -Infinity, riderM());
  if (!firstStop) {
    throw new Error('No Street View imagery here');
  }
  firstStop.meta ??= await client.fetchMetadata(firstStop.panoId);
  const toLocal = localFrame({ lat: firstStop.meta.lat, lng: firstStop.meta.lng });

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(window.devicePixelRatio);
  Object.assign(renderer.domElement.style, { display: 'block', width: '100%', height: '100%' });
  config.container.prepend(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(CAMERA_FOV_DEG, 1, 0.1, 1000);
  const view: ViewMetrics = { pixelsPer360: 0, halfWidthDeg: CAMERA_FOV_DEG / 2, halfHeightDeg: CAMERA_FOV_DEG / 2 };
  const resize = () => {
    const { clientWidth, clientHeight } = config.container;
    renderer.setSize(clientWidth, clientHeight, false);
    camera.aspect = clientWidth / Math.max(1, clientHeight);
    camera.updateProjectionMatrix();
    const horizontalFov = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(CAMERA_FOV_DEG) / 2) * camera.aspect);
    view.halfWidthDeg = THREE.MathUtils.radToDeg(horizontalFov) / 2;
    view.pixelsPer360 = (renderer.domElement.width * 2 * Math.PI) / horizontalFov;
  };
  const look: Look = { yawDeg: 0, pitchDeg: 0 };
  let resetting = false;
  let looking = false;
  const notifyLook = () => {
    const now = Math.abs(look.yawDeg) > LOOKING_DEG || Math.abs(look.pitchDeg) > LOOKING_DEG;
    if (now !== looking) {
      looking = now;
      config.onLookChange?.(looking);
    }
  };
  const canvas = renderer.domElement;
  Object.assign(canvas.style, { touchAction: 'none', cursor: 'grab' });
  let drag: { x: number; y: number } | undefined;
  canvas.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary) {
      return;
    }
    drag = { x: e.clientX, y: e.clientY };
    resetting = false;
    canvas.setPointerCapture(e.pointerId);
    canvas.style.cursor = 'grabbing';
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag || !e.isPrimary) {
      return;
    }
    const degPerPx = (view.halfWidthDeg * 2) / Math.max(1, config.container.clientWidth);
    look.yawDeg = signedAngle(0, look.yawDeg - (e.clientX - drag.x) * degPerPx);
    look.pitchDeg = THREE.MathUtils.clamp(look.pitchDeg + (e.clientY - drag.y) * degPerPx, -MAX_LOOK_PITCH_DEG, MAX_LOOK_PITCH_DEG);
    drag = { x: e.clientX, y: e.clientY };
    notifyLook();
  });
  const endDrag = () => {
    if (!drag) {
      return;
    }
    drag = undefined;
    canvas.style.cursor = 'grab';
    refreshDetail();
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);

  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(config.container);
  resize();

  const a = panoUniforms();
  const b = panoUniforms();
  const uniforms = {
    blend: { value: 0 },
    cameraHeight: { value: CAMERA_HEIGHT_M },
    wallDistance: { value: options.wallsM },
    wallHeight: { value: WALL_HEIGHT_M },
    farDistance: { value: FAR_DISTANCE_M },
    parallax: { value: options.parallax },
    groundDistance: { value: options.groundM },
    aCenter: a.center,
    aHeading: a.heading,
    aBase: a.base,
    aStrip: a.strip,
    aStripBounds: a.stripBounds,
    bCenter: b.center,
    bHeading: b.heading,
    bBase: b.base,
    bStrip: b.strip,
    bStripBounds: b.stripBounds,
  };
  const geometry = new THREE.SphereGeometry(SKY_RADIUS, 64, 32);
  const material = new THREE.ShaderMaterial({ ...streetShader, uniforms, side: THREE.BackSide, depthTest: false, depthWrite: false });
  const sky = new THREE.Mesh(geometry, material);
  sky.frustumCulled = false;
  scene.add(sky);

  const route: Stop[] = [];
  let disposed = false;
  let failed = false;
  const dispose = () => {
    disposed = true;
    renderer.setAnimationLoop(null);
    resizeObserver.disconnect();
    route.splice(0).forEach((stop) => stop.node.dispose());
    geometry.dispose();
    material.dispose();
    renderer.dispose();
    renderer.domElement.remove();
  };

  const loadStop = async (stop: PanoStop): Promise<Stop> => {
    const started = performance.now();
    const meta = stop.meta ?? (await client.fetchMetadata(stop.panoId));
    const node = await createNode(client, {
      meta,
      position: toLocal(meta.lat, meta.lng),
      inHeading: stop.inHeading,
      outHeading: stop.outHeading,
      view,
      look,
      withDetail: config.speedMs() <= DETAIL_MAX_SPEED_MS,
    });
    const detail = node.strip ? `${node.strip.tiles} detail tiles at zoom ${node.strip.zoom}` : 'no detail';
    log(`${meta.panoId} ${detail} in ${(performance.now() - started).toFixed(0)} ms`);
    return { node, pathM: stop.pathM };
  };

  try {
    route.push(await loadStop(firstStop));
  } catch (error) {
    dispose();
    throw error;
  }

  const refreshing = new Set<PanoNode>();
  const refreshNode = (node: PanoNode) => {
    const headingDeg = node.viewHeading + look.yawDeg;
    if (refreshing.has(node) || node.disposed || stripCovers(node.strip, headingDeg, look.pitchDeg, view)) {
      return;
    }
    refreshing.add(node);
    loadStrip(client, node.meta, view, headingDeg, look.pitchDeg)
      .then((strip) => {
        if (!strip) {
          return;
        }
        if (node.disposed) {
          strip.texture.dispose();
          return;
        }
        renderer.initTexture(strip.texture);
        const old = node.strip;
        node.strip = strip;
        old?.texture.dispose();
        log(`${node.meta.panoId} ${strip.tiles} look tiles at zoom ${strip.zoom}`);
      })
      .catch((error) => log(String(error)))
      .finally(() => {
        refreshing.delete(node);
        if (!drag && !resetting) {
          refreshNode(node);
        }
      });
  };
  function refreshDetail() {
    if (config.speedMs() > DETAIL_MAX_SPEED_MS) {
      return;
    }
    route.forEach((stop) => refreshNode(stop.node));
  }

  let loading = false;
  let epoch = 0;
  const fillAhead = () => {
    if (disposed || failed || loading || route.length > PANOS_AHEAD) {
      return;
    }
    const last = route[route.length - 1];
    loading = true;
    const startedEpoch = epoch;
    const riddenM = riderM();
    source
      .next(last.pathM, Math.max(last.pathM + config.speedMs() * MIN_HOP_S, riddenM), riddenM)
      .then(async (stop) => {
        if (!stop || startedEpoch !== epoch) {
          return;
        }
        const loaded = await loadStop(stop);
        if (disposed || startedEpoch !== epoch) {
          loaded.node.dispose();
          return;
        }
        renderer.initTexture(loaded.node.base);
        if (loaded.node.strip) {
          renderer.initTexture(loaded.node.strip.texture);
        }
        route.push(loaded);
      })
      .catch((error) => {
        failed = true;
        log(String(error));
        config.onError?.(error);
      })
      .finally(() => {
        if (startedEpoch === epoch) {
          loading = false;
        }
      });
  };

  let uTurnStartedMs: number | undefined;
  const applyUTurn = (uTurn: UTurn) => {
    seenUTurn = uTurn.id;
    epoch++;
    loading = false;
    const index = Math.max(0, route.findIndex((stop) => stop.node.meta.panoId === uTurn.panoId));
    const behind = route[index];
    const ahead = route[index + 1];
    const reversed: Stop[] = [];
    if (ahead && ahead.pathM > uTurn.atM && uTurn.atM > behind.pathM) {
      const spanM = ((uTurn.backM - uTurn.atM) * (ahead.pathM - behind.pathM)) / (uTurn.atM - behind.pathM);
      reversed.push({ node: ahead.node, pathM: uTurn.backM - spanM });
    }
    reversed.push({ node: behind.node, pathM: uTurn.backM });
    route.forEach((stop) => {
      if (reversed.some((kept) => kept.node === stop.node)) {
        stop.node.viewHeading = wrap(stop.node.viewHeading + 180, 360);
      } else {
        stop.node.dispose();
      }
    });
    route.splice(0, route.length, ...reversed);
    uTurnStartedMs = performance.now();
    refreshDetail();
  };

  let lastFrame = performance.now();
  renderer.setAnimationLoop((now: number) => {
    const frameMs = now - lastFrame;
    lastFrame = now;
    const distanceM = config.distanceAt(now);
    if (frameMs > LONG_FRAME_MS) {
      log(`long frame ${frameMs.toFixed(0)} ms at ${distanceM.toFixed(1)} m`);
    }
    const uTurn = source.uTurn;
    if (uTurn && uTurn.id !== seenUTurn) {
      applyUTurn(uTurn);
    }
    while (route.length > 1 && distanceM >= route[1].pathM) {
      route.shift()!.node.dispose();
    }
    fillAhead();

    const [current, next] = route;
    const span = next ? next.pathM - current.pathM : 0;
    const progress = span > 0 ? THREE.MathUtils.clamp((distanceM - current.pathM) / span, 0, 1) : 0;
    camera.position.copy(current.node.position);
    if (next) {
      camera.position.lerp(next.node.position, progress);
    }

    bindPano(a, current.node);
    bindPano(b, (next ?? current).node);
    const fade = options.fadeShare;
    uniforms.blend.value = next && fade > 0 ? THREE.MathUtils.clamp((progress - (1 - fade)) / fade, 0, 1) : 0;
    uniforms.wallDistance.value = options.wallsM;
    uniforms.parallax.value = options.parallax;
    uniforms.groundDistance.value = options.groundM;
    sky.position.copy(camera.position);

    if (resetting) {
      const keep = Math.exp(-frameMs / LOOK_RESET_MS);
      look.yawDeg *= keep;
      look.pitchDeg *= keep;
      if (Math.abs(look.yawDeg) < LOOKING_DEG / 10 && Math.abs(look.pitchDeg) < LOOKING_DEG / 10) {
        look.yawDeg = 0;
        look.pitchDeg = 0;
        resetting = false;
        refreshDetail();
      }
      notifyLook();
    }
    let uTurnYawDeg = 0;
    if (uTurnStartedMs !== undefined) {
      const t = Math.min(1, (now - uTurnStartedMs) / U_TURN_MS);
      uTurnYawDeg = 180 * (1 - THREE.MathUtils.smootherstep(t, 0, 1));
      if (t === 1) {
        uTurnStartedMs = undefined;
      }
    }
    const yaw =
      (next ? turnedHeading(current.node.viewHeading, next.node.viewHeading, progress) : current.node.viewHeading) + look.yawDeg + uTurnYawDeg;
    camera.rotation.set(THREE.MathUtils.degToRad(look.pitchDeg), THREE.MathUtils.degToRad(-yaw), 0, 'YXZ');

    renderer.render(scene, camera);
  });

  return {
    setOptions: (value) => {
      Object.assign(options, value);
    },
    resetLook: () => {
      resetting = looking;
    },
    dispose,
  };
}
