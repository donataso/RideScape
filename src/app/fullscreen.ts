// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useSyncExternalStore } from 'react';

export const fullscreenSupported = document.fullscreenEnabled === true;

const onChange = (cb: () => void) => {
  document.addEventListener('fullscreenchange', cb);
  return () => document.removeEventListener('fullscreenchange', cb);
};

export const useFullscreen = () => useSyncExternalStore(onChange, () => document.fullscreenElement !== null);

export function enterFullscreen() {
  if (fullscreenSupported && !document.fullscreenElement) {
document.documentElement.requestFullscreen().catch(() => {});
}
}

export function toggleFullscreen() {
  if (document.fullscreenElement) {
document.exitFullscreen().catch(() => {});
} else {
enterFullscreen();
}
}
