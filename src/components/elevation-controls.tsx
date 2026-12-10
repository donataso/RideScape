// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Mountain, SlidersHorizontal } from 'lucide-react';
import { useApp } from '@/app/hooks';
import { store } from '@/app/store';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

export function GetElevationButton({ routeId, disabled = false }: { routeId: string; disabled?: boolean }) {
  const loading = useApp().elevationLoading.includes(routeId);
  return (
    <Button variant="outline" size="sm" disabled={disabled || loading} onClick={() => void store.fetchRouteElevation(routeId)}>
      <Mountain /> {loading ? 'Getting elevation…' : 'Get elevation'}
    </Button>
  );
}

/** Switches the grade source of an exploration. */
export function ExploreElevationButton() {
  const terrain = useApp().exploreElevation === 'terrain';
  const label = terrain ? 'Grade from terrain' : 'Manual grade';
  return (
    <Tooltip>
      <TooltipTrigger
        render={<Button variant="ghost" size="icon" aria-label={label} onClick={() => store.setExploreElevation(terrain ? 'manual' : 'terrain')} />}
      >
        {terrain ? <Mountain /> : <SlidersHorizontal />}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
