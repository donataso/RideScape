// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as THREE from 'three';
import { angleDiff, signedAngle, wrap } from './stops';
import type { Metadata, TilesClient } from './tiles-client';

const BASE_ZOOM = 0;
const MAX_DETAIL_ZOOM = 4;
const STRIP_MARGIN_DEG = 10;
const MAX_STRIP_HALF_WIDTH_DEG = 170;
const EARTH_RADIUS_M = 6_371_008.8;

export interface ViewMetrics {
  pixelsPer360: number;
  halfWidthDeg: number;
  halfHeightDeg: number;
}

export interface Strip {
  texture: THREE.CanvasTexture;
  bounds: THREE.Vector4;
  zoom: number;
  tiles: number;
  centerDeg: number;
  pitchDeg: number;
  halfWidthDeg: number;
  halfHeightDeg: number;
}

export interface PanoNode {
  meta: Metadata;
  position: THREE.Vector3;
  viewHeading: number;
  base: THREE.CanvasTexture;
  strip?: Strip;
  disposed: boolean;
  dispose(): void;
}

export interface Look {
  yawDeg: number;
  pitchDeg: number;
}

export const turnedHeading = (from: number, to: number, progress: number) => from + signedAngle(from, to) * progress;
const midHeading = (from: number, to: number) => turnedHeading(from, to, 0.5);

export function localFrame(origin: { lat: number; lng: number }) {
  const rad = THREE.MathUtils.degToRad;
  return (lat: number, lng: number) => {
    const east = rad(lng - origin.lng) * EARTH_RADIUS_M * Math.cos(rad(origin.lat));
    const north = rad(lat - origin.lat) * EARTH_RADIUS_M;
    return new THREE.Vector3(east, 0, -north);
  };
}

export const compassOf = (from: THREE.Vector3, to: THREE.Vector3) =>
  wrap(THREE.MathUtils.radToDeg(Math.atan2(to.x - from.x, -(to.z - from.z))), 360);

const maxZoomOf = (meta: Metadata) => Math.ceil(Math.log2(meta.imageWidth / meta.tileWidth));

function detailZoomOf(meta: Metadata, view: ViewMetrics): number {
  const maxZoom = maxZoomOf(meta);
  const limit = Math.min(maxZoom, MAX_DETAIL_ZOOM);
  for (let zoom = 0; zoom < limit; zoom++) {
    if (meta.imageWidth / 2 ** (maxZoom - zoom) >= view.pixelsPer360) {
      return zoom;
    }
  }
  return limit;
}

function levelOf(meta: Metadata, zoom: number) {
  const maxZoom = maxZoomOf(meta);
  const z = Math.min(zoom, maxZoom);
  const factor = 2 ** (maxZoom - z);
  const width = Math.ceil(meta.imageWidth / factor);
  const height = Math.ceil(meta.imageHeight / factor);
  return { z, width, height, cols: Math.ceil(width / meta.tileWidth), rows: Math.ceil(height / meta.tileHeight) };
}

function createTexture(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  return texture;
}

interface TileSpan {
  zoom: number;
  cols: number[];
  rows: number[];
  width: number;
  height: number;
}

async function drawTiles(client: TilesClient, meta: Metadata, span: TileSpan): Promise<HTMLCanvasElement> {
  const canvas = document.createElement('canvas');
  canvas.width = span.width;
  canvas.height = span.height;
  const context = canvas.getContext('2d')!;
  await Promise.all(
    span.cols.flatMap((col, colIndex) =>
      span.rows.map(async (row, rowIndex) => {
        const tile = await client.fetchTile(meta.panoId, span.zoom, col, row);
        if (!tile) {
          return;
        }
        context.drawImage(tile, colIndex * meta.tileWidth, rowIndex * meta.tileHeight);
        tile.close();
      }),
    ),
  );
  return canvas;
}

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, index) => from + index);

async function createBase(client: TilesClient, meta: Metadata): Promise<THREE.CanvasTexture> {
  const level = levelOf(meta, BASE_ZOOM);
  const canvas = await drawTiles(client, meta, {
    zoom: level.z,
    cols: range(0, level.cols - 1),
    rows: range(0, level.rows - 1),
    width: level.width,
    height: level.height,
  });
  const texture = createTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  return texture;
}

interface StripRequest {
  zoom: number;
  centerDeg: number;
  pitchDeg: number;
  halfWidthDeg: number;
  halfHeightDeg: number;
}

async function createStrip(client: TilesClient, meta: Metadata, request: StripRequest): Promise<Strip> {
  const level = levelOf(meta, request.zoom);
  const halfWidthDeg = Math.min(request.halfWidthDeg, MAX_STRIP_HALF_WIDTH_DEG);
  const centerX = wrap(0.5 + signedAngle(meta.heading, request.centerDeg) / 360, 1) * level.width;
  const halfWidth = (halfWidthDeg / 360) * level.width;
  const firstCol = Math.floor((centerX - halfWidth) / meta.tileWidth);
  const lastCol = Math.floor((centerX + halfWidth) / meta.tileWidth);
  const centerY = (0.5 - request.pitchDeg / 180) * level.height;
  const halfHeight = (request.halfHeightDeg / 180) * level.height;
  const firstRow = Math.max(0, Math.floor((centerY - halfHeight) / meta.tileHeight));
  const lastRow = Math.min(level.rows - 1, Math.floor((centerY + halfHeight) / meta.tileHeight));
  const colCount = lastCol - firstCol + 1;
  const rowCount = lastRow - firstRow + 1;
  const canvas = await drawTiles(client, meta, {
    zoom: level.z,
    cols: range(firstCol, lastCol).map((col) => wrap(col, level.cols)),
    rows: range(firstRow, lastRow),
    width: colCount * meta.tileWidth,
    height: rowCount * meta.tileHeight,
  });
  const bounds = new THREE.Vector4(
    wrap((firstCol * meta.tileWidth) / level.width, 1),
    (colCount * meta.tileWidth) / level.width,
    (firstRow * meta.tileHeight) / level.height,
    (rowCount * meta.tileHeight) / level.height,
  );
  return {
    texture: createTexture(canvas),
    bounds,
    zoom: level.z,
    tiles: colCount * rowCount,
    centerDeg: request.centerDeg,
    pitchDeg: request.pitchDeg,
    halfWidthDeg,
    halfHeightDeg: request.halfHeightDeg,
  };
}

/** Whether the strip holds the whole view when looking at `headingDeg` and `pitchDeg`. */
export function stripCovers(strip: Strip | undefined, headingDeg: number, pitchDeg: number, view: ViewMetrics): boolean {
  return (
    !!strip &&
    angleDiff(headingDeg, strip.centerDeg) + view.halfWidthDeg <= strip.halfWidthDeg &&
    Math.abs(pitchDeg - strip.pitchDeg) + view.halfHeightDeg <= strip.halfHeightDeg
  );
}

/** Detail strip for looking at `headingDeg` and `pitchDeg`; undefined when the base image is as sharp. */
export function loadStrip(client: TilesClient, meta: Metadata, view: ViewMetrics, headingDeg: number, pitchDeg: number, extraWidthDeg = 0) {
  const zoom = detailZoomOf(meta, view);
  if (zoom <= BASE_ZOOM) {
    return Promise.resolve(undefined);
  }
  return createStrip(client, meta, {
    zoom,
    centerDeg: headingDeg,
    pitchDeg,
    halfWidthDeg: view.halfWidthDeg + STRIP_MARGIN_DEG + extraWidthDeg,
    halfHeightDeg: view.halfHeightDeg + STRIP_MARGIN_DEG,
  });
}

export interface NodeRequest {
  meta: Metadata;
  position: THREE.Vector3;
  inHeading: number;
  outHeading: number;
  view: ViewMetrics;
  look: Look;
  withDetail: boolean;
}

export async function createNode(client: TilesClient, request: NodeRequest): Promise<PanoNode> {
  const { meta, inHeading, outHeading, view, look } = request;
  const viewHeading = midHeading(inHeading, outHeading);
  const [base, strip] = await Promise.all([
    createBase(client, meta),
    request.withDetail
      ? loadStrip(client, meta, view, viewHeading + look.yawDeg, look.pitchDeg, angleDiff(inHeading, outHeading))
      : undefined,
  ]);
  const node: PanoNode = {
    meta,
    position: request.position,
    viewHeading,
    base,
    strip,
    disposed: false,
    dispose() {
      node.disposed = true;
      base.dispose();
      node.strip?.texture.dispose();
    },
  };
  return node;
}
