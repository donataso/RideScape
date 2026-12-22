// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Download, ExternalLink } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApp, useDateTime, useUnits } from '@/app/hooks';
import { store } from '@/app/store';
import { HoverChart, zoneBands, type ChartBand, type HoverPoint } from '@/components/charts';
import { DetailPage } from '@/components/detail-page';
import { EditableTitle } from '@/components/editable-title';
import { Medal } from '@/components/medal';
import { DeleteButton, OpenButton } from '@/components/record-actions';
import { RouteMap } from '@/components/route-map';
import { Stat, StatList } from '@/components/stat';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { GARMIN_UPLOAD_URL, STRAVA_UPLOAD_URL, download } from '@/core/activity/export';
import { caloriesKcal, workJ } from '@/core/activity/energy';
import type { ActivityDetails, ActivityEntry } from '@/core/activity/history';
import { MAX_TITLE_LENGTH } from '@/core/activity/fit';
import { placeOf, type Podiums } from '@/core/activity/route-records';
import { activitySeries, type ActivitySeries, type SeriesRow } from '@/core/activity/summary';
import { convert, fmt, fmtUnit, formatDuration, unitSystem, type UnitSystem } from '@/core/format';
import type { HrZones } from '@/core/hr-zones';

const PAGE_SIZE = 20;

interface Props {
  detailId?: string;
  onOpen: (id: string) => void;
  onBack: () => void;
}

export function ActivitiesScreen({ detailId, onOpen, onBack }: Props) {
  return detailId ? <ActivityDetail id={detailId} onBack={onBack} /> : <ActivityList onOpen={onOpen} />;
}

function ActivityList({ onOpen }: { onOpen: (id: string) => void }) {
  const formatDateTime = useDateTime();
  const { historyVersion, units, podiums } = useApp();
  const u = unitSystem(units);
  const [activities, setActivities] = useState<readonly ActivityEntry[]>([]);
  const [complete, setComplete] = useState(false);
  const loading = useRef(false);
  const listRef = useRef<readonly ActivityEntry[]>([]);
  const sentinel = useRef<HTMLDivElement>(null);

  const update = (list: readonly ActivityEntry[]) => {
    listRef.current = list;
    setActivities(list);
  };

  const loadMore = useCallback(async () => {
    if (loading.current) {
return;
}
    loading.current = true;
    try {
      const page = await store.history.page(listRef.current.at(-1)?.startMs, PAGE_SIZE);
      update([...listRef.current, ...page]);
      setComplete(page.length < PAGE_SIZE);
    } catch (e) {
      store.errors.emit((e as Error).message);
      setComplete(true);
    } finally {
      loading.current = false;
    }
  }, []);

  useEffect(() => {
    update([]);
    setComplete(false);
    void loadMore();
  }, [historyVersion, loadMore]);

  useEffect(() => {
    if (!sentinel.current || complete) {
return;
}
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
void loadMore();
}
    });
    observer.observe(sentinel.current);
    return () => observer.disconnect();
  }, [activities.length, complete, loadMore]);

  const remove = async (id: string) => {
    await store.deleteActivity(id);
    update(listRef.current.filter((a) => a.id !== id));
  };
  const replace = (entry: ActivityEntry) => update(listRef.current.map((a) => (a.id === entry.id ? entry : a)));
  const setUploaded = (entry: ActivityEntry, uploaded: boolean) =>
    store.run(async () => {
      await store.history.setUploaded(entry.id, uploaded);
      replace({ ...entry, uploaded });
    });

  return (
    <div className="grid content-start gap-4 p-4 pb-[max(env(safe-area-inset-bottom),1rem)] lg:grid-cols-2 2xl:grid-cols-3">
      {complete && !activities.length && <p className="col-span-full py-12 text-center text-muted-foreground">No saved activities.</p>}
      {activities.map((a) => (
        <Card key={a.id} size="sm">
          <CardHeader>
            <CardTitle className="min-w-0">
              <ActivityTitle entry={a} onRenamed={replace} />
            </CardTitle>
            <CardDescription className="truncate">{subtitleOf(a, formatDateTime)}</CardDescription>
            <CardAction className="flex items-center gap-2">
              {a.uploaded && <Badge>Uploaded</Badge>}
              <ActivityMedal entry={a} podiums={podiums} />
              <DeleteButton onDelete={() => void store.run(() => remove(a.id))} />
            </CardAction>
          </CardHeader>
          <CardContent className="flex gap-6 text-lg font-semibold tabular-nums">
            <span>{formatDuration(a.summary.timerMs)}</span>
            <span>
              {u.distance.fromMetric(a.summary.distanceM).toFixed(2)} <span className="text-sm font-normal text-muted-foreground">{u.distance.unit}</span>
            </span>
          </CardContent>
          <CardFooter className="flex-wrap gap-2">
            <OpenButton onClick={() => onOpen(a.id)} />
            <ActivityActions entry={a} onUploaded={(v) => void setUploaded(a, v)} />
          </CardFooter>
        </Card>
      ))}
      {!complete && <div ref={sentinel} className="col-span-full h-8" />}
    </div>
  );
}

const subtitleOf = (entry: ActivityEntry, formatDateTime: (ms: number) => string) =>
  [entry.name && formatDateTime(entry.startMs), entry.routeName ?? 'No route'].filter(Boolean).join(' · ');

function ActivityMedal({ entry, podiums }: { entry: ActivityEntry; podiums: Podiums }) {
  const place = placeOf(podiums, entry);
  return place ? <Medal place={place} /> : null;
}

function ActivityActions({ entry, onUploaded }: { entry: ActivityEntry; onUploaded: (v: boolean) => void }) {
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => store.run(async () => download(await store.history.file(entry)))}>
        <Download /> .fit
      </Button>
      <a href={STRAVA_UPLOAD_URL} target="_blank" rel="noopener" className={buttonVariants({ variant: 'ghost', size: 'sm' })}>
        Strava <ExternalLink />
      </a>
      <a href={GARMIN_UPLOAD_URL} target="_blank" rel="noopener" className={buttonVariants({ variant: 'ghost', size: 'sm' })}>
        Garmin Connect <ExternalLink />
      </a>
      <div className="ml-auto flex items-center gap-2">
        <Switch id={`up-${entry.id}`} checked={entry.uploaded} onCheckedChange={onUploaded} />
        <Label htmlFor={`up-${entry.id}`}>Uploaded</Label>
      </div>
    </>
  );
}

function ActivityTitle({ entry, onRenamed }: { entry: ActivityEntry; onRenamed: (entry: ActivityEntry) => void }) {
  const formatDateTime = useDateTime();
  return (
    <EditableTitle
      name={entry.name}
      fallback={formatDateTime(entry.startMs)}
      maxLength={MAX_TITLE_LENGTH}
      onRename={(name) =>
        void store.run(async () => {
          await store.history.rename(entry.id, name);
          onRenamed({ ...entry, name: name || undefined });
        })
      }
    />
  );
}

/** `null`: not found. */
type Loaded = { entry: ActivityEntry; details: ActivityDetails } | null;

function ActivityDetail({ id, onBack }: { id: string; onBack: () => void }) {
  const formatDateTime = useDateTime();
  const u = useUnits();
  const { podiums } = useApp();
  const [loaded, setLoaded] = useState<Loaded>();
  useEffect(() => {
    let live = true;
    setLoaded(undefined);
    void store.run(async () => {
      const [entry, details] = await Promise.all([store.history.get(id), store.history.getDetails(id)]);
      if (live) {
setLoaded(entry && details ? { entry, details } : null);
}
    });
    return () => {
      live = false;
    };
  }, [id]);
  const series = useMemo(() => loaded && activitySeries({ startMs: loaded.entry.startMs, ...loaded.details }), [loaded]);

  if (loaded === undefined) {
return <DetailPage title="Loading…" onBack={onBack} />;
}
  if (loaded === null || !series) {
return <DetailPage title="Activity not found" onBack={onBack} />;
}
  const { entry } = loaded;
  const s = entry.summary;
  const routeResult = entry.routeId === undefined ? undefined : podiums[entry.routeId]?.find((r) => r.activityId === entry.id);
  const routeTime = routeResult?.timeMs ?? entry.routeTimeMs;
  const remove = async () => {
    await store.deleteActivity(entry.id);
    onBack();
  };
  const setUploaded = (uploaded: boolean) =>
    store.run(async () => {
      await store.history.setUploaded(entry.id, uploaded);
      setLoaded({ ...loaded, entry: { ...entry, uploaded } });
    });

  return (
    <DetailPage
      title={<ActivityTitle key={entry.id} entry={entry} onRenamed={(e) => setLoaded({ ...loaded, entry: e })} />}
      subtitle={subtitleOf(entry, formatDateTime)}
      onBack={onBack}
      actions={<ActivityActions entry={entry} onUploaded={(v) => void setUploaded(v)} />}
      cornerActions={<DeleteButton onDelete={() => void store.run(remove)} />}
    >
      <StatList className="grid-cols-2 sm:grid-cols-4 xl:grid-cols-8">
        <Stat label="Time" value={formatDuration(s.timerMs)} />
        <Stat label="Distance" value={fmtUnit(u.distance, s.distanceM, 2)} />
        <Stat label="Ascent" value={fmtUnit(u.elevation, s.ascentM)} />
        <Stat label="Descent" value={fmtUnit(u.elevation, s.descentM)} />
        <Stat label="Power" value={`${fmt(s.avgPowerW)} / ${fmt(s.maxPowerW)} W`} />
        <Stat label="Calories" value={`${fmt(caloriesKcal(s.workJ ?? workJ(loaded.details)))} kcal`} />
        <Stat label="Heart rate" value={`${fmt(s.avgHeartRate)} / ${fmt(s.maxHeartRate)} bpm`} />
        <Stat label="Cadence" value={`${fmt(s.avgCadenceRpm)} / ${fmt(s.maxCadenceRpm)} rpm`} />
        <Stat label="Speed" value={`${fmt(convert(u.speed, s.avgSpeedKmh), 1)} / ${fmt(convert(u.speed, s.maxSpeedKmh), 1)} ${u.speed.unit}`} />
        {typeof routeTime === 'number' && (
          <Stat
            label="Route time"
            value={
              <span className="flex items-center gap-1.5">
                {formatDuration(routeTime)}
                <ActivityMedal entry={entry} podiums={podiums} />
              </span>
            }
          />
        )}
      </StatList>
      <ActivityCharts u={u} series={series} hrZones={loaded.details.hrZones} />
    </DetailPage>
  );
}

type XMode = 'time' | 'distance';

interface SeriesSpec {
  label: string;
  unit: string;
  color: string;
  digits: number;
  value: (r: SeriesRow) => number | undefined;
  baseValue?: number;
  bands?: ChartBand[];
}

const seriesSpecs = (u: UnitSystem, hrZones?: HrZones): SeriesSpec[] => [
  { label: 'Power', unit: 'W', color: 'var(--chart-3)', digits: 0, value: (r) => r.powerW },
  { label: 'Heart rate', unit: 'bpm', color: 'var(--chart-2)', digits: 0, value: (r) => r.heartRate, bands: hrZones && zoneBands(hrZones) },
  { label: 'Cadence', unit: 'rpm', color: 'var(--chart-5)', digits: 0, value: (r) => r.cadenceRpm },
  { label: 'Speed', unit: u.speed.unit, color: 'var(--chart-3)', digits: 1, value: (r) => u.speed.fromMetric(r.speedKmh) },
  { label: 'Elevation', unit: u.elevation.unit, color: 'var(--chart-4)', digits: 0, value: (r) => u.elevation.fromMetric(r.altitudeM) },
  { label: 'Gradient', unit: '%', color: 'var(--primary)', digits: 1, value: (r) => r.gradePercent, baseValue: 0 },
];

interface RowPoint extends HoverPoint {
  i: number;
}

const SYNC_ID = 'activity';

/** Track map and charts with one shared hover position. */
function ActivityCharts({ u, series, hrZones }: { u: UnitSystem; series: ActivitySeries; hrZones?: HrZones }) {
  const [xMode, setXMode] = useState<XMode>('time');
  const { track } = series;
  const rows = xMode === 'distance' ? series.distanceRows : series.rows;
  const [hover, setHover] = useState<number>();
  const xs = useMemo(() => rows.map((r) => (xMode === 'time' ? r.timerS / 60 : u.distance.fromMetric(r.distanceM))), [rows, xMode, u]);
  const xTick = useCallback((v: number) => (xMode === 'time' ? `${v.toFixed(0)} min` : `${Number(v.toFixed(1))} ${u.distance.unit}`), [xMode, u]);
  const charts = useMemo(() => {
    const where = (i: number) => [`Time: ${formatDuration(rows[i].timerS * 1000)}`, `Distance: ${u.distance.fromMetric(rows[i].distanceM).toFixed(2)} ${u.distance.unit}`];
    return seriesSpecs(u, hrZones)
      .filter((spec) => rows.some((r) => spec.value(r) !== undefined))
      .map((spec) => ({
        spec,
        points: rows.map((r, i): RowPoint => ({ x: xs[i], y: spec.value(r), i })),
        tooltip: (p: RowPoint) => [`${spec.label}: ${fmt(p.y, spec.digits)} ${spec.unit}`, ...where(p.i)],
      }));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, xs, xMode, u, hrZones]);
  const row = hover === undefined ? undefined : rows[hover];
  const hoverPosition = row?.latDeg !== undefined && row.lonDeg !== undefined ? { lat: row.latDeg, lon: row.lonDeg } : undefined;

  return (
    <>
      {track.length > 0 && <RouteMap track={track} hover={hoverPosition} className="h-[55dvh] rounded-lg" />}
      <div className="flex items-center justify-end gap-2 text-sm text-muted-foreground">
        X axis
        <ToggleGroup variant="outline" size="sm" value={[xMode]} onValueChange={(v: string[]) => v[0] && setXMode(v[0] as XMode)}>
          <ToggleGroupItem value="time">Time</ToggleGroupItem>
          <ToggleGroupItem value="distance">Distance</ToggleGroupItem>
        </ToggleGroup>
      </div>
      {charts.map(({ spec, points, tooltip }) => (
        <ChartBlock key={spec.label} title={spec.label}>
          <HoverChart points={points} label={spec.label} color={spec.color} xTick={xTick} tooltip={tooltip} onHover={setHover} syncId={SYNC_ID} baseValue={spec.baseValue} bands={spec.bands} />
        </ChartBlock>
      ))}
    </>
  );
}

function ChartBlock({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="mb-1 text-sm font-medium text-muted-foreground">{title}</h3>
      {children}
    </section>
  );
}
