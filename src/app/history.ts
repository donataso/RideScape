// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useRef } from 'react';

/**
 * Browser history for tabs (URL hash) and overlays (an entry without URL change).
 * Back closes the top overlay first. Closing an overlay in the UI removes its entry.
 */

type Close = () => void;

const overlays: Close[] = [];
let pendingBacks = 0;
let backTimer: ReturnType<typeof setTimeout> | undefined;
let ignorePops = 0;
let afterPop: (() => void)[] = [];
let onNavigate: ((hash: string) => void) | undefined;

function flushAfterPop() {
  const queued = afterPop;
  afterPop = [];
  for (const fn of queued) {
fn();
}
}

function settled(fn: () => void) {
  setTimeout(() => {
    if (backTimer !== undefined || ignorePops > 0) {
afterPop.push(fn);
} else {
fn();
}
  }, 0);
}

window.addEventListener('popstate', () => {
  if (ignorePops > 0) {
    ignorePops--;
    flushAfterPop();
    return;
  }
  const close = overlays.pop();
  if (close) {
close();
} else {
onNavigate?.(location.hash);
}
});

/** Called on Back/Forward between tab entries. */
export function listenNavigation(listener: (hash: string) => void): () => void {
  onNavigate = listener;
  return () => {
    if (onNavigate === listener) {
onNavigate = undefined;
}
  };
}

/** Adds a tab entry once pending overlay entries are gone. */
export function pushHash(hash: string, replace = false) {
  settled(() => {
    if (location.hash === hash) {
return;
}
    if (replace) {
history.replaceState(null, '', hash);
} else {
history.pushState(null, '', hash);
}
  });
}

function pushOverlay(close: Close): Close {
  if (pendingBacks > 0) {
    pendingBacks--;
    if (pendingBacks === 0) {
      clearTimeout(backTimer);
      backTimer = undefined;
    }
  } else {
    history.pushState({ overlay: true }, '');
  }
  overlays.push(close);
  return () => {
    const i = overlays.indexOf(close);
    if (i < 0) {
return;
}
    overlays.splice(i, 1);
    pendingBacks++;
    backTimer ??= setTimeout(() => {
      const n = pendingBacks;
      pendingBacks = 0;
      backTimer = undefined;
      ignorePops++;
      history.go(-n);
    }, 0);
  };
}

/** While `open`, Back calls `close` instead of leaving the page state. */
export function useBackClose(open: boolean, close: Close) {
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    if (!open) {
return;
}
    return pushOverlay(() => closeRef.current());
  }, [open]);
}
