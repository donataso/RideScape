// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useState, type ReactNode } from 'react';
import { useBackClose } from '@/app/history';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { Bike } from '@/core/bike';
import {
  CASSETTE_PRESETS,
  CHAINRING_PRESETS,
  defaultCassette,
  defaultChainrings,
  formatTeeth,
  MAX_CHAINRINGS,
  MAX_COGS,
  parseTeeth,
  type GearingPreset,
  type ShiftMode,
} from '@/core/gearing';

interface Props {
  bike?: Bike;
  onClose: () => void;
  onSave: (bike: Bike) => void;
}

const SHIFT_MODES: { value: ShiftMode; label: string }[] = [
  { value: 'incremental', label: 'Incremental (synchro)' },
  { value: 'separate', label: 'Separate (left front, right rear)' },
];

const positive = (v: number) => Number.isFinite(v) && v > 0;

export function BikeEditor({ bike, onClose, onSave }: Props) {
  useBackClose(!!bike, onClose);
  return (
    <Dialog open={!!bike} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">{bike && <Form key={bike.id} bike={bike} onSave={onSave} />}</DialogContent>
    </Dialog>
  );
}

function Form({ bike, onSave }: { bike: Bike; onSave: (bike: Bike) => void }) {
  const [name, setName] = useState(bike.name);
  const [ringCount, setRingCount] = useState(bike.chainrings.length);
  const [rings, setRings] = useState(formatTeeth(bike.chainrings));
  const [cogCount, setCogCount] = useState(bike.cassette.length);
  const [cogs, setCogs] = useState(formatTeeth(bike.cassette));
  const [wheel, setWheel] = useState(bike.wheelCircumferenceMm);
  const [realChainring, setRealChainring] = useState(bike.realChainring);
  const [realCog, setRealCog] = useState(bike.realCog);
  const [mode, setMode] = useState(bike.shiftMode);

  const ringTeeth = parseTeeth(rings);
  const cogTeeth = parseTeeth(cogs);
  const ringsOk = ringTeeth?.length === ringCount;
  const cogsOk = cogTeeth?.length === cogCount;
  const valid = name.trim() !== '' && ringsOk && cogsOk && positive(wheel) && positive(realChainring) && positive(realCog);

  const save = () => {
    if (!valid) {
return;
}
    onSave({
      ...bike,
      name: name.trim(),
      chainrings: ringTeeth!,
      cassette: cogTeeth!,
      wheelCircumferenceMm: wheel,
      realChainring,
      realCog,
      shiftMode: ringCount > 1 ? mode : 'incremental',
    });
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>Bike</DialogTitle>
      </DialogHeader>
      <div className="flex flex-col gap-4">
        <Field label="Name" htmlFor="bike-name">
          <Input id="bike-name" value={name} onChange={(e) => setName(e.currentTarget.value)} className="w-48" />
        </Field>

        <Teeth
          id="rings"
          label="Chainrings"
          max={MAX_CHAINRINGS}
          count={ringCount}
          text={rings}
          ok={ringsOk}
          presets={CHAINRING_PRESETS}
          onCount={(n) => {
            setRingCount(n);
            setRings(formatTeeth(defaultChainrings(n)));
          }}
          onText={setRings}
          onPreset={(t) => {
            setRingCount(t.length);
            setRings(formatTeeth(t));
          }}
        />

        <Teeth
          id="cogs"
          label="Cassette cogs"
          max={MAX_COGS}
          count={cogCount}
          text={cogs}
          ok={cogsOk}
          presets={CASSETTE_PRESETS}
          onCount={(n) => {
            setCogCount(n);
            setCogs(formatTeeth(defaultCassette(n)));
          }}
          onText={setCogs}
          onPreset={(t) => {
            setCogCount(t.length);
            setCogs(formatTeeth(t));
          }}
        />

        {ringCount > 1 && (
          <Field label="Shift mode" htmlFor="shift-mode">
            <Select items={SHIFT_MODES} value={mode} onValueChange={(v) => v !== null && setMode(v as ShiftMode)}>
              <SelectTrigger id="shift-mode" className="min-w-44">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SHIFT_MODES.map((m) => (
                  <SelectItem key={m.value} value={m.value}>
                    {m.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        )}

        <Field label="Wheel circumference (mm)" htmlFor="bike-wheel">
          <NumberField id="bike-wheel" value={wheel} onChange={setWheel} />
        </Field>
        <Field label="Trainer chainring" htmlFor="bike-real-ring">
          <NumberField id="bike-real-ring" value={realChainring} onChange={setRealChainring} />
        </Field>
        <Field label="Trainer cog" htmlFor="bike-real-cog">
          <NumberField id="bike-real-cog" value={realCog} onChange={setRealCog} />
        </Field>
        <p className="-mt-3 text-xs text-muted-foreground">The real chainring and cog the chain is on at the trainer.</p>
      </div>
      <DialogFooter>
        <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
        <Button disabled={!valid} onClick={save}>
          Save
        </Button>
      </DialogFooter>
    </>
  );
}

interface TeethProps {
  id: string;
  label: string;
  max: number;
  count: number;
  text: string;
  ok: boolean;
  presets: readonly GearingPreset[];
  onCount: (n: number) => void;
  onText: (text: string) => void;
  onPreset: (teeth: number[]) => void;
}

function Teeth({ id, label, max, count, text, ok, presets, onCount, onText, onPreset }: TeethProps) {
  const items = [{ value: null, label: 'Typical setups' }, ...presets.map((p) => ({ value: p.name, label: p.name }))];
  const current = parseTeeth(text);
  const match = presets.find((p) => current && formatTeeth(p.teeth) === formatTeeth(current));
  return (
    <div className="flex flex-col gap-2">
      <Field label={label} htmlFor={`${id}-count`}>
        <div className="flex gap-2">
          <Select
            items={items}
            value={match?.name ?? null}
            onValueChange={(v) => {
              const p = presets.find((x) => x.name === v);
              if (p) {
onPreset([...p.teeth]);
}
            }}
          >
            <SelectTrigger aria-label={`${label} presets`} className="min-w-36">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {presets.map((p) => (
                <SelectItem key={p.name} value={p.name}>
                  {p.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input
            id={`${id}-count`}
            type="number"
            inputMode="numeric"
            min={1}
            max={max}
            className="w-16 text-right tabular-nums"
            value={count}
            onChange={(e) => {
              const n = e.currentTarget.valueAsNumber;
              if (Number.isInteger(n) && n >= 1 && n <= max) {
onCount(n);
}
            }}
          />
        </div>
      </Field>
      <Input
        aria-label={`${label} teeth`}
        aria-invalid={!ok}
        inputMode="numeric"
        value={text}
        onChange={(e) => onText(e.currentTarget.value)}
      />
      {!ok && <p className="text-xs text-destructive">Enter {count} tooth counts, separated by commas.</p>}
    </div>
  );
}

function Field({ label, htmlFor, children }: { label: string; htmlFor: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
    </div>
  );
}

function NumberField({ id, value, onChange }: { id: string; value: number; onChange: (v: number) => void }) {
  return (
    <Input
      id={id}
      type="number"
      inputMode="numeric"
      min={1}
      className="w-28 text-right tabular-nums"
      value={Number.isFinite(value) ? value : ''}
      onChange={(e) => onChange(e.currentTarget.valueAsNumber)}
    />
  );
}
