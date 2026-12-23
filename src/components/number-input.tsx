// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Input } from '@/components/ui/input';

interface Props {
  id: string;
  value: number;
  min?: number;
  max?: number;
  onCommit: (v: number) => void;
}

export function NumberInput({ id, value, min, max, onCommit }: Props) {
  return (
    <Input
      id={id}
      key={value}
      type="number"
      inputMode="decimal"
      step={1}
      min={min}
      max={max}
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
