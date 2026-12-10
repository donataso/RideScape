// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { ArrowLeft } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';

interface Props {
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  cornerActions?: ReactNode;
  onBack: () => void;
  children?: ReactNode;
}

export function DetailPage({ title, subtitle, actions, cornerActions, onBack, children }: Props) {
  return (
    <div className="flex flex-col gap-4 p-4 pb-[max(env(safe-area-inset-bottom),1rem)]">
      <div>
        <Button variant="ghost" className="-ml-2" onClick={onBack}>
          <ArrowLeft /> Back
        </Button>
      </div>
      <div className="flex items-start gap-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="truncate text-xl font-semibold">{title}</h2>
            {subtitle && <p className="text-sm text-muted-foreground">{subtitle}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
        {cornerActions && <div className="flex shrink-0 items-center">{cornerActions}</div>}
      </div>
      {children}
    </div>
  );
}
