// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  Activity,
  ArrowUp,
  ArrowUpRight,
  Bluetooth,
  Check,
  ChevronRight,
  Clock,
  Compass,
  Columns2,
  CornerUpLeft,
  Undo2,
  CornerUpRight,
  Eye,
  EyeOff,
  Flag,
  Flame,
  Gauge,
  Gamepad2,
  HeartPulse,
  LocateFixed,
  Map as MapIcon,
  Maximize,
  Menu,
  Navigation2,
  Minimize,
  Minus,
  Mountain,
  PersonStanding,
  PictureInPicture2,
  Pause,
  Play,
  Plus,
  Route as RouteIcon,
  Rows2,
  Save,
  Settings2,
  Trash2,
  TrendingDown,
  X,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { enterFullscreen, fullscreenSupported, toggleFullscreen, useFullscreen } from '@/app/fullscreen';
import { headingDeg } from '@/app/geo';
import { useBackClose } from '@/app/history';
import type { ExploreStart } from '@/app/explore';
import { DEBUG, useApp } from '@/app/hooks';
import { useRouteRows } from '@/app/route-rows';
import { GRADE_MAX, GRADE_MIN, store, type AppState, type DeviceView } from '@/app/store';
import type { Role, SetupDevice } from '@/core/setup';
import { ConfirmButton } from '@/components/confirm-button';
import { LiveChart, LiveHrChart } from '@/components/charts';
import { RouteMap, type LatLon, type MapPose } from '@/components/route-map';
import { ExploreGradeSwitch, GetElevationButton } from '@/components/elevation-controls';
import { ProfileChart, routeAttribution, RoutePreview, useElevationHover, useProfileHover } from '@/components/route-preview';
import { StreetView, type StopSourceFactory } from '@/components/street-view';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Slider } from '@/components/ui/slider';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { caloriesKcal } from '@/core/activity/energy';
import { DEFAULT_BIKE_ID, DEFAULT_BIKE_NAME } from '@/core/bike';
import { convert, fmt, fmtUnit, formatDuration, unitSystem } from '@/core/format';
import { HR_ZONE_COLORS, hrZoneOf } from '@/core/hr-zones';
import { rideMetricLabel, type RideMetricId } from '@/core/ride-metrics';
import { routeStats } from '@/core/route/stats';
import { DistanceGlide } from '@/core/route/glide';
import { ExplorePicker } from './explore-picker';
import { RouteStops, type StreetViewPath, type Turn } from '@/lib/street-view';
import { profileAltitudeAt } from '@/core/terrain';
import { MAPTERHORN_ATTRIBUTION } from '@/lib/mapterhorn';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';

type Mode = 'streetView' | 'map' | 'mapless';

interface Metric {
  id: RideMetricId;
  label: string;
  value: string;
  unit?: string;
  icon: LucideIcon;
  color: string;
}

const trainerConnected = (app: AppState) => app.roles.trainer.status === 'connected';

export type NavTarget = 'routes' | 'devices' | 'explore';

function metricsOf(app: AppState): Metric[] {
  const u = unitSystem(app.units);
  const trainer = app.roles.trainer.status === 'connected';
  const hrm = app.roles.hrm.status === 'connected';
  const hrZone = app.heartRate === undefined ? 0 : hrZoneOf(app.hrZones, app.heartRate);
  const shifter = app.roles.controllers.some((c) => c.status === 'connected');
  const list: (Omit<Metric, 'label'> | false)[] = [
    trainer && { id: 'power', color: 'var(--chart-3)', value: fmt(app.bike.powerW), unit: 'W', icon: Zap },
    trainer && { id: 'cadence', color: 'oklch(0.64 0.15 250)', value: fmt(app.bike.cadenceRpm), unit: 'rpm', icon: Activity },
    hrm && { id: 'hr', color: HR_ZONE_COLORS[hrZone - 1] ?? 'var(--chart-2)', value: fmt(app.heartRate), unit: hrZone ? `bpm Z${hrZone}` : 'bpm', icon: HeartPulse },
    trainer && { id: 'speed', color: 'oklch(0.68 0.13 190)', value: fmt(convert(u.speed, app.bike.speedKmh), 1), unit: u.speed.unit, icon: Gauge },
    shifter && { id: 'gear', color: 'oklch(0.6 0.18 300)', value: app.gear.value, unit: app.gear.unit, icon: Settings2 },
    { id: 'grade', color: 'oklch(0.74 0.15 75)', value: app.trainerGrade.toFixed(1), unit: '%', icon: ArrowUpRight },
    { id: 'time', color: 'oklch(0.62 0.1 230)', value: formatDuration(app.activity.timerMs), icon: Clock },
    { id: 'distance', color: 'oklch(0.65 0.16 150)', value: u.distance.fromMetric(app.activity.distanceM).toFixed(2), unit: u.distance.unit, icon: RouteIcon },
    { id: 'ascent', color: 'oklch(0.62 0.14 120)', value: fmt(convert(u.elevation, app.activity.ascentM)), unit: u.elevation.unit, icon: Mountain },
    { id: 'descent', color: 'oklch(0.6 0.12 200)', value: fmt(convert(u.elevation, app.activity.descentM)), unit: u.elevation.unit, icon: TrendingDown },
    trainer && { id: 'calories', color: 'oklch(0.66 0.19 40)', value: fmt(caloriesKcal(app.activity.workJ)), unit: 'kcal', icon: Flame },
    !!app.ridePosition && { id: 'left', color: 'oklch(0.64 0.2 350)', value: u.distance.fromMetric(app.ridePosition.remainingM).toFixed(2), unit: u.distance.unit, icon: Flag },
  ];
  return list.filter((m): m is Omit<Metric, 'label'> => !!m).map((m) => ({ ...m, label: rideMetricLabel(m.id) }));
}

interface Props {
  floatingMenu: boolean;
  onOpenNav: () => void;
  onNavigate: (target: NavTarget) => void;
  detailId?: string;
  onBack: () => void;
}

export function RideScreen({ floatingMenu, onOpenNav, onNavigate, detailId, onBack }: Props) {
  const app = useApp();
  if (app.activity.state === 'idle') {
    if (detailId === 'explore') {
      return <ExplorePicker onBack={onBack} />;
    }
return <ReadyPanel app={app} onNavigate={onNavigate} />;
}
  return <ActiveRide app={app} floatingMenu={floatingMenu} onOpenNav={onOpenNav} />;
}

interface Overlay {
  hidden: boolean;
  toggle: () => void;
}

function ActiveRide({ app, floatingMenu, onOpenNav }: { app: AppState; floatingMenu: boolean; onOpenNav: () => void }) {
  const [hidden, setHidden] = useState(false);
  const overlay: Overlay = { hidden, toggle: () => setHidden((h) => !h) };
  const metrics = metricsOf(app);
  const mode: Mode = !app.ride && !app.exploreStart ? 'mapless' : app.googleApiKey && app.rideView === 'streetView' ? 'streetView' : 'map';

  const menuButton = floatingMenu && (
    <Button variant="outline" size="icon-lg" aria-label="Menu" onClick={onOpenNav} className="rounded-full bg-background/70 backdrop-blur md:hidden">
      <Menu />
    </Button>
  );

  if (mode === 'mapless') {
    if (hidden) {
      setHidden(false);
    }
    return (
      <div className="relative flex h-full flex-col">
        {(floatingMenu || fullscreenSupported) && (
          <div className={cn('flex shrink-0 items-center gap-2 px-3 pt-[max(env(safe-area-inset-top),0.75rem)]', !fullscreenSupported && 'md:hidden')}>
            {menuButton}
            {fullscreenSupported && <ViewButtons app={app} mode={mode} overlay={overlay} className="ml-auto" />}
          </div>
        )}
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3">
          <div className="grid shrink-0 grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5">
            {metrics.filter((m) => !app.hiddenTiles.includes(m.id)).map((m) => (
              <MetricTile key={m.id} metric={m} />
            ))}
          </div>
          {app.live.length > 1 && (
            <div className="flex min-h-48 flex-1 flex-col rounded-2xl border bg-card p-3 shadow-sm">
              <div className="mb-1 flex gap-4 text-xs text-muted-foreground">
                <Legend color="var(--chart-3)" label="Power" />
                <Legend color="var(--chart-2)" label="Heart rate" />
              </div>
              <LiveChart points={app.live} hrZones={app.hrZones} className="min-h-0 flex-1" />
            </div>
          )}
        </div>
        <ControlBar app={app} />
      </div>
    );
  }

  const props = { app, mode, metrics, menuButton, floatingMenu, overlay };
  return app.exploreStart ? <ExploreRide {...props} /> : <RouteRide {...props} />;
}

interface RideViewProps {
  app: AppState;
  mode: Exclude<Mode, 'mapless'>;
  metrics: Metric[];
  menuButton: ReactNode;
  floatingMenu: boolean;
  overlay: Overlay;
}

function elevationPanel(chart: ReturnType<typeof useProfileHover>['chart'], rider: { distanceM: number; altitudeM: number }): PanelSpec {
  return {
    id: 'elevation',
    icon: Mountain,
    label: 'elevation chart',
    content: (
      <div className="relative px-1 pt-1">
        <ProfileChart {...chart} rider={rider} compact className="h-20" />
        <ChartValue value={fmt(convert(chart.u.elevation, rider.altitudeM))} unit={chart.u.elevation.unit} />
      </div>
    ),
  };
}

function RouteRide(props: RideViewProps) {
  const { app, mode } = props;
  const route = app.route!;
  const position = app.ridePosition!;
  const track = useMemo(() => route.points.map((p): [number, number] => [p.lat, p.lon]), [route]);
  const elevationHover = useElevationHover(route);
  const ride = app.ride!;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const glide = useMemo(() => new DistanceGlide(), [ride, app.activityActive]);
  const reportedM = app.activityActive ? app.activity.distanceM : 0;
  const speedMs = app.activity.state === 'recording' ? (app.bike.speedKmh ?? 0) / 3.6 : 0;
  useEffect(() => glide.update(reportedM, speedMs, performance.now()), [glide, reportedM, speedMs]);
  const streetViewPath = useMemo(
    (): StreetViewPath => ({
      lengthM: ride.end === 'rideBack' ? Infinity : route.lengthM,
      positionAt: (m) => {
        const p = ride.at(m);
        return { lat: p.latDeg, lon: p.lonDeg };
      },
    }),
    [ride, route],
  );
  const distanceAt = useCallback((nowMs: number) => glide.at(nowMs) ?? reportedM, [glide, reportedM]);
  const look = useLook();
  const routeSource = useCallback<StopSourceFactory>((client, startM) => new RouteStops(client, streetViewPath, startM), [streetViewPath]);
  const streetView = mode === 'streetView' && (
    <StreetView
      apiKey={app.googleApiKey}
      source={routeSource}
      distanceAt={distanceAt}
      speedMs={speedMs}
      onError={onStreetViewError}
      onLookChange={look.onLookChange}
      resetLookRef={look.resetRef}
    />
  );
  const headingUp = app.mapOrientation === 'heading';
  const motion = useCallback(
    (nowMs: number): MapPose => {
      const p = ride.at(glide.at(nowMs) ?? reportedM);
      return { lat: p.latDeg, lon: p.lonDeg, bearing: headingUp ? headingDeg(route, p) : 0 };
    },
    [ride, glide, route, headingUp, reportedM],
  );
  const charts = position.altitudeM === undefined ? [] : [elevationPanel(elevationHover.chart, { distanceM: position.routeM, altitudeM: position.altitudeM })];
  return <RideLayout {...props} streetView={streetView} map={{ track, motion, hover: elevationHover.hover, attribution: routeAttribution(route) }} charts={charts} rideButtons={look.looking && <FollowButton look={look} />} />;
}

function ExploreRide(props: RideViewProps) {
  const { app, mode } = props;
  const explorer = app.explorer;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const glide = useMemo(() => new DistanceGlide(), [explorer, app.activityActive]);
  const reportedM = app.activityActive ? app.activity.distanceM : 0;
  const speedMs = app.activity.state === 'recording' ? (app.bike.speedKmh ?? 0) / 3.6 : 0;
  useEffect(() => glide.update(reportedM, speedMs, performance.now()), [glide, reportedM, speedMs]);
  const distanceAt = useCallback((nowMs: number) => glide.at(nowMs) ?? reportedM, [glide, reportedM]);
  const source = useCallback<StopSourceFactory>(() => explorer!, [explorer]);
  const look = useLook();
  const headingUp = app.mapOrientation === 'heading';
  const start = app.exploreStart!;
  const motion = useCallback(
    (nowMs: number): MapPose => {
      const m = distanceAt(nowMs);
      const p = explorer?.positionAt(m) ?? start;
      return { lat: p.lat, lon: p.lon, bearing: headingUp ? (explorer?.headingAt(m) ?? start.headingDeg) : 0 };
    },
    [distanceAt, explorer, headingUp, start],
  );
  const exploredM = explorer?.lengthM;
  const track = useMemo(
    () => [...app.riddenTrack, ...(explorer?.track ?? [])].map((p): [number, number] => [p.lat, p.lon]),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [explorer, exploredM, app.riddenTrack],
  );
  const positionAt = useCallback(
    (m: number) => app.riddenTrack.find((p) => p.distanceM >= m) ?? explorer?.previewPositionAt(m),
    [app.riddenTrack, explorer],
  );
  const elevationHover = useProfileHover(app.exploreProfile, positionAt);
  const altitudeM = profileAltitudeAt(app.exploreProfile, reportedM);
  const charts = altitudeM !== undefined && app.exploreProfile.length > 1 ? [elevationPanel(elevationHover.chart, { distanceM: reportedM, altitudeM })] : [];
  let streetView: ReactNode = false;
  if (mode === 'streetView') {
    streetView = explorer ? (
      <StreetView
        apiKey={app.googleApiKey}
        source={source}
        distanceAt={distanceAt}
        speedMs={speedMs}
        onError={onStreetViewError}
        onLookChange={look.onLookChange}
        resetLookRef={look.resetRef}
      />
    ) : (
      <div className="grid size-full place-items-center bg-muted text-sm text-muted-foreground">Loading Street View…</div>
    );
  }
  return <RideLayout {...props} streetView={streetView} map={{ track, motion, hover: elevationHover.hover, attribution: app.exploreElevation === 'terrain' ? MAPTERHORN_ATTRIBUTION : undefined }} charts={charts} rideButtons={<TurnArrows app={app} distanceAt={distanceAt} look={look} />} />;
}

interface LookControl {
  looking: boolean;
  onLookChange: (looking: boolean) => void;
  resetRef: RefObject<(() => void) | undefined>;
}

function useLook(): LookControl {
  const [looking, setLooking] = useState(false);
  const resetRef = useRef<(() => void) | undefined>(undefined);
  return { looking, onLookChange: setLooking, resetRef };
}

function onStreetViewError(error: unknown) {
  toast.error(`Street View: ${error instanceof Error ? error.message : String(error)}`);
  store.setRideView('map');
}

interface PanelSpec {
  id: PanelId;
  icon: LucideIcon;
  label: string;
  content: ReactNode;
}

interface RideMap {
  track: [number, number][];
  motion: (nowMs: number) => MapPose;
  hover?: LatLon;
  attribution?: string;
}

function RideLayout({
  app,
  mode,
  metrics,
  menuButton,
  floatingMenu,
  overlay,
  streetView,
  map: mapProps,
  charts = [],
  rideButtons,
}: RideViewProps & { streetView: ReactNode; map: RideMap; charts?: PanelSpec[]; rideButtons?: ReactNode }) {
  const { hidden } = overlay;
  const [collapsed, setCollapsed] = useState<Partial<Record<PanelId, boolean>>>({});
  const narrow = useNarrow();
  const sideButtons = narrow && !!menuButton;
  const menu = menuButton && (
    <div className="absolute top-[max(env(safe-area-inset-top),0.5rem)] left-[max(env(safe-area-inset-left),0.5rem)] z-20 flex flex-col items-center gap-2 md:hidden">
      {menuButton}
      {sideButtons && <ViewButtons app={app} mode={mode} overlay={overlay} vertical />}
    </div>
  );
  const topButtons = !sideButtons && <ViewButtons app={app} mode={mode} overlay={overlay} className="pointer-events-auto" />;
  const map = <RouteMap {...mapProps} follow />;
  const showHr = app.roles.hrm.status === 'connected' && app.live.filter((p) => p.hr !== undefined).length > 1;
  const panel = (id: PanelId, icon: LucideIcon, label: string, content: ReactNode): RidePanel => ({
    id,
    icon,
    label,
    content,
    open: !collapsed[id],
    toggle: () => setCollapsed((c) => ({ ...c, [id]: !c[id] })),
  });
  const chartPanels = [
    showHr && panel('hr', HeartPulse, 'heart rate chart', (
      <div className="relative px-1 pt-1">
        <LiveHrChart points={app.live} hrZones={app.hrZones} className="h-20" />
        <ChartValue value={fmt(app.heartRate)} unit="bpm" />
      </div>
    )),
    ...charts.map((c) => panel(c.id, c.icon, c.label, c.content)),
  ].filter((p): p is RidePanel => !!p);

  if (mode === 'map' || app.rideLayout === 'hud') {
    return (
      <div className="flex h-full flex-col overflow-hidden">
        <div className="relative min-h-0 flex-1">
        <div className="absolute inset-0">{mode === 'streetView' ? streetView : map}</div>
        {menu}
        <div className={cn('pointer-events-none absolute inset-x-0 top-0 z-10 p-2 pt-[max(env(safe-area-inset-top),0.5rem)]', floatingMenu && 'max-md:pl-14')}>
          <div className="flex items-start gap-2">
            <div className="pointer-events-auto flex flex-1 flex-wrap gap-2">
              {hidden ? (
                <StatusBadges app={app} />
              ) : (
                metrics.map((m) => <MetricChip key={m.id} metric={m} className="bg-background/60 backdrop-blur-md" />)
              )}
            </div>
            {topButtons}
          </div>
        </div>
        <div className={cn('pointer-events-none absolute inset-x-0 bottom-0 z-10 flex flex-col items-end gap-2', narrow && !hidden && 'pb-10', hidden && 'pb-2')}>
          {rideButtons && <div className="self-center">{rideButtons}</div>}
          {!hidden && (
            <>
              {mode === 'streetView' && <OverlayPanel panel={panel('map', MapIcon, 'map', <RouteMap {...mapProps} follow className="h-40 min-h-0" />)} />}
              {chartPanels
                .filter((p) => !narrow || !p.open)
                .map((p) => (
                  <OverlayPanel key={p.id} panel={p} />
                ))}
              {!narrow && <ControlBar app={app} className="pointer-events-auto w-full border-t bg-background/60 backdrop-blur-md" />}
            </>
          )}
        </div>
        </div>
        {!hidden && narrow && (
          <>
            <ChartStrips panels={chartPanels} />
            <ControlBar app={app} />
          </>
        )}
      </div>
    );
  }

  return (
    <div className="relative flex h-full flex-col">
      {menu}
      <div className={cn('flex shrink-0 items-start gap-2 border-b p-2', floatingMenu && 'max-md:pl-14')}>
        <div className="flex flex-1 flex-wrap gap-2">
          {hidden ? <StatusBadges app={app} /> : metrics.map((m) => <MetricChip key={m.id} metric={m} className="bg-card" />)}
        </div>
        {topButtons}
      </div>
      <div className="relative flex min-h-0 flex-1 portrait:flex-col landscape:flex-row">
        <div className="relative min-h-0 min-w-0 flex-1">
          {streetView}
          {rideButtons && <div className="pointer-events-none absolute inset-x-0 bottom-4 z-10 flex justify-center">{rideButtons}</div>}
        </div>
        <div className="min-h-0 min-w-0 flex-1">{map}</div>
        {!hidden && (
          <div className="pointer-events-none absolute inset-x-0 bottom-10 z-10 flex flex-col items-end gap-2">
            {chartPanels
              .filter((p) => !p.open)
              .map((p) => (
                <OverlayPanel key={p.id} panel={p} />
              ))}
          </div>
        )}
      </div>
      {!hidden && (
        <>
          <ChartStrips panels={chartPanels} />
          <ControlBar app={app} />
        </>
      )}
    </div>
  );
}

type PanelId = 'map' | 'hr' | 'elevation';

interface RidePanel {
  id: PanelId;
  icon: LucideIcon;
  label: string;
  content: ReactNode;
  open: boolean;
  toggle: () => void;
}

/** Right-aligned panel; collapses into a round icon bubble. */
function OverlayPanel({ panel }: { panel: RidePanel }) {
  if (!panel.open) {
    const Icon = panel.icon;
    return (
      <button
        type="button"
        aria-label={`Show ${panel.label}`}
        onClick={panel.toggle}
        className="pointer-events-auto mr-2 flex size-9 items-center justify-center rounded-full border bg-background/60 backdrop-blur-md hover:bg-background/80"
      >
        <Icon className="size-4" />
      </button>
    );
  }
  return (
    <div className="pointer-events-auto relative mr-2 w-[min(20rem,calc(100%-1rem))] overflow-hidden rounded-xl border bg-background/60 backdrop-blur-md">
      {panel.content}
      <CollapseButton panel={panel} />
    </div>
  );
}

/** Open panels as full-width strips; side by side when wide. */
function ChartStrips({ panels }: { panels: RidePanel[] }) {
  return (
    <div className="flex shrink-0 flex-col md:flex-row">
      {panels
        .filter((p) => p.open)
        .map((p) => (
          <div key={p.id} className="relative min-w-0 flex-1 border-t px-1 md:not-first:border-l">
            {p.content}
            <CollapseButton panel={p} />
          </div>
        ))}
    </div>
  );
}

function ChartValue({ value, unit }: { value: string; unit: string }) {
  return (
    <span className="pointer-events-none absolute top-1 left-2 text-xs font-medium tabular-nums">
      {value} <span className="text-muted-foreground">{unit}</span>
    </span>
  );
}

function CollapseButton({ panel }: { panel: RidePanel }) {
  return (
    <button
      type="button"
      aria-label={`Hide ${panel.label}`}
      onClick={panel.toggle}
      className="absolute top-1 right-1 z-10 flex size-6 items-center justify-center rounded-full border bg-background/70 text-muted-foreground backdrop-blur hover:text-foreground"
    >
      <ChevronRight className="size-3.5" />
    </button>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className="size-2 rounded-full" style={{ background: color }} />
      {label}
    </span>
  );
}

const accent = (color: string) => ({ '--m': color }) as CSSProperties;

function MetricTile({ metric: m }: { metric: Metric }) {
  return (
    <div
      style={accent(m.color)}
      className="@container relative overflow-hidden rounded-2xl border bg-card bg-[linear-gradient(150deg,color-mix(in_oklch,var(--m)_18%,transparent),transparent_70%)] p-3 shadow-sm"
    >
      <div className="absolute inset-x-0 top-0 h-1 bg-(--m)" />
      <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground uppercase">
        <span className="grid size-6 place-items-center rounded-full bg-[color-mix(in_oklch,var(--m)_20%,transparent)] text-(--m)">
          <m.icon className="size-3.5" />
        </span>
        {m.label}
      </div>
      <div className="mt-2 flex items-baseline gap-1.5 leading-none font-semibold tabular-nums">
        <span className="text-[clamp(1.75rem,16cqw,3.5rem)] tracking-tight">{m.value}</span>
        {m.unit && <span className="text-sm text-muted-foreground">{m.unit}</span>}
      </div>
    </div>
  );
}

function MetricChip({ metric: m, className }: { metric: Metric; className?: string }) {
  return (
    <div style={accent(m.color)} className={cn('flex min-w-24 shrink-0 flex-col rounded-lg border border-b-2 border-b-(--m) px-3 py-1.5 shadow-sm', className)}>
      <span className="flex items-center gap-1 text-[10px] font-medium text-muted-foreground uppercase">
        <m.icon className="size-3 text-(--m)" />
        {m.label}
      </span>
      <span className="text-2xl leading-tight font-semibold tabular-nums">
        {m.value}
        {m.unit && <span className="ml-1 text-xs font-normal text-muted-foreground">{m.unit}</span>}
      </span>
    </div>
  );
}

function ControlBar({ app, className }: { app: AppState; className?: string }) {
  const { state } = app.activity;

  return (
    <div className={cn('flex shrink-0 flex-wrap items-center gap-2 p-2 pb-[max(env(safe-area-inset-bottom),0.5rem)]', className)}>
      <div className="flex items-center gap-2">
        {state === 'recording' && (
          <Button size="lg" variant="secondary" onClick={() => store.activity.pause()}>
            <Pause /> Pause
          </Button>
        )}
        {state === 'paused' && (
          <Button size="lg" onClick={() => store.activity.resume()}>
            <Play /> Resume
          </Button>
        )}
        {(state === 'paused' || state === 'stopped') && (
          <>
            <Button size="lg" aria-label="Save" disabled={app.saving} onClick={() => void store.saveActivity()}>
              <Save /> <span className="max-sm:hidden">Save</span>
            </Button>
            <ConfirmButton
              icon={Trash2}
              label="Discard"
              confirmLabel="Confirm discard"
              labelClassName="max-sm:hidden"
              variant="outline"
              size="lg"
              disabled={app.saving}
              onConfirm={() => store.activity.discard()}
            />
          </>
        )}
        <StatusBadges app={app} />
      </div>

      <div className="ml-auto flex flex-wrap items-center gap-2">
        {app.manualGrade && <GradeControl grade={app.grade} />}
        {DEBUG && app.simActive && <SimPower watts={app.simPower} />}
        <ControllerStatus app={app} />
      </div>
    </div>
  );
}

function StatusBadges({ app }: { app: AppState }) {
  const { state, recovered, autoPaused } = app.activity;
  return (
    <>
      {state === 'paused' && <Badge variant="secondary">{autoPaused ? 'Auto-paused' : 'Paused'}</Badge>}
      {recovered && <Badge variant="outline">Recovered</Badge>}
    </>
  );
}

function GradeControl({ grade }: { grade: number }) {
  return (
    <div className="flex items-center gap-1 rounded-lg border bg-card p-1">
      <Button variant="ghost" size="icon" aria-label="Grade down" onClick={() => store.setGrade(grade - 0.5)}>
        <Minus />
      </Button>
      <Slider
        className="hidden w-32 lg:flex"
        min={GRADE_MIN}
        max={GRADE_MAX}
        step={0.5}
        value={grade}
        onValueChange={(v) => store.setGrade(Array.isArray(v) ? v[0] : v)}
        aria-label="Grade"
      />
      <span className="w-16 text-center text-sm font-medium whitespace-nowrap tabular-nums">{grade.toFixed(1)} %</span>
      <Button variant="ghost" size="icon" aria-label="Grade up" onClick={() => store.setGrade(grade + 0.5)}>
        <Plus />
      </Button>
    </div>
  );
}

function SimPower({ watts }: { watts: number }) {
  return (
    <div className="flex items-center gap-2 rounded-lg border border-dashed bg-card px-3 py-2">
      <Zap className="size-4 text-primary" />
      <Slider
        className="w-28"
        min={0}
        max={600}
        step={5}
        value={watts}
        onValueChange={(v) => store.setSimPower(Array.isArray(v) ? v[0] : v)}
        aria-label="Simulated power"
      />
      <span className="w-14 text-right text-sm whitespace-nowrap tabular-nums">{watts} W</span>
    </div>
  );
}

function ControllerStatus({ app }: { app: AppState }) {
  const connected = app.roles.controllers.some((c) => c.status === 'connected');
  if (!connected) {
return null;
}
  const bar = (value: number) => (
    <span className="relative h-5 w-1.5 overflow-hidden rounded-full bg-muted">
      <span className="absolute inset-x-0 bottom-0 bg-primary" style={{ height: `${Math.min(100, Math.abs(value))}%` }} />
    </span>
  );
  return (
    <Tooltip>
      <TooltipTrigger render={<div className="flex items-center gap-1.5 rounded-lg border bg-card px-2 py-1.5 text-xs" />}>
        {bar(app.brakes.left)}
        <Gamepad2 className="size-4 text-muted-foreground" />
        <span className="w-20 truncate text-muted-foreground">{app.lastButton?.button ?? '–'}</span>
        {bar(app.brakes.right)}
      </TooltipTrigger>
      <TooltipContent>
        Last button · brakes L {app.brakes.left} / R {app.brakes.right}
      </TooltipContent>
    </Tooltip>
  );
}

const portraitQuery = matchMedia('(orientation: portrait)');
const onOrientation = (cb: () => void) => {
  portraitQuery.addEventListener('change', cb);
  return () => portraitQuery.removeEventListener('change', cb);
};
const usePortrait = () => useSyncExternalStore(onOrientation, () => portraitQuery.matches);

const narrowQuery = matchMedia('(max-width: 47.99rem)');
const onNarrow = (cb: () => void) => {
  narrowQuery.addEventListener('change', cb);
  return () => narrowQuery.removeEventListener('change', cb);
};
const useNarrow = () => useSyncExternalStore(onNarrow, () => narrowQuery.matches);

function startActivity(app: AppState) {
  if (app.autoFullscreen) {
enterFullscreen();
}
  store.activity.start();
}

function NoElevationDialog({ app, open, onClose }: { app: AppState; open: boolean; onClose: () => void }) {
  useBackClose(open, onClose);
  const routeId = app.selectedRouteId;
  const loading = !!routeId && app.elevationLoading.includes(routeId);
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Route has no elevation</DialogTitle>
          <DialogDescription>Get it from terrain data and save it on the route, or set the grade yourself.</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => {
              onClose();
              startActivity(app);
            }}
          >
            Ride with manual grade
          </Button>
          <Button
            disabled={!routeId || loading}
            onClick={() => {
              onClose();
              void store.fetchRouteElevation(routeId!);
            }}
          >
            <Mountain /> {loading ? 'Getting elevation…' : 'Get elevation'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function IconAction({ label, icon: Icon, onClick }: { label: string; icon: LucideIcon; onClick: () => void }) {
  return (
    <Tooltip>
      <TooltipTrigger render={<Button variant="ghost" size="icon-lg" aria-label={label} onClick={onClick} />}>
        <Icon />
      </TooltipTrigger>
      <TooltipContent side="bottom">{label}</TooltipContent>
    </Tooltip>
  );
}

function ViewButtons({
  app,
  mode,
  overlay,
  vertical = false,
  className,
}: {
  app: AppState;
  mode: Mode;
  overlay: Overlay;
  vertical?: boolean;
  className?: string;
}) {
  const fullscreen = useFullscreen();
  const portrait = usePortrait();
  const canSwitchView = mode !== 'mapless' && !!app.googleApiKey;
  if (mode === 'mapless' && !fullscreenSupported) {
return null;
}
  return (
    <div className={cn('flex shrink-0 items-center rounded-xl border bg-background/60 p-0.5 shadow-sm backdrop-blur-md', vertical && 'flex-col', className)}>
      {mode !== 'mapless' && (
        <IconAction label={overlay.hidden ? 'Show metrics' : 'Hide metrics'} icon={overlay.hidden ? Eye : EyeOff} onClick={overlay.toggle} />
      )}
      {canSwitchView &&
        (mode === 'streetView' ? (
          <IconAction label="Switch to Map" icon={MapIcon} onClick={() => store.setRideView('map')} />
        ) : (
          <IconAction label="Switch to Street View" icon={PersonStanding} onClick={() => store.setRideView('streetView')} />
        ))}
      {mode === 'streetView' &&
        (app.rideLayout === 'hud' ? (
          <IconAction label="Switch to Split" icon={portrait ? Rows2 : Columns2} onClick={() => store.setRideLayout('split')} />
        ) : (
          <IconAction label="Switch to Overlay" icon={PictureInPicture2} onClick={() => store.setRideLayout('hud')} />
        ))}
      {mode !== 'mapless' &&
        (app.mapOrientation === 'north' ? (
          <IconAction label="Switch to Heading up" icon={Navigation2} onClick={() => store.setMapOrientation('heading')} />
        ) : (
          <IconAction label="Switch to North up" icon={Compass} onClick={() => store.setMapOrientation('north')} />
        ))}
      {fullscreenSupported && (
        <IconAction label={fullscreen ? 'Exit full screen' : 'Full screen'} icon={fullscreen ? Minimize : Maximize} onClick={toggleFullscreen} />
      )}
    </div>
  );
}

interface DeviceChip {
  role: Role<unknown>;
  view: DeviceView;
  icon: LucideIcon;
}

function deviceChips(app: AppState): DeviceChip[] {
  const { trainer, hrm, controllers } = store.setup;
  return [
    { role: trainer, view: app.roles.trainer, icon: Activity },
    ...(hrm ? [{ role: hrm, view: app.roles.hrm, icon: HeartPulse }] : []),
    ...controllers.map((role, i) => ({ role, view: app.roles.controllers[i], icon: Gamepad2 })),
  ];
}

const STATUS_DOT: Record<DeviceView['status'], string> = {
  connected: 'bg-emerald-500 shadow-[0_0_0_3px] shadow-emerald-500/25',
  connecting: 'animate-pulse bg-amber-500',
  disconnected: 'bg-muted-foreground/40',
};

function ReadyPanel({ app, onNavigate }: { app: AppState; onNavigate: (target: NavTarget) => void }) {
  const [askElevation, setAskElevation] = useState(false);
  const tap = ({ key, slot }: SetupDevice) => {
    const view = app.devices[key];
    if (view.status !== 'disconnected' || !store.bluetooth) {
return onNavigate('devices');
}
    void store.run(() => (view.known && !view.sim ? slot.active.connection.reconnect() : slot.connectReal()));
  };
  return (
    <div className="h-full overflow-y-auto">
      <div className="flex min-h-full flex-col gap-4 p-4 pb-[max(env(safe-area-inset-bottom),1rem)]">
        <div className="pt-2">
          <h2 className="text-2xl font-semibold tracking-tight">Ready to ride</h2>
          <p className="text-sm text-muted-foreground">Check your devices and route, then start.</p>
        </div>

        <div className="grid items-start gap-4 lg:grid-cols-2">
        <div className="flex flex-col gap-4">
        <section className="rounded-2xl border bg-card p-3 shadow-sm">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-sm font-medium text-muted-foreground">Devices</h3>
            <Button variant="ghost" size="sm" onClick={() => onNavigate('devices')}>
              <Bluetooth /> Manage <ChevronRight />
            </Button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {deviceChips(app).map(({ role, view, icon: Icon }) => {
              const deviceOff = app.devices[role.device.key].status === 'disconnected';
              return (
                <button
                  key={role.label}
                  onClick={() => tap(role.device)}
                  className={cn(
                    'flex items-center gap-2.5 rounded-xl border bg-background/60 px-3 py-2.5 text-left transition-colors hover:bg-muted',
                    view.status === 'connected' && 'border-emerald-500/40 bg-emerald-500/5',
                  )}
                >
                  <Icon className="size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">{role.label}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {deviceOff ? 'Tap to connect' : view.status === 'disconnected' ? 'Not connected' : view.name || view.status}
                    </span>
                  </span>
                  <span className={cn('size-2.5 shrink-0 rounded-full', STATUS_DOT[view.status])} />
                </button>
              );
            })}
          </div>
        </section>
        <BikeCard app={app} />
        </div>

        <RouteCard app={app} onNavigate={onNavigate} />
        </div>

        <div className="mt-auto flex flex-col gap-2 sm:items-center">
          {!trainerConnected(app) && (
            <button
              onClick={() => onNavigate('devices')}
              className="flex items-center justify-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
            >
              Connect the trainer to start. <span className="text-primary">Devices</span> <ChevronRight className="size-4 text-primary" />
            </button>
          )}
          <Button
            size="lg"
            disabled={!trainerConnected(app)}
            className="h-14 w-full rounded-2xl sm:w-80 bg-linear-to-br from-primary to-[color-mix(in_oklch,var(--primary)_75%,black)] text-lg shadow-lg shadow-primary/30"
            onClick={() => (app.route && !app.route.hasElevation ? setAskElevation(true) : startActivity(app))}
          >
            <Play className="size-5" /> Start
          </Button>
          <NoElevationDialog app={app} open={askElevation} onClose={() => setAskElevation(false)} />
        </div>
      </div>
    </div>
  );
}

function BikeCard({ app }: { app: AppState }) {
  const items = [{ value: DEFAULT_BIKE_ID, label: DEFAULT_BIKE_NAME }, ...app.bikes.map((b) => ({ value: b.id, label: b.name }))];
  return (
    <section className="rounded-2xl border bg-card p-3 shadow-sm">
      <h3 className="mb-2 text-sm font-medium text-muted-foreground">Bike</h3>
      <Select items={items} value={app.bikeId} onValueChange={(v) => v !== null && store.selectBike(v)}>
        <SelectTrigger aria-label="Bike" className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {items.map((i) => (
            <SelectItem key={i.value} value={i.value}>
              {i.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </section>
  );
}

const RECENT_ROUTES = 5;

function RecentRoutes({ app, onNavigate }: { app: AppState; onNavigate: (target: NavTarget) => void }) {
  const u = unitSystem(app.units);
  const recent = useMemo(() => app.routes.slice(0, RECENT_ROUTES), [app.routes]);
  const rows = useRouteRows(recent, app.routeSmoothingM);
  return (
    <section className="rounded-2xl border bg-card p-3 shadow-sm">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-sm font-medium text-muted-foreground">Route</h3>
        <Button variant="ghost" size="sm" onClick={() => onNavigate('routes')}>
          <RouteIcon /> All routes <ChevronRight />
        </Button>
      </div>
      <div className="flex flex-col gap-2">
        <RouteOption title="Free ride" detail="No route, manual grade" selected onClick={() => store.library.select(undefined)} />
        <RouteOption
          title="Explore"
          detail={app.googleApiKey ? 'Street View from a point on the map' : 'Needs a Google API key'}
          disabled={!app.googleApiKey}
          onClick={() => onNavigate('explore')}
        />
        {rows.map(({ record, route, stats }) => (
          <RouteOption
            key={record.id}
            title={record.name}
            detail={
              route && stats
                ? `${fmtUnit(u.distance, stats.lengthM, 1)} · ${route.hasElevation ? `${fmtUnit(u.elevation, stats.ascentM)} ascent` : 'no elevation'}`
                : 'Invalid route'
            }
            disabled={!stats}
            onClick={() => store.library.select(record.id)}
          />
        ))}
      </div>
    </section>
  );
}

function RouteOption({ title, detail, selected, disabled, onClick }: { title: string; detail: string; selected?: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'flex items-center gap-2.5 rounded-xl border bg-background/60 px-3 py-2.5 text-left transition-colors hover:bg-muted disabled:pointer-events-none disabled:opacity-50',
        selected && 'border-primary/50 bg-primary/5',
      )}
    >
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{title}</span>
        <span className="block truncate text-xs text-muted-foreground tabular-nums">{detail}</span>
      </span>
      {selected ? <Check className="size-4 shrink-0 text-primary" /> : <ChevronRight className="size-4 shrink-0 text-muted-foreground" />}
    </button>
  );
}

const NO_TRACK: [number, number][] = [];

function ExploreCard({ start, onNavigate }: { start: ExploreStart; onNavigate: (target: NavTarget) => void }) {
  return (
    <section className="overflow-hidden rounded-2xl border bg-card shadow-sm">
      <div className="flex items-center gap-3 p-3">
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-semibold">Explore</h3>
          <p className="flex items-center gap-1 text-sm text-muted-foreground tabular-nums">
            {start.lat.toFixed(5)}, {start.lon.toFixed(5)} · <ArrowUp className="size-3.5" style={{ rotate: `${start.headingDeg}deg` }} />
            {Math.round(start.headingDeg)}°
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={() => store.clearExplore()}>
          <X /> No route
        </Button>
        <Button variant="outline" size="sm" onClick={() => onNavigate('explore')}>
          Change
        </Button>
      </div>
      <div className="px-3 pb-3">
        <ExploreGradeSwitch />
      </div>
      <RouteMap track={NO_TRACK} center={start} hover={start} className="h-72 min-h-0 lg:h-96" />
    </section>
  );
}

const ROUND_BUTTON = 'pointer-events-auto size-14 rounded-full bg-background/60 backdrop-blur-md';

function RoundAction({ label, icon: Icon, iconClassName, onClick }: { label: string; icon: LucideIcon; iconClassName?: string; onClick: () => void }) {
  return (
    <Tooltip>
      <TooltipTrigger render={<Button variant="outline" size="icon-lg" aria-label={label} className={ROUND_BUTTON} onClick={onClick} />}>
        <Icon className={cn('size-7', iconClassName)} />
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

function FollowButton({ look }: { look: LookControl }) {
  return <RoundAction label="Follow riding direction" icon={LocateFixed} onClick={() => look.resetRef.current?.()} />;
}

function TurnArrows({ app, distanceAt, look }: { app: AppState; distanceAt: (nowMs: number) => number; look: LookControl }) {
  const u = unitSystem(app.units);
  const { junction, turn } = app.explore;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }
      const key: Partial<Record<string, Turn>> = { ArrowLeft: 'left', ArrowRight: 'right' };
      const chosen = key[e.key];
      if (chosen) {
        e.preventDefault();
        store.setTurn(chosen);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        store.turnAround();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  if (!app.explorer) {
    return null;
  }
  const arrow = (side: Turn, Icon: LucideIcon, label: string) => (
    <Button
      variant="outline"
      size="icon-lg"
      aria-label={label}
      aria-pressed={turn === side}
      className={cn(
        ROUND_BUTTON,
        turn === side && 'border-primary bg-primary text-primary-foreground hover:bg-primary/90',
        !junction?.options.includes(side) && 'invisible',
      )}
      onClick={() => store.setTurn(side)}
    >
      <Icon className="size-7" />
    </Button>
  );
  return (
    <div className="pointer-events-none flex flex-col items-center gap-2">
      {junction && (
        <div className="flex items-center justify-center gap-4">
          {arrow('left', CornerUpLeft, 'Turn left')}
          <span className="rounded-full bg-background/60 px-2 py-0.5 text-sm font-medium tabular-nums backdrop-blur-md">
            {fmtUnit(u.elevation, Math.max(0, junction.pathM - distanceAt(performance.now())))}
          </span>
          {arrow('right', CornerUpRight, 'Turn right')}
        </div>
      )}
      <div className="relative">
        <RoundAction label="Turn around" icon={Undo2} iconClassName="-rotate-90" onClick={() => store.turnAround()} />
        {look.looking && (
          <div className="absolute top-0 left-full ml-4">
            <FollowButton look={look} />
          </div>
        )}
      </div>
    </div>
  );
}

function RouteCard({ app, onNavigate }: { app: AppState; onNavigate: (target: NavTarget) => void }) {
  const route = app.route;
  const record = app.routes.find((r) => r.id === app.selectedRouteId);
  const u = unitSystem(app.units);
  const stats = useMemo(() => route && routeStats(route), [route]);

  if (app.exploreStart) {
    return <ExploreCard start={app.exploreStart} onNavigate={onNavigate} />;
  }
  if (!route || !stats) {
    if (app.routes.length > 0 || app.googleApiKey) {
return <RecentRoutes app={app} onNavigate={onNavigate} />;
}
    return (
      <button
        onClick={() => onNavigate('routes')}
        className="flex items-center gap-3 rounded-2xl border border-dashed bg-card/60 p-4 text-left shadow-sm transition-colors hover:bg-muted"
      >
        <span className="grid size-10 place-items-center rounded-full bg-accent text-accent-foreground">
          <RouteIcon className="size-5" />
        </span>
        <span className="flex-1">
          <span className="block font-medium">No routes yet</span>
          <span className="block text-sm text-muted-foreground">Free ride with manual grade. Tap to import a GPX route.</span>
        </span>
        <ChevronRight className="size-4 text-muted-foreground" />
      </button>
    );
  }
  return (
    <section className="overflow-hidden rounded-2xl border bg-card shadow-sm">
      <div className="flex items-center gap-3 p-3">
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-semibold">{record?.name}</h3>
          <p className="text-sm text-muted-foreground tabular-nums">
            {fmtUnit(u.distance, stats.lengthM, 1)}
            {route.hasElevation
              ? ` · ${fmtUnit(u.elevation, stats.ascentM)} ascent · ${fmtUnit(u.elevation, stats.descentM)} descent`
              : ' · no elevation'}
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={() => store.library.select(undefined)}>
          <X /> No route
        </Button>
        <Button variant="outline" size="sm" onClick={() => onNavigate('routes')}>
          Change
        </Button>
      </div>
      {record && !route.hasElevation && (
        <div className="px-3 pb-3">
          <GetElevationButton routeId={record.id} />
        </div>
      )}
      <RoutePreview route={route} className="gap-2 pb-2" mapClassName="h-72 lg:h-96" chartClassName="h-40 pr-2" />
    </section>
  );
}
