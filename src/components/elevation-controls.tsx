// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Mountain } from 'lucide-react';
import { useApp } from '@/app/hooks';
import { store, type ExploreElevation } from '@/app/store';
import { Button } from '@/components/ui/button';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';

export function GetElevationButton({ routeId, disabled = false }: { routeId: string; disabled?: boolean }) {
  const loading = useApp().elevationLoading.includes(routeId);
  return (
    <Button variant="outline" size="sm" disabled={disabled || loading} onClick={() => void store.fetchRouteElevation(routeId)}>
      <Mountain /> {loading ? 'Getting elevation…' : 'Get elevation'}
    </Button>
  );
}

export function ExploreGradeSwitch() {
  const { exploreElevation } = useApp();
  return (
    <div className="flex items-center gap-2 text-sm text-muted-foreground">
      Grade
      <ToggleGroup
        aria-label="Grade"
        variant="outline"
        size="sm"
        value={[exploreElevation]}
        onValueChange={(v: string[]) => v[0] && store.setExploreElevation(v[0] as ExploreElevation)}
      >
        <ToggleGroupItem value="terrain">Terrain</ToggleGroupItem>
        <ToggleGroupItem value="manual">Manual</ToggleGroupItem>
      </ToggleGroup>
    </div>
  );
}
