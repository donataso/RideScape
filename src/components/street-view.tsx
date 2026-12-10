// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useRef, type RefObject } from 'react';
import { createStreetView, TilesClient, type StopSource, type StreetView as StreetViewHandle } from '@/lib/street-view';
import { cn } from '@/lib/utils';

export type StopSourceFactory = (client: TilesClient, startM: number) => StopSource;

interface Props {
  apiKey: string;
  source: StopSourceFactory;
  distanceAt: (nowMs: number) => number;
  speedMs: number;
  onError: (error: unknown) => void;
  onLookChange?: (looking: boolean) => void;
  /** Filled with the action that turns the view back to the riding direction. */
  resetLookRef?: RefObject<(() => void) | undefined>;
  className?: string;
}

export function StreetView({ apiKey, source, distanceAt, speedMs, onError, onLookChange, resetLookRef, className }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const distanceAtRef = useRef(distanceAt);
  distanceAtRef.current = distanceAt;
  const speedRef = useRef(speedMs);
  speedRef.current = speedMs;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  const onLookChangeRef = useRef(onLookChange);
  onLookChangeRef.current = onLookChange;

  useEffect(() => {
    let cancelled = false;
    let view: StreetViewHandle | undefined;
    const distanceAt = (nowMs: number) => distanceAtRef.current(nowMs);
    TilesClient.create(apiKey)
      .then((client) =>
        createStreetView({
          container: container.current!,
          client,
          source: source(client, distanceAt(performance.now())),
          distanceAt,
          speedMs: () => speedRef.current,
          onError: (error) => onErrorRef.current(error),
          onLookChange: (looking) => onLookChangeRef.current?.(looking),
        }),
      )
      .then(
        (created) => {
          if (cancelled) {
            created.dispose();
          } else {
            view = created;
            if (resetLookRef) {
              resetLookRef.current = () => created.resetLook();
            }
          }
        },
        (error) => {
          if (!cancelled) {
            onErrorRef.current(error);
          }
        },
      );
    return () => {
      cancelled = true;
      view?.dispose();
      if (resetLookRef) {
        resetLookRef.current = undefined;
      }
      onLookChangeRef.current?.(false);
    };
  }, [apiKey, source, resetLookRef]);

  return <div ref={container} className={cn('relative size-full overflow-hidden bg-muted', className)} />;
}
