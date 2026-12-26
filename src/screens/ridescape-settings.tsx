// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Activity, Gamepad2, HeartPulse, RefreshCw, Search, Trash2, type LucideIcon } from 'lucide-react';
import { useEffect, useReducer, useState } from 'react';
import { useBackClose } from '@/app/history';
import { store } from '@/app/store';
import { ConfirmButton } from '@/components/confirm-button';
import { NumberInput } from '@/components/number-input';
import { Row } from '@/components/row';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { ANT_ANY_STRAP, type DeviceSettings, type Link, type PairedDevice, type RideScapeConfig, type ScanResult } from '@/core/setups/ridescape';
import { RidesCard } from '@/screens/ridescape-rides';

const SLOTS: Record<Link, { label: string; icon: LucideIcon }> = {
  trainer: { label: 'Trainer', icon: Activity },
  hrm: { label: 'Heart rate', icon: HeartPulse },
  left: { label: 'Ride left', icon: Gamepad2 },
  right: { label: 'Ride right', icon: Gamepad2 },
};

const ANT_NUMBER_MAX = 0xffff;
const BATTERY_CAPACITY_MAX = 0xffff;

function useConfig(config: RideScapeConfig) {
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  useEffect(() => config.changed.on(rerender), [config]);
}

export function RideScapeSettings({ config, connected }: { config: RideScapeConfig; connected: boolean }) {
  useConfig(config);
  const [scanSlot, setScanSlot] = useState<Link>();
  const settings = config.settings;
  if (!connected || !settings) {
    return <p className="text-sm text-muted-foreground">Connect the RideScape device to change its settings.</p>;
  }
  const save = (change: Partial<DeviceSettings>) => void store.run(() => config.setSettings({ ...settings, ...change }));
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card>
        <CardHeader>
          <CardTitle>Connection</CardTitle>
          <CardDescription>Connect to the strongest device of each missing type and save it.</CardDescription>
        </CardHeader>
        <CardContent>
          <Row label="Auto-connect" htmlFor="ridescape-auto">
            <Switch id="ridescape-auto" checked={settings.autoConnect} onCheckedChange={(v) => save({ autoConnect: v })} />
          </Row>
        </CardContent>
      </Card>

      <AntHeartRateCard settings={settings} onSave={save} />

      <Card>
        <CardHeader>
          <CardTitle>Battery</CardTitle>
          <CardDescription>The device needs the capacity to estimate its current. 0 = unknown.</CardDescription>
        </CardHeader>
        <CardContent>
          <Row label="Capacity (mAh)" htmlFor="ridescape-battery">
            <NumberInput
              id="ridescape-battery"
              min={0}
              max={BATTERY_CAPACITY_MAX}
              value={settings.batteryCapacity}
              onCommit={(v) => Number.isInteger(v) && v >= 0 && v <= BATTERY_CAPACITY_MAX && v !== settings.batteryCapacity && save({ batteryCapacity: v })}
            />
          </Row>
        </CardContent>
      </Card>

      <Card className="lg:col-span-3">
        <CardHeader>
          <CardTitle>Paired devices</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {config.paired.map((paired) => (
            <PairedTile key={paired.slot} paired={paired} onScan={() => setScanSlot(paired.slot)} onForget={() => void store.run(() => config.forget(paired.slot))} />
          ))}
        </CardContent>
      </Card>

      <RidesCard rides={config.rides} />

      <ScanDialog config={config} slot={scanSlot} onClose={() => setScanSlot(undefined)} />
    </div>
  );
}

function AntHeartRateCard({ settings, onSave }: { settings: DeviceSettings; onSave: (change: Partial<DeviceSettings>) => void }) {
  const locked = settings.antHr !== ANT_ANY_STRAP;
  const inUse = settings.antHrInUse;
  return (
    <Card>
      <CardHeader>
        <CardTitle>ANT+ heart rate</CardTitle>
        <CardDescription>Lock to one strap so that another rider's strap is not used.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <ToggleGroup
          aria-label="ANT+ strap"
          variant="outline"
          size="sm"
          value={[locked ? 'locked' : 'any']}
          onValueChange={(v: string[]) => {
            if (v[0] === 'any') {
              onSave({ antHr: ANT_ANY_STRAP });
            } else if (v[0] === 'locked' && inUse) {
              onSave({ antHr: inUse });
            }
          }}
        >
          <ToggleGroupItem value="any">Any strap</ToggleGroupItem>
          <ToggleGroupItem value="locked" disabled={!locked && !inUse}>
            Locked
          </ToggleGroupItem>
        </ToggleGroup>
        {locked && (
          <Row label="Device number" htmlFor="ridescape-ant-hr">
            <NumberInput
              id="ridescape-ant-hr"
              min={1}
              max={ANT_NUMBER_MAX}
              value={settings.antHr}
              onCommit={(v) => Number.isInteger(v) && v >= 1 && v <= ANT_NUMBER_MAX && onSave({ antHr: v })}
            />
          </Row>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span className="text-muted-foreground">In use: {inUse ? <span className="tabular-nums text-foreground">{inUse}</span> : 'none'}</span>
          {inUse !== 0 && inUse !== settings.antHr && (
            <Button variant="outline" size="sm" onClick={() => onSave({ antHr: inUse })}>
              Lock to this
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

function PairedTile({ paired, onScan, onForget }: { paired: PairedDevice; onScan: () => void; onForget: () => void }) {
  const { label, icon: Icon } = SLOTS[paired.slot];
  const device = paired.device;
  return (
    <div className="flex flex-col gap-3 rounded-lg border p-3">
      <div className="min-w-0">
        <div className="flex items-center gap-2 font-medium">
          <Icon className="size-4 text-primary" />
          {label}
        </div>
        <div className="truncate text-sm">{device ? device.name || 'Unknown' : 'None'}</div>
        {device && <div className="truncate font-mono text-xs text-muted-foreground">{device.address}</div>}
      </div>
      <div className="mt-auto flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={onScan}>
          <Search /> Scan
        </Button>
        {device && <ConfirmButton icon={Trash2} label="Forget" confirmLabel="Confirm" variant="ghost" size="sm" onConfirm={onForget} />}
      </div>
    </div>
  );
}

function ScanDialog({ config, slot, onClose }: { config: RideScapeConfig; slot?: Link; onClose: () => void }) {
  const [results, setResults] = useState<Record<string, ScanResult>>({});
  const [scanning, setScanning] = useState(false);
  const [round, setRound] = useState(0);
  const close = () => {
    if (scanning) {
      void config.stopScan().catch(() => {});
    }
    onClose();
  };
  useBackClose(!!slot, close);
  useEffect(() => {
    if (!slot) {
      return;
    }
    setResults({});
    setScanning(true);
    const offResult = config.scanResult.on((r) => r.slot === slot && setResults((prev) => ({ ...prev, [r.address]: r })));
    const offEnded = config.scanEnded.on(() => setScanning(false));
    void store.run(() => config.startScan(slot).catch((e) => {
      setScanning(false);
      throw e;
    }));
    return () => {
      offResult();
      offEnded();
    };
  }, [config, slot, round]);
  const sorted = Object.values(results).sort((a, b) => b.rssi - a.rssi);
  const select = (r: ScanResult) => {
    onClose();
    void store.run(() => config.select(r.slot, r));
  };
  return (
    <Dialog open={!!slot} onOpenChange={(next) => !next && close()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Select {slot ? SLOTS[slot].label.toLowerCase() : ''}</DialogTitle>
          <DialogDescription>{scanning ? 'Scanning…' : 'Scan ended.'}</DialogDescription>
        </DialogHeader>
        <div className="flex max-h-[60vh] flex-col gap-1 overflow-y-auto">
          {sorted.map((r) => (
            <Button key={r.address} variant="ghost" className="h-auto justify-between gap-3 py-2 text-left" onClick={() => select(r)}>
              <span className="min-w-0">
                <span className="block truncate">{r.name || 'Unknown'}</span>
                <span className="block truncate font-mono text-xs text-muted-foreground">{r.address}</span>
              </span>
              <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{r.rssi} dBm</span>
            </Button>
          ))}
          {!sorted.length && !scanning && <p className="text-sm text-muted-foreground">No devices found.</p>}
        </div>
        {!scanning && (
          <Button variant="outline" className="self-start" onClick={() => setRound((n) => n + 1)}>
            <RefreshCw /> Scan again
          </Button>
        )}
      </DialogContent>
    </Dialog>
  );
}
