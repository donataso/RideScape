// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Check, Eraser, FileUp, Lock } from 'lucide-react';
import { useRef, useState, type DragEvent } from 'react';
import { useApp, useDateTime, useUnits } from '@/app/hooks';
import { useRouteRows } from '@/app/route-rows';
import { store } from '@/app/store';
import { ConfirmButton } from '@/components/confirm-button';
import { DetailPage } from '@/components/detail-page';
import { EditableTitle } from '@/components/editable-title';
import { GetElevationButton } from '@/components/elevation-controls';
import { Medal } from '@/components/medal';
import { DeleteButton, OpenButton } from '@/components/record-actions';
import { RoutePreview } from '@/components/route-preview';
import { Stat, StatList } from '@/components/stat';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Card, CardAction, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import type { Place, RouteResult } from '@/core/activity/route-records';
import { fmt, fmtUnit, formatDuration } from '@/core/format';
import type { RouteRecord } from '@/core/route/library';
import type { RouteStats } from '@/core/route/stats';
import { cn } from '@/lib/utils';

interface Props {
  detailId?: string;
  onOpen: (id: string) => void;
  onBack: () => void;
  onSelected: () => void;
}

export function RoutesScreen({ detailId, onOpen, onBack, onSelected }: Props) {
  const app = useApp();
  const locked = app.activityActive;
  const rows = useRouteRows(app.routes, app.routeSmoothingM);
  const [withElevation, setWithElevation] = useState(true);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const importFile = (file?: File) => {
    if (!file || locked) {
return;
}
    void store.run(async () => store.importRoute(file.name.replace(/\.gpx$/i, ''), await file.text(), withElevation));
  };
  const select = (record: RouteRecord) => {
    store.library.select(record.id);
    onSelected();
  };
  const rename = (record: RouteRecord, name: string) => void store.run(() => store.library.rename(record.id, name));
  const remove = async (record: RouteRecord) => {
    await store.library.delete(record.id);
    if (record.id === detailId) {
      onBack();
    }
  };

  if (detailId) {
    const row = rows.find((r) => r.record.id === detailId);
    if (!row) {
return <DetailPage title="Route not found" onBack={onBack} />;
}
    const { record, route, stats } = row;
    const selected = record.id === app.selectedRouteId;
    return (
      <DetailPage
        title={<EditableTitle key={record.id} name={record.name} disabled={locked} onRename={(name) => rename(record, name)} />}
        onBack={onBack}
        actions={
          <>
            <SelectButton selected={selected} disabled={locked || !stats} onClick={() => select(record)} />
            {route && !route.hasElevation && <GetElevationButton routeId={record.id} disabled={locked} />}
            {route?.hasElevation && (
              <ConfirmButton
                icon={Eraser}
                label="Clear elevation"
                confirmLabel="Confirm clear"
                variant="ghost"
                size="sm"
                className="text-muted-foreground"
                disabled={locked}
                onConfirm={() => void store.run(() => store.library.setElevations(record.id, []))}
              />
            )}
          </>
        }
        cornerActions={<DeleteButton disabled={locked} onDelete={() => void store.run(() => remove(record))} />}
      >
        {route && stats ? <RouteStatsList stats={stats} hasElevation={route.hasElevation} className="sm:grid-cols-6" /> : <p className="text-sm text-destructive">Invalid route</p>}
        <BestTimes results={app.podiums[record.id]} />
        {route && <RoutePreview route={route} className="gap-3" mapClassName="h-[55dvh] rounded-lg" chartClassName="h-48" gradient />}
      </DetailPage>
    );
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    importFile(e.dataTransfer.files[0]);
  };

  return (
    <div
      className="flex flex-col gap-4 p-4 pb-[max(env(safe-area-inset-bottom),1rem)]"
      onDragOver={(e) => {
        e.preventDefault();
        if (!locked) {
setDragging(true);
}
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
    >
      <div
        className={cn(
          'flex flex-wrap items-center gap-3 rounded-xl border border-dashed p-4 transition-colors',
          dragging && 'border-primary bg-accent',
        )}
      >
        <Button disabled={locked} onClick={() => fileInput.current?.click()}>
          <FileUp /> Import GPX
        </Button>
        <span className="hidden text-sm text-muted-foreground md:inline">or drop a GPX file here.</span>
        <span className="text-sm text-muted-foreground">
          Create a route at{' '}
          <a href="https://gpx.studio/" target="_blank" rel="noopener" className="text-primary underline-offset-4 hover:underline">
            gpx.studio
          </a>
          .
        </span>
        <div className="flex items-center gap-2">
          <Checkbox id="import-elevation" checked={withElevation} onCheckedChange={setWithElevation} />
          <Label htmlFor="import-elevation">Get elevation if the file has none</Label>
        </div>
        {locked && (
          <Badge variant="secondary" className="ml-auto">
            <Lock /> Locked during activity
          </Badge>
        )}
        <input
          ref={fileInput}
          type="file"
          accept=".gpx,application/gpx+xml"
          hidden
          onChange={(e) => {
            importFile(e.currentTarget.files?.[0]);
            e.currentTarget.value = '';
          }}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
        {rows.map((row) => {
          const { record, route, stats } = row;
          const selected = record.id === app.selectedRouteId;
          return (
            <Card key={record.id} size="sm" className={cn(selected && 'ring-2 ring-primary')}>
              <CardHeader>
                <CardTitle className="min-w-0">
                  <EditableTitle name={record.name} disabled={locked} onRename={(name) => rename(record, name)} />
                </CardTitle>
                <CardAction>
                  <DeleteButton disabled={locked} onDelete={() => void store.run(() => remove(record))} />
                </CardAction>
              </CardHeader>
              <CardContent>
                {route && stats ? (
                  <RouteStatsList stats={stats} hasElevation={route.hasElevation} />
                ) : (
                  <p className="text-sm text-destructive">Invalid route</p>
                )}
                <BestTimes results={app.podiums[record.id]?.slice(0, 1)} className="mt-3" />
              </CardContent>
              <CardFooter className="mt-auto gap-2">
                <SelectButton selected={selected} disabled={locked || !stats} onClick={() => select(record)} />
                <OpenButton disabled={!row.route} onClick={() => onOpen(record.id)} />
                {route && !route.hasElevation && <GetElevationButton routeId={record.id} disabled={locked} />}
              </CardFooter>
            </Card>
          );
        })}
      </div>
    </div>
  );
}

function RouteStatsList({ stats, hasElevation, className }: { stats: RouteStats; hasElevation: boolean; className?: string }) {
  const u = useUnits();
  return (
    <StatList className={cn('grid-cols-3', className)}>
      <Stat label="Length" value={fmtUnit(u.distance, stats.lengthM, 1)} />
      {hasElevation && (
        <>
          <Stat label="Ascent" value={fmtUnit(u.elevation, stats.ascentM)} />
          <Stat label="Descent" value={fmtUnit(u.elevation, stats.descentM)} />
          <Stat label="Avg grade" value={`${fmt(stats.avgGradePercent, 1)} %`} />
          <Stat label="Min grade" value={`${fmt(stats.minGradePercent, 1)} %`} />
          <Stat label="Max grade" value={`${fmt(stats.maxGradePercent, 1)} %`} />
        </>
      )}
    </StatList>
  );
}

function BestTimes({ results, className }: { results?: RouteResult[]; className?: string }) {
  const formatDateTime = useDateTime();
  if (!results?.length) {
return null;
}
  return (
    <ol className={cn('flex flex-col gap-1 text-sm tabular-nums', className)}>
      {results.map((r, i) => (
        <li key={r.activityId} className="flex items-center gap-2">
          <Medal place={(i + 1) as Place} />
          <span className="font-medium">{formatDuration(r.timeMs)}</span>
          <span className="truncate text-muted-foreground">{formatDateTime(r.startMs)}</span>
        </li>
      ))}
    </ol>
  );
}

function SelectButton({ selected, disabled, onClick }: { selected: boolean; disabled: boolean; onClick: () => void }) {
  return selected ? (
    <Button variant="secondary" size="sm" disabled>
      <Check /> Selected
    </Button>
  ) : (
    <Button size="sm" disabled={disabled} onClick={onClick}>
      Select
    </Button>
  );
}
