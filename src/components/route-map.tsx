// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import maplibregl, { type GeoJSONSource } from 'maplibre-gl';
import { useEffect, useRef, useState } from 'react';
import { loadCoverageTile } from '@/lib/street-view/coverage';
import { cn } from '@/lib/utils';

const styleUrl = (dark: boolean) => `https://tiles.openfreemap.org/styles/${dark ? 'dark' : 'liberty'}`;
const ROUTE_COLOR = '#e8622c';
const FOLLOW_ZOOM = 16;
const PICK_ZOOM = 15;
const COVERAGE_MIN_ZOOM = 15;
const COVERAGE_PROTOCOL = 'coverage';
const FRAME_MS = 33;
const BEARING_EASE_MS = 400;
/** Room for the start/end flags, which stand above their point. */
const FIT_PADDING = { top: 52, bottom: 28, left: 36, right: 36 };
const FLAG_SVG =
  '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M5 22V3" fill="none"/><path d="M5 4h12l-2.5 4.5L17 13H5z"/></svg>';

maplibregl.addProtocol(COVERAGE_PROTOCOL, async ({ url }, { signal }) => ({
  data: await loadCoverageTile(url.slice(`${COVERAGE_PROTOCOL}://`.length), signal),
}));

function flagMarker(kind: 'start' | 'end', lngLat: [number, number]): maplibregl.Marker {
  const el = document.createElement('div');
  el.title = kind === 'start' ? 'Start' : 'Finish';
  el.className = cn(
    'grid size-7 place-items-center rounded-full border-2 border-white text-white shadow-md',
    kind === 'start' ? 'bg-emerald-600' : 'bg-neutral-900',
  );
  el.innerHTML = FLAG_SVG;
  return new maplibregl.Marker({ element: el, anchor: 'bottom', offset: [0, -2], subpixelPositioning: true }).setLngLat(lngLat);
}

/** Turns `from` toward `to` the short way, easing over BEARING_EASE_MS. */
function approachAngle(from: number, to: number, dtMs: number): number {
  const diff = ((((to - from) % 360) + 540) % 360) - 180;
  if (Math.abs(diff) < 0.05) {
return to;
}
  return from + diff * (1 - Math.exp(-dtMs / BEARING_EASE_MS));
}

/** 3D building extrusions flicker while the map follows the rider. */
function flattenBuildings(map: maplibregl.Map): void {
  for (const layer of map.getStyle().layers) {
    if (layer.type === 'fill-extrusion') {
map.removeLayer(layer.id);
}
  }
  if (map.getLayer('building')) {
map.setLayerZoomRange('building', map.getLayer('building')!.minzoom, 24);
}
}

function routeGeoJson(track: [number, number][]) {
  return {
    type: 'Feature' as const,
    properties: {},
    geometry: { type: 'LineString' as const, coordinates: track.map(([lat, lon]) => [lon, lat]) },
  };
}

function showCoverage(map: maplibregl.Map, tilesUrl?: string): void {
  if (!map.getSource('route')) {
    return;
  }
  if (map.getSource('coverage')) {
    map.removeLayer('coverage');
    map.removeSource('coverage');
  }
  if (tilesUrl) {
    map.addSource('coverage', { type: 'raster', tiles: [`${COVERAGE_PROTOCOL}://${tilesUrl}`], tileSize: 256, attribution: 'Google Maps' });
    map.addLayer({ id: 'coverage', type: 'raster', source: 'coverage', minzoom: COVERAGE_MIN_ZOOM }, 'route-casing');
  }
}

function useDarkClass(): boolean {
  const root = document.documentElement;
  const [dark, setDark] = useState(() => root.classList.contains('dark'));
  useEffect(() => {
    const observer = new MutationObserver(() => setDark(root.classList.contains('dark')));
    observer.observe(root, { attributes: true, attributeFilter: ['class'] });
    setDark(root.classList.contains('dark'));
    return () => observer.disconnect();
  }, [root]);
  return dark;
}

export interface LatLon {
  lat: number;
  lon: number;
}

export interface MapPose extends LatLon {
  bearing: number;
}

interface Props {
  /** [lat, lon] pairs. */
  track: [number, number][];
  /** Secondary dot, e.g. the point hovered on an elevation chart. */
  hover?: LatLon;
  follow?: boolean;
  /** Rider position and map rotation, read on each animation frame. */
  motion?: (nowMs: number) => MapPose;
  /** Shown when there is no track. */
  center?: LatLon;
  onPick?: (point: LatLon) => void;
  /** Tile URL template of the Street View coverage layer. */
  coverageTilesUrl?: string;
  /** HTML credit shown with the map credits; read once. */
  attribution?: string;
  className?: string;
}

export function RouteMap({ track, hover, motion, center, onPick, coverageTilesUrl, follow = false, attribution, className }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map>(null);
  const hoverRef = useRef<maplibregl.Marker>(null);
  const boundsRef = useRef<maplibregl.LngLatBounds>(null);
  const [ready, setReady] = useState(false);

  const dark = useDarkClass();
  const trackRef = useRef(track);
  trackRef.current = track;
  const attributionRef = useRef(attribution);
  const coverageRef = useRef(coverageTilesUrl);
  coverageRef.current = coverageTilesUrl;

  useEffect(() => {
    const map = new maplibregl.Map({
      container: container.current!,
      style: styleUrl(dark),
      attributionControl: { compact: true, customAttribution: attributionRef.current },
      cooperativeGestures: !follow,
      center: [0, 0],
      zoom: 1,
    });
    mapRef.current = map;
    map.on('style.load', () => {
      flattenBuildings(map);
      map.addSource('route', { type: 'geojson', data: routeGeoJson(trackRef.current) });
      map.addLayer({
        id: 'route-casing',
        type: 'line',
        source: 'route',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#ffffff', 'line-width': 7, 'line-opacity': 0.8 },
      });
      map.addLayer({
        id: 'route',
        type: 'line',
        source: 'route',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': ROUTE_COLOR, 'line-width': 4 },
      });
      showCoverage(map, coverageRef.current);
      setReady(true);
    });
    const observer = new ResizeObserver(() => {
      map.resize();
      if (boundsRef.current) {
map.fitBounds(boundsRef.current, { padding: FIT_PADDING, maxZoom: 16, duration: 0 });
}
    });
    observer.observe(container.current!);
    return () => {
      observer.disconnect();
      hoverRef.current = null;
      mapRef.current = null;
      map.remove();
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) {
return;
}
    const data = routeGeoJson(track);
    (map.getSource('route') as GeoJSONSource | undefined)?.setData(data);
    const coordinates = data.geometry.coordinates;
    boundsRef.current = null;
    if (!coordinates.length || follow) {
return;
}
    const bounds = new maplibregl.LngLatBounds();
    for (const c of coordinates) {
bounds.extend(c as [number, number]);
}
    boundsRef.current = bounds;
    map.fitBounds(bounds, { padding: FIT_PADDING, maxZoom: 16, duration: 0 });
  }, [ready, track, follow]);

  useEffect(() => {
    if (mapRef.current) {
      showCoverage(mapRef.current, coverageTilesUrl);
    }
  }, [coverageTilesUrl]);

  const styleRef = useRef(dark);
  useEffect(() => {
    if (styleRef.current === dark) {
return;
}
    styleRef.current = dark;
    mapRef.current?.setStyle(styleUrl(dark), { diff: false });
  }, [dark]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || track.length < 2) {
return;
}
    const [startLat, startLon] = track[0];
    const [endLat, endLon] = track[track.length - 1];
    const flags = [flagMarker('end', [endLon, endLat]), flagMarker('start', [startLon, startLat])];
    for (const f of flags) {
f.addTo(map);
}
    return () => flags.forEach((f) => f.remove());
  }, [track]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) {
return;
}
    if (!hover) {
      hoverRef.current?.remove();
      hoverRef.current = null;
      return;
    }
    const lngLat: [number, number] = [hover.lon, hover.lat];
    if (!hoverRef.current) {
      const el = document.createElement('div');
      el.className = 'size-3.5 rounded-full border-2 border-white bg-primary shadow-md';
      hoverRef.current = new maplibregl.Marker({ element: el, subpixelPositioning: true }).setLngLat(lngLat).addTo(map);
    } else {
      hoverRef.current.setLngLat(lngLat);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hover?.lat, hover?.lon]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !center || track.length > 0) {
return;
}
    map.jumpTo({ center: [center.lon, center.lat], zoom: Math.max(map.getZoom(), PICK_ZOOM) });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [center?.lat, center?.lon, track.length]);

  const onPickRef = useRef(onPick);
  onPickRef.current = onPick;
  const picking = onPick !== undefined;
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !picking) {
return;
}
    const click = (e: maplibregl.MapMouseEvent) => onPickRef.current?.({ lat: e.lngLat.lat, lon: e.lngLat.lng });
    map.on('click', click);
    map.getCanvas().style.cursor = 'crosshair';
    return () => {
      map.off('click', click);
      map.getCanvas().style.cursor = '';
    };
  }, [picking]);

  const motionRef = useRef(motion);
  motionRef.current = motion;
  const moving = motion !== undefined;
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !moving) {
return;
}
    const el = document.createElement('div');
    el.className = 'size-4 rounded-full border-2 border-white bg-primary shadow-md ring-4 ring-primary/30';
    // Following keeps the rider at the centre, so the dot stays still and only the map canvas moves.
    const marker = follow ? undefined : new maplibregl.Marker({ element: el, subpixelPositioning: true });
    if (follow) {
      el.classList.add('pointer-events-none', 'absolute', 'left-1/2', 'top-1/2', '-translate-x-1/2', '-translate-y-1/2', 'hidden');
      map.getCanvasContainer().appendChild(el);
    }
    let shown: { lng: number; lat: number; bearing: number } | undefined;
    let lastMs = 0;
    let frame = requestAnimationFrame(function step(frameMs) {
      frame = requestAnimationFrame(step);
      if (frameMs - lastMs < FRAME_MS) {
return;
}
      const dtMs = lastMs ? frameMs - lastMs : 0;
      lastMs = frameMs;
      // Same clock as the distance reports; the frame time can be earlier.
      const pose = motionRef.current?.(performance.now());
      if (!pose) {
return;
}
      const bearing = shown ? approachAngle(shown.bearing, pose.bearing, dtMs) : pose.bearing;
      if (shown && shown.lng === pose.lon && shown.lat === pose.lat && shown.bearing === bearing) {
return;
}
      const center: [number, number] = [pose.lon, pose.lat];
      marker?.setLngLat(center);
      const first = !shown;
      shown = { lng: pose.lon, lat: pose.lat, bearing };
      if (first) {
        marker?.addTo(map);
        el.classList.remove('hidden');
        if (follow) {
map.jumpTo({ center, zoom: Math.max(map.getZoom(), FOLLOW_ZOOM), bearing });
}
      } else if (follow && !map.isMoving()) {
        // jumpTo stops gestures, so a zoom in progress follows through transformCameraUpdate instead.
        map.jumpTo({ center, bearing });
      }
    });
    if (follow) {
      map.transformCameraUpdate = (camera) =>
        shown ? { ...camera, center: new maplibregl.LngLat(shown.lng, shown.lat), bearing: shown.bearing } : camera;
    }
    return () => {
      cancelAnimationFrame(frame);
      map.transformCameraUpdate = null;
      marker?.remove();
      el.remove();
    };
  }, [moving, follow]);

  return <div ref={container} className={cn('size-full min-h-40 overflow-hidden', className)} />;
}
