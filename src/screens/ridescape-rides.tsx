// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Check, Download, RefreshCw, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useBackClose } from '@/app/history';
import { store } from '@/app/store';
import { useApp } from '@/app/hooks';
import { ConfirmButton } from '@/components/confirm-button';
import { Row } from '@/components/row';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { formatDateTime, formatDuration } from '@/core/format';
import type { RideScapeRides, StoredRide } from '@/core/setups/ridescape-rides';

interface Transfer {
  id: number;
  fraction: number;
}

export function RidesCard({ rides }: { rides: RideScapeRides }) {
  const { timeFormat, dateFormat } = useApp();
  const [list, setList] = useState<StoredRide[]>();
  const [loading, setLoading] = useState(false);
  const [transfer, setTransfer] = useState<Transfer>();
  const [undated, setUndated] = useState<StoredRide>();

  const refresh = useCallback(async () => {
    setLoading(true);
    await store.run(async () => setList(await rides.list()));
    setLoading(false);
  }, [rides]);
  useEffect(() => void refresh(), [refresh]);

  const download = async (ride: StoredRide, startMs: number) => {
    setTransfer({ id: ride.id, fraction: 0 });
    await store.run(async () => {
      const recording = await rides.download(ride, (fraction) => setTransfer({ id: ride.id, fraction }));
      await store.importRide(recording, startMs);
      await rides.setDownloaded(ride);
    });
    setTransfer(undefined);
    await refresh();
  };
  const remove = async (ride: StoredRide) => {
    await store.run(() => rides.delete(ride));
    await refresh();
  };

  const busy = loading || !!transfer;
  return (
    <Card className="lg:col-span-3">
      <CardHeader>
        <CardTitle>Rides</CardTitle>
        <CardDescription>Rides recorded on the device. A download adds the ride to Activities.</CardDescription>
        <CardAction>
          <Button variant="ghost" size="icon-sm" aria-label="Refresh" disabled={busy} onClick={() => void refresh()}>
            <RefreshCw />
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col divide-y">
        {list?.map((ride) => (
          <div key={ride.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <div className="min-w-0">
              <div className="text-sm">{ride.startMs === undefined ? 'Start time unknown' : formatDateTime(ride.startMs, timeFormat, dateFormat)}</div>
              <div className="flex items-center gap-2 text-xs tabular-nums text-muted-foreground">
                {formatDuration(ride.durationS * 1000)}
                {ride.downloaded && (
                  <span className="flex items-center gap-1">
                    <Check className="size-3" /> Downloaded
                  </span>
                )}
              </div>
            </div>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => (ride.startMs === undefined ? setUndated(ride) : void download(ride, ride.startMs))}
              >
                <Download /> {transfer?.id === ride.id ? `${Math.round(transfer.fraction * 100)} %` : 'Download'}
              </Button>
              <ConfirmButton icon={Trash2} label="Delete" confirmLabel="Confirm" variant="ghost" size="sm" disabled={busy} onConfirm={() => void remove(ride)} />
            </div>
          </div>
        ))}
        {!list?.length && <p className="text-sm text-muted-foreground">{loading ? 'Loading…' : 'No rides.'}</p>}
      </CardContent>
      <StartDialog
        ride={undated}
        onClose={() => setUndated(undefined)}
        onStart={(ride, startMs) => {
          setUndated(undefined);
          void download(ride, startMs);
        }}
      />
    </Card>
  );
}

/** Local date and time in the format of a datetime-local input. */
function toInputValue(ms: number): string {
  const date = new Date(ms);
  return new Date(ms - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function StartDialog({ ride, onClose, onStart }: { ride?: StoredRide; onClose: () => void; onStart: (ride: StoredRide, startMs: number) => void }) {
  const [value, setValue] = useState('');
  useBackClose(!!ride, onClose);
  useEffect(() => {
    if (ride) {
      setValue(toInputValue(Date.now() - ride.durationS * 1000));
    }
  }, [ride]);
  const startMs = new Date(value).getTime();
  return (
    <Dialog open={!!ride} onOpenChange={(next) => !next && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Start of the ride</DialogTitle>
          <DialogDescription>The device lost power after this ride, so it does not know when the ride started.</DialogDescription>
        </DialogHeader>
        <Row label="Start" htmlFor="ride-start">
          <Input id="ride-start" type="datetime-local" value={value} onChange={(e) => setValue(e.target.value)} />
        </Row>
        <Button className="self-end" disabled={!ride || !Number.isFinite(startMs)} onClick={() => ride && onStart(ride, startMs)}>
          <Download /> Download
        </Button>
      </DialogContent>
    </Dialog>
  );
}
