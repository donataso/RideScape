// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useRef, useState } from 'react';
import { EditButton } from '@/components/record-actions';
import { Input } from '@/components/ui/input';

interface Props {
  name?: string;
  /** Shown when there is no name. */
  fallback?: string;
  maxLength?: number;
  disabled?: boolean;
  onRename: (name: string) => void;
}

/** Enter or leaving the field saves, Escape cancels. */
export function EditableTitle({ name = '', fallback, maxLength, disabled, onRename }: Props) {
  const shown = name || fallback || '';
  const [editing, setEditing] = useState(false);
  const finished = useRef(false);
  const finish = (next?: string) => {
    if (finished.current) {
      return;
    }
    finished.current = true;
    setEditing(false);
    if (next !== undefined && next !== shown) {
      onRename(next === fallback ? '' : next);
    }
  };
  if (editing) {
    return (
      <Input
        autoFocus
        aria-label="Title"
        className="h-7 w-80 max-w-full text-[length:max(1em,16px)] focus-visible:ring-0 md:text-[length:1em]"
        defaultValue={shown}
        placeholder={fallback}
        maxLength={maxLength}
        onFocus={(e) => e.currentTarget.select()}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            finish(e.currentTarget.value.trim());
          } else if (e.key === 'Escape') {
            finish();
          }
        }}
        onBlur={(e) => finish(e.currentTarget.value.trim())}
      />
    );
  }
  return (
    <span className="flex items-center gap-1">
      <span className="min-w-0 truncate">{shown}</span>
      <EditButton
        label="Rename"
        disabled={disabled}
        onClick={() => {
          finished.current = false;
          setEditing(true);
        }}
      />
    </span>
  );
}
