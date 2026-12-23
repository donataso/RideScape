// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Activity, Bluetooth, BluetoothOff, Gamepad2, HeartPulse, Info, Router, Settings, type LucideIcon } from 'lucide-react';
import { DEBUG, useApp } from '@/app/hooks';
import { reconnectable, store, type DeviceView } from '@/app/store';
import { Choice } from '@/components/choice';
import { DetailPage } from '@/components/detail-page';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import type { DeviceKind, SetupDevice } from '@/core/setup';
import { SETUP_TYPES } from '@/core/setups';
import { rideScapeConfigOf } from '@/core/setups/ridescape';
import { RideScapeSettings } from '@/screens/ridescape-settings';

export const DEVICE_ICONS: Record<DeviceKind, LucideIcon> = {
  trainer: Activity,
  hrm: HeartPulse,
  controller: Gamepad2,
  hub: Router,
};

const SETUP_ITEMS = SETUP_TYPES.map((t) => ({ value: t.id, label: t.name }));

const STATUS_VARIANT = { connected: 'default', connecting: 'secondary', disconnected: 'outline' } as const;

interface Props {
  /** Key of the device whose settings page is open. */
  detailId?: string;
  onOpen: (key: string) => void;
  onBack: () => void;
}

export function DevicesScreen({ detailId, onOpen, onBack }: Props) {
  const app = useApp();
  const devices = store.setup.devices;
  if (detailId) {
    const device = devices.find((d) => d.key === detailId && d.hasSettings);
    const config = device && rideScapeConfigOf(device);
    const connected = !!device && device.slot.active === device.slot.real && app.devices[device.key].status === 'connected';
    return (
      <DetailPage title={device ? `${device.title} settings` : 'Device not found'} onBack={onBack}>
        {config && <RideScapeSettings config={config} connected={connected} />}
      </DetailPage>
    );
  }
  const anyReconnectable = devices.some(({ key }) => reconnectable(app.devices[key]));
  const anyConnecting = devices.some(({ key }) => app.devices[key].status === 'connecting');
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
      <div className="flex flex-wrap items-center gap-2">
        <Label htmlFor="setup-type">Setup</Label>
        <Choice id="setup-type" value={app.setupId} items={SETUP_ITEMS} onChange={(id) => store.selectSetup(id)} />
      </div>
      <Button className="self-start" disabled={!anyReconnectable || anyConnecting} onClick={() => void store.connectAll()}>
        <Bluetooth /> Connect all
      </Button>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {devices.map((device) => (
          <DeviceCard key={device.key} device={device} view={app.devices[device.key]} onSettings={() => onOpen(device.key)} />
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
  device: SetupDevice;
  view: DeviceView;
  onSettings: () => void;
}

function DeviceCard({ device, view, onSettings }: CardProps) {
  const { slot, title, kind } = device;
  const Icon = DEVICE_ICONS[kind];
  const busy = view.status === 'connecting';
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Icon className="size-4 text-primary" />
          {title}
        </CardTitle>
        <CardDescription className="truncate">{view.name || 'No device'}</CardDescription>
        <CardAction className="flex items-center gap-1">
          <Badge variant={STATUS_VARIANT[view.status]}>{view.status}</Badge>
          {device.hasSettings && (
            <Tooltip>
              <TooltipTrigger render={<Button variant="ghost" size="icon-sm" aria-label="Settings" onClick={onSettings} />}>
                <Settings />
              </TooltipTrigger>
              <TooltipContent>Settings</TooltipContent>
            </Tooltip>
          )}
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center gap-2">
        {view.status === 'connected' ? (
          <Button variant="outline" onClick={() => slot.active.connection.disconnect()}>
            Disconnect
          </Button>
        ) : (
          <>
            <Button disabled={busy} onClick={() => store.run(() => slot.connectReal())}>
              <Bluetooth /> Connect
            </Button>
            {view.known && (
              <Button variant="outline" disabled={busy} onClick={() => store.run(() => slot.active.connection.reconnect())}>
                Reconnect
              </Button>
            )}
            {DEBUG && (
              <Button variant="secondary" disabled={busy} onClick={() => store.run(() => slot.connectSim())}>
                Simulate
              </Button>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
