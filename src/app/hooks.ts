// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useState, useSyncExternalStore } from 'react';
import { formatDateTime, unitSystem } from '@/core/format';
import { store, type Theme } from './store';

export const DEBUG = import.meta.env.DEBUG;

export function useApp() {
  return useSyncExternalStore(store.subscribe, store.getSnapshot);
}

const darkQuery = () => window.matchMedia('(prefers-color-scheme: dark)');

export function useResolvedTheme(theme: Theme): 'light' | 'dark' {
  const [systemDark, setSystemDark] = useState(() => darkQuery().matches);
  useEffect(() => {
    const query = darkQuery();
    const onChange = () => setSystemDark(query.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);
  return theme === 'system' ? (systemDark ? 'dark' : 'light') : theme;
}

export function useUnits() {
  return unitSystem(useApp().units);
}

/** Date and clock time in the date and time format settings. */
export function useDateTime() {
  const { timeFormat, dateFormat } = useApp();
  return (ms: number) => formatDateTime(ms, timeFormat, dateFormat);
}
