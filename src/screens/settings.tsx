// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Download, Eye, EyeOff, ExternalLink, Plus, Upload } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { fullscreenSupported } from '@/app/fullscreen';
import { useApp } from '@/app/hooks';
import { store, type DateFormat, type Theme, type TimeFormat, type Units } from '@/app/store';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { RIDE_METRICS } from '@/core/ride-metrics';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { backupFileName, type ImportMode } from '@/core/backup';
import type { DatabaseKey } from '@/core/databases';
import { ROUTE_ENDS, type RouteEnd } from '@/core/route/settings';
import { BikeEditor } from '@/components/bike-editor';
import { DeleteButton, EditButton } from '@/components/record-actions';
import { DEFAULT_BIKE_NAME, newBike, type Bike } from '@/core/bike';
import { newId } from '@/core/id';
import { AUTO_PAUSE_DELAY_S, AUTO_PAUSE_DELAYS_S } from '@/core/activity/recorder';
import { unitSystem } from '@/core/format';
import { HR_ZONE_COLORS, HR_ZONE_MODES, type HrZoneMode } from '@/core/hr-zones';

const round1 = (v: number) => Math.round(v * 10) / 10;

const WHEN_STOPPED = [
  { value: 'keep', label: 'Keep recording' },
  { value: 'pause', label: 'Auto-pause' },
];
const RESUME = [
  { value: 'auto', label: 'Automatic' },
  { value: 'manual', label: 'Manual' },
];

const DATE_FORMATS: { value: DateFormat; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'ymd', label: 'YYYY-MM-DD' },
  { value: 'dmy', label: 'DD/MM/YYYY' },
  { value: 'mdy', label: 'MM/DD/YYYY' },
];
const TIME_FORMATS: { value: TimeFormat; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: '24h', label: '24-hour' },
  { value: '12h', label: '12-hour (AM/PM)' },
];
const UNITS: { value: Units; label: string }[] = [
  { value: 'metric', label: 'Metric' },
  { value: 'imperial', label: 'Imperial' },
];
const THEMES: { value: Theme; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];
const DATA: { key: DatabaseKey; label: string }[] = [
  { key: 'settings', label: 'Settings' },
  { key: 'routes', label: 'Routes' },
  { key: 'activities', label: 'Activities' },
];
const IMPORT_MODES: { mode: ImportMode; label: string; description: string }[] = [
  { mode: 'replace', label: 'Replace all', description: 'Delete all current data, then load the file.' },
  { mode: 'merge', label: 'Merge, overwrite', description: 'Keep current data. Items from the file replace items with the same id.' },
  { mode: 'skip', label: 'Merge, skip existing', description: 'Keep current data. Items with an id that exists already are not loaded.' },
];
const KEY_HELP_URL = 'https://developers.google.com/maps/documentation/javascript/get-api-key';

export function SettingsScreen() {
  const app = useApp();
  const u = unitSystem(app.units);
  const [showKey, setShowKey] = useState(false);
  return (
    <div className="columns-1 gap-4 p-4 pb-[max(env(safe-area-inset-bottom),1rem)] *:mb-4 *:break-inside-avoid md:columns-2 2xl:columns-3">
      <Card>
        <CardHeader>
          <CardTitle>Route</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <Row label="At route end" htmlFor="route-end">
            <Choice
              id="route-end"
              value={app.routeEnd}
              items={ROUTE_ENDS.map((e) => ({ value: e.id, label: e.name }))}
              onChange={(v: RouteEnd) => store.setRouteEnd(v)}
            />
          </Row>
          <Row label={`Smoothing (${u.elevation.unit})`} htmlFor="smoothing">
            <NumberInput
              id="smoothing"
              min={0}
              value={round1(u.elevation.fromMetric(app.routeSmoothingM))}
              onCommit={(v) => store.setRouteSmoothing(u.elevation.toMetric(v))}
            />
          </Row>
          <p className="-mt-3 text-xs text-muted-foreground">Averages the elevation over this distance along the route, so the grade changes more smoothly. 0 = raw GPX elevation.</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Activity</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <Row label={`Start altitude (${u.elevation.unit})`} htmlFor="start-altitude">
            <NumberInput
              id="start-altitude"
              value={round1(u.elevation.fromMetric(app.startAltitudeM))}
              onCommit={(v) => store.setStartAltitude(u.elevation.toMetric(v))}
            />
          </Row>
          <p className="-mt-3 text-xs text-muted-foreground">Used when riding without a route.</p>
          <Row label="When stopped" htmlFor="when-stopped">
            <Choice
              id="when-stopped"
              value={app.autoPauseDelayS === null ? 'keep' : 'pause'}
              items={WHEN_STOPPED}
              onChange={(v) => store.setStopBehaviour({ autoPauseDelayS: v === 'keep' ? null : AUTO_PAUSE_DELAY_S })}
            />
          </Row>
          {app.autoPauseDelayS !== null && (
            <>
              <Row label="Pause delay" htmlFor="pause-delay">
                <Choice
                  id="pause-delay"
                  value={String(app.autoPauseDelayS)}
                  items={AUTO_PAUSE_DELAYS_S.map((d) => ({ value: String(d), label: `${d} s` }))}
                  onChange={(v) => store.setStopBehaviour({ autoPauseDelayS: Number(v) })}
                />
              </Row>
              <Row label="Resume" htmlFor="resume">
                <Choice
                  id="resume"
                  value={app.manualResume ? 'manual' : 'auto'}
                  items={RESUME}
                  onChange={(v) => store.setStopBehaviour({ manualResume: v === 'manual' })}
                />
              </Row>
            </>
          )}
          <Row label="Auto-stop after pause (min)" htmlFor="auto-stop">
            <NumberInput
              id="auto-stop"
              min={0}
              value={app.autoStopMin}
              onCommit={(v) => store.setStopBehaviour({ autoStopMin: Number.isFinite(v) && v > 0 ? v : 0 })}
            />
          </Row>
          <p className="-mt-3 text-xs text-muted-foreground">0 = off. Stops the activity for Save or Discard.</p>
          {fullscreenSupported && (
            <Row label="Full screen on Start" htmlFor="auto-fullscreen">
              <Switch id="auto-fullscreen" checked={app.autoFullscreen} onCheckedChange={(v) => store.setAutoFullscreen(v)} />
            </Row>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Ride screen tiles</CardTitle>
          <CardDescription>Shown when riding without a route. A tile shows only when its source is connected.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          {RIDE_METRICS.map((m) => (
            <Row key={m.id} label={m.label} htmlFor={`tile-${m.id}`}>
              <Switch id={`tile-${m.id}`} checked={!app.hiddenTiles.includes(m.id)} onCheckedChange={(v) => store.setTileVisible(m.id, v)} />
            </Row>
          ))}
        </CardContent>
      </Card>

      <HeartRateCard />

      <BikesCard bikes={app.bikes} />

      <Card>
        <CardHeader>
          <CardTitle>Appearance</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <Row label="Theme" htmlFor="theme">
            <Choice id="theme" value={app.theme} items={THEMES} onChange={(v) => store.setTheme(v)} />
          </Row>
          <Row label="Units" htmlFor="units">
            <Choice id="units" value={app.units} items={UNITS} onChange={(v) => store.setUnits(v)} />
          </Row>
          <Row label="Date format" htmlFor="date-format">
            <Choice id="date-format" value={app.dateFormat} items={DATE_FORMATS} onChange={(v) => store.setDateFormat(v)} />
          </Row>
          <Row label="Time format" htmlFor="time-format">
            <Choice id="time-format" value={app.timeFormat} items={TIME_FORMATS} onChange={(v) => store.setTimeFormat(v)} />
          </Row>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Street View</CardTitle>
          <CardDescription>
            Street View is not available until a Google Maps API key is set.{' '}
            <a href={KEY_HELP_URL} target="_blank" rel="noopener" className="inline-flex items-center gap-1 text-primary underline-offset-4 hover:underline">
              Get an API key <ExternalLink className="size-3" />
            </a>
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Label htmlFor="google-key" className="mb-2">Google Maps API key</Label>
          <div className="flex gap-2">
            <Input
              id="google-key"
              type={showKey ? 'text' : 'password'}
              autoComplete="off"
              spellCheck={false}
              key={app.googleApiKey}
              defaultValue={app.googleApiKey}
              onBlur={(e) => store.setGoogleApiKey(e.currentTarget.value)}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            />
            <Button variant="outline" size="icon" aria-label={showKey ? 'Hide key' : 'Show key'} onClick={() => setShowKey(!showKey)}>
              {showKey ? <EyeOff /> : <Eye />}
            </Button>
          </div>
        </CardContent>
      </Card>

      <DataCard />
    </div>
  );
}

function HeartRateCard() {
  const app = useApp();
  const manual = app.hrZoneMode === 'manual';
  const set = (patch: Parameters<typeof store.setHrZoneSettings>[0]) => {
    if (!store.setHrZoneSettings(patch)) {
toast.error('Invalid HR zones: each zone must start above the one before');
}
  };
  const setZone = (i: number, v: number) => set({ manualHrZones: app.hrZones.map((z, j) => (j === i ? Math.round(v) : z)) });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Heart rate</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <Row label="Resting HR (bpm)" htmlFor="resting-hr">
          <NumberInput id="resting-hr" min={1} value={app.restingHr} onCommit={(v) => set({ restingHr: v })} />
        </Row>
        <Row label="Max HR (bpm)" htmlFor="max-hr">
          <NumberInput id="max-hr" min={1} value={app.maxHr} onCommit={(v) => set({ maxHr: v })} />
        </Row>
        <Row label="Zones" htmlFor="hr-zone-mode">
          <Choice
            id="hr-zone-mode"
            value={app.hrZoneMode}
            items={HR_ZONE_MODES.map((m) => ({ value: m.id, label: m.name }))}
            onChange={(v: HrZoneMode) => set({ hrZoneMode: v })}
          />
        </Row>
        {app.hrZones.map((lower, i) => (
          <Row key={i} label={`Zone ${i + 1}`} htmlFor={`hr-zone-${i}`}>
            <div className="flex items-center gap-2 tabular-nums">
              <span className="size-3 rounded-full" style={{ background: HR_ZONE_COLORS[i] }} />
              {manual ? (
                <NumberInput id={`hr-zone-${i}`} min={1} value={lower} onCommit={(v) => setZone(i, v)} />
              ) : (
                <span id={`hr-zone-${i}`} className="w-28 text-right text-sm">{lower}</span>
              )}
              <span className="w-20 text-sm text-muted-foreground">– {i + 1 < app.hrZones.length ? app.hrZones[i + 1] - 1 : '∞'} bpm</span>
            </div>
          </Row>
        ))}
        {manual && <p className="-mt-3 text-xs text-muted-foreground">Lower bound of each zone. Each zone must start above the one before.</p>}
      </CardContent>
    </Card>
  );
}

function BikesCard({ bikes }: { bikes: readonly Bike[] }) {
  const [editing, setEditing] = useState<Bike>();
  return (
    <Card>
      <CardHeader>
        <CardTitle>Bikes</CardTitle>
        <CardDescription>Choose the bike on the Ride screen.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        <div className="flex min-h-9 items-center justify-between gap-2">
          <span className="text-sm font-medium">{DEFAULT_BIKE_NAME}</span>
          <span className="text-xs text-muted-foreground">Built in</span>
        </div>
        {bikes.map((b) => (
          <div key={b.id} className="flex items-center justify-between gap-2">
            <span className="min-w-0 truncate text-sm font-medium">
              {b.name} <span className="font-normal text-muted-foreground">{b.chainrings.join('/')} × {Math.min(...b.cassette)}-{Math.max(...b.cassette)}</span>
            </span>
            <div className="flex gap-1">
              <EditButton label={`Edit ${b.name}`} onClick={() => setEditing(b)} />
              <DeleteButton label={`Delete ${b.name}`} onDelete={() => store.deleteBike(b.id)} />
            </div>
          </div>
        ))}
        <Button variant="outline" className="self-start" onClick={() => setEditing(newBike(newId()))}>
          <Plus /> Add bike
        </Button>
      </CardContent>
      <BikeEditor
        bike={editing}
        onClose={() => setEditing(undefined)}
        onSave={(b) => {
          store.saveBike(b);
          setEditing(undefined);
        }}
      />
    </Card>
  );
}

function DataCard() {
  const input = useRef<HTMLInputElement>(null);
  const [target, setTarget] = useState<DatabaseKey>();
  const [pending, setPending] = useState<{ key: DatabaseKey; text: string }>();

  const backup = (key: DatabaseKey) =>
    store.run(async () => {
      const blob = new Blob([await store.backup(key)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = backupFileName(key, Date.now());
      link.click();
      setTimeout(() => URL.revokeObjectURL(url));
    });

  const restore = (key: DatabaseKey, text: string, mode: ImportMode) =>
    store.run(async () => {
      await store.restore(key, text, mode);
      toast.success(`${DATA.find((d) => d.key === key)!.label} imported`);
    });

  const pick = (key: DatabaseKey) => {
    setTarget(key);
    input.current!.value = '';
    input.current!.click();
  };

  const onFile = async (file: File | undefined) => {
    if (!file || !target) {
return;
}
    const text = await file.text();
    if (target === 'settings') {
void restore(target, text, 'replace');
} else {
setPending({ key: target, text });
}
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Data</CardTitle>
        <CardDescription>Back up to a file, or import from a backup file.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {DATA.map((d) => (
          <div key={d.key} className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-medium">{d.label}</span>
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => backup(d.key)}>
                <Download /> Backup
              </Button>
              <Button variant="outline" onClick={() => pick(d.key)}>
                <Upload /> Import
              </Button>
            </div>
          </div>
        ))}
        <input ref={input} type="file" accept=".json,application/json" hidden onChange={(e) => void onFile(e.currentTarget.files?.[0])} />
      </CardContent>
      <Dialog open={!!pending} onOpenChange={(open) => !open && setPending(undefined)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Import {pending && DATA.find((d) => d.key === pending.key)!.label.toLowerCase()}</DialogTitle>
            <DialogDescription>How to load the file?</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            {IMPORT_MODES.map((m) => (
              <Button
                key={m.mode}
                variant={m.mode === 'replace' ? 'destructive' : 'outline'}
                className="h-auto flex-col items-start gap-0.5 py-2 text-left whitespace-normal"
                onClick={() => {
                  if (pending) {
void restore(pending.key, pending.text, m.mode);
}
                  setPending(undefined);
                }}
              >
                <span>{m.label}</span>
                <span className="text-xs font-normal opacity-80">{m.description}</span>
              </Button>
            ))}
          </div>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

function Row({ label, htmlFor, children }: { label: string; htmlFor: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
    </div>
  );
}

function Choice<T extends string>({ id, value, items, onChange }: { id: string; value: T; items: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <Select items={items} value={value} onValueChange={(v) => v !== null && onChange(v as T)}>
      <SelectTrigger id={id} className="min-w-44">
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
  );
}

function NumberInput({ id, value, min, onCommit }: { id: string; value: number; min?: number; onCommit: (v: number) => void }) {
  return (
    <Input
      id={id}
      key={value}
      type="number"
      inputMode="decimal"
      step={1}
      min={min}
      className="w-28 text-right tabular-nums"
      defaultValue={value}
      onBlur={(e) => {
        onCommit(e.currentTarget.valueAsNumber);
        e.currentTarget.value = String(value);
      }}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
    />
  );
}
