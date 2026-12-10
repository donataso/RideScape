// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Medal as MedalIcon } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import type { Place } from '@/core/activity/route-records';
import { cn } from '@/lib/utils';

const MEDALS: Record<Place, { label: string; color: string }> = {
  1: { label: 'Best time on route', color: 'text-amber-500' },
  2: { label: '2nd best time on route', color: 'text-slate-400' },
  3: { label: '3rd best time on route', color: 'text-orange-700 dark:text-orange-600' },
};

export function Medal({ place, className }: { place: Place; className?: string }) {
  const { label, color } = MEDALS[place];
  return (
    <Tooltip>
      <TooltipTrigger render={<span role="img" aria-label={label} className={cn('inline-flex shrink-0', color, className)} />}>
        <MedalIcon className="size-5" />
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
