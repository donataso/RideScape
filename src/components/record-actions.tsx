// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Eye, Pencil, Trash2 } from 'lucide-react';
import { ConfirmButton } from '@/components/confirm-button';
import { Button } from '@/components/ui/button';

interface Props {
  disabled?: boolean;
  onClick: () => void;
}

export function EditButton({ label, ...props }: Props & { label: string }) {
  return (
    <Button variant="ghost" size="icon-sm" aria-label={label} {...props}>
      <Pencil />
    </Button>
  );
}

export function DeleteButton({ label = 'Delete', disabled, onDelete }: { label?: string; disabled?: boolean; onDelete: () => void }) {
  return (
    <ConfirmButton
      icon={Trash2}
      label={label}
      confirmLabel="Confirm delete"
      labelClassName="hidden"
      variant="ghost"
      size="icon-sm"
      armedSize="sm"
      disabled={disabled}
      onConfirm={onDelete}
    />
  );
}

export function OpenButton(props: Props) {
  return (
    <Button variant="outline" size="sm" {...props}>
      <Eye /> Open
    </Button>
  );
}
