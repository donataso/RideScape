// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { memo, useId, useMemo, type ReactElement } from 'react';
import { Area, AreaChart, CartesianGrid, ComposedChart, Line, ReferenceDot, XAxis, YAxis } from 'recharts';
import type { AxisDomain } from 'recharts/types/util/types';
import { ChartContainer, ChartTooltip, type ChartConfig } from '@/components/ui/chart';
import { LIVE_WINDOW_S, type LivePoint } from '@/app/store';
import { HR_ZONE_COLORS, hrZoneOf, type HrZones } from '@/core/hr-zones';
import { cn } from '@/lib/utils';

/** Value band; a point's area column takes the colour of its band. Open `to` reaches the top. */
export interface ChartBand {
  from: number;
  to?: number;
  color: string;
}

export const zoneBands = (zones: HrZones): ChartBand[] => zones.map((from, i) => ({ from, to: zones[i + 1], color: HR_ZONE_COLORS[i] }));

/** Y domain and under-line fill coloured per point by band; area baseline must be `domain[0]`. */
function useBandFill(points: { x: number; y?: number }[], bands: ChartBand[] | undefined) {
  const rawId = useId();
  return useMemo(() => {
    const defined = points.filter((p): p is { x: number; y: number } => p.y !== undefined);
    if (!bands?.length || !defined.length) {
      return undefined;
    }
    const ys = defined.map((p) => p.y);
    const lo = Math.floor((Math.min(...ys) - 5) / 10) * 10;
    const hi = Math.ceil((Math.max(...ys) + 5) / 10) * 10;
    const id = `bands${rawId.replace(/[^a-zA-Z0-9]/g, '')}`;
    const x0 = defined[0].x;
    const span = defined.at(-1)!.x - x0 || 1;
    const colorAt = (v: number) => bands.find((b) => v >= b.from && (b.to === undefined || v < b.to))?.color;
    const runs: { from: number; to: number; color?: string }[] = [];
    defined.forEach((p, i) => {
      const color = colorAt(p.y);
      const last = runs.at(-1);
      if (last && last.color === color) {
        last.to = p.x;
      } else {
        const edge = i ? (defined[i - 1].x + p.x) / 2 : p.x;
        if (last) {
          last.to = edge;
        }
        runs.push({ from: edge, to: p.x, color });
      }
    });
    const stops = runs.flatMap((r) =>
      [r.from, r.to].map((x) => ({ offset: (x - x0) / span, color: r.color ?? 'transparent', opacity: r.color ? 0.35 : 0 })),
    );
    const gradient = (
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="0">
          {stops.map((st, i) => (
            <stop key={i} offset={st.offset} stopColor={st.color} stopOpacity={st.opacity} />
          ))}
        </linearGradient>
      </defs>
    );
    return { domain: [lo, hi] as [number, number], fill: `url(#${id})`, gradient };
  }, [points, bands, rawId]);
}

export interface HoverPoint {
  x: number;
  y?: number;
}

interface HoverChartProps<P extends HoverPoint> {
  points: P[];
  label: string;
  xTick: (x: number) => string;
  xDomain?: AxisDomain;
  /** Tooltip lines, e.g. "Power: 250 W". */
  tooltip: (point: P) => string[];
  onHover?: (index: number | undefined) => void;
  /** Charts with the same id show the hovered index together. */
  syncId?: string;
  color?: string;
  yDomain?: AxisDomain;
  /** Area fill baseline; the axis bottom by default. */
  baseValue?: number;
  /** No axes or grid. */
  compact?: boolean;
  marker?: { x: number; y: number };
  bands?: ChartBand[];
  className?: string;
}

/** Area chart with crosshair, hover dot and a lag-free tooltip. */
export const HoverChart = memo(function HoverChart<P extends HoverPoint>({
  points,
  label,
  xTick,
  xDomain = ['dataMin', 'dataMax'],
  tooltip,
  onHover,
  syncId,
  color = 'var(--chart-1)',
  yDomain = ['auto', 'auto'],
  baseValue,
  compact = false,
  marker,
  bands,
  className,
}: HoverChartProps<P>) {
  const config = { y: { label, color } } satisfies ChartConfig;
  const bandFill = useBandFill(points, bands);
  return (
    <ChartContainer config={config} className={cn('aspect-auto h-36 w-full', className)}>
      <AreaChart
        data={points}
        syncId={syncId}
        margin={{ left: 0, right: 8, top: 8, bottom: 0 }}
        onMouseMove={(state) => {
          const i = Number(state.activeTooltipIndex);
          onHover?.(Number.isInteger(i) && points[i] ? i : undefined);
        }}
        onMouseLeave={() => onHover?.(undefined)}
      >
        {bandFill?.gradient}
        {!compact && <CartesianGrid vertical={false} />}
        <XAxis hide={compact} dataKey="x" type="number" domain={xDomain} allowDataOverflow tickLine={false} axisLine={false} tickFormatter={xTick} minTickGap={24} />
        <YAxis hide={compact} width={40} tickLine={false} axisLine={false} domain={bandFill?.domain ?? yDomain} tickFormatter={(v: number) => v.toFixed(0)} />
        <ChartTooltip
          isAnimationActive={false}
          cursor={{ stroke: 'var(--foreground)', strokeOpacity: 0.35, strokeWidth: 1 }}
          content={({ active, payload }) => {
            const p = active ? (payload?.[0]?.payload as P | undefined) : undefined;
            if (!p) {
return null;
}
            return (
              <div className="grid gap-0.5 rounded-lg border bg-popover px-2.5 py-1.5 text-xs text-popover-foreground shadow-md tabular-nums">
                {tooltip(p).map((line) => (
                  <span key={line}>{line}</span>
                ))}
              </div>
            );
          }}
        />
        <Area
          dataKey="y"
          baseValue={bandFill?.domain[0] ?? baseValue}
          type="monotone"
          stroke="var(--color-y)"
          fill={bandFill?.fill ?? 'var(--color-y)'}
          fillOpacity={bandFill ? 1 : 0.2}
          strokeWidth={1.5}
          isAnimationActive={false}
          dot={false}
          activeDot={{ r: 4, fill: 'var(--color-y)', stroke: 'white', strokeWidth: 2 }}
        />
        {marker && <ReferenceDot x={marker.x} y={marker.y} r={5} fill="var(--color-y)" stroke="white" strokeWidth={2} />}
      </AreaChart>
    </ChartContainer>
  );
}) as <P extends HoverPoint>(props: HoverChartProps<P>) => ReactElement;

export function LiveChart({ points, hrZones, className }: { points: LivePoint[]; hrZones?: HrZones; className?: string }) {
  const config = {
    power: { label: 'Power', color: 'var(--chart-3)' },
    hr: { label: 'Heart rate', color: 'var(--chart-2)' },
  } satisfies ChartConfig;
  const hasPower = points.some((p) => p.power !== undefined);
  const hasHr = points.some((p) => p.hr !== undefined);
  const hrs = useMemo(() => points.map((p) => ({ x: p.t, y: p.hr })), [points]);
  const bands = useMemo(() => hrZones && zoneBands(hrZones), [hrZones]);
  const hrFill = useBandFill(hrs, bands);
  return (
    <ChartContainer config={config} className={cn('aspect-auto h-full min-h-32 w-full', className)}>
      <ComposedChart data={points} margin={{ left: 0, right: 0, top: 8, bottom: 0 }}>
        {hrFill?.gradient}
        <CartesianGrid vertical={false} />
        <XAxis dataKey="t" type="number" domain={['dataMin', 'dataMax']} hide />
        <YAxis yAxisId="power" width={36} tickLine={false} axisLine={false} hide={!hasPower} domain={[0, 'auto']} />
        <YAxis yAxisId="hr" orientation="right" width={36} tickLine={false} axisLine={false} hide={!hasHr} domain={hrFill?.domain ?? ['auto', 'auto']} />
        {hasHr && (
          <Area
            yAxisId="hr"
            dataKey="hr"
            baseValue={hrFill?.domain[0]}
            stroke="var(--color-hr)"
            strokeWidth={2}
            fill={hrFill?.fill ?? 'none'}
            fillOpacity={1}
            dot={false}
            isAnimationActive={false}
          />
        )}
        {hasPower && <Line yAxisId="power" dataKey="power" stroke="var(--color-power)" strokeWidth={2} dot={false} isAnimationActive={false} />}
      </ComposedChart>
    </ChartContainer>
  );
}

interface HrPoint extends HoverPoint {
  zone: number;
}

/** Recent heart rate with zone colours under the line. */
export function LiveHrChart({ points, hrZones, className }: { points: LivePoint[]; hrZones: HrZones; className?: string }) {
  const hrPoints = useMemo(() => {
    const now = points.at(-1)?.t ?? 0;
    return points.flatMap((p): HrPoint[] => (p.hr === undefined ? [] : [{ x: p.t - now, y: p.hr, zone: hrZoneOf(hrZones, p.hr) }]));
  }, [points, hrZones]);
  const bands = useMemo(() => zoneBands(hrZones), [hrZones]);
  return (
    <HoverChart
      points={hrPoints}
      label="Heart rate"
      color="var(--chart-2)"
      xTick={xTickSeconds}
      xDomain={LIVE_X_DOMAIN}
      tooltip={hrTooltip}
      bands={bands}
      compact
      className={className}
    />
  );
}

const LIVE_X_DOMAIN: AxisDomain = [-LIVE_WINDOW_S, 0];
const xTickSeconds = (x: number) => `${Math.round(x)} s`;
const hrTooltip = (p: HrPoint) => [`Heart rate: ${p.y} bpm${p.zone ? ` Z${p.zone}` : ''}`, `${Math.round(-p.x)} s ago`];
