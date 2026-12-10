// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { LucideIcon } from 'lucide-react';
import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface Props extends Pick<ComponentProps<typeof Button>, 'variant' | 'size' | 'className' | 'disabled'> {
  icon: LucideIcon;
  label: string;
  confirmLabel: string;
  /** Hides the label until the button is armed. */
  labelClassName?: string;
  armedSize?: ComponentProps<typeof Button>['size'];
  onConfirm: () => void;
}

/** The first click arms it, the second confirms. A double click does not confirm. */
export function ConfirmButton({ icon: Icon, label, confirmLabel, labelClassName, variant, size, armedSize = size, className, disabled, onConfirm }: Props) {
  const [armed, setArmed] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!armed) {
      return;
    }
    const disarm = (e: Event) => !button.current?.contains(e.target as Node) && setArmed(false);
    document.addEventListener('pointerdown', disarm);
    return () => document.removeEventListener('pointerdown', disarm);
  }, [armed]);
  return (
    <Button
      ref={button}
      aria-label={armed ? confirmLabel : label}
      variant={armed ? 'destructive' : variant}
      size={armed ? armedSize : size}
      className={cn(!armed && className)}
      disabled={disabled}
      onBlur={() => setArmed(false)}
      onClick={(e) => {
        if (!armed) {
          setArmed(true);
        } else if (e.detail <= 1) {
          setArmed(false);
          onConfirm();
        }
      }}
    >
      <Icon /> <span className={cn(!armed && labelClassName)}>{armed ? confirmLabel : label}</span>
    </Button>
  );
}
