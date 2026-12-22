// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Activity, Bluetooth, BluetoothOff, Gamepad2, HeartPulse, Info, type LucideIcon } from 'lucide-react';
import { DEBUG, useApp } from '@/app/hooks';
import { reconnectable, store, type DeviceView, type SlotKey } from '@/app/store';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

const SLOTS: { key: SlotKey; title: string; icon: LucideIcon }[] = [
  { key: 'trainer', title: 'Trainer', icon: Activity },
  { key: 'hrm', title: 'Heart-rate monitor', icon: HeartPulse },
  { key: 'rideLeft', title: 'Ride left', icon: Gamepad2 },
  { key: 'rideRight', title: 'Ride right', icon: Gamepad2 },
];

const STATUS_VARIANT = { connected: 'default', connecting: 'secondary', disconnected: 'outline' } as const;

export function DevicesScreen() {
  const app = useApp();
  const anyReconnectable = SLOTS.some(({ key }) => reconnectable(app.devices[key]));
  const anyConnecting = SLOTS.some(({ key }) => app.devices[key].status === 'connecting');
  return (
    <div className="flex flex-col gap-4 p-4 pb-[max(env(safe-area-inset-bottom),1rem)]">
      {!store.bluetooth && (
        <Hint icon={BluetoothOff}>Web Bluetooth is not available. Use Chromium on localhost or HTTPS.</Hint>
      )}
      {store.restoreHint && (
        <Hint icon={Info}>
          Connect all needs <code className="text-xs">chrome://flags/#enable-web-bluetooth-new-permissions-backend</code>.
        </Hint>
      )}
      <Button className="self-start" disabled={!anyReconnectable || anyConnecting} onClick={() => void store.connectAll()}>
        <Bluetooth /> Connect all
      </Button>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {SLOTS.map(({ key, title, icon: Icon }) => (
          <DeviceCard key={key} slot={key} title={title} icon={Icon} view={app.devices[key]} />
        ))}
      </div>
    </div>
  );
}

function Hint({ icon: Icon, children }: { icon: LucideIcon; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3 rounded-lg border bg-muted/50 p-3 text-sm text-muted-foreground">
      <Icon className="mt-0.5 size-4 shrink-0" />
      <div>{children}</div>
    </div>
  );
}

interface CardProps {
  slot: SlotKey;
  title: string;
  icon: LucideIcon;
  view: DeviceView;
}

function DeviceCard({ slot, title, icon: Icon, view }: CardProps) {
  const device = store.slots[slot];
  const busy = view.status === 'connecting';
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Icon className="size-4 text-primary" />
          {title}
        </CardTitle>
        <CardDescription className="truncate">{view.name || 'No device'}</CardDescription>
        <CardAction>
          <Badge variant={STATUS_VARIANT[view.status]}>{view.status}</Badge>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center gap-2">
        {view.status === 'connected' ? (
          <Button variant="outline" onClick={() => device.active.connection.disconnect()}>
            Disconnect
          </Button>
        ) : (
          <>
            <Button disabled={busy} onClick={() => store.run(() => device.connectReal())}>
              <Bluetooth /> Connect
            </Button>
            {view.known && (
              <Button variant="outline" disabled={busy} onClick={() => store.run(() => device.active.connection.reconnect())}>
                Reconnect
              </Button>
            )}
            {DEBUG && (
              <Button variant="secondary" disabled={busy} onClick={() => store.run(() => device.connectSim())}>
                Simulate
              </Button>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
