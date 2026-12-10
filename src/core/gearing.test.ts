// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from 'vitest';
import { defaultCassette, defaultChainrings, Drivetrain, parseTeeth, synchroPoints } from './gearing';

const C11_28 = [11, 12, 13, 14, 15, 17, 19, 21, 23, 25, 28];
const label = (d: Drivetrain) => d.view.value;

function walk(d: Drivetrain, steps: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < Math.abs(steps); i++) {
    d.shift('right', Math.sign(steps));
    out.push(label(d));
  }
  return out;
}

describe('defaults', () => {
  it('uses typical setups for the count', () => {
    expect(defaultChainrings(2)).toEqual([50, 34]);
    expect(defaultCassette(11)).toEqual(C11_28);
  });

  it('makes a rising cassette for other counts', () => {
    const t = defaultCassette(8);
    expect(t).toHaveLength(8);
    expect(t[0]).toBe(11);
    t.slice(1).forEach((x, i) => expect(x).toBeGreaterThan(t[i]));
  });
});

describe('parseTeeth', () => {
  it('reads a comma-separated list', () => {
    expect(parseTeeth(' 50, 34 ')).toEqual([50, 34]);
    expect(parseTeeth('50,x')).toBeUndefined();
    expect(parseTeeth('')).toBeUndefined();
  });
});

describe('synchroPoints', () => {
  it('has hysteresis and two-cog compensation for 11 speed', () => {
    const p = synchroPoints(11);
    expect(p.compensation).toBe(2);
    expect(p.up - p.compensation).toBeGreaterThan(p.down);
  });
});

describe('Drivetrain separate', () => {
  it('shifts front with left and rear with right', () => {
    const d = new Drivetrain([34, 50], C11_28, 'separate');
    expect(label(d)).toBe('34×17');
    d.shift('left', 1);
    expect(label(d)).toBe('50×17');
    d.shift('right', -2);
    expect(label(d)).toBe('50×21');
    d.shift('left', 5);
    expect(label(d)).toBe('50×21');
  });
});

describe('Drivetrain incremental (synchro)', () => {
  it('moves to the big ring and compensates two cogs', () => {
    const d = new Drivetrain([50, 34], C11_28, 'incremental');
    expect(walk(d, 1)).toEqual(['50×19']);
  });

  it('drops to the small ring at the down point', () => {
    const d = new Drivetrain([50, 34], C11_28, 'incremental');
    d.shift('right', 1);
    expect(walk(d, -2)).toEqual(['50×21', '34×19']);
  });

  it('gives a monotone ratio over the full range both ways', () => {
    const d = new Drivetrain([50, 34], C11_28, 'incremental');
    walk(d, -20);
    expect(label(d)).toBe('34×28');
    const up = [d.ratio];
    for (let i = 0; i < 30; i++) {
      d.shift('left', 1);
      up.push(d.ratio);
    }
    expect(label(d)).toBe('50×11');
    const distinct = up.filter((r, i) => i === 0 || r !== up[i - 1]);
    distinct.slice(1).forEach((r, i) => expect(r).toBeGreaterThan(distinct[i]));
    const down = [d.ratio];
    for (let i = 0; i < 30; i++) {
      d.shift('right', -1);
      down.push(d.ratio);
    }
    expect(label(d)).toBe('34×28');
    const distinctDown = down.filter((r, i) => i === 0 || r !== down[i - 1]);
    distinctDown.slice(1).forEach((r, i) => expect(r).toBeLessThan(distinctDown[i]));
  });

  it('works through three rings', () => {
    const d = new Drivetrain([30, 39, 50], C11_28, 'incremental');
    walk(d, -30);
    walk(d, 40);
    expect(label(d)).toBe('50×11');
  });

  it('only shifts the rear with one ring', () => {
    const d = new Drivetrain([42], [10, 12, 14, 16, 18, 21, 24, 28, 32, 36, 42, 52], 'separate');
    const start = label(d);
    d.shift('left', 1);
    expect(label(d)).not.toBe(start);
    expect(label(d).startsWith('42×')).toBe(true);
  });

  it('emits only on change', () => {
    const d = new Drivetrain([42], [11, 13], 'incremental');
    const changed = vi.fn();
    d.changed.on(changed);
    d.shift('right', 1);
    d.shift('right', 1);
    expect(changed).toHaveBeenCalledTimes(1);
  });
});
