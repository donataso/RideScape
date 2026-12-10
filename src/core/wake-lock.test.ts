// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from 'vitest';
import { ScreenWakeLock } from './wake-lock';

function stubPage() {
  const doc = new EventTarget() as EventTarget & { visibilityState: string };
  doc.visibilityState = 'visible';
  const sentinels: (EventTarget & { release: () => Promise<void> })[] = [];
  const request = vi.fn(async () => {
    const s = Object.assign(new EventTarget(), {
      release: vi.fn(async () => void s.dispatchEvent(new Event('release'))),
    });
    sentinels.push(s);
    return s;
  });
  vi.stubGlobal('document', doc);
  vi.stubGlobal('navigator', { wakeLock: { request } });
  const setVisible = (visible: boolean) => {
    doc.visibilityState = visible ? 'visible' : 'hidden';
    doc.dispatchEvent(new Event('visibilitychange'));
  };
  return { request, sentinels, setVisible };
}

afterEach(() => vi.unstubAllGlobals());

describe('ScreenWakeLock', () => {
  it('requests and releases', async () => {
    const { request, sentinels } = stubPage();
    const lock = new ScreenWakeLock();
    await lock.set(true);
    expect(request).toHaveBeenCalledWith('screen');
    expect(lock.held).toBe(true);
    await lock.set(false);
    expect(sentinels[0].release).toHaveBeenCalled();
    expect(lock.held).toBe(false);
  });

  it('takes the lock again when the page returns', async () => {
    const { request, sentinels, setVisible } = stubPage();
    const lock = new ScreenWakeLock();
    await lock.set(true);
    setVisible(false);
    sentinels[0].dispatchEvent(new Event('release'));
    expect(lock.held).toBe(false);
    setVisible(true);
    await vi.waitFor(() => expect(lock.held).toBe(true));
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('does not request when not wanted', async () => {
    const { request, setVisible } = stubPage();
    new ScreenWakeLock();
    setVisible(true);
    expect(request).not.toHaveBeenCalled();
  });

  it('ignores a refused request', async () => {
    const { request } = stubPage();
    request.mockRejectedValueOnce(new Error('NotAllowedError'));
    const lock = new ScreenWakeLock();
    await lock.set(true);
    expect(lock.held).toBe(false);
  });
});
