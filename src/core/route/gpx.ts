// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

export interface GeoPoint {
  lat: number;
  lon: number;
  ele?: number;
}

const POINT = (tag: string) => new RegExp(`<${tag}\\b([^>]*?)(?:/>|>([\\s\\S]*?)</${tag}>)`, 'g');
const ELE = /<ele>\s*([^<]*?)\s*<\/ele>/;

function attribute(attrs: string, name: string): number {
  const match = new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`).exec(attrs);
  return match ? Number(match[1]) : NaN;
}

/** Track points, else route points. */
export function parseGpx(text: string): GeoPoint[] {
  let matches = [...text.matchAll(POINT('trkpt'))];
  if (!matches.length) {
matches = [...text.matchAll(POINT('rtept'))];
}
  if (!matches.length) {
throw new Error('GPX has no track or route points');
}
  const points = matches.map(([, attrs, body], i) => {
    const lat = attribute(attrs, 'lat');
    const lon = attribute(attrs, 'lon');
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
throw new Error(`GPX point ${i + 1} has no valid position`);
}
    const ele = ELE.exec(body ?? '')?.[1];
    return ele && Number.isFinite(Number(ele)) ? { lat, lon, ele: Number(ele) } : { lat, lon };
  });
  if (points.length < 2) {
throw new Error('GPX needs at least 2 points');
}
  return points;
}
