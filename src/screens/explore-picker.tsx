// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { ArrowUp, Bike } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { useApp } from '@/app/hooks';
import { store } from '@/app/store';
import { DetailPage } from '@/components/detail-page';
import { ExploreElevationButton } from '@/components/elevation-controls';
import { RouteMap, type LatLon } from '@/components/route-map';
import { Button } from '@/components/ui/button';
import { parseGpx } from '@/core/route/gpx';
import type { RouteRecord } from '@/core/route/library';
import { findStartPano } from '@/lib/street-view/link-explorer';
import { TilesClient, type Metadata } from '@/lib/street-view/tiles-client';
import { cn } from '@/lib/utils';

const LOCATE_TIMEOUT_MS = 10_000;
const NO_TRACK: [number, number][] = [];

function routeStart(record?: RouteRecord): LatLon | undefined {
  try {
    const first = record && parseGpx(record.gpx)[0];
    return first && { lat: first.lat, lon: first.lon };
  } catch {
    return undefined;
  }
}

function deviceLocation(): Promise<LatLon | undefined> {
  return new Promise((resolve) => {
    if (!navigator.geolocation) {
      resolve(undefined);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude }),
      () => resolve(undefined),
      { timeout: LOCATE_TIMEOUT_MS },
    );
  });
}

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function ExplorePicker({ onBack }: { onBack: () => void }) {
  const app = useApp();
  const [center, setCenter] = useState<LatLon>();
  const [pano, setPano] = useState<Metadata>();
  const [headingDeg, setHeadingDeg] = useState<number>();
  const [finding, setFinding] = useState(false);
  const [coverageTilesUrl, setCoverageTilesUrl] = useState<string>();
  const client = useMemo(() => (app.googleApiKey ? TilesClient.create(app.googleApiKey) : undefined), [app.googleApiKey]);
  const topRoute = app.routes[0];

  useEffect(() => {
    let cancelled = false;
    void deviceLocation().then((location) => {
      if (!cancelled) {
        setCenter(location ?? routeStart(topRoute));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [topRoute]);

  useEffect(() => {
    if (!app.googleApiKey) {
      return;
    }
    let cancelled = false;
    TilesClient.coverageTilesUrl(app.googleApiKey).then(
      (url) => !cancelled && setCoverageTilesUrl(url),
      (error) => !cancelled && toast.error(`Street View coverage: ${errorText(error)}`),
    );
    return () => {
      cancelled = true;
    };
  }, [app.googleApiKey]);

  const pick = (point: LatLon) => {
    if (!client || finding) {
      return;
    }
    setFinding(true);
    client
      .then((c) => findStartPano(c, point))
      .then(
        (meta) => {
          setPano(meta);
          setHeadingDeg(meta.links?.[0]?.heading);
        },
        (error) => toast.error(`Street View: ${errorText(error)}`),
      )
      .finally(() => setFinding(false));
  };

  const ride = () => {
    if (!pano || headingDeg === undefined) {
      return;
    }
    store.selectExplore({ panoId: pano.panoId, lat: pano.lat, lon: pano.lng, headingDeg });
    onBack();
  };

  const headings = pano?.links?.map((link) => link.heading) ?? [];
  const subtitle = !app.googleApiKey
    ? 'Set the Google API key in Settings.'
    : pano
      ? 'Choose the direction to ride.'
      : 'Tap the map to choose a start point.';

  return (
    <DetailPage
      title="Explore"
      subtitle={subtitle}
      onBack={onBack}
      actions={
        <>
          <ExploreElevationButton />
          <Button disabled={!pano || headingDeg === undefined} onClick={ride}>
            <Bike /> Ride here
          </Button>
        </>
      }
    >
      <div className="h-[60vh] overflow-hidden rounded-2xl border">
        <RouteMap
          track={NO_TRACK}
          center={center}
          hover={pano && { lat: pano.lat, lon: pano.lng }}
          onPick={app.googleApiKey ? pick : undefined}
          coverageTilesUrl={coverageTilesUrl}
        />
      </div>
      {headings.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {headings.map((heading) => (
            <Button
              key={heading}
              variant="outline"
              className={cn(heading === headingDeg && 'border-primary bg-primary/10')}
              aria-pressed={heading === headingDeg}
              onClick={() => setHeadingDeg(heading)}
            >
              <ArrowUp style={{ rotate: `${heading}deg` }} /> {Math.round(heading)}°
            </Button>
          ))}
        </div>
      )}
    </DetailPage>
  );
}
